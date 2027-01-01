import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import pg from 'pg'
import { createApp } from '../src/app.js'
import { createUserStore, migrate } from '../src/db.js'
import { createDutyStore } from '../src/dutyStore.js'
import {
  ACTIVE_TASK_CAP, HISTORY_PAGE_MAX, decodeTaskCursor, effectiveDeadline, encodeTaskCursor, selectTasks, taskListQuery, taskSource, taskState,
} from '../src/myTasks.js'
import { openGuardedPool, testDatabaseTarget } from '../test-support/databaseGuard.js'

// Phase 5B (My Tasks, approved 31 Dec 2026, D1–D14): the officer's own task list, read from the same duty records as My
// Plan. Synthetic data only.
const refusedQuery = (message) => (error) => error.status === 400 && error.code === 'invalid_task_query' && (!message || message.test(error.message))
const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

test('My Tasks: the list request is checked strictly, and anything unknown is refused by name rather than ignored', () => {
  assert.deepEqual(taskListQuery({}), { view: 'active' })
  assert.deepEqual(taskListQuery({ view: 'active' }), { view: 'active' })
  assert.deepEqual(taskListQuery({ view: 'completed' }),
    { view: 'completed', limit: 25, q: '', source: null, priority: null, caseId: null, cursor: null })
  const caseId = randomUUID()
  assert.deepEqual(taskListQuery({ view: 'cancelled', limit: String(HISTORY_PAGE_MAX), q: '  Leak ', source: 'email', priority: 'none', caseId: caseId.toUpperCase() }),
    { view: 'cancelled', limit: HISTORY_PAGE_MAX, q: 'Leak', source: 'email', priority: 'none', caseId, cursor: null })
  for (const [query, message] of [
    [{ officerId: randomUUID() }, /Unknown task list parameter: officerId\./],
    [{ view: 'completed', sort: 'title' }, /Unknown task list parameter: sort\./],
    [{ view: 'all' }, /active, completed or cancelled/],
    [{ view: ['active', 'completed'] }, /once, as text/],
    [{ view: 'completed', q: ['a', 'b'] }, /once, as text/],
    [{ view: 'active', q: 'leak' }, /returned in full/], [{ q: 'leak' }, /returned in full/], [{ limit: '10' }, /returned in full/],
    ...['0', '101', '1.5', '01', 'abc', '', '-1', '1e2'].map((limit) => [{ view: 'completed', limit }, /page size/]),
    [{ view: 'completed', q: 'x'.repeat(101) }, /at most 100/], [{ view: 'completed', q: 'a\0b' }, /at most 100/],
    [{ view: 'completed', source: 'manual' }, /task source/], [{ view: 'completed', priority: 'Urgent' }, /priority/],
    [{ view: 'completed', priority: 'high' }, /priority/], [{ view: 'completed', caseId: 'TEST-W1' }, /valid case/],
  ]) assert.throws(() => taskListQuery(query), refusedQuery(message), JSON.stringify(query))
  // Search text keeps its inner spacing and is capped after trimming.
  assert.equal(taskListQuery({ view: 'completed', q: ' '.repeat(50) + 'x'.repeat(100) + ' ' }).q, 'x'.repeat(100))
})

test('My Tasks: the page reference round-trips, and a changed or invented one is refused', () => {
  const at = '2100-04-05T01:02:03.456Z'
  const cursor = encodeTaskCursor(at, id(7))
  assert.deepEqual(decodeTaskCursor(cursor), { at: Date.parse(at), id: id(7) })
  assert.deepEqual(taskListQuery({ view: 'completed', cursor }).cursor, { at: Date.parse(at), id: id(7) })
  assert.equal(decodeTaskCursor(encodeTaskCursor(at, id(7).toUpperCase())).id, id(7))
  const raw = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value), 'utf8').toString('base64url')
  for (const value of [
    '', 'not a cursor', cursor + '=', cursor.slice(0, -1), cursor.slice(1), cursor.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
    raw('[1,2]'), raw([at]), raw([at, id(7), 'extra']), raw({ at, id: id(7) }), raw([at, 'case-1']), raw(['2100-04-05T01:02:03Z', id(7)]),
    raw(['2100-02-30T00:00:00.000Z', id(7)]), raw(['2100-13-01T00:00:00.000Z', id(7)]), raw(['2100-04-05T24:00:00.000Z', id(7)]),
    raw(['2100-04-05 01:02:03.456Z', id(7)]), raw('[ "' + at + '", "' + id(7) + '" ]'),
    raw('not json'), 'A'.repeat(201),
  ]) assert.throws(() => decodeTaskCursor(value), refusedQuery(/page reference/), value)
  assert.throws(() => decodeTaskCursor(undefined), refusedQuery(/page reference/))
})

test('My Tasks: source, state, deadline, sorting, history paging and filters follow one rule each', () => {
  assert.deepEqual([taskSource({ fromEmailImport: true, addedByOfficer: true }), taskSource({ addedByOfficer: true }), taskSource({})],
    ['email', 'added', 'assigned'])
  assert.equal(effectiveDeadline({ deadline: '2100-04-09T09:00:00.000Z', slaDue: '2100-04-08T09:00:00.000Z' }), Date.parse('2100-04-08T09:00:00.000Z'))
  assert.equal(effectiveDeadline({ deadline: '2100-04-09T09:00:00.000Z', slaDue: null }), Date.parse('2100-04-09T09:00:00.000Z'))
  assert.equal(effectiveDeadline({ deadline: null, slaDue: null }), null)
  const done = { status: 'completed' }
  const open = { status: 'outstanding' }
  assert.deepEqual([taskState({ progress: done }), taskState({ progress: open }), taskState({ cancelledAt: '2100-01-01', progress: done }), taskState({})],
    ['completed', 'active', 'cancelled', 'active'])

  const caseA = { id: id(900), number: 'TEST-W1' }
  const make = (n, extra) => ({ id: id(n), title: 'Task ' + n, deadline: null, slaDue: null, priority: null, linkedCase: null, progress: open, ...extra })
  const active = [
    make(1, { title: 'No deadline' }), make(2, { title: 'Later', deadline: '2100-04-09T09:00:00.000Z' }),
    make(3, { title: 'SLA first', deadline: '2100-04-10T09:00:00.000Z', slaDue: '2100-04-08T09:00:00.000Z' }),
    make(4, { title: 'B same', deadline: '2100-04-09T09:00:00.000Z' }), make(5, { title: 'B same', deadline: '2100-04-09T09:00:00.000Z' }),
  ]
  const completedAt = (minute) => '2100-04-05T01:' + String(minute).padStart(2, '0') + ':00.000Z'
  const completed = [
    make(10, { title: 'Leak report', completedAt: completedAt(5), progress: done, addedByOfficer: true, priority: 'High', linkedCase: caseA }),
    make(11, { title: 'Pump check', completedAt: completedAt(9), progress: done }),
    make(12, { title: 'Email follow-up', completedAt: completedAt(9), progress: done, fromEmailImport: true }),
    make(13, { title: 'Resident call', completedAt: completedAt(1), progress: done, linkedCase: caseA }),
    make(14, { title: 'Notice', completedAt: completedAt(7), progress: done, addedByOfficer: true }),
  ]
  const cancelled = [make(20, { cancelledAt: completedAt(3), progress: done }), make(21, { cancelledAt: completedAt(4) })]
  const all = [...completed, ...cancelled, ...active]

  // Active: by effective deadline, then title, then id; tasks without a deadline last. Counts are all-time.
  const activeView = selectTasks([...all], { view: 'active' })
  assert.deepEqual(activeView.tasks.map(({ title, id: taskId }) => title + ' ' + taskId.slice(-2)),
    ['SLA first 03', 'B same 04', 'B same 05', 'Later 02', 'No deadline 01'])
  assert.deepEqual([activeView.truncated, activeView.completedCount, activeView.cancelledCount], [false, 5, 2])

  // History: newest first, ties by id descending, paged by (time, id) with no task repeated or skipped.
  const history = (query) => selectTasks([...all], taskListQuery({ view: 'completed', ...query }))
  const expected = [id(12), id(11), id(14), id(10), id(13)]
  assert.deepEqual(history({}).tasks.map((task) => task.id), expected)
  for (const limit of [1, 2, 3, 4, 5, 6]) {
    const seen = []
    let cursor
    for (let page = 0; page < 10; page++) {
      const result = history({ limit: String(limit), ...(cursor && { cursor }) })
      seen.push(...result.tasks.map((task) => task.id))
      assert.ok(result.tasks.length <= limit)
      assert.deepEqual([result.completedCount, result.cancelledCount], [5, 2])
      cursor = result.nextCursor
      if (!cursor) break
    }
    assert.deepEqual(seen, expected, 'limit ' + limit)
  }
  assert.equal(history({ limit: '5' }).nextCursor, null)
  // A cancelled task stays cancelled even when its effort was complete.
  assert.deepEqual(selectTasks([...all], taskListQuery({ view: 'cancelled' })).tasks.map((task) => task.id), [id(21), id(20)])

  // Filters: search in the title or the case number (any case), source, priority (or none) and case.
  const ids = (query) => history(query).tasks.map((task) => task.id.slice(-2))
  assert.deepEqual(ids({ q: 'PUMP' }), ['11'])
  assert.deepEqual(ids({ q: 'test-w1' }), ['10', '13'])
  assert.deepEqual(ids({ source: 'email' }), ['12'])
  assert.deepEqual(ids({ source: 'added' }), ['14', '10'])
  assert.deepEqual(ids({ source: 'assigned' }), ['11', '13'])
  assert.deepEqual(ids({ priority: 'High' }), ['10'])
  assert.deepEqual(ids({ priority: 'none' }), ['12', '11', '14', '13'])
  assert.deepEqual(ids({ caseId: caseA.id }), ['10', '13'])
  assert.deepEqual(ids({ q: 'report', caseId: caseA.id, source: 'added', priority: 'High' }), ['10'])
  assert.deepEqual(ids({ q: 'nothing like this' }), [])
  // A filtered page continues within the same filter.
  const first = history({ limit: '1', caseId: caseA.id })
  assert.deepEqual(history({ limit: '1', caseId: caseA.id, cursor: first.nextCursor }).tasks.map((task) => task.id), [id(13)])

  // An unexpected volume of active tasks is capped, and the response says so.
  const many = Array.from({ length: ACTIVE_TASK_CAP + 1 }, (_, n) => make(1000 + n))
  const capped = selectTasks(many, { view: 'active' })
  assert.deepEqual([capped.tasks.length, capped.truncated], [ACTIVE_TASK_CAP, true])
  assert.equal(selectTasks(many.slice(1), { view: 'active' }).truncated, false)
})

// Fails (never skips) on an unsafe target; see test-support/databaseGuard.js.
const database = testDatabaseTarget()
test('PostgreSQL: My Tasks lists only the officer’s own tasks, exactly as My Plan reads them', { skip: database.skip }, async (t) => {
  const admin = await openGuardedPool(database)
  const schema = 'my_tasks_test_' + randomUUID().replaceAll('-', '')
  await admin.query('CREATE SCHEMA ' + schema)
  const url = new URL(database.url)
  url.searchParams.set('options', '-c search_path=' + schema)
  const pool = new pg.Pool({ connectionString: url.href })
  let server
  let advisorCalls = 0
  let outlookReads = 0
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
  await addPerson('pending', 'member', 'pending', one.id)
  await addPerson('disabled', 'member', 'disabled', one.id)
  await addPerson('admin', 'admin')
  const addCase = async (number, team, owner, title) => (await pool.query(`
    INSERT INTO cases (number, team_id, owner_id, title, urgency, deadline) VALUES ($1, $2, $3, $4, 'high', NULL) RETURNING id
  `, [number, team, ids[owner], title])).rows[0]
  const leak = await addCase('TEST-W1', one.id, 'officer', 'Water leakage at Block 118')

  server = createApp({
    verifyToken: async (token) => {
      if (!people[token]) throw new Error('Unknown token')
      return { tenantId: 'test', objectId: token, displayName: token }
    },
    users: createUserStore(pool),
    assistant: { configured: true, structuredPlanning: async () => { advisorCalls++; throw new Error('not expected') } },
    duties: createDutyStore(pool, {
      readOutlook: async (officerId, range, auth) => {
        outlookReads++
        return outlook && auth?.officerId === officerId ? { range, busy: [], complete: true } : null
      },
    }),
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api/planning/'
  async function request(person, path, method = 'GET', body) {
    const response = await fetch(base + path, {
      method, headers: { ...(person && { Authorization: 'Bearer ' + person }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }
  const tasks = async (person, query = '') => {
    const response = await request(person, 'tasks' + query)
    assert.equal(response.status, 200, JSON.stringify(response.data))
    return response.data
  }
  const task = { title: 'Inspect affected area', description: 'Water leakage reported at the void deck', category: 'Inspection', durationMinutes: 45 }
  const utcAt = (date, clock) => date + 'T' + clock + ':00.000Z'
  const week = (date) => {
    const start = Date.parse(date + 'T00:00:00+08:00')
    return '?start=' + new Date(start).toISOString() + '&end=' + new Date(start + 7 * 86_400_000).toISOString()
  }
  const calendar = async (person, date) => (await request(person, 'calendar' + week(date))).data.assignments
  const add = async (person, list, caseId) => {
    const response = await request(person, 'tasks', 'POST', { tasks: list, ...(caseId && { caseId }) })
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data.tasks.map((created) => created.id)
  }
  const assign = async (body) => {
    const response = await request('manager', 'assignments', 'POST', { ...task, officerId: ids.officer, type: 'flexible', ...body })
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data.id
  }
  const officer = async (name) => {
    await addPerson(name, 'member', 'active', one.id)
    const defaults = (await request(name, 'preferences')).data
    assert.equal((await request(name, 'preferences', 'PUT', defaults)).status, 200)
  }
  const TABLES = ['duties', 'duty_assignments', 'duty_assignment_history', 'duty_progress', 'schedule_drafts', 'schedule_entries', 'planning_email_imports', 'cases']
  const snapshot = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table,
    (await pool.query(`SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${table} t`)).rows[0].digest])))

  const monday = '2100-04-05'
  const [ownTask, caseTask] = [
    ...(await add('officer', [{ ...task, title: 'Write leak report', category: 'Admin', priority: 'High', deadline: utcAt('2100-04-09', '09:00') }])),
    ...(await add('officer', [{ ...task, title: 'Inspect void deck', deadline: utcAt('2100-04-08', '09:00') }], leak.id)),
  ]
  const assigned = await assign({ title: 'Contractor follow-up', category: 'Contractor', deadline: utcAt('2100-04-10', '09:00'), slaDue: utcAt('2100-04-07', '09:00') })
  const booking = await assign({ title: 'Booked pump check', type: 'fixed', durationMinutes: 60, startAt: utcAt('2100-04-06', '01:00'), endAt: utcAt('2100-04-06', '02:00') })
  const emailed = await assign({ title: 'Email request: corridor light' })
  await pool.query(`
    INSERT INTO planning_email_imports (source_user_id, team_id, list_id, task_id, message_hash, source_version, reviewed, source_facts, assignment_id, approved_at, approved_by)
    VALUES ($1, $2, 'synthetic-list', 'synthetic-task', 'synthetic-hash', '1', '{}', '{}', $3, now(), $4)
  `, [ids.officer, one.id, emailed, ids.manager])
  const [colleagueTask] = await add('colleague', [{ ...task, title: 'Colleague’s own task' }])
  const colleagueAssigned = await assign({ officerId: ids.colleague, title: 'Colleague’s assigned duty' })

  await t.test('My Tasks: only an active officer may list tasks, only their own, and the request is checked', async () => {
    for (const [person, status, message] of [['manager', 403, 'You do not have access to this.'], ['otherManager', 403, 'You do not have access to this.'],
      ['admin', 403, 'You do not have access to this.'], ['pending', 403, 'Your account is waiting for approval.'],
      ['disabled', 403, null], [null, 401, null]]) {
      const response = await request(person, 'tasks')
      assert.equal(response.status, status, String(person))
      if (message) assert.equal(response.data.message, message, String(person))
    }
    // The route refuses managers and administrators itself, before the store is asked (its refusal carries a code)...
    for (const person of ['manager', 'otherManager', 'admin']) assert.equal((await request(person, 'tasks')).data.code, undefined, person)
    // ...and the store checks again, from the stored account, whoever calls it.
    const store = createDutyStore(pool)
    for (const person of ['manager', 'admin', 'pending', 'disabled']) {
      await assert.rejects(store.tasks({ id: ids[person] }, { view: 'active' }), (error) => error.status === 403 && error.code === 'planning_forbidden', person)
    }
    await assert.rejects(store.tasks({ id: randomUUID() }, { view: 'active' }), (error) => error.code === 'planning_forbidden')
    for (const query of ['?view=all', '?view=active&q=leak', '?officerId=' + ids.colleague, '?view=completed&view=cancelled', '?view=completed&limit=0',
      '?view=completed&cursor=forged', '?view[$ne]=x']) {
      const response = await request('officer', 'tasks' + query)
      assert.deepEqual([response.status, response.data.code], [400, 'invalid_task_query'], query)
    }
    const deleted = await fetch(base + 'tasks', { method: 'DELETE', headers: { Authorization: 'Bearer officer' } })
    assert.deepEqual([deleted.status, deleted.headers.get('allow')], [405, 'GET, POST'])

    const mine = await tasks('officer')
    assert.deepEqual(new Set(mine.tasks.map((item) => item.id)), new Set([ownTask, caseTask, assigned, booking, emailed]))
    assert.ok(mine.tasks.every((item) => item.officerId === ids.officer))
    assert.deepEqual(new Set((await tasks('colleague')).tasks.map((item) => item.id)), new Set([colleagueTask, colleagueAssigned]))
    // An officer on another team, or with no tasks, sees an empty list rather than anyone else's.
    assert.deepEqual((await tasks('outsider')).tasks, [])
  })

  await t.test('My Tasks: each task is the same record My Plan shows, with its source, case, priority and deadline', async () => {
    const list = await tasks('officer')
    assert.deepEqual([list.view, list.truncated, list.completedCount, list.cancelledCount], ['active', false, 0, 0])
    assert.ok(Array.isArray(list.categories) && list.categories.includes('Inspection'))
    // Sorted by effective deadline: the SLA (7 Apr) comes before the deadlines (8 and 9 Apr); tasks without one come last.
    assert.deepEqual(list.tasks.slice(0, 3).map((item) => item.id), [assigned, caseTask, ownTask])
    const fromPlan = new Map((await calendar('officer', monday)).map((duty) => [duty.id, duty]))
    for (const item of list.tasks) {
      const { blocks, fromEmailImport, completedAt, ...duty } = item
      assert.deepEqual(duty, fromPlan.get(item.id), item.title)
      assert.deepEqual([blocks, completedAt], [[], null], item.title)
      assert.equal(fromEmailImport, item.id === emailed, item.title)
    }
    const byId = new Map(list.tasks.map((item) => [item.id, item]))
    assert.deepEqual([taskSource(byId.get(ownTask)), taskSource(byId.get(caseTask)), taskSource(byId.get(assigned)), taskSource(byId.get(emailed))],
      ['added', 'added', 'assigned', 'email'])
    assert.deepEqual(byId.get(caseTask).linkedCase, { id: leak.id, number: 'TEST-W1', title: 'Water leakage at Block 118', deadline: null, stage: 'open' })
    assert.deepEqual([byId.get(ownTask).priority, byId.get(ownTask).linkedCase], ['High', null])
    assert.deepEqual([byId.get(booking).type, byId.get(booking).status], ['fixed', 'protected'])
    assert.deepEqual([byId.get(assigned).status, byId.get(assigned).progress.remainingMinutes], ['unscheduled', 45])
    // A manager's view of the same duty is unchanged by the move (D3a): they still see it on the calendar, managed.
    assert.equal((await calendar('manager', monday)).find((duty) => duty.id === assigned).canManage, true)
  })

  await t.test('My Tasks: accepted blocks and recorded progress are shown; completion and cancellation move tasks to history', async () => {
    outlook = true
    await officer('planner')
    const [report, notice, visit] = await add('planner', [{ ...task, title: 'Draft resident notice', category: 'Admin', durationMinutes: 30 },
      { ...task, title: 'Leak report', category: 'Admin', durationMinutes: 30 },
      { ...task, title: 'Inspect void deck', durationMinutes: 30, fieldVisit: true, travelMinutes: 15, location: 'Block 118' }])
    const draft = (await request('planner', 'drafts', 'POST', { date: monday, mode: 'day', previousDraftId: null })).data.draft
    assert.equal((await request('planner', 'drafts/' + draft.id, 'PATCH', { action: 'accept', revision: draft.revision })).status, 200)
    const accepted = (await request('planner', 'calendar' + week(monday))).data.accepted
    const scheduled = await tasks('planner')
    for (const taskId of [report, notice, visit]) {
      const item = scheduled.tasks.find((entry) => entry.id === taskId)
      const entries = accepted.filter((entry) => entry.assignmentId === taskId)
      assert.equal(item.status, 'scheduled')
      assert.equal(entries.length, 1)
      assert.deepEqual(item.blocks.map(({ id: blockId, startAt, endAt, minutes, recorded }) => [blockId, startAt, endAt, minutes, recorded]),
        entries.map((entry) => [entry.id, entry.startAt, entry.endAt, 30, false]))
    }
    const blockOf = (taskId) => scheduled.tasks.find((entry) => entry.id === taskId).blocks[0]
    // Partial progress keeps the task active. An office block ends once recorded (the existing rule, dutyProgress.js), so it
    // leaves the task's blocks and its work is in the progress history; a field visit's block stays, marked recorded,
    // until its review.
    for (const taskId of [report, visit]) {
      assert.equal((await request('planner', 'assignments/' + taskId + '/progress', 'PUT', { entryId: blockOf(taskId).id, completedMinutes: 10 })).status, 200)
    }
    const partial = new Map((await tasks('planner')).tasks.map((entry) => [entry.id, entry]))
    assert.deepEqual([partial.get(report).blocks, partial.get(report).progress.status, partial.get(report).completedAt], [[], 'in_progress', null])
    assert.deepEqual(partial.get(report).progressHistory.map(({ entryId, completedMinutes }) => [entryId, completedMinutes]), [[blockOf(report).id, 10]])
    assert.deepEqual([partial.get(visit).blocks.map(({ id: blockId, recorded }) => [blockId, recorded]), partial.get(visit).status],
      [[[blockOf(visit).id, true]], 'review'])
    assert.deepEqual(partial.get(notice).blocks.map(({ recorded }) => recorded), [false])

    // Completing the officer's fixed booking moves it to Completed, dated when its progress was recorded.
    const before = await tasks('officer')
    const bookingItem = before.tasks.find((entry) => entry.id === booking)
    assert.equal((await request('officer', 'assignments/' + booking + '/progress', 'PUT',
      { completedMinutes: 60, assignmentRevision: bookingItem.progressRevision })).status, 200)
    const { rows: [record] } = await pool.query('SELECT recorded_at FROM duty_progress WHERE assignment_id = $1', [booking])
    const after = await tasks('officer')
    assert.equal(after.tasks.some((entry) => entry.id === booking), false)
    assert.deepEqual([after.completedCount, after.cancelledCount], [1, 0])
    const completed = await tasks('officer', '?view=completed')
    assert.deepEqual(completed.tasks.map((entry) => entry.id), [booking])
    assert.deepEqual([completed.tasks[0].status, completed.tasks[0].progress.status, completed.tasks[0].completedAt],
      ['protected', 'completed', record.recorded_at.toISOString()])
    assert.equal(completed.nextCursor, null)

    // Deleting their own task, and a manager cancelling an assigned duty, move each to Cancelled.
    const own = after.tasks.find((entry) => entry.id === ownTask)
    assert.equal((await request('officer', 'tasks/' + ownTask, 'PATCH', { revision: own.taskRevision, cancel: true })).status, 200)
    assert.equal((await request('manager', 'assignments/' + emailed, 'PATCH', { revision: 1, cancel: true })).status, 200)
    const cancelled = await tasks('officer', '?view=cancelled')
    assert.deepEqual(new Set(cancelled.tasks.map((entry) => entry.id)), new Set([ownTask, emailed]))
    assert.ok(cancelled.tasks.every((entry) => entry.status === 'cancelled' && entry.cancelledAt && entry.completedAt === null))
    assert.deepEqual([cancelled.completedCount, cancelled.cancelledCount], [1, 2])
    assert.deepEqual(new Set((await tasks('officer')).tasks.map((entry) => entry.id)), new Set([caseTask, assigned]))
  })

  await t.test('My Tasks: history pages newest first without repeats or gaps, filters on the server, and refuses a forged page', async () => {
    await officer('historian')
    const created = await add('historian', Array.from({ length: 5 }, (_, n) => ({ ...task, title: 'History ' + n, ...(n === 2 && { priority: 'Low' }) })))
    const extra = await add('historian', [{ ...task, title: 'Linked history' }], (await addCase('TEST-H1', one.id, 'historian', 'History case')).id)
    for (const taskId of [...created, ...extra]) {
      assert.equal((await request('historian', 'tasks/' + taskId, 'PATCH', { revision: 1, cancel: true })).status, 200)
    }
    // Two cancelled at the same moment, before the others, are still ordered, by id.
    await pool.query('UPDATE duty_assignments SET cancelled_at = $2 WHERE id = ANY($1::uuid[])', [[created[0], created[1]], '2000-01-01T00:00:00.000Z'])
    const full = (await tasks('historian', '?view=cancelled')).tasks.map((entry) => entry.id)
    assert.equal(full.length, 6)
    assert.deepEqual(full.slice(-2), [created[0], created[1]].sort().reverse())
    const seen = []
    let cursor = null
    for (let page = 0; page < 10; page++) {
      const result = await tasks('historian', '?view=cancelled&limit=2' + (cursor ? '&cursor=' + cursor : ''))
      assert.ok(result.tasks.length <= 2)
      seen.push(...result.tasks.map((entry) => entry.id))
      cursor = result.nextCursor
      if (!cursor) break
    }
    assert.deepEqual(seen, full)
    assert.deepEqual((await tasks('historian', '?view=cancelled&q=linked')).tasks.map((entry) => entry.id), extra)
    assert.deepEqual((await tasks('historian', '?view=cancelled&q=test-h1')).tasks.map((entry) => entry.id), extra)
    assert.deepEqual((await tasks('historian', '?view=cancelled&priority=Low')).tasks.map((entry) => entry.id), [created[2]])
    assert.equal((await tasks('historian', '?view=cancelled&source=assigned')).tasks.length, 0)
    assert.equal((await tasks('historian', '?view=cancelled&source=added')).tasks.length, 6)
    const forged = encodeTaskCursor('2100-01-01T00:00:00.000Z', created[0]).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))
    assert.deepEqual((await request('historian', 'tasks?view=cancelled&cursor=' + forged)).data.code, 'invalid_task_query')
    // Another officer's cursor only pages within the reader's own tasks.
    assert.deepEqual((await tasks('officer', '?view=cancelled&cursor=' + encodeTaskCursor('2200-01-01T00:00:00.000Z', created[0]))).tasks
      .every((entry) => entry.officerId === ids.officer), true)
  })

  await t.test('My Tasks: listing changes nothing and calls neither Outlook nor the AI assistant', async () => {
    const before = await snapshot()
    const reads = outlookReads
    for (const query of ['', '?view=completed', '?view=cancelled', '?view=completed&q=pump&limit=1']) await tasks('officer', query)
    for (const person of ['manager', 'admin', null]) await request(person, 'tasks')
    assert.deepEqual(await snapshot(), before)
    assert.equal(outlookReads, reads)
    assert.equal(advisorCalls, 0)
  })
})
