import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import pg from 'pg'
import { createApp } from '../src/app.js'
import { createUserStore, migrate } from '../src/db.js'
import { createDutyStore } from '../src/dutyStore.js'
import { dutyInput } from '../src/duties.js'

const range = '?start=2026-11-22T16:00:00.000Z&end=2026-11-29T16:00:00.000Z'
const fields = {
  title: 'Inspect pump room', description: 'Operational notes', category: 'Inspection',
  durationMinutes: 45, deadline: '2026-11-27T09:00:00.000Z', location: 'Block 101',
  factors: { service: 'Restore reliable water pressure' }, remarks: 'Internal remarks',
}
const fixed = {
  ...fields, title: 'Check lift controls', type: 'fixed',
  startAt: '2026-11-23T02:00:00.000Z', endAt: '2026-11-23T02:45:00.000Z',
}

test('duty validation keeps types, real UTC dates and known factors explicit', () => {
  const officerId = randomUUID()
  const flexible = { ...fields, officerId, type: 'flexible' }
  assert.deepEqual(dutyInput({ ...flexible, factors: { safety: 'Recorded hazard', score: 42 } }).factors, {
    service: '', safety: 'Recorded hazard', residents: '', concern: '',
  })
  assert.throws(() => dutyInput({ ...flexible, startAt: fixed.startAt }), /cannot have/)
  assert.throws(() => dutyInput({ ...fixed, officerId, endAt: fixed.startAt }), /after start/)
  assert.throws(() => dutyInput({ ...fixed, officerId, deadline: '2026-02-31T02:00:00.000Z' }), /UTC timestamp/)
  assert.throws(() => dutyInput({ ...flexible, shareLocation: 'true' }), /location is shared/)
  assert.throws(() => dutyInput({ ...flexible, windowStart: fixed.startAt }), /window end/)
  assert.throws(() => dutyInput({ ...flexible, windowStart: fixed.startAt, windowEnd: fixed.endAt, durationMinutes: 46 }), /window must fit/)
  assert.throws(() => dutyInput({ ...fixed, officerId, durationMinutes: 46 }), /shorter/)
  const window = { windowStart: fixed.startAt, windowEnd: fixed.endAt }
  assert.equal(dutyInput({ ...flexible, ...window }).windowEnd, fixed.endAt)
  assert.throws(() => dutyInput({ ...fixed, ...window, officerId, endAt: '2026-11-23T03:00:00Z' }), /inside/)
})

const databaseUrl = process.env.SYNCAI_TEST_DATABASE_URL
test('PostgreSQL duties persist, enforce team scope and protect against stale writes', { skip: !databaseUrl }, async (t) => {
  const admin = new pg.Pool({ connectionString: databaseUrl })
  const schema = 'planning_test_' + randomUUID().replaceAll('-', '')
  await admin.query('CREATE SCHEMA ' + schema)
  const url = new URL(databaseUrl)
  url.searchParams.set('options', '-c search_path=' + schema)
  let pool = new pg.Pool({ connectionString: url.href })
  let server
  let trusted = false
  let busy = []
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve))
    await pool.end()
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
    await admin.end()
  })
  await migrate(pool)
  await migrate(pool)

  const people = {
    manager: ['manager', 'active'], officer: ['member', 'active'], colleague: ['member', 'active'],
    outsider: ['member', 'active'], otherManager: ['manager', 'active'], pending: ['member', 'pending'],
    disabled: ['manager', 'disabled'], admin: ['admin', 'active'],
  }
  const ids = {}
  for (const [name, [role, status]] of Object.entries(people)) {
    const { rows: [user] } = await pool.query(`
      INSERT INTO users (tenant_id, object_id, display_name, role, status)
      VALUES ('test', $1, $1, $2, $3) RETURNING id
    `, [name, role, status])
    ids[name] = user.id
  }
  const { rows: [first, second] } = await pool.query("INSERT INTO teams (name) VALUES ('One'), ('Two') RETURNING id")
  await pool.query(`
    INSERT INTO team_memberships (team_id, user_id, kind)
    VALUES ($1, $3, 'manager'), ($1, $4, 'member'), ($1, $5, 'member'), ($1, $6, 'member'),
           ($2, $7, 'manager'), ($2, $8, 'member')
  `, [first.id, second.id, ids.manager, ids.officer, ids.colleague, ids.pending, ids.otherManager, ids.outsider])

  async function startApi() {
    server = createApp({
      verifyToken: async (token) => {
        if (!people[token]) throw new Error('Unknown token')
        return { tenantId: 'test', objectId: token, displayName: token }
      },
      users: createUserStore(pool),
      duties: createDutyStore(pool, {
        readOutlook: async (id, requested, auth) => trusted && auth?.officerId === id
          ? { range: requested, busy, complete: true } : null,
      }),
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
  }

  async function request(person, path, method = 'GET', body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/planning/' + path, {
      method,
      headers: {
        ...(person && { Authorization: 'Bearer ' + person }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }

  await startApi()
  const calendar = 'calendar' + range
  const flexible = { ...fields, type: 'flexible', officerId: ids.officer }
  assert.equal((await request(null, calendar)).status, 401)
  for (const person of ['pending', 'admin', 'disabled']) assert.equal((await request(person, calendar)).status, 403)
  assert.equal((await request('officer', 'assignments', 'POST', flexible)).status, 403)
  assert.equal((await request('otherManager', 'assignments', 'POST', flexible)).status, 403)
  assert.equal((await request('manager', 'assignments', 'POST', { ...flexible, officerId: ids.pending })).status, 403)
  assert.equal((await request('manager', 'assignments', 'POST', { ...fixed, officerId: ids.officer, endAt: null })).status, 400)

  const preferences = 'preferences'
  const defaults = (await request('officer', preferences)).data
  assert.equal(defaults.workStart, '08:30')
  for (const person of ['pending', 'admin', 'disabled']) assert.equal((await request(person, preferences)).status, 403)
  assert.equal((await request(null, preferences)).status, 401)
  const custom = { ...defaults, days: [1, 2, 6], lunchByDay: { 6: { start: '13:00', end: '14:00' } }, maxMinutes: 420 }
  assert.equal((await request('manager', preferences, 'PUT', { ...custom, officerId: ids.officer })).status, 400)
  assert.equal((await request('officer', preferences, 'PUT', custom)).status, 200)
  assert.equal((await request('officer', preferences, 'PUT', { ...custom, maxMinutes: 415 })).status, 200)
  assert.equal((await request('officer', preferences, 'PUT', { ...custom, workEnd: '04:00' })).status, 400)
  assert.deepEqual((await request('colleague', preferences)).data, defaults)

  const outlookBooking = { ...fixed, officerId: ids.officer, requiresOutlook: true, outlookVerified: true }
  assert.equal((await request('manager', 'assignments', 'POST', outlookBooking)).status, 409)

  const created = await request('manager', 'assignments', 'POST', flexible)
  assert.equal(created.status, 201)
  const booking = {
    ...fixed, officerId: ids.officer, shareLocation: true,
    windowStart: fixed.startAt, windowEnd: fixed.endAt,
  }
  const simultaneous = await Promise.all(Array.from({ length: 2 }, () => request('manager', 'assignments', 'POST', booking)))
  assert.deepEqual(simultaneous.map(({ status }) => status).sort(), [201, 409])
  const protectedDuty = simultaneous.find(({ status }) => status === 201)
  assert.equal(protectedDuty.status, 201)
  assert.equal((await request('otherManager', 'assignments', 'POST', {
    ...fixed, title: 'Other team duty', officerId: ids.outsider,
  })).status, 201)

  // Reconnect to the database and create a fresh API, then read as the officer in another session.
  await new Promise((resolve) => server.close(resolve))
  server = null
  await pool.end()
  pool = new pg.Pool({ connectionString: url.href })
  await startApi()

  assert.deepEqual((await request('officer', preferences)).data, { ...custom, maxMinutes: 415 })
  assert.deepEqual((await request('colleague', preferences)).data, defaults)
  const { status: availabilityStatus, data: availability } = await request('officer', 'availability' + range)
  assert.equal(availabilityStatus, 200)
  assert.equal(availability.outlookStatus, 'unknown')
  assert.equal(availability.commitments.length, 1)
  assert.deepEqual(availability.days[0].confirmedFree, [])

  const own = (await request('officer', calendar)).data
  assert.deepEqual(own.officers.map(({ id }) => id).sort(), [ids.officer, ids.colleague].sort())
  const backlog = own.assignments.find(({ id }) => id === created.data.id)
  assert.equal(backlog.status, 'unscheduled')
  assert.equal(backlog.startAt, null)
  assert.equal(backlog.description, fields.description)
  assert.equal(backlog.factors.service, fields.factors.service)
  assert.equal(backlog.canManage, false)
  assert.equal(own.assignments.find(({ id }) => id === protectedDuty.data.id).status, 'protected')
  assert.equal(own.assignments.find(({ id }) => id === protectedDuty.data.id).windowEnd, fixed.endAt)

  const peer = (await request('colleague', calendar)).data.assignments
  assert.equal(peer.length, 1)
  assert.equal(peer[0].title, fixed.title)
  assert.equal(peer[0].location, fields.location)
  for (const key of ['description', 'remarks', 'deadline', 'durationMinutes', 'factors', 'revision']) assert.equal(peer[0][key], null)
  const managerView = (await request('manager', calendar)).data.assignments
  assert.equal(managerView.length, 2)
  assert.ok(managerView.every(({ canManage }) => canManage))
  const outside = (await request('otherManager', calendar)).data.assignments
  assert.deepEqual(outside.map(({ officerId }) => officerId), [ids.outsider])

  const path = 'assignments/' + created.data.id
  const change = { ...flexible, title: 'Check water pressure', revision: 1 }
  assert.equal((await request('officer', path, 'PATCH', change)).status, 403)
  assert.equal((await request('otherManager', path, 'PATCH', change)).status, 404)
  assert.equal((await request('manager', path, 'PATCH', { ...change, officerId: ids.outsider })).status, 403)
  const edits = await Promise.all([
    request('manager', path, 'PATCH', { ...change, officerId: ids.colleague }),
    request('manager', path, 'PATCH', { ...change, officerId: ids.colleague }),
  ])
  assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409])
  assert.ok(!(await request('officer', calendar)).data.assignments.some(({ id }) => id === created.data.id))
  assert.equal((await request('colleague', calendar)).data.assignments.find(({ id }) => id === created.data.id).title, change.title)

  const removeFixed = 'assignments/' + protectedDuty.data.id
  assert.equal((await request('manager', removeFixed, 'PATCH', { revision: 1, shareLocation: false, ...fixed, officerId: ids.officer })).status, 200)
  assert.equal((await request('colleague', calendar)).data.assignments.find(({ id }) => id === protectedDuty.data.id).location, null)
  assert.equal((await request('manager', removeFixed, 'PATCH', { revision: 2, cancel: true })).status, 200)
  assert.equal((await request('officer', calendar)).data.assignments.find(({ id }) => id === protectedDuty.data.id).status, 'cancelled')
  assert.ok(!(await request('colleague', calendar)).data.assignments.some(({ id }) => id === protectedDuty.data.id))
  const { rows: history } = await pool.query('SELECT action FROM duty_assignment_history WHERE assignment_id = $1 ORDER BY revision', [protectedDuty.data.id])
  assert.deepEqual(history.map(({ action }) => action), ['created', 'updated', 'cancelled'])

  const date = '2099-11-24'
  const requestDraft = (previousDraftId) => request('officer', 'drafts', 'POST', { date, mode: 'week', previousDraftId })
  const acceptedRange = 'calendar?start=2099-11-22T16:00:00.000Z&end=2099-11-29T16:00:00.000Z'
  const firstDuty = await request('manager', 'assignments', 'POST', { ...flexible, deadline: null, title: 'Schedule fixture' })
  const unknown = await requestDraft(null)
  assert.equal(unknown.status, 201)
  assert.equal(unknown.data.draft.summary.outlookStatus, 'unknown')
  const unknownPath = 'drafts/' + unknown.data.draft.id
  assert.equal((await request('officer', unknownPath, 'PATCH', { action: 'accept' })).status, 409)
  assert.equal((await request('manager', unknownPath, 'PATCH', { action: 'discard' })).status, 404)
  assert.equal((await request('pending', 'drafts')).status, 403)
  trusted = true
  const generated = await requestDraft(unknown.data.draft.id)
  assert.equal(generated.status, 201)
  const draft = generated.data.draft
  assert.equal(draft.entries[0].assignmentId, firstDuty.data.id)
  assert.equal((await requestDraft(null)).status, 409)
  assert.equal((await request('officer', acceptedRange)).data.accepted.length, 0)
  await new Promise((resolve) => server.close(resolve))
  server = null
  await pool.end()
  pool = new pg.Pool({ connectionString: url.href })
  await startApi()
  assert.deepEqual((await request('officer', 'drafts')).data.draft.entries, draft.entries)
  assert.equal((await request('manager', 'drafts')).data.draft, null)
  busy = [{ start: draft.entries[0].startAt, end: draft.entries[0].endAt }]
  const draftPath = 'drafts/' + draft.id
  assert.equal((await request('officer', draftPath, 'PATCH', { action: 'accept' })).data.code, 'stale_schedule')
  busy = []
  assert.equal((await request('officer', preferences, 'PUT', { ...custom, maxMinutes: 410 })).status, 200)
  assert.equal((await request('officer', draftPath, 'PATCH', { action: 'accept' })).data.code, 'stale_schedule')
  const fresh = (await requestDraft(draft.id)).data.draft
  const freshPath = 'drafts/' + fresh.id
  const decisions = await Promise.all(Array.from({ length: 2 }, () => request('officer', freshPath, 'PATCH', { action: 'accept' })))
  assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409])
  assert.equal((await request('officer', acceptedRange)).data.assignments.find(({ id }) => id === firstDuty.data.id).status, 'scheduled')
  const secondDuty = await request('manager', 'assignments', 'POST', { ...flexible, deadline: null, title: 'Another schedule fixture' })
  const discarded = (await requestDraft(null)).data.draft
  assert.equal(discarded.entries[0].assignmentId, secondDuty.data.id)
  assert.equal((await request('officer', 'drafts/' + discarded.id, 'PATCH', { action: 'discard' })).status, 200)
  const final = (await request('officer', acceptedRange)).data
  assert.equal(final.accepted.length, 1)
  assert.equal(final.assignments.find(({ id }) => id === secondDuty.data.id).status, 'unscheduled')
})
