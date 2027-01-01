import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import pg from 'pg'
import { createApp } from '../src/app.js'
import { createUserStore, migrate } from '../src/db.js'
import { createDutyStore } from '../src/dutyStore.js'
import { openGuardedPool, testDatabaseTarget } from '../test-support/databaseGuard.js'

// PR review (1 Jan 2027): a new or changed case link, on an officer's own task or a manager's duty, must name a case
// that is still active. Archived, cancelled and closed cases are refused on all four routes (officer add, officer
// relink, manager add, manager relink) and nothing is saved. A link made while its case was active is kept when the
// case later becomes inactive. Synthetic data only.
const task = { title: 'Inspect affected area', description: 'Water leakage reported at the void deck', category: 'Inspection', durationMinutes: 45 }
// Case Action Centre's own cancellation sets the stage and the time together; either one alone also counts as cancelled.
const CANCEL = "UPDATE cases SET pre_cancel_stage = stage, stage = 'cancelled', cancelled_at = now(), cancel_reason = 'Raised in error' WHERE id = $1"

// Fails (never skips) on an unsafe target; see test-support/databaseGuard.js.
const database = testDatabaseTarget()
test('PostgreSQL: case links refuse archived, cancelled and closed cases', { skip: database.skip }, async (t) => {
  const admin = await openGuardedPool(database)
  const schema = 'case_link_test_' + randomUUID().replaceAll('-', '')
  await admin.query('CREATE SCHEMA ' + schema)
  const url = new URL(database.url)
  url.searchParams.set('options', '-c search_path=' + schema)
  const pool = new pg.Pool({ connectionString: url.href })
  let server
  let advisorCalls = 0
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve))
    await pool.end()
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
    await admin.end()
  })
  await migrate(pool)

  const people = {}
  const ids = {}
  const addPerson = async (name, role, team) => {
    people[name] = true
    const { rows: [user] } = await pool.query(`
      INSERT INTO users (tenant_id, object_id, display_name, role, status) VALUES ('test', $1, $1, $2, 'active') RETURNING id
    `, [name, role])
    ids[name] = user.id
    await pool.query('INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, $3)', [team, user.id, role === 'manager' ? 'manager' : 'member'])
  }
  const { rows: [one] } = await pool.query("INSERT INTO teams (name) VALUES ('One') RETURNING id")
  await addPerson('manager', 'manager', one.id)
  await addPerson('officer', 'member', one.id)

  const addCase = async (number, title, sql) => {
    const { rows: [kase] } = await pool.query(`
      INSERT INTO cases (number, team_id, owner_id, title, urgency, deadline) VALUES ($1, $2, $3, $4, 'high', NULL) RETURNING id
    `, [number, one.id, ids.officer, title])
    if (sql) await pool.query(sql, [kase.id])
    return kase
  }
  const active = await addCase('TEST-R1', 'Active case')
  const secondActive = await addCase('TEST-R2', 'Second active case')
  const cancelled = await addCase('TEST-R3', 'Cancelled case', CANCEL)
  const stageOnly = await addCase('TEST-R4', 'Cancelled stage only', "UPDATE cases SET stage = 'cancelled' WHERE id = $1")
  const timeOnly = await addCase('TEST-R5', 'Cancellation time only', 'UPDATE cases SET cancelled_at = now() WHERE id = $1')
  const closed = await addCase('TEST-R6', 'Closed case', "UPDATE cases SET stage = 'closed' WHERE id = $1")
  const archived = await addCase('TEST-R7', 'Archived case', "UPDATE cases SET archived_at = now(), archive_reason = 'Duplicate' WHERE id = $1")

  server = createApp({
    verifyToken: async (token) => {
      if (!people[token]) throw new Error('Unknown token')
      return { tenantId: 'test', objectId: token, displayName: token }
    },
    users: createUserStore(pool),
    assistant: { configured: true, structuredPlanning: async () => { advisorCalls++; throw new Error('not expected') } },
    duties: createDutyStore(pool, { readOutlook: async () => null }),
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  async function request(person, path, method = 'GET', body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/planning/' + path, {
      method, headers: { Authorization: 'Bearer ' + person, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }

  const add = async (title, caseId) => {
    const response = await request('officer', 'tasks', 'POST', { tasks: [{ ...task, title }], ...(caseId !== undefined && { caseId }) })
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data.tasks[0].id
  }
  const edit = (id, revision, body) => request('officer', 'tasks/' + id, 'PATCH', { ...task, ...body, revision })
  const assign = (title, caseId) => request('manager', 'assignments', 'POST', { ...task, title, officerId: ids.officer, type: 'flexible', caseId })
  const manage = (id, revision, body) => request('manager', 'assignments/' + id, 'PATCH', { ...task, officerId: ids.officer, type: 'flexible', revision, ...body })
  const countDuties = async () => (await pool.query('SELECT count(*)::int AS n FROM duty_assignments')).rows[0].n
  const unchanged = async (work) => {
    const before = await countDuties()
    const result = await work()
    assert.equal(await countDuties(), before, 'nothing was saved')
    return result
  }
  const stored = async (id) => (await pool.query(`
    SELECT a.revision, a.assigned_by AS "addedBy", a.cancelled_at AS "cancelledAt", d.case_id AS "caseId"
    FROM duty_assignments a JOIN duties d ON d.id = a.duty_id WHERE a.id = $1
  `, [id])).rows[0]
  const steps = async (id) => (await pool.query(
    'SELECT action, actor_id AS actor, revision FROM duty_assignment_history WHERE assignment_id = $1 ORDER BY id', [id])).rows
    .map(({ action, actor, revision }) => [action, actor, revision])
  const allCases = () => pool.query('SELECT id, stage, owner_id, updated_at, archived_at, cancelled_at FROM cases ORDER BY number')
  const casesBefore = (await allCases()).rows

  const cancelledCases = [[cancelled, 'cancelled'], [stageOnly, 'cancelled stage only'], [timeOnly, 'cancellation time only']]
  // An archived case is hidden from its officer in Case Action Centre, so to them it is simply not available.
  const officerRefusals = [...cancelledCases.map(([kase, label]) => [kase, label, 409, 'duty_case_cancelled']),
    [closed, 'closed', 409, 'duty_case_closed'], [archived, 'archived', 404, 'task_case_unavailable']]
  const managerRefusals = [...cancelledCases.map(([kase, label]) => [kase, label, 409, 'duty_case_cancelled']),
    [closed, 'closed', 409, 'duty_case_closed'], [archived, 'archived', 409, 'duty_case_archived']]

  await t.test('an officer cannot add tasks to an archived, cancelled or closed case, and nothing is saved', async () => {
    for (const [kase, label, status, code] of officerRefusals) {
      const response = await unchanged(() => request('officer', 'tasks', 'POST', { caseId: kase.id, tasks: [{ ...task, title: 'New: ' + label }] }))
      assert.deepEqual([response.status, response.data.code], [status, code], label)
    }
  })

  await t.test('an officer cannot move a task to such a case; the task is as it was', async () => {
    const id = await add('Standalone task')
    for (const [kase, label, status, code] of officerRefusals) {
      const response = await edit(id, 1, { title: 'Standalone task', caseId: kase.id })
      assert.deepEqual([response.status, response.data.code], [status, code], label)
      assert.deepEqual(await stored(id), { revision: 1, addedBy: ids.officer, cancelledAt: null, caseId: null }, label)
      assert.deepEqual(await steps(id), [['created', ids.officer, 1]], label)
    }
  })

  await t.test('a manager cannot assign a duty on such a case, and nothing is saved', async () => {
    for (const [kase, label, status, code] of managerRefusals) {
      const response = await unchanged(() => assign('Assigned: ' + label, kase.id))
      assert.deepEqual([response.status, response.data.code], [status, code], label)
    }
  })

  await t.test('a manager cannot move a task to such a case; the task, its history and its revision are kept', async () => {
    const id = await add('Managed task')
    for (const [kase, label, status, code] of managerRefusals) {
      const response = await manage(id, 1, { title: 'Managed task', caseId: kase.id, previousCaseId: null })
      assert.deepEqual([response.status, response.data.code], [status, code], label)
      assert.deepEqual(await stored(id), { revision: 1, addedBy: ids.officer, cancelledAt: null, caseId: null }, label)
      assert.deepEqual(await steps(id), [['created', ids.officer, 1]], label)
    }
  })

  await t.test('active cases are still accepted on all four routes', async () => {
    const linked = await add('Linked by officer', active.id)
    assert.equal((await stored(linked)).caseId, active.id)

    const relinked = await add('Relinked by officer')
    const officerMove = await edit(relinked, 1, { title: 'Relinked by officer', caseId: secondActive.id })
    assert.deepEqual([officerMove.status, officerMove.data.revision], [200, 2], JSON.stringify(officerMove.data))
    assert.equal((await stored(relinked)).caseId, secondActive.id)

    const assigned = await assign('Assigned to an active case', active.id)
    assert.equal(assigned.status, 201, JSON.stringify(assigned.data))
    assert.equal((await stored(assigned.data.id)).caseId, active.id)

    const managed = await add('Relinked by manager')
    const managerMove = await manage(managed, 1, { title: 'Relinked by manager', caseId: secondActive.id, previousCaseId: null })
    assert.deepEqual([managerMove.status, managerMove.data.revision], [200, 2], JSON.stringify(managerMove.data))
    assert.equal((await stored(managed)).caseId, secondActive.id)
  })

  await t.test('a link made while the case was active is kept after the case is cancelled, and other changes still save', async () => {
    const later = await addCase('TEST-R8', 'Cancelled after linking')
    const id = await add('Linked before cancellation', later.id)
    await pool.query(CANCEL, [later.id])
    // The officer's edit form sends the same case, or leaves it out; neither is a new link.
    const sameCase = await edit(id, 1, { title: 'Renamed, same case', caseId: later.id })
    assert.deepEqual([sameCase.status, sameCase.data.revision], [200, 2], JSON.stringify(sameCase.data))
    const caseLeftOut = await edit(id, 2, { title: 'Renamed, case left out' })
    assert.deepEqual([caseLeftOut.status, caseLeftOut.data.revision], [200, 3], JSON.stringify(caseLeftOut.data))
    const byManager = await manage(id, 3, { title: 'Renamed by manager', caseId: later.id, previousCaseId: later.id })
    assert.deepEqual([byManager.status, byManager.data.revision], [200, 4], JSON.stringify(byManager.data))
    assert.deepEqual(await stored(id), { revision: 4, addedBy: ids.officer, cancelledAt: null, caseId: later.id })
    // Moving it to another cancelled case is still refused, and unlinking it is allowed.
    const moved = await manage(id, 4, { title: 'Renamed by manager', caseId: cancelled.id, previousCaseId: later.id })
    assert.deepEqual([moved.status, moved.data.code], [409, 'duty_case_cancelled'])
    assert.equal((await stored(id)).caseId, later.id)
    const unlinked = await manage(id, 4, { title: 'Renamed by manager', caseId: null, previousCaseId: later.id })
    assert.deepEqual([unlinked.status, unlinked.data.revision], [200, 5], JSON.stringify(unlinked.data))
    assert.equal((await stored(id)).caseId, null)
  })

  await t.test('the refused cases are never changed, and no AI is called', async () => {
    const after = (await allCases()).rows.filter(({ id }) => casesBefore.some((kase) => kase.id === id))
    assert.deepEqual(after, casesBefore)
    assert.equal(advisorCalls, 0)
  })
})
