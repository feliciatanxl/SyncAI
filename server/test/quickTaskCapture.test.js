import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import pg from 'pg'
import { createApp } from '../src/app.js'
import { createUserStore, migrate } from '../src/db.js'
import { createDutyStore } from '../src/dutyStore.js'
import { OWN_TASK_LIMIT, ownTaskBatch, ownTaskChange, ownTaskInput } from '../src/duties.js'
import { openGuardedPool, testDatabaseTarget } from '../test-support/databaseGuard.js'

// Phase 5A (A001 Quick Task Capture, approved design option A): an officer adds their own flexible tasks, standalone or
// as a breakdown of one of their own cases, straight to their Unscheduled Tasks. Synthetic data only.
const officerId = randomUUID()
const task = { title: 'Inspect affected area', description: 'Water leakage reported at the void deck', category: 'Inspection', durationMinutes: 45 }
const refused = (code, fields) => (error) => error.code === code && (!fields || JSON.stringify(error.extra.fields) === JSON.stringify(fields))

test('A001: an officer’s task is always their own flexible work, checked by the duty rules, with nothing set for them', () => {
  const input = ownTaskInput({ ...task, priority: 'High', deadline: '2100-04-05T09:00:00.000Z' }, officerId)
  assert.deepEqual(
    [input.officerId, input.type, input.startAt, input.endAt, input.requiresOutlook, input.slaDue, input.shareLocation, input.approveRebooking, input.aiFixture],
    [officerId, 'flexible', null, null, false, null, false, false, null])
  assert.deepEqual(input.factors, { service: '', safety: '', residents: '', concern: '' })
  assert.deepEqual([input.priority, input.deadline, input.caseId], ['High', '2100-04-05T09:00:00.000Z', undefined])
  // No priority or deadline is invented.
  assert.deepEqual([ownTaskInput(task, officerId).priority, ownTaskInput(task, officerId).deadline], [null, null])
  // The existing category, effort, travel, splitting and window rules apply unchanged.
  for (const [change, message] of [
    [{ title: '  ' }, /Title must be 1 to 160/], [{ category: 'Patrol' }, /category/], [{ durationMinutes: 0 }, /between 1 and 1440/],
    [{ durationMinutes: 1441 }, /between 1 and 1440/], [{ fieldVisit: true }, /travel buffer/], [{ travelMinutes: 15 }, /travel buffer/],
    [{ fieldVisit: true, travelMinutes: 15, splittable: true, minSegmentMinutes: 15 }, /Only flexible office-based/],
    [{ splittable: true }, /minimum segment/], [{ priority: 'Urgent' }, /manual priority/],
    [{ windowStart: '2100-04-05T01:00:00.000Z', windowEnd: '2100-04-05T01:30:00.000Z' }, /window must fit/],
    [{ deadline: '2100-02-30T01:00:00.000Z' }, /UTC timestamp/],
  ]) assert.throws(() => ownTaskInput({ ...task, ...change }, officerId), message, JSON.stringify(change))
  // Anything an officer may not set is refused by name, not ignored: another officer, even their own id, a booked time,
  // Outlook verification, an SLA, EMS priority factors, location sharing, rebooking approval or an AI example.
  for (const field of [{ officerId: randomUUID() }, { officerId }, { type: 'fixed' }, { startAt: '2100-04-05T01:00:00.000Z' },
    { endAt: '2100-04-05T02:00:00.000Z' }, { requiresOutlook: true }, { slaDue: '2100-04-05T09:00:00.000Z' }, { factors: { safety: 'x' } },
    { shareLocation: true }, { approveRebooking: true }, { aiFixture: 'pump-room' }, { previousCaseId: randomUUID() }, { assignedBy: officerId }]) {
    assert.throws(() => ownTaskInput({ ...task, ...field }, officerId), refused('task_field_not_allowed', Object.keys(field)))
  }
})

test('A001: a breakdown is checked as a whole, names the task a refusal concerns, and takes one case for all of it', () => {
  const caseId = randomUUID()
  const batch = ownTaskBatch({ caseId: caseId.toUpperCase(), tasks: [task, { ...task, title: 'Identify source of leakage' }] }, officerId)
  assert.deepEqual([batch.caseId, batch.tasks.map(({ title }) => title)], [caseId, ['Inspect affected area', 'Identify source of leakage']])
  assert.equal(ownTaskBatch({ tasks: [task] }, officerId).caseId, null)
  for (const body of [{ tasks: [] }, { tasks: Array.from({ length: OWN_TASK_LIMIT + 1 }, () => task) }, { tasks: task }, {}]) {
    assert.throws(() => ownTaskBatch(body, officerId), /Add 1 to 10 tasks/)
  }
  assert.throws(() => ownTaskBatch({ tasks: [task], caseId: 'case-1' }, officerId), /valid case/)
  assert.throws(() => ownTaskBatch({ tasks: [task], officerId }, officerId), refused('task_field_not_allowed', ['officerId']))
  assert.throws(() => ownTaskBatch({ tasks: [task, { ...task, durationMinutes: 0 }] }, officerId),
    (error) => error.message.startsWith('Task 2: Estimated duration') && error.extra.taskIndex === 1)
  // A change sends the whole task and its revision; a left-out case keeps the link, null removes it.
  const change = ownTaskChange({ ...task, revision: 3 }, officerId)
  assert.deepEqual([change.revision, change.cancel, change.input.caseId, change.input.officerId], [3, false, undefined, officerId])
  assert.equal(ownTaskChange({ ...task, revision: 3, caseId: null }, officerId).input.caseId, null)
  assert.deepEqual(ownTaskChange({ revision: 3, cancel: true }, officerId), { revision: 3, cancel: true, input: null })
  assert.throws(() => ownTaskChange({ ...task, revision: 3, cancel: true }, officerId), /only the revision/)
  assert.throws(() => ownTaskChange(task, officerId), /revision/)
  assert.throws(() => ownTaskChange({ ...task, revision: 3, type: 'fixed' }, officerId), refused('task_field_not_allowed', ['type']))
})

// Fails (never skips) on an unsafe target; see test-support/databaseGuard.js.
const database = testDatabaseTarget()
test('PostgreSQL: A001 officer tasks and case breakdowns', { skip: database.skip }, async (t) => {
  const admin = await openGuardedPool(database)
  const schema = 'quick_task_test_' + randomUUID().replaceAll('-', '')
  await admin.query('CREATE SCHEMA ' + schema)
  const url = new URL(database.url)
  url.searchParams.set('options', '-c search_path=' + schema)
  let pool = new pg.Pool({ connectionString: url.href })
  let server
  let advisorCalls = 0
  let outlook = false
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve))
    await pool.end()
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
    await admin.end()
  })
  await migrate(pool)

  const people = {}
  const ids = {}
  const addPerson = async (name, role = 'member', status = 'active', team = null) => {
    people[name] = true
    const { rows: [user] } = await pool.query(`
      INSERT INTO users (tenant_id, object_id, display_name, role, status) VALUES ('test', $1, $1, $2, $3) RETURNING id
    `, [name, role, status])
    ids[name] = user.id
    if (team) await pool.query('INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, $3)', [team, user.id, role === 'manager' ? 'manager' : 'member'])
  }
  const { rows: [one, two] } = await pool.query("INSERT INTO teams (name) VALUES ('One'), ('Two') RETURNING id")
  await addPerson('manager', 'manager', 'active', one.id)
  await addPerson('officer', 'member', 'active', one.id)
  await addPerson('colleague', 'member', 'active', one.id)
  await addPerson('otherManager', 'manager', 'active', two.id)
  await addPerson('outsider', 'member', 'active', two.id)
  await addPerson('loner')
  await addPerson('pending', 'member', 'pending', one.id)
  await addPerson('admin', 'admin')

  const addCase = async (number, team, owner, title) => (await pool.query(`
    INSERT INTO cases (number, team_id, owner_id, title, urgency, deadline) VALUES ($1, $2, $3, $4, 'high', NULL) RETURNING id, updated_at
  `, [number, team, ids[owner], title])).rows[0]
  const leak = await addCase('TEST-W1', one.id, 'officer', 'Water leakage at Block 118')
  const ownSecond = await addCase('TEST-W2', one.id, 'officer', 'Corridor lighting fault')
  const colleagueCase = await addCase('TEST-C1', one.id, 'colleague', 'Colleague’s case')
  const otherTeamCase = await addCase('TEST-O1', two.id, 'outsider', 'Other team’s case')
  const closedCase = await addCase('TEST-X1', one.id, 'officer', 'Closed case')
  const archivedCase = await addCase('TEST-A1', one.id, 'officer', 'Archived case')
  await pool.query("UPDATE cases SET stage = 'closed' WHERE id = $1", [closedCase.id])
  await pool.query("UPDATE cases SET archived_at = now(), archive_reason = 'Duplicate' WHERE id = $1", [archivedCase.id])

  async function startApi() {
    server = createApp({
      verifyToken: async (token) => {
        if (!people[token]) throw new Error('Unknown token')
        return { tenantId: 'test', objectId: token, displayName: token }
      },
      users: createUserStore(pool),
      assistant: { configured: true, structuredPlanning: async () => { advisorCalls++; throw new Error('not expected') } },
      // The officer's own sign-in reads their Outlook; it can be switched off to show capture does not need it.
      duties: createDutyStore(pool, { readOutlook: async (id, range, auth) => outlook && auth?.officerId === id ? { range, busy: [], complete: true } : null }),
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  async function request(person, path, method = 'GET', body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/planning/' + path, {
      method, headers: { ...(person && { Authorization: 'Bearer ' + person }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }
  await startApi()

  const utcAt = (date, clock) => date + 'T' + clock + ':00.000Z'
  const sgDay = (date) => {
    const start = Date.parse(date + 'T00:00:00+08:00')
    return '?start=' + new Date(start).toISOString() + '&end=' + new Date(start + 7 * 86_400_000).toISOString()
  }
  const listing = (person, date = '2100-04-05') => request(person, 'calendar' + sgDay(date))
  const dutyOf = async (person, id) => (await listing(person)).data.assignments.find((duty) => duty.id === id)
  const add = async (person, tasks, caseId) => {
    const response = await request(person, 'tasks', 'POST', { tasks, ...(caseId !== undefined && { caseId }) })
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data.tasks.map(({ id }) => id)
  }
  const countDuties = async () => (await pool.query('SELECT count(*)::int AS n FROM duty_assignments')).rows[0].n
  const unchanged = async (work) => {
    const before = await countDuties()
    const result = await work()
    assert.equal(await countDuties(), before, 'nothing was saved')
    return result
  }
  const caseRow = async (id) => (await pool.query('SELECT stage, owner_id, updated_at, archived_at FROM cases WHERE id = $1', [id])).rows[0]
  const officer = async (name, preferences = {}) => {
    await addPerson(name, 'member', 'active', one.id)
    const defaults = (await request(name, 'preferences')).data
    assert.equal((await request(name, 'preferences', 'PUT', { ...defaults, ...preferences })).status, 200)
  }
  const plan = async (name, date, { mode = 'day', previous = null } = {}) => {
    const response = await request(name, 'drafts', 'POST', { date, mode, previousDraftId: previous?.id ?? null, revision: previous?.revision })
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data.draft
  }
  const accept = (name, draft) => request(name, 'drafts/' + draft.id, 'PATCH', { action: 'accept', revision: draft.revision })
  const acceptedOf = async (name, date, assignmentId) => (await listing(name, date)).data.accepted.filter((entry) => entry.assignmentId === assignmentId)
  const edit = (person, id, revision, body) => request(person, 'tasks/' + id, 'PATCH', { ...task, ...body, revision })
  const remove = (person, id, revision) => request(person, 'tasks/' + id, 'PATCH', { revision, cancel: true })
  // Holds the officer's planning lock, queues two requests in a known order, then releases them (as duties.test.js does).
  // The first waits on the planning lock; the second waits behind it, on the same lock or at sign-in, whose user update
  // waits for the first request's share lock on the officer's row. Either way the first runs first.
  const lockKey = "hashtextextended('planning:' || $1::text, 0)"
  const waiting = async (id) => (await pool.query(`
    SELECT count(*)::int AS count FROM pg_locks, (SELECT ${lockKey} AS key) officer
    WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
      AND classid = ((officer.key >> 32) & 4294967295)::oid AND objid = (officer.key & 4294967295)::oid
  `, [id])).rows[0].count
  const lockWaiters = async () => (await pool.query(`
    SELECT count(*)::int AS count FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()
  `)).rows[0].count
  const until = async (condition) => {
    for (let attempt = 0; attempt < 500 && !await condition(); attempt++) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(await condition())
  }
  const race = async (name, firstStep, secondStep) => {
    const holder = await pool.connect()
    let open = true
    try {
      await holder.query('BEGIN')
      await holder.query('SELECT pg_advisory_xact_lock(' + lockKey + ')', [ids[name]])
      const first = firstStep()
      await until(async () => await waiting(ids[name]) === 1 && await lockWaiters() === 1)
      const second = secondStep()
      await until(async () => await lockWaiters() === 2)
      await holder.query('COMMIT')
      open = false
      return [await first, await second]
    } finally {
      if (open) await holder.query('ROLLBACK')
      holder.release()
    }
  }

  await t.test('A001: an officer adds a standalone task to their own backlog, without Outlook or AI, and it persists', async () => {
    const [id] = await add('officer', [{ ...task, priority: 'High', deadline: utcAt('2100-04-09', '09:00') }])
    const duty = await dutyOf('officer', id)
    assert.deepEqual(
      [duty.officerId, duty.type, duty.status, duty.priority, duty.slaDue, duty.requiresOutlook, duty.shareLocation, duty.aiFixture, duty.linkedCase],
      [ids.officer, 'flexible', 'unscheduled', 'High', null, false, false, null, null])
    assert.deepEqual([duty.addedByOfficer, duty.taskRevision, duty.canManage], [true, 1, false])
    assert.deepEqual(duty.factors, { service: '', safety: '', residents: '', concern: '' })
    // The creator is the officer, recorded by the existing attribution fields.
    const { rows: [stored] } = await pool.query(`
      SELECT a.assigned_by, h.actor_id, h.action, h.details FROM duty_assignments a JOIN duty_assignment_history h ON h.assignment_id = a.id
      WHERE a.id = $1`, [id])
    assert.deepEqual(stored, { assigned_by: ids.officer, actor_id: ids.officer, action: 'created', details: { source: 'officer_task' } })
    assert.equal(advisorCalls, 0)
    // After a reconnect and a new API, the task is still there, unchanged.
    await new Promise((resolve) => server.close(resolve))
    await pool.end()
    pool = new pg.Pool({ connectionString: url.href })
    await startApi()
    assert.deepEqual(await dutyOf('officer', id), duty)
  })

  await t.test('A001: invalid input, other officers, fixed bookings, SLA and priority factors are refused and save nothing', async () => {
    for (const [body, code] of [
      [{ tasks: [{ ...task, title: '' }] }, 'invalid_duty'], [{ tasks: [{ ...task, category: 'Patrol' }] }, 'invalid_duty'],
      [{ tasks: [{ ...task, durationMinutes: 0 }] }, 'invalid_duty'], [{ tasks: [{ ...task, fieldVisit: true }] }, 'invalid_duty'],
      [{ tasks: [{ ...task, officerId: ids.colleague }] }, 'task_field_not_allowed'],
      [{ tasks: [{ ...task, type: 'fixed', startAt: utcAt('2100-04-05', '02:00'), endAt: utcAt('2100-04-05', '03:00') }] }, 'task_field_not_allowed'],
      [{ tasks: [{ ...task, slaDue: utcAt('2100-04-05', '09:00') }] }, 'task_field_not_allowed'],
      [{ tasks: [{ ...task, factors: { safety: 'Exposed wiring' } }] }, 'task_field_not_allowed'],
      [{ tasks: [task], officerId: ids.colleague }, 'task_field_not_allowed'],
    ]) {
      const response = await unchanged(() => request('officer', 'tasks', 'POST', body))
      assert.deepEqual([response.status, response.data.code], [400, code], JSON.stringify(body))
    }
    // Only an active officer with a team: not a manager, an administrator, a pending account, one with no team or no one.
    // The route refuses managers, administrators and pending accounts itself, before any task rule runs.
    for (const [person, status, message] of [['manager', 403, 'You do not have access to this.'], ['admin', 403, 'You do not have access to this.'],
      ['pending', 403, 'Your account is waiting for approval.'], ['loner', 403, 'You need an active team membership to add tasks to your plan.'], [null, 401]]) {
      const response = await unchanged(() => request(person, 'tasks', 'POST', { tasks: [task] }))
      assert.equal(response.status, status, person)
      if (message) assert.equal(response.data.message, message, person)
    }
    assert.equal((await request('loner', 'tasks', 'POST', { tasks: [task] })).data.code, 'task_team_required')
    // The store checks again, from the stored account and membership, whoever calls it.
    await addPerson('disabled', 'member', 'disabled', one.id)
    const store = createDutyStore(pool)
    for (const person of ['pending', 'disabled', 'manager', 'admin', 'loner']) {
      await unchanged(() => assert.rejects(store.createOwnTasks({ id: ids[person] }, ownTaskBatch({ tasks: [task] }, ids[person])), refused('task_team_required'), person))
    }
    // The manager's assignment route stays manager-only.
    assert.equal((await unchanged(() => request('officer', 'assignments', 'POST', { ...task, officerId: ids.officer, type: 'flexible' }))).status, 403)
  })

  await t.test('A001: a case breakdown links several independent tasks to one of the officer’s own open cases, or saves none', async () => {
    const before = await caseRow(leak.id)
    const steps = ['Inspect affected area', 'Identify source of leakage', 'Contact repair contractor', 'Supervise repair works',
      'Conduct follow-up inspection']
    const created = await add('officer', steps.map((title, index) => ({ ...task, title, durationMinutes: 30 + index * 15,
      category: index === 2 ? 'Contractor' : 'Inspection', ...(index === 3 && { fieldVisit: true, travelMinutes: 20, location: 'Block 118' }) })), leak.id)
    assert.equal(created.length, 5)
    const reference = { id: leak.id, number: 'TEST-W1', title: 'Water leakage at Block 118', deadline: null, stage: 'open' }
    for (const [index, id] of created.entries()) {
      const duty = await dutyOf('officer', id)
      assert.deepEqual([duty.title, duty.durationMinutes, duty.status, duty.linkedCase], [steps[index], 30 + index * 15, 'unscheduled', reference])
    }
    // The case itself is untouched.
    assert.deepEqual(await caseRow(leak.id), before)
    // Cases the officer cannot open in Case Action Centre, and closed or archived ones, are refused; nothing is saved.
    for (const [caseId, status, code] of [[colleagueCase.id, 404, 'task_case_unavailable'], [otherTeamCase.id, 404, 'task_case_unavailable'],
      [randomUUID(), 404, 'task_case_unavailable'], [archivedCase.id, 404, 'task_case_unavailable'], [closedCase.id, 409, 'duty_case_closed'],
      ['TEST-W1', 400, 'invalid_duty']]) {
      const response = await unchanged(() => request('officer', 'tasks', 'POST', { caseId, tasks: [task, task] }))
      assert.deepEqual([response.status, response.data.code], [status, code], caseId)
    }
    // Access that changes before submission is checked when the tasks are saved: the case was handed to a colleague.
    await pool.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [ownSecond.id, ids.colleague])
    assert.equal((await unchanged(() => request('officer', 'tasks', 'POST', { caseId: ownSecond.id, tasks: [task] }))).data.code, 'task_case_unavailable')
    await pool.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [ownSecond.id, ids.officer])
    // One invalid task refuses the whole breakdown, and names it.
    const invalid = await unchanged(() => request('officer', 'tasks', 'POST', { caseId: leak.id, tasks: [task, { ...task, durationMinutes: 0 }] }))
    assert.deepEqual([invalid.status, invalid.data.taskIndex, invalid.data.message.startsWith('Task 2:')], [400, 1, true])
    // A failure while saving rolls back the tasks already inserted in the same request.
    await pool.query(`CREATE FUNCTION refuse_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'probe'; END $$`)
    await pool.query(`CREATE TRIGGER refuse_probe BEFORE INSERT ON duties FOR EACH ROW WHEN (NEW.title = 'ROLLBACK-PROBE') EXECUTE FUNCTION refuse_probe()`)
    const failed = await unchanged(() => request('officer', 'tasks', 'POST', { caseId: leak.id, tasks: [task, { ...task, title: 'ROLLBACK-PROBE' }] }))
    assert.equal(failed.status, 500)
    await pool.query('DROP TRIGGER refuse_probe ON duties')
  })

  await t.test('A001: managers see officer tasks marked as added by the officer; other teams and colleagues do not', async () => {
    const [standalone] = await add('officer', [{ ...task, title: 'Manager visibility check' }])
    const [linked] = await add('officer', [{ ...task, title: 'Linked visibility check' }], leak.id)
    const managerView = await dutyOf('manager', linked)
    assert.deepEqual([managerView.officerId, managerView.addedByOfficer, managerView.canManage, managerView.linkedCase.number, managerView.ownTask,
      managerView.taskRevision], [ids.officer, true, true, 'TEST-W1', null, null])
    assert.deepEqual([(await dutyOf('officer', linked)).ownTask, (await dutyOf('officer', linked)).taskRevision], ['own', 1])
    assert.equal((await dutyOf('manager', standalone)).addedByOfficer, true)
    for (const person of ['otherManager', 'outsider', 'colleague']) assert.equal(await dutyOf(person, linked), undefined, person)
    // A manager's own duty is not marked.
    const assigned = await request('manager', 'assignments', 'POST', { ...task, title: 'Manager-assigned duty', officerId: ids.officer, type: 'flexible' })
    assert.equal((await dutyOf('officer', assigned.data.id)).addedByOfficer, false)
    assert.equal((await dutyOf('officer', assigned.data.id)).taskRevision, null)
    assert.equal((await dutyOf('officer', assigned.data.id)).ownTask, null)
  })

  await t.test('A001: officer tasks follow the planner’s rules: focus, deadlines, draft invalidation, acceptance, travel and splitting', async () => {
    outlook = true
    await officer('planner', { focus: [{ start: '14:00', end: '16:00' }] })
    const mon = '2100-04-05'
    const [focused] = await add('planner', [{ ...task, title: 'Write leak report', category: 'Admin', durationMinutes: 60, requiresFocus: true }])
    const first = await plan('planner', mon)
    const entry = first.entries.find(({ assignmentId }) => assignmentId === focused)
    assert.equal(entry.placement, 'Fits within a preferred focus period.')
    assert.ok(entry.startAt >= utcAt(mon, '06:00') && entry.endAt <= utcAt(mon, '08:00'))
    // A task added after the draft makes it out of date; the next draft includes it and can be accepted.
    const [due] = await add('planner', [{ ...task, title: 'Call contractor', category: 'Contractor', durationMinutes: 30, deadline: utcAt(mon, '02:00') }])
    const stale = await accept('planner', first)
    assert.deepEqual([stale.status, stale.data.code], [409, 'stale_schedule'])
    const second = await plan('planner', mon, { previous: first })
    const call = second.entries.find(({ assignmentId }) => assignmentId === due)
    assert.ok(call.endAt <= utcAt(mon, '02:00'), 'placed before its deadline')
    assert.equal((await accept('planner', second)).status, 200)
    for (const id of [focused, due]) assert.equal((await dutyOf('planner', id)).status, 'scheduled')

    // A field visit within its appointment window reserves its travel buffer before it.
    const tue = '2100-04-06'
    const [visit] = await add('planner', [{ ...task, title: 'Inspect affected area', durationMinutes: 60, fieldVisit: true, travelMinutes: 30,
      location: 'Block 118', windowStart: utcAt(tue, '02:00'), windowEnd: utcAt(tue, '04:00') }])
    const trip = await plan('planner', tue)
    const placed = trip.entries.find(({ assignmentId }) => assignmentId === visit)
    assert.ok(placed.startAt >= utcAt(tue, '02:00') && placed.endAt <= utcAt(tue, '04:00'))
    assert.deepEqual(placed.travel.map(({ durationMinutes, endAt }) => [durationMinutes, endAt]), [[30, placed.startAt]])
    assert.equal((await accept('planner', trip)).status, 200)
    assert.equal((await acceptedOf('planner', tue, visit)).length, 1)

    // Splitting: no 120-minute slot is free, so a splittable task is placed in parts and one that cannot split is not.
    const wed = '2100-04-07'
    for (const [start, end] of [['02:00', '03:00'], ['04:00', '09:30']]) {
      assert.equal((await request('planner', 'exceptions', 'POST', { kind: 'unavailable', startAt: utcAt(wed, start), endAt: utcAt(wed, end) })).status, 201)
    }
    const [split, whole] = await add('planner', [
      { ...task, title: 'Compile repair quotes', category: 'Admin', durationMinutes: 120, splittable: true, minSegmentMinutes: 30 },
      { ...task, title: 'Unsplit review', category: 'Admin', durationMinutes: 100 },
    ])
    const parts = await plan('planner', wed)
    const segments = parts.entries.filter(({ assignmentId }) => assignmentId === split)
    assert.ok(segments.length > 1)
    assert.equal(segments.reduce((sum, { durationMinutes }) => sum + durationMinutes, 0), 120)
    assert.ok(segments.every(({ durationMinutes }) => durationMinutes >= 30))
    assert.ok(parts.summary.unscheduled.some(({ id }) => id === whole))
    assert.equal(parts.entries.some(({ assignmentId }) => assignmentId === whole), false)
  })

  await t.test('A001: weekly generation keeps bookings and each day’s limit for officer tasks', async () => {
    await officer('weekly', { maxMinutes: 60 })
    const mon = '2100-04-12'
    // The manager's booking fills Monday's 60-minute limit, so the officer's two tasks go to later days, one per day.
    assert.equal((await request('manager', 'assignments', 'POST', { ...task, title: 'Booked pump check', officerId: ids.weekly, type: 'fixed',
      durationMinutes: 60, startAt: utcAt(mon, '01:00'), endAt: utcAt(mon, '02:00') })).status, 201)
    const tasks = await add('weekly', [{ ...task, title: 'Report one', durationMinutes: 60 }, { ...task, title: 'Report two', durationMinutes: 60 }])
    const week = await plan('weekly', mon, { mode: 'week' })
    const days = tasks.map((id) => week.entries.find(({ assignmentId }) => assignmentId === id).startAt.slice(0, 10))
    assert.equal(new Set(days).size, 2)
    assert.ok(days.every((day) => day > mon))
    assert.equal((await accept('weekly', week)).status, 200)
  })

  await t.test('A001: officers edit or delete only their own unscheduled tasks without progress; release makes one editable again', async () => {
    outlook = true
    await officer('editor')
    const day = '2100-05-03'
    const [own, other] = await add('editor', [{ ...task, title: 'Draft notice' }, { ...task, title: 'Second task' }])
    const edited = await edit('editor', own, 1, { title: 'Draft resident notice', durationMinutes: 50, priority: 'Low', caseId: null })
    assert.deepEqual([edited.status, edited.data.revision], [200, 2], JSON.stringify(edited.data))
    const duty = await dutyOf('editor', own)
    assert.deepEqual([duty.title, duty.durationMinutes, duty.priority, duty.ownTask, duty.taskRevision], ['Draft resident notice', 50, 'Low', 'own', 2])
    assert.deepEqual((await edit('editor', own, 1, {})).data.code, 'assignment_changed')
    assert.deepEqual((await edit('editor', own, 2, { slaDue: utcAt(day, '09:00') })).data.code, 'task_field_not_allowed')
    // A case link may change only to one of their own open cases.
    await pool.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [ownSecond.id, ids.editor])
    assert.equal((await edit('editor', own, 2, { caseId: ownSecond.id })).status, 200)
    assert.equal((await dutyOf('editor', own)).linkedCase.number, 'TEST-W2')
    assert.equal((await edit('editor', own, 3, { caseId: colleagueCase.id })).data.code, 'task_case_unavailable')
    assert.equal((await edit('editor', own, 3, {})).status, 200, 'a left-out case keeps the link')
    assert.equal((await dutyOf('editor', own)).linkedCase.number, 'TEST-W2')
    assert.equal((await edit('editor', own, 4, { caseId: null })).status, 200)
    assert.equal((await dutyOf('editor', own)).linkedCase, null)
    await pool.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [ownSecond.id, ids.officer])

    // A scheduled task is returned through the existing release first, and can then be edited.
    const draft = await plan('editor', day)
    assert.equal((await accept('editor', draft)).status, 200)
    for (const response of [await edit('editor', own, 5, { title: 'Too late' }), await remove('editor', own, 5)]) {
      assert.equal(response.data.code, 'task_scheduled')
    }
    const [block] = await acceptedOf('editor', day, own)
    assert.equal((await request('editor', 'assignments/' + own + '/release', 'POST', { entryId: block.id })).status, 200)
    const released = await dutyOf('editor', own)
    assert.deepEqual([released.status, released.ownTask], ['unscheduled', 'own'])
    assert.equal((await edit('editor', own, released.taskRevision, { title: 'Edited after release' })).status, 200)

    // Recorded progress locks the task, even when part of it is unscheduled again.
    const [recordedBlock] = await acceptedOf('editor', day, other)
    assert.equal((await request('editor', 'assignments/' + other + '/progress', 'PUT', { entryId: recordedBlock.id, completedMinutes: 20 })).status, 200)
    const progressed = await dutyOf('editor', other)
    assert.equal(progressed.status, 'unscheduled')
    for (const response of [await edit('editor', other, progressed.taskRevision, {}), await remove('editor', other, progressed.taskRevision)]) {
      assert.equal(response.data.code, 'task_progress_locked')
    }
    assert.equal((await dutyOf('editor', other)).progress.completedMinutes, 20)

    // A manager's duty, a task a manager changed, and a task reassigned to a colleague stay out of reach.
    const assigned = (await request('manager', 'assignments', 'POST', { ...task, title: 'Assigned to editor', officerId: ids.editor, type: 'flexible' })).data
    assert.equal((await edit('editor', assigned.id, assigned.revision, {})).data.code, 'task_not_own')
    assert.equal((await remove('editor', assigned.id, assigned.revision)).data.code, 'task_not_own')
    assert.equal((await dutyOf('editor', assigned.id)).cancelledAt, null)
    const [changed, handed] = await add('editor', [{ ...task, title: 'Manager will edit' }, { ...task, title: 'Manager will reassign' }])
    assert.equal((await request('manager', 'assignments/' + changed, 'PATCH', { ...task, title: 'Edited by manager', officerId: ids.editor, type: 'flexible', revision: 1 })).status, 200)
    const managed = await dutyOf('editor', changed)
    assert.deepEqual([managed.addedByOfficer, managed.ownTask, managed.taskRevision], [true, 'changed', null])
    assert.equal((await edit('editor', changed, 2, {})).data.code, 'task_not_own')
    assert.equal((await request('manager', 'assignments/' + handed, 'PATCH', { ...task, officerId: ids.colleague, type: 'flexible', revision: 1 })).status, 200)
    assert.equal((await edit('editor', handed, 2, {})).status, 404, 'the creator keeps no rights after reassignment')
    assert.equal((await edit('colleague', handed, 2, {})).data.code, 'task_not_own', 'nor does the new officer gain them')
    assert.deepEqual([(await dutyOf('colleague', handed)).ownTask, (await dutyOf('colleague', handed)).taskRevision], [null, null])
    // Other officers, other teams and managers cannot use the officer route on it.
    for (const [person, status] of [['colleague', 404], ['outsider', 404], ['manager', 403]]) {
      assert.equal((await remove(person, own, released.taskRevision + 1)).status, status, person)
    }

    // Deleting is the existing cancellation: the duty and its history stay, and its case is untouched.
    const [linked] = await add('editor', [task], null)
    const before = await caseRow(leak.id)
    const [doomed] = await add('officer', [{ ...task, title: 'Officer deletes this' }], leak.id)
    assert.equal((await remove('officer', doomed, 1)).status, 200)
    const cancelled = await dutyOf('officer', doomed)
    assert.deepEqual([cancelled.status, cancelled.taskRevision], ['cancelled', 2])
    assert.equal((await remove('officer', doomed, 2)).data.code, 'assignment_changed')
    assert.deepEqual(await caseRow(leak.id), before)
    const { rows: history } = await pool.query('SELECT action, actor_id FROM duty_assignment_history WHERE assignment_id = $1 ORDER BY id', [doomed])
    assert.deepEqual(history, [{ action: 'created', actor_id: ids.officer }, { action: 'cancelled', actor_id: ids.officer }])
    // A manager can still cancel an officer's task through the existing route.
    assert.equal((await request('manager', 'assignments/' + linked, 'PATCH', { revision: 1, cancel: true })).status, 200)

    // An officer who moves to another team keeps no rights over a task left on the old team's plan.
    await officer('mover')
    const [left] = await add('mover', [{ ...task, title: 'Left on team One' }])
    assert.equal((await dutyOf('mover', left)).ownTask, 'own')
    await pool.query('UPDATE team_memberships SET team_id = $2 WHERE user_id = $1', [ids.mover, two.id])
    assert.deepEqual([(await dutyOf('mover', left)).ownTask, (await dutyOf('mover', left)).taskRevision], ['other_team', null])
    for (const work of [() => edit('mover', left, 1, { title: 'Changed after the move' }), () => remove('mover', left, 1)]) {
      const response = await work()
      assert.deepEqual([response.status, response.data.code], [403, 'task_not_own'])
    }
    const { rows: [kept] } = await pool.query(`
      SELECT d.title, a.team_id, a.revision, a.cancelled_at FROM duty_assignments a JOIN duties d ON d.id = a.duty_id WHERE a.id = $1
    `, [left])
    assert.deepEqual(kept, { title: 'Left on team One', team_id: one.id, revision: 1, cancelled_at: null })
    // The officer route stays closed to managers on an officer's task.
    assert.equal((await remove('manager', own, released.taskRevision + 1)).data.message, 'You do not have access to this.')
  })

  await t.test('A001: linked tasks keep their own progress; completing them or deleting the case never changes the other', async () => {
    outlook = true
    await officer('caseWorker')
    await pool.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [ownSecond.id, ids.caseWorker])
    const day = '2100-05-04'
    const [done, open] = await add('caseWorker', [{ ...task, title: 'Replace lighting', durationMinutes: 30 }, { ...task, title: 'Confirm repair', durationMinutes: 30 }], ownSecond.id)
    const before = await caseRow(ownSecond.id)
    const draft = await plan('caseWorker', day)
    assert.equal((await accept('caseWorker', draft)).status, 200)
    const [block] = await acceptedOf('caseWorker', day, done)
    assert.equal((await request('caseWorker', 'assignments/' + done + '/progress', 'PUT', { entryId: block.id, completedMinutes: 30 })).status, 200)
    assert.equal((await dutyOf('caseWorker', done)).status, 'completed')
    assert.equal((await dutyOf('caseWorker', open)).status, 'scheduled')
    assert.equal((await dutyOf('caseWorker', open)).progress.completedMinutes, 0)
    // Completing a linked task neither closes nor otherwise changes the parent case.
    assert.deepEqual(await caseRow(ownSecond.id), before)
    // Deleting the case (its existing ON DELETE SET NULL) unlinks the tasks and keeps them, their plan and their progress.
    await pool.query('DELETE FROM cases WHERE id = $1', [ownSecond.id])
    const [after, kept] = [await dutyOf('caseWorker', done), await dutyOf('caseWorker', open)]
    assert.deepEqual([after.linkedCase, after.status, after.progress.completedMinutes, kept.linkedCase, kept.status], [null, 'completed', 30, null, 'scheduled'])
  })

  await t.test('A001: concurrent officer and manager changes leave one consistent result', async () => {
    outlook = true
    await officer('racer')
    const day = '2100-05-05'
    // An officer's edit and a manager's edit of the same revision: exactly one wins.
    const [contested] = await add('racer', [{ ...task, title: 'Contested task' }])
    const results = await Promise.all([
      edit('racer', contested, 1, { title: 'Officer version' }),
      request('manager', 'assignments/' + contested, 'PATCH', { ...task, title: 'Manager version', officerId: ids.racer, type: 'flexible', revision: 1 }),
    ])
    assert.deepEqual(results.map(({ status }) => status === 200).filter(Boolean).length, 1, JSON.stringify(results))
    const winner = results[0].status === 200 ? 'Officer version' : 'Manager version'
    assert.equal((await dutyOf('racer', contested)).title, winner)
    // Two edits from the officer at once: one applies, the other is told the task changed.
    const [twice] = await add('racer', [{ ...task, title: 'Edited twice' }])
    const both = await Promise.all([edit('racer', twice, 1, { title: 'First' }), edit('racer', twice, 1, { title: 'Second' })])
    assert.deepEqual(both.map(({ status }) => status).sort(), [200, 409])
    // Deletion and acceptance of a draft holding the task, queued in both orders on the officer's planning lock: the
    // first one applies and the second is refused, so a deleted task is never accepted and an accepted one never deleted.
    const [deleteFirst] = await add('racer', [{ ...task, title: 'Delete before accept', durationMinutes: 30 }])
    let draft = await plan('racer', day)
    const [removed, late] = await race('racer', () => remove('racer', deleteFirst, 1), () => accept('racer', draft))
    assert.deepEqual([removed.status, late.status, late.data.code], [200, 409, 'stale_schedule'])
    const [acceptFirst] = await add('racer', [{ ...task, title: 'Accept before delete', durationMinutes: 30 }])
    draft = await plan('racer', day, { previous: draft })
    const [taken, refusedDelete] = await race('racer', () => accept('racer', draft), () => remove('racer', acceptFirst, 1))
    assert.deepEqual([taken.status, refusedDelete.status, refusedDelete.data.code], [200, 409, 'task_scheduled'])
    assert.deepEqual([(await dutyOf('racer', deleteFirst)).status, (await dutyOf('racer', acceptFirst)).status], ['cancelled', 'scheduled'])
    // A manager's reassignment queued behind the officer's edit: the edit applies first, and the reassignment, made on the
    // revision it read, is told the assignment changed.
    const [queued] = await add('racer', [{ ...task, title: 'Edit before reassignment' }])
    const [officerEdit, reassignment] = await race('racer', () => edit('racer', queued, 1, { title: 'Officer edit' }),
      () => request('manager', 'assignments/' + queued, 'PATCH', { ...task, officerId: ids.colleague, type: 'flexible', revision: 1 }))
    assert.deepEqual([officerEdit.status, reassignment.status, reassignment.data.code], [200, 409, 'assignment_changed'])
    assert.equal((await dutyOf('racer', queued)).officerId, ids.racer)
  })

  // F-57 (30 Dec 2026): a manager's change of a task's case link goes through the duty history like any other manager
  // change, and a manager's save that changes nothing is not a change.
  const manage = (person, id, revision, body = {}, as = 'manager') =>
    request(as, 'assignments/' + id, 'PATCH', { ...task, officerId: ids[person], type: 'flexible', revision, ...body })
  const historyOf = async (id) => (await pool.query(
    'SELECT action, actor_id AS actor, revision, details FROM duty_assignment_history WHERE assignment_id = $1 ORDER BY id', [id])).rows
  const steps = async (id) => (await historyOf(id)).map(({ action, actor, revision }) => [action, actor, revision])
  const stored = async (id) => (await pool.query(`
    SELECT a.revision, a.assigned_by AS "addedBy", a.cancelled_at AS "cancelledAt", d.case_id AS "caseId"
    FROM duty_assignments a JOIN duties d ON d.id = a.duty_id WHERE a.id = $1
  `, [id])).rows[0]
  const rights = async (person, id) => {
    const duty = await dutyOf(person, id)
    return [duty.addedByOfficer, duty.ownTask, duty.taskRevision]
  }
  const caseLinked = (before, after) => ({ source: 'case_link', caseLink: { before, after } })

  await t.test('F-57: a manager’s change of a task’s case link is recorded and ends the officer’s rights; the creator stays', async () => {
    await officer('linker')
    const [first, second, spare] = [await addCase('TEST-F1', one.id, 'linker', 'Drain blockage'),
      await addCase('TEST-F2', one.id, 'linker', 'Lift fault'), await addCase('TEST-F3', one.id, 'linker', 'Spare case')]
    const parents = () => Promise.all([first, second, colleagueCase].map(({ id }) => caseRow(id)))
    const parentsBefore = await parents()
    const [standalone] = await add('linker', [{ ...task, title: 'Standalone task' }])
    const [replaced, unlinked] = await add('linker', [{ ...task, title: 'Replace its case' }, { ...task, title: 'Remove its case' }], first.id)

    // Linking a standalone task, replacing a link (with a colleague's case, which the officer cannot see) and removing one:
    // each is a new revision with one history row by the manager, showing the case before and after.
    for (const [id, title, body, before, after] of [
      [standalone, 'Standalone task', { caseId: first.id, previousCaseId: null }, null, first.id],
      [replaced, 'Replace its case', { caseId: colleagueCase.id, previousCaseId: first.id }, first.id, colleagueCase.id],
      [unlinked, 'Remove its case', { caseId: null, previousCaseId: first.id }, first.id, null],
    ]) {
      const response = await manage('linker', id, 1, { title, ...body })
      assert.deepEqual([response.status, response.data.revision], [200, 2], title + ': ' + JSON.stringify(response.data))
      assert.deepEqual(await steps(id), [['created', ids.linker, 1], ['updated', ids.manager, 2]], title)
      assert.deepEqual((await historyOf(id))[1].details, caseLinked(before, after), title)
      // The officer still sees it as a task they added, without Edit or Delete, and cannot override the manager's link.
      assert.deepEqual(await rights('linker', id), [true, 'changed', null], title)
      for (const response of [await edit('linker', id, 2, { title, caseId: second.id }), await edit('linker', id, 2, { title, caseId: null }),
        await edit('linker', id, 2, { title: 'Officer rename' }), await remove('linker', id, 2)]) {
        assert.deepEqual([response.status, response.data.code], [403, 'task_not_own'], title)
      }
      assert.equal((await edit('linker', id, 1, { title })).data.code, 'task_not_own', 'an out-of-date form too: ' + title)
      assert.deepEqual(await stored(id), { revision: 2, addedBy: ids.linker, cancelledAt: null, caseId: after }, title)
    }

    // Changing the case with other fields is the existing full edit; its history row now shows the case too.
    const [alongside] = await add('linker', [{ ...task, title: 'Change with other fields' }])
    const renamed = await manage('linker', alongside, 1, { title: 'Renamed by manager', durationMinutes: 50, caseId: second.id, previousCaseId: null })
    assert.deepEqual([renamed.status, renamed.data.revision], [200, 2])
    assert.deepEqual(await steps(alongside), [['created', ids.linker, 1], ['updated', ids.manager, 2]])
    assert.deepEqual((await historyOf(alongside))[1].details, { caseLink: { before: null, after: second.id } })
    assert.deepEqual(await rights('linker', alongside), [true, 'changed', null])
    assert.equal((await edit('linker', alongside, 2, { title: 'Officer rename' })).data.code, 'task_not_own')

    // Cases the manager may not link, a stale previous case or revision, and another team's manager are refused and
    // change nothing: the task is still the officer's own.
    const [untouched] = await add('linker', [{ ...task, title: 'Untouched task' }])
    for (const [revision, body, as, status, code] of [
      [1, { caseId: otherTeamCase.id }, 'manager', 404, 'duty_case_unavailable'],
      [1, { caseId: randomUUID() }, 'manager', 404, 'duty_case_unavailable'],
      [1, { caseId: closedCase.id }, 'manager', 409, 'duty_case_closed'],
      [1, { caseId: first.id, previousCaseId: second.id }, 'manager', 409, 'duty_case_changed'],
      [2, { caseId: first.id }, 'manager', 409, 'assignment_changed'],
      [1, { caseId: first.id }, 'otherManager', 404, 'assignment_not_found'],
    ]) {
      const response = await manage('linker', untouched, revision, { title: 'Untouched task', ...body }, as)
      assert.deepEqual([response.status, response.data.code], [status, code], JSON.stringify(body))
      assert.deepEqual(await stored(untouched), { revision: 1, addedBy: ids.linker, cancelledAt: null, caseId: null })
      assert.deepEqual(await steps(untouched), [['created', ids.linker, 1]])
      assert.deepEqual(await rights('linker', untouched), [true, 'own', 1])
    }
    // The parent cases are never changed.
    assert.deepEqual(await parents(), parentsBefore)

    // Deleting a case the manager linked still unlinks the task (ON DELETE SET NULL) and changes nothing else.
    assert.equal((await manage('linker', untouched, 1, { title: 'Untouched task', caseId: spare.id })).status, 200)
    await pool.query('DELETE FROM cases WHERE id = $1', [spare.id])
    assert.deepEqual(await stored(untouched), { revision: 2, addedBy: ids.linker, cancelledAt: null, caseId: null })
    assert.deepEqual(await steps(untouched), [['created', ids.linker, 1], ['updated', ids.manager, 2]])
    assert.deepEqual(await rights('linker', untouched), [true, 'changed', null])

    // A manager's own duty is recorded the same way, and stays out of the officer's reach.
    const assigned = (await request('manager', 'assignments', 'POST', { ...task, title: 'Assigned by manager', officerId: ids.linker, type: 'flexible' })).data
    const linked = await manage('linker', assigned.id, assigned.revision, { title: 'Assigned by manager', caseId: first.id })
    assert.deepEqual([linked.status, linked.data.revision], [200, 2])
    assert.deepEqual(await steps(assigned.id), [['created', ids.manager, 1], ['updated', ids.manager, 2]])
    assert.deepEqual(await rights('linker', assigned.id), [false, null, null])
    assert.equal((await edit('linker', assigned.id, 2, { title: 'Assigned by manager' })).data.code, 'task_not_own')

    // An officer's edit and a manager's case link of the same revision, queued in both orders on the officer's planning
    // lock: the first applies, and the second, made on the revision it read, is told the task changed.
    const [officerFirst, managerFirst] = await add('linker', [{ ...task, title: 'Officer edits first' }, { ...task, title: 'Manager links first' }])
    const [ownEdit, lateLink] = await race('linker', () => edit('linker', officerFirst, 1, { title: 'Edited by the officer' }),
      () => manage('linker', officerFirst, 1, { title: 'Officer edits first', caseId: first.id }))
    assert.deepEqual([ownEdit.status, lateLink.status, lateLink.data.code], [200, 409, 'assignment_changed'])
    assert.deepEqual([(await stored(officerFirst)).caseId, ...await rights('linker', officerFirst)], [null, true, 'own', 2])
    const [earlyLink, lateEdit] = await race('linker', () => manage('linker', managerFirst, 1, { title: 'Manager links first', caseId: first.id }),
      () => edit('linker', managerFirst, 1, { title: 'Manager links first', caseId: null }))
    assert.deepEqual([earlyLink.status, lateEdit.status, lateEdit.data.code], [200, 403, 'task_not_own'])
    assert.deepEqual([(await stored(managerFirst)).caseId, ...await rights('linker', managerFirst)], [first.id, true, 'changed', null])
  })

  await t.test('F-57: a case-only change keeps the plan, travel, workload and progress as they were, and is all or nothing', async () => {
    outlook = true
    await officer('visitor')
    const day = '2100-06-08'
    const visitCase = await addCase('TEST-F4', one.id, 'visitor', 'Pipe burst at Block 120')
    const first = { ...task, title: 'Inspect pipe', durationMinutes: 60, fieldVisit: true, travelMinutes: 30, location: 'Block 118',
      windowStart: utcAt(day, '02:00'), windowEnd: utcAt(day, '03:30'), deadline: utcAt(day, '04:00') }
    const second = { ...task, title: 'Inspect riser', durationMinutes: 60, fieldVisit: true, travelMinutes: 20, location: 'Block 120',
      windowStart: utcAt(day, '05:00'), windowEnd: utcAt(day, '07:00'), deadline: utcAt(day, '09:00') }
    // The deadlines fix the order the planner places them in (it falls back to their ids), so the plan is always the same.
    const [origin, destination] = await add('visitor', [first, second])
    assert.equal((await accept('visitor', await plan('visitor', day))).status, 200)
    const withoutRevisions = (value) => JSON.parse(JSON.stringify(value, (key, item) => /revision/i.test(key) ? undefined : item))
    const planOf = async () => {
      const { data: calendar } = await listing('visitor', day)
      const { data: availability } = await request('visitor', 'availability' + sgDay(day))
      return withoutRevisions({ accepted: calendar.accepted, conflicts: calendar.conflicts, commitments: availability.commitments, workload: availability.workload })
    }
    const storedTravel = async () => (await pool.query(`
      SELECT e.id, e.details->'travel' AS travel FROM schedule_entries e JOIN duty_assignments a ON a.id = e.assignment_id
      WHERE a.officer_id = $1 AND e.active ORDER BY e.id
    `, [ids.visitor])).rows
    const before = await planOf()
    const travelBefore = await storedTravel()
    // The plan holds travel into the first visit and from it to the second, so legs name the first visit both ways.
    const legs = travelBefore.flatMap(({ travel }) => travel ?? [])
    assert.ok(legs.some((leg) => leg.destinationId === origin && leg.destinationRevision === 1), JSON.stringify(legs))
    assert.ok(legs.some((leg) => leg.originId === origin && leg.originRevision === 1 && leg.destinationId === destination), JSON.stringify(legs))
    assert.ok(before.commitments.filter(({ kind }) => kind === 'travel').length >= 2)

    // If the history row cannot be written, nothing is saved: the case, the revision and the stored travel stay as they were.
    await pool.query(`CREATE FUNCTION refuse_history_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'probe'; END $$`)
    await pool.query(`CREATE TRIGGER refuse_history_probe BEFORE INSERT ON duty_assignment_history FOR EACH ROW
      WHEN (NEW.details->>'source' = 'case_link') EXECUTE FUNCTION refuse_history_probe()`)
    try {
      assert.equal((await manage('visitor', origin, 1, { ...first, caseId: visitCase.id })).status, 500)
    } finally {
      await pool.query('DROP TRIGGER refuse_history_probe ON duty_assignment_history')
      await pool.query('DROP FUNCTION refuse_history_probe()')
    }
    assert.deepEqual(await stored(origin), { revision: 1, addedBy: ids.visitor, cancelledAt: null, caseId: null })
    assert.deepEqual(await steps(origin), [['created', ids.visitor, 1]])
    assert.deepEqual(await storedTravel(), travelBefore)
    assert.deepEqual(await rights('visitor', origin), [true, 'own', 1])

    // Linking the scheduled visit to a case keeps its block, the travel either side of it, the conflicts and the workload.
    const linked = await manage('visitor', origin, 1, { ...first, caseId: visitCase.id, previousCaseId: null })
    assert.deepEqual([linked.status, linked.data.revision], [200, 2], JSON.stringify(linked.data))
    assert.deepEqual(await planOf(), before)
    const travelAfter = await storedTravel()
    assert.deepEqual(withoutRevisions(travelAfter), withoutRevisions(travelBefore))
    for (const leg of travelAfter.flatMap(({ travel }) => travel ?? [])) {
      if (leg.destinationId === origin) assert.equal(leg.destinationRevision, 2)
      if (leg.originId === origin) assert.equal(leg.originRevision, 2)
      if (leg.destinationId === destination) assert.equal(leg.destinationRevision, 1)
    }
    assert.deepEqual(await steps(origin), [['created', ids.visitor, 1], ['updated', ids.manager, 2]])
    assert.deepEqual(await rights('visitor', origin), [true, 'changed', null])
    assert.equal((await dutyOf('visitor', origin)).status, 'scheduled')

    // Progress is recorded at the linked visit as before.
    const [block] = await acceptedOf('visitor', day, origin)
    assert.equal((await request('visitor', 'assignments/' + origin + '/progress', 'PUT', { entryId: block.id, completedMinutes: 60 })).status, 200)
    assert.equal((await dutyOf('visitor', origin)).progress.completedMinutes, 60)

    // A scheduled task the manager relinked stays the manager's after the officer returns it to Unscheduled Tasks.
    assert.equal((await manage('visitor', destination, 1, { ...second, caseId: visitCase.id })).status, 200)
    const [later] = await acceptedOf('visitor', day, destination)
    assert.equal((await request('visitor', 'assignments/' + destination + '/release', 'POST', { entryId: later.id })).status, 200)
    const released = await dutyOf('visitor', destination)
    assert.deepEqual([released.status, released.ownTask, released.taskRevision], ['unscheduled', 'changed', null])
    for (const response of [await edit('visitor', destination, 3, { ...second, caseId: null }), await remove('visitor', destination, 3)]) {
      assert.deepEqual([response.status, response.data.code], [403, 'task_not_own'])
    }
    assert.equal((await stored(destination)).caseId, visitCase.id)

    // Once work is recorded, a case-only change is saved as before, without a new revision or history row: recorded work is
    // tied to the revision it was recorded at. The officer cannot change such a task anyway.
    const [worked] = await add('visitor', [{ ...task, title: 'Write visit report', durationMinutes: 30 }])
    const reportDay = '2100-06-09'
    assert.equal((await accept('visitor', await plan('visitor', reportDay))).status, 200)
    const [report] = await acceptedOf('visitor', reportDay, worked)
    assert.equal((await request('visitor', 'assignments/' + worked + '/progress', 'PUT', { entryId: report.id, completedMinutes: 10 })).status, 200)
    const relinked = await manage('visitor', worked, 1, { title: 'Write visit report', durationMinutes: 30, caseId: visitCase.id })
    assert.deepEqual([relinked.status, relinked.data.revision], [200, 1])
    assert.deepEqual([(await stored(worked)).caseId, await steps(worked)], [visitCase.id, [['created', ids.visitor, 1]]])
    for (const response of [await edit('visitor', worked, 1, { title: 'Write visit report', caseId: null }), await remove('visitor', worked, 1)]) {
      assert.equal(response.data.code, 'task_progress_locked')
    }
    assert.equal((await dutyOf('visitor', worked)).progress.completedMinutes, 10)

    // A manager's fixed booking with no recorded work is recorded under a new revision at the same time, and the officer
    // records progress at it as after any change of the appointment, from the new revision.
    await officer('booked')
    const wed = '2100-06-09'
    const fixed = (title, start, end) => ({ title, type: 'fixed', startAt: utcAt(wed, start), endAt: utcAt(wed, end) })
    const book = async (body) => (await request('manager', 'assignments', 'POST', { ...task, ...body, officerId: ids.booked })).data
    const bookingOf = async (id) => (await listing('booked', wed)).data.assignments.find((duty) => duty.id === id)
    const plain = await book(fixed('Booked inspection', '01:00', '02:00'))
    const reviewed = await book(fixed('Booked follow-up', '03:00', '04:00'))
    const plainBefore = await bookingOf(plain.id)
    assert.equal((await manage('booked', plain.id, 1, { ...fixed('Booked inspection', '01:00', '02:00'), caseId: colleagueCase.id })).data.revision, 2)
    const plainAfter = await bookingOf(plain.id)
    assert.deepEqual([plainAfter.startAt, plainAfter.endAt, plainAfter.status, plainAfter.progressRevision], [plainBefore.startAt, plainBefore.endAt, plainBefore.status, 2])
    assert.deepEqual(await steps(plain.id), [['created', ids.manager, 1], ['updated', ids.manager, 2]])
    assert.equal((await request('booked', 'assignments/' + plain.id + '/progress', 'PUT', { completedMinutes: 45, assignmentRevision: 2 })).status, 200)

    // A booking whose unfinished recorded work awaits rebooking review keeps its revision, so its progress and the review
    // stay as they are; the case link is saved as before, without a history row.
    assert.equal((await request('booked', 'assignments/' + reviewed.id + '/progress', 'PUT', { completedMinutes: 15, assignmentRevision: 1 })).status, 200)
    assert.equal((await bookingOf(reviewed.id)).progress.reviewRequired, true)
    const relinkedBooking = await manage('booked', reviewed.id, 1, { ...fixed('Booked follow-up', '03:00', '04:00'), caseId: colleagueCase.id })
    assert.deepEqual([relinkedBooking.status, relinkedBooking.data.revision], [200, 1])
    const review = await bookingOf(reviewed.id)
    assert.deepEqual([review.progress.reviewRequired, review.progress.completedMinutes, review.progressRevision], [true, 15, 1])
    assert.deepEqual(await steps(reviewed.id), [['created', ids.manager, 1]])
    assert.equal((await request('booked', 'assignments/' + reviewed.id + '/progress', 'PUT', { completedMinutes: 20, assignmentRevision: 1 })).data.code, 'progress_already_recorded')
    // A save that changes nothing is refused there, as any edit that keeps the time is: the manager must rebook.
    assert.equal((await manage('booked', reviewed.id, 1, fixed('Booked follow-up', '03:00', '04:00'))).data.code, 'rebooking_required')
  })

  await t.test('F-57: a manager’s save that changes nothing is not recorded and leaves the officer’s rights and plan as they are', async () => {
    outlook = true
    await officer('saver')
    const day = '2100-06-10'
    const saverCase = await addCase('TEST-F6', one.id, 'saver', 'Unchanged case')
    const [planned] = await add('saver', [{ ...task, title: 'Scheduled task', durationMinutes: 30 }])
    assert.equal((await accept('saver', await plan('saver', day))).status, 200)
    const [block] = await acceptedOf('saver', day, planned)
    const [unscheduled] = await add('saver', [{ ...task, title: 'Not yet scheduled' }])
    const [linked] = await add('saver', [{ ...task, title: 'Already linked' }], saverCase.id)
    const assigned = (await request('manager', 'assignments', 'POST', { ...task, title: 'Assigned to saver', officerId: ids.saver, type: 'flexible' })).data
    for (const [id, body] of [
      [unscheduled, { title: 'Not yet scheduled' }],
      [linked, { title: 'Already linked', caseId: saverCase.id, previousCaseId: saverCase.id }],
      [planned, { title: 'Scheduled task', durationMinutes: 30 }],
      [assigned.id, { title: 'Assigned to saver' }],
    ]) {
      const history = await historyOf(id)
      const response = await manage('saver', id, 1, body)
      assert.deepEqual([response.status, response.data.revision], [200, 1], body.title + ': ' + JSON.stringify(response.data))
      assert.deepEqual([(await stored(id)).revision, await historyOf(id)], [1, history], body.title)
    }
    // The officer's own tasks are still theirs to edit, and the accepted block stays in the plan.
    assert.deepEqual(await rights('saver', unscheduled), [true, 'own', 1])
    assert.deepEqual(await rights('saver', linked), [true, 'own', 1])
    assert.deepEqual((await acceptedOf('saver', day, planned)).map(({ id }) => id), [block.id])
    assert.equal((await dutyOf('saver', planned)).status, 'scheduled')
    assert.equal((await edit('saver', unscheduled, 1, { title: 'Officer still edits' })).status, 200)
    // A stale revision is still refused, and a real change is still recorded and returns the block to the backlog.
    assert.equal((await manage('saver', linked, 2, { title: 'Already linked' })).data.code, 'assignment_changed')
    const renamed = await manage('saver', planned, 1, { title: 'Renamed by manager', durationMinutes: 30 })
    assert.deepEqual([renamed.status, renamed.data.revision], [200, 2])
    assert.deepEqual(await rights('saver', planned), [true, 'changed', null])
    assert.deepEqual([(await dutyOf('saver', planned)).status, (await acceptedOf('saver', day, planned)).length], ['unscheduled', 0])
  })

  await t.test('A001: AI review stays restricted to approved examples, and email imports still need a manager', async () => {
    const [id] = await add('officer', [{ ...task, title: 'Synthetic AI check' }])
    const before = advisorCalls
    const review = await request('officer', 'assignments/' + id + '/ai-review', 'POST', {})
    assert.deepEqual([review.status, review.data.status, advisorCalls], [200, 'restricted', before])
    assert.equal((await request('officer', 'email-imports')).status, 403)
    assert.equal((await request('officer', 'email-imports/' + randomUUID() + '/approve', 'POST', {})).status, 403)
  })
})
