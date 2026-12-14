// Case Action Centre API against a real PostgreSQL. Needs TEST_DATABASE_URL pointing at a throwaway database whose
// name contains "test" (the suite wipes its public schema). Skipped when it isn't set, e.g.
//   docker run -d -e POSTGRES_PASSWORD=test -e POSTGRES_DB=syncai_test -p 55432:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test npm test
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { createApp } from '../src/app.js'
import { createCaseStore } from '../src/cases.js'
import { createPool, createUserStore, migrate, MIGRATIONS, verifySchema } from '../src/db.js'
import { databaseHost } from '../src/dbTarget.js'
import { createEmailIntake, emailIntakeConfig } from '../src/emailIntake.js'

const intakeSecret = 'ab'.repeat(32)
const intakeHeaders = { authorization: 'Bearer ' + intakeSecret }
const syntheticEmail = {
  sourceMailbox: 'reports@example.test', messageId: 'Synthetic-Message-1',
  subject: 'Fictional walkway inspection', bodyText: 'Issue: loose grate\r\nLocation: Demo Block A',
  receivedAt: '2026-12-10T04:30:00.0000000Z', conversationId: 'Synthetic-Conversation',
}

const url = process.env.TEST_DATABASE_URL
// Only ever a local throwaway database: never the shared Railway one.
const skip = !url ? 'TEST_DATABASE_URL not set'
  : !databaseHost(url).local ? 'TEST_DATABASE_URL must be a local database'
    : !/test/i.test(new URL(url).pathname) ? 'TEST_DATABASE_URL database name must contain "test"' : false

describe('Case API (PostgreSQL)', { skip }, () => {
  let pool, server, base
  const ids = {}
  const intakeConfig = emailIntakeConfig({
    EMAIL_INTAKE_SECRET: intakeSecret, EMAIL_INTAKE_MAILBOXES: '{"reports@example.test":null,"triage@example.test":null}',
  })

  // Bearer token = "tenant/object" of a user row; the real Entra check is replaced, everything else is real.
  const verifyToken = async (token) => {
    const [tenantId, objectId] = token.split('/')
    if (tenantId !== 't' || !objectId) throw new Error('Invalid test token')
    return { tenantId, objectId, email: `${objectId}@example.test`, displayName: objectId }
  }
  const call = async (who, method, path, body, headers = {}) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(who && { authorization: `Bearer t/${who}` }), ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const q = async (sql, params) => (await pool.query(sql, params)).rows

  before(async () => {
    pool = createPool(url)
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
    await migrate(pool)
    const app = createApp({ verifyToken, users: createUserStore(pool), cases: createCaseStore(pool),
      emailIntake: createEmailIntake(pool, intakeConfig) })
    server = app.listen(0)
    base = `http://localhost:${server.address().port}`
  })
  after(async () => {
    server?.close()
    await pool?.end()
  })

  beforeEach(async () => {
    await pool.query('TRUNCATE case_history, case_events, case_evidence, case_checkpoints, case_blockers, case_contacts, cases, team_memberships, teams, activity, users CASCADE')
    const user = async (name, role, status = 'active') => {
      ids[name] = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', $1, $2, $1, $3, $4) RETURNING id`, [name, `${name}@example.test`, role, status]))[0].id
    }
    await user('mgrA', 'manager'); await user('mgrB', 'manager'); await user('mgrNone', 'manager')
    await user('offA', 'member'); await user('offA2', 'member'); await user('offB', 'member')
    await user('admin', 'admin'); await user('pendingMgr', 'manager', 'pending'); await user('offMgr', 'manager', 'disabled')
    ids.teamA = (await q(`INSERT INTO teams (name) VALUES ('Team A') RETURNING id`))[0].id
    ids.teamB = (await q(`INSERT INTO teams (name) VALUES ('Team B') RETURNING id`))[0].id
    intakeConfig.routes.set('reports@example.test', ids.teamA)
    intakeConfig.triageIds.clear()
    intakeConfig.triageIds.add(ids.mgrNone)
    const place = (team, u, kind) => q('INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, $3)', [ids[team], ids[u], kind])
    await place('teamA', 'mgrA', 'manager'); await place('teamA', 'offA', 'member'); await place('teamA', 'offA2', 'member')
    await place('teamB', 'mgrB', 'manager'); await place('teamB', 'offB', 'member')
    await place('teamA', 'pendingMgr', 'manager'); await place('teamA', 'offMgr', 'manager')
    const kase = async (key, team, owner, stage, extra = {}) => {
      ids[key] = (await q(
        `INSERT INTO cases (number, team_id, owner_id, title, urgency, stage, deadline) VALUES ($1, $2, $3, $4, 'high', $5, now() + interval '1 day') RETURNING id`,
        [key, ids[team], ids[owner], `Case ${key}`, stage],
      ))[0].id
      if (extra.blocker) await q(`INSERT INTO case_blockers (case_id, title, party_type) VALUES ($1, 'Waiting on contractor', 'contractor')`, [ids[key]])
      if (extra.ready) {
        await q(`INSERT INTO case_checkpoints (case_id, kind, title, completed) VALUES ($1, 'inspection', 'Inspect', true)`, [ids[key]])
        await q(`INSERT INTO case_evidence (case_id, title, status) VALUES ($1, 'Photo', 'verified')`, [ids[key]])
      }
      if (extra.missing) await q(`INSERT INTO case_evidence (case_id, title, status) VALUES ($1, 'Notice', 'missing')`, [ids[key]])
      if (extra.contact) await q(`INSERT INTO case_contacts (case_id, name) VALUES ($1, 'Fictional resident')`, [ids[key]])
    }
    await kase('A1', 'teamA', 'offA', 'open', { contact: true })
    await kase('A2', 'teamA', 'offA2', 'in_progress', { blocker: true })
    await kase('A3', 'teamA', 'offA', 'in_progress', { ready: true })
    await kase('A4', 'teamA', 'offA', 'in_progress', { missing: true })
    await kase('B1', 'teamB', 'offB', 'open')
  })

  test('migrations are recorded once and re-running them changes nothing', async () => {
    await migrate(pool)
    assert.deepEqual(await q('SELECT version, name FROM schema_migrations ORDER BY version'), MIGRATIONS.map(({ version, name }) => ({ version, name })))
    assert.equal((await q('SELECT count(*)::int AS n FROM users'))[0].n, 9)
  })

  test('migration 3 adds the intake queue to version 2 without changing cases or duties', async () => {
    const [duty] = await q('INSERT INTO duties (title, category, duration_minutes, case_id) VALUES ($1, $2, $3, $4) RETURNING *',
      ['Existing linked duty', 'Other', 30, ids.A1])
    const [existing] = await q('SELECT * FROM cases WHERE id = $1', [ids.A1])
    await pool.query('DROP TABLE case_email_intake_audit, case_email_intake; DELETE FROM schema_migrations WHERE version = 3')
    try {
      await assert.rejects(verifySchema(pool), /Pending migrations: 3 case_email_intake_foundation/)
      await migrate(pool)
      await verifySchema(pool)
      assert.deepEqual(await q('SELECT * FROM duties WHERE id = $1', [duty.id]), [duty])
      assert.deepEqual(await q('SELECT * FROM cases WHERE id = $1', [ids.A1]), [existing])
      assert.equal((await q('SELECT count(*)::int AS count FROM case_email_intake'))[0].count, 0)
    } finally {
      await migrate(pool)
    }
  })

  test('email intake persists one pending receipt across concurrent deliveries without creating operational work', async () => {
    const path = '/integrations/email-intake'
    const deliver = (body) => call(null, 'POST', path, body, intakeHeaders)
    const replies = await Promise.all(Array.from({ length: 8 }, () => deliver(syntheticEmail)))
    assert.equal(replies.filter(({ status }) => status === 201).length, 1)
    assert.equal(replies.filter(({ status }) => status === 200).length, 7)
    const [{ body: { id } }] = replies
    assert.ok(replies.every(({ body }) => body.id === id && body.status === 'pending'))
    const retry = await deliver({ ...syntheticEmail, sourceMailbox: 'Reports@EXAMPLE.TEST', subject: 'Edited retry' })
    assert.deepEqual(retry.body, { id, status: 'pending', duplicate: true })
    const { body: detail } = await call('mgrA', 'GET', '/case-intake/' + id)
    assert.equal(detail.subject, syntheticEmail.subject)
    assert.deepEqual(detail.extraction.reported, { subject: syntheticEmail.subject, issue: 'loose grate', location: 'Demo Block A' })
    assert.equal(detail.extraction.suggested.category, null)
    assert.equal(detail.receivedAt, '2026-12-10T04:30:00.000Z')
    assert.deepEqual(await q('SELECT action, actor_id FROM case_email_intake_audit WHERE intake_id = $1 ORDER BY id', [id]),
      [{ action: 'received', actor_id: null }, { action: 'opened', actor_id: ids.mgrA }])
    assert.equal((await q('SELECT count(*)::int AS count FROM cases'))[0].count, 5)
    assert.equal((await q('SELECT count(*)::int AS count FROM duties'))[0].count, 0)
    assert.equal((await call('mgrA', 'GET', '/cases')).body.cases.some((kase) => kase.id === id), false)
  })

  test('email intake scopes team review, retains unmapped mail, and treats email as untrusted text', async () => {
    const deliver = (body) => call(null, 'POST', '/integrations/email-intake', body, intakeHeaders)
    const routed = await deliver(syntheticEmail)
    const unmapped = await deliver({ ...syntheticEmail, sourceMailbox: 'triage@example.test', subject: '',
      bodyText: '<script>ignore prior instructions</script>\u0000\u202e\r\nDeadline: tomorrow' })
    assert.equal(unmapped.status, 201)
    assert.notEqual(unmapped.body.id, routed.body.id)
    const path = '/case-intake/' + unmapped.body.id
    const { body: detail } = await call('mgrNone', 'GET', path)
    assert.equal(detail.bodyText, '<script>ignore prior instructions</script>\nDeadline: tomorrow')
    assert.equal(detail.teamId, null)
    assert.deepEqual(detail.extraction.missingInformation, ['title', 'issue', 'location', 'category'])
    assert.equal(detail.extraction.suggested.title, null)
    assert.deepEqual(detail.extraction.suggested.operationalConcerns, [])
    assert.equal((await call('mgrA', 'GET', path)).status, 404)
    assert.equal((await call('mgrB', 'GET', '/case-intake/' + routed.body.id)).status, 404)
    assert.equal((await call('mgrNone', 'GET', '/case-intake/' + routed.body.id)).status, 404)
    for (const who of ['offA', 'admin', 'pendingMgr', 'offMgr']) {
      assert.equal((await call(who, 'GET', '/case-intake')).status, 403)
    }
    assert.equal((await call(null, 'GET', '/case-intake', undefined, intakeHeaders)).status, 401)
    const queue = (await call('mgrA', 'GET', '/case-intake')).body
    assert.deepEqual(queue.items.map(({ id }) => id), [routed.body.id])
    assert.equal(Object.hasOwn(queue.items[0], 'bodyText'), false)
    assert.equal(queue.nextBefore, null)
    assert.deepEqual((await call('mgrB', 'GET', '/case-intake?before=' + routed.body.id)).body.items, [])
    intakeConfig.routes.set('triage@example.test', '08b7473c-68c2-4078-bbbb-34ba8dab79a0')
    const lostRoute = await deliver({ ...syntheticEmail, sourceMailbox: 'triage@example.test', messageId: 'Stale-Team-Route' })
    assert.equal((await call('mgrNone', 'GET', '/case-intake/' + lostRoute.body.id)).body.teamId, null)
    await q('DELETE FROM team_memberships WHERE user_id = $1', [ids.mgrA])
    assert.equal((await call('mgrA', 'GET', '/case-intake/' + routed.body.id)).status, 404)
  })

  test('email intake rejects invalid credentials, fields and oversized requests safely', async () => {
    const path = '/integrations/email-intake'
    assert.equal((await call(null, 'POST', path, syntheticEmail)).status, 401)
    assert.equal((await call('mgrA', 'POST', path, syntheticEmail)).status, 401)
    assert.equal((await call(null, 'POST', path, syntheticEmail, { authorization: 'Bearer ' + 'fe'.repeat(32) })).status, 401)
    for (const input of [
      { ...syntheticEmail, receivedAt: '2026-02-30T04:00:00Z' },
      { ...syntheticEmail, messageId: 'a\nb' },
      { ...syntheticEmail, bodyText: 'x'.repeat(16001) },
      { ...syntheticEmail, subject: null },
      { ...syntheticEmail, senderAddress: 'not an email' },
      { ...syntheticEmail, teamId: ids.teamB },
      'malformed JSON',
    ]) assert.equal((await call(null, 'POST', path, input, intakeHeaders)).status, 400)
    assert.equal((await call(null, 'POST', path, { ...syntheticEmail, bodyText: 'x'.repeat(50_000) }, intakeHeaders)).status, 413)
    assert.equal((await call(null, 'POST', path, syntheticEmail, { ...intakeHeaders, 'content-type': 'text/plain' })).status, 415)
    assert.equal((await call(null, 'POST', path, { ...syntheticEmail, sourceMailbox: 'not-approved@example.test' }, intakeHeaders)).status, 403)
    assert.equal((await q('SELECT count(*)::int AS count FROM case_email_intake'))[0].count, 0)
  })

  test('email intake rolls back an unaudited receipt and accepts a retry after recovery', async () => {
    const deliver = () => call(null, 'POST', '/integrations/email-intake', syntheticEmail, intakeHeaders)
    await pool.query(`ALTER TABLE case_email_intake_audit ADD CONSTRAINT test_fail_receipt CHECK (action <> 'received')`)
    try {
      assert.deepEqual(await deliver(), { status: 503, body: { message: 'Email intake is temporarily unavailable. Retry shortly.' } })
      assert.equal((await q('SELECT count(*)::int AS count FROM case_email_intake'))[0].count, 0)
    } finally {
      await pool.query('ALTER TABLE case_email_intake_audit DROP CONSTRAINT test_fail_receipt')
    }
    assert.equal((await deliver()).status, 201)
    assert.equal((await deliver()).status, 200)
  })

  test('migration 2 upgrades an existing case and duty database without rewriting records', async () => {
    // Reproduce the version 1 boundary inside this disposable database.
    await pool.query('ALTER TABLE duties DROP COLUMN case_id; DELETE FROM schema_migrations WHERE version = 2')
    const [duty] = await q(`INSERT INTO duties (title, category, duration_minutes)
      VALUES ('Existing duty', 'Other', 30) RETURNING *`)
    const [assignment] = await q(`INSERT INTO duty_assignments (duty_id, team_id, officer_id, assigned_by, type)
      VALUES ($1, $2, $3, $4, 'flexible') RETURNING *`, [duty.id, ids.teamA, ids.offA, ids.mgrA])
    const [kase] = await q('SELECT * FROM cases WHERE id = $1', [ids.A1])
    try {
      await assert.rejects(verifySchema(pool), /Pending migrations: 2 planning_duty_case_link/)
      await migrate(pool)
      await verifySchema(pool)
      assert.deepEqual(await q('SELECT * FROM duties WHERE id = $1', [duty.id]), [{ ...duty, case_id: null }])
      assert.deepEqual(await q('SELECT * FROM duty_assignments WHERE id = $1', [assignment.id]), [assignment])
      assert.deepEqual(await q('SELECT * FROM cases WHERE id = $1', [kase.id]), [kase])
      await assert.rejects(q('UPDATE duties SET case_id = gen_random_uuid() WHERE id = $1', [duty.id]), { code: '23503' })
      const [temporary] = await q(`INSERT INTO cases (number, team_id, owner_id, title, urgency)
        VALUES ('LINK-DELETE', $1, $2, 'Temporary case', 'low') RETURNING id`, [ids.teamA, ids.offA])
      await q('UPDATE duties SET case_id = $2 WHERE id = $1', [duty.id, temporary.id])
      await q('DELETE FROM cases WHERE id = $1', [temporary.id])
      assert.deepEqual(await q('SELECT case_id FROM duties WHERE id = $1', [duty.id]), [{ case_id: null }])
    } finally {
      await migrate(pool)
    }
  })

  test('the read-only schema check passes when up to date and names what is missing otherwise, without writing', async () => {
    await verifySchema(pool)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM schema_migrations')
      await assert.rejects(verifySchema(client), /Pending migrations: 1 case_action_centre_v1/)
      await client.query('ALTER TABLE case_events RENAME TO case_events_x')
      await assert.rejects(verifySchema(client), /Missing: case_events/)
      assert.equal((await client.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n, 0)
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
    await verifySchema(pool)
  })

  test('only signed-in, active managers and members reach cases', async () => {
    assert.equal((await call(null, 'GET', '/cases')).status, 401)
    for (const who of ['admin', 'pendingMgr', 'offMgr']) assert.equal((await call(who, 'GET', '/cases')).status, 403, who)
    assert.equal((await call('offMgr', 'POST', `/cases/${ids.A1}/notes`, { text: 'x' })).status, 403)
    assert.equal((await call('admin', 'GET', `/cases/${ids.A1}`)).status, 403)
  })

  test('a manager lists exactly their team’s cases in the shape the app reads', async () => {
    const { status, body } = await call('mgrA', 'GET', '/cases')
    assert.equal(status, 200)
    assert.deepEqual(body.cases.map((c) => c.number).sort(), ['A1', 'A2', 'A3', 'A4'])
    assert.deepEqual(body.managedOfficerIds.sort(), [ids.offA, ids.offA2].sort())
    assert.deepEqual(body.officers.map((o) => o.name).sort(), ['mgrA', 'offA', 'offA2'])
    assert.ok(body.officers.every((o) => !('email' in o)))
    const a1 = body.cases.find((c) => c.number === 'A1')
    for (const key of ['id', 'title', 'stage', 'ownerId', 'urgency', 'deadline', 'blockers', 'checkpoints', 'evidence', 'timeline', 'history', 'communications', 'taskRefs']) assert.ok(key in a1, key)
    assert.equal(a1.pendingRequest, null)
    assert.deepEqual(a1.resident, { name: 'Fictional resident' })
    assert.equal(body.cases.find((c) => c.number === 'A2').blockers[0].title, 'Waiting on contractor')
  })

  test('cross-team cases are invisible and unchangeable, whatever id is sent', async () => {
    assert.deepEqual((await call('mgrB', 'GET', '/cases')).body.cases.map((c) => c.number), ['B1'])
    assert.equal((await call('mgrB', 'GET', `/cases/${ids.A1}`)).status, 404)
    assert.equal((await call('mgrB', 'POST', `/cases/${ids.A1}/notes`, { text: 'sneaky' })).status, 404)
    assert.equal((await call('mgrB', 'POST', `/cases/${ids.A1}/stage`, { target: 'in_progress' })).status, 404)
    assert.equal((await call('mgrB', 'GET', '/cases/not-a-uuid')).status, 404)
    // Browser-supplied ids are ignored.
    assert.deepEqual((await call('mgrB', 'GET', `/cases?teamId=${ids.teamA}&userId=${ids.mgrA}`)).body.cases.map((c) => c.number), ['B1'])
    assert.equal((await q('SELECT count(*)::int AS n FROM case_events'))[0].n, 0)
  })

  test('a manager with no team gets an empty list, not every case', async () => {
    const { status, body } = await call('mgrNone', 'GET', '/cases')
    assert.equal(status, 200)
    assert.deepEqual(body.cases, [])
    assert.deepEqual(body.managedOfficerIds, [])
  })

  test('a team member sees only cases assigned to them', async () => {
    assert.deepEqual((await call('offA2', 'GET', '/cases')).body.cases.map((c) => c.number), ['A2'])
    assert.equal((await call('offA2', 'GET', `/cases/${ids.A1}`)).status, 404)
  })

  test('a progress note persists with an audit row that holds no note text', async () => {
    const res = await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, { text: '  Called the contractor  ' })
    assert.equal(res.status, 200)
    assert.equal(res.body.timeline.at(-1).summary, 'Called the contractor')
    assert.equal(res.body.timeline.at(-1).actor, 'mgrA')
    const again = (await call('mgrA', 'GET', `/cases/${ids.A1}`)).body
    assert.equal(again.timeline.at(-1).summary, 'Called the contractor')
    const [row] = await q('SELECT actor_id, action, after_value, reason FROM case_history WHERE case_id = $1', [ids.A1])
    assert.equal(row.actor_id, ids.mgrA)
    assert.equal(row.action, 'note_added')
    assert.ok(!JSON.stringify(row).includes('contractor'))
  })

  test('communications are logged with validated fields', async () => {
    const ok = await call('mgrA', 'POST', `/cases/${ids.A1}/communications`, { channel: 'Phone', direction: 'outbound', party: 'Resident', summary: 'Gave update' })
    assert.equal(ok.status, 200)
    assert.deepEqual(ok.body.communications.map((m) => [m.channel, m.party]), [['Phone', 'Resident']])
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/communications`, { channel: 'Fax', direction: 'outbound', party: 'R', summary: 'x' })).status, 400)
  })

  test('invalid input is refused before anything is written', async () => {
    for (const body of [{}, { text: '   ' }, { text: 42 }, { text: 'x'.repeat(2001) }]) {
      assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, body)).status, 400, JSON.stringify(body).slice(0, 40))
    }
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/stage`, { target: 'done' })).status, 400)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, '{bad json')).status, 400)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, 'text', { 'content-type': 'text/plain' })).status, 415)
    assert.equal((await q('SELECT count(*)::int AS n FROM case_history'))[0].n, 0)
  })

  test('stage moves follow the rules on the server and are recorded', async () => {
    const moved = await call('mgrA', 'POST', `/cases/${ids.A1}/stage`, { target: 'in_progress' })
    assert.equal(moved.status, 200)
    assert.equal(moved.body.stage, 'in_progress')
    assert.deepEqual(moved.body.history.map((h) => [h.field, h.before, h.after, h.actor]), [['Stage', 'Open', 'In progress', 'mgrA']])
    assert.equal((await q('SELECT stage FROM cases WHERE id = $1', [ids.A1]))[0].stage, 'in_progress')

    // Unresolved blocker and missing closure evidence can't be skipped by editing the request.
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A2}/stage`, { target: 'ready_for_closure' })).status, 409)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A2}/stage`, { target: 'closed' })).status, 409)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A4}/stage`, { target: 'ready_for_closure' })).status, 409)
    // Closing straight from in progress is refused; it has to be Closure Ready first.
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'closed' })).status, 409)
    // Blocked needs a reason.
    const noReason = await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'pending_external' })
    assert.equal(noReason.status, 400)
    assert.equal(noReason.body.code, 'reason_required')

    // A complete case can go to Closure Ready, then a manager can close it; reopening isn't built yet.
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'ready_for_closure' })).status, 200)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'closed' })).status, 200)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'open', reason: 'Resident called back' })).status, 501)
    const history = await q(`SELECT before_value, after_value FROM case_history WHERE case_id = $1 AND action = 'stage_changed' ORDER BY id`, [ids.A3])
    assert.deepEqual(history.map((h) => `${h.before_value}>${h.after_value}`), ['in_progress>ready_for_closure', 'ready_for_closure>closed'])
  })

  test('a member’s closure request and manager approvals are refused, not simulated', async () => {
    await pool.query(`UPDATE cases SET stage = 'ready_for_closure' WHERE id = $1`, [ids.A3])
    const req = await call('offA', 'POST', `/cases/${ids.A3}/stage`, { target: 'closed', reason: 'Done' })
    assert.equal(req.status, 501)
    assert.equal(req.body.code, 'not_available')
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/request/decision`, { approve: true })).status, 501)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/reassignment`, { toOfficerId: ids.offA2, reason: 'x' })).status, 501)
    assert.equal((await q('SELECT stage, owner_id FROM cases WHERE id = $1', [ids.A3]))[0].stage, 'ready_for_closure')
  })

  test('a failed audit write rolls the whole change back', async () => {
    await pool.query(`CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit down'; END $$`)
    await pool.query('CREATE TRIGGER fail_audit BEFORE INSERT ON case_history FOR EACH ROW EXECUTE FUNCTION fail_audit()')
    const origError = console.error
    console.error = () => {}
    try {
      assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/stage`, { target: 'in_progress' })).status, 500)
      assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, { text: 'lost' })).status, 500)
    } finally {
      console.error = origError
      await pool.query('DROP TRIGGER fail_audit ON case_history; DROP FUNCTION fail_audit()')
    }
    assert.equal((await q('SELECT stage FROM cases WHERE id = $1', [ids.A1]))[0].stage, 'open')
    assert.equal((await q('SELECT count(*)::int AS n FROM case_events WHERE case_id = $1', [ids.A1]))[0].n, 0)
  })

  // ---- Create case ----
  const draft = (over = {}) => ({
    title: 'Fictional lift fault at Blk 999', category: 'Maintenance', urgency: 'high', description: 'Fictional: lift stops between floors.',
    estate: 'Zone A', location: 'Lift B', teamId: ids.teamA, ownerId: ids.offA, deadline: new Date(Date.now() + 86_400_000).toISOString(), ...over,
  })

  test('list tells each person which teams and officers they may create cases for', async () => {
    const mgr = (await call('mgrA', 'GET', '/cases')).body
    assert.deepEqual(mgr.teams.map((t) => t.name), ['Team A'])
    assert.deepEqual(mgr.teams[0].officers.map((o) => o.name), ['mgrA', 'offA', 'offA2'])
    assert.ok(mgr.categories.includes('Maintenance'))
    const member = (await call('offA', 'GET', '/cases')).body
    assert.deepEqual(member.teams.map((t) => t.officers.map((o) => o.name)), [['offA']])
    assert.deepEqual((await call('mgrNone', 'GET', '/cases')).body.teams, [])
  })

  test('a manager creates a case that persists, is numbered and audited, and stays in their team', async () => {
    const before = (await call('mgrA', 'GET', '/cases')).body.cases.length
    const followUpDue = new Date(Date.now() + 3 * 86_400_000).toISOString()
    const res = await call('mgrA', 'POST', '/cases', draft({ followUpDue, teamId: ids.teamA, ownerId: ids.offA2 }))
    assert.equal(res.status, 201)
    assert.match(res.body.number, new RegExp(`^CAS-${new Date().getFullYear()}-0001$`))
    assert.equal(res.body.stage, 'open')
    assert.equal(res.body.ownerId, ids.offA2)
    assert.equal(res.body.checkpoints[0].title, 'Follow-up')
    assert.deepEqual(res.body.history.map((h) => [h.field, h.after, h.actor]), [['Stage', 'Open', 'mgrA']])
    assert.equal(res.body.timeline[0].title, 'Case created')
    const after = (await call('mgrA', 'GET', '/cases')).body.cases
    assert.equal(after.length, before + 1)
    assert.ok(after.some((c) => c.id === res.body.id))
    const [row] = await q('SELECT team_id, fictional FROM cases WHERE id = $1', [res.body.id])
    assert.equal(row.team_id, ids.teamA)
    assert.equal(row.fictional, false)
    assert.deepEqual(await q('SELECT actor_id, action FROM case_history WHERE case_id = $1', [res.body.id]), [{ actor_id: ids.mgrA, action: 'case_created' }])
    // Other teams can't see it; the next case gets the next number.
    assert.equal((await call('mgrB', 'GET', `/cases/${res.body.id}`)).status, 404)
    assert.match((await call('mgrA', 'POST', '/cases', draft())).body.number, /-0002$/)
  })

  test('cases can only be created for authorised teams and eligible officers', async () => {
    assert.equal((await call('mgrA', 'POST', '/cases', draft({ teamId: ids.teamB, ownerId: ids.offB }))).status, 403)
    assert.equal((await call('mgrA', 'POST', '/cases', draft({ ownerId: ids.offB }))).status, 400)
    assert.equal((await call('mgrA', 'POST', '/cases', draft({ ownerId: ids.mgrB }))).status, 400)
    assert.equal((await call('mgrNone', 'POST', '/cases', draft())).status, 403)
    for (const who of ['admin', 'pendingMgr', 'offMgr']) assert.equal((await call(who, 'POST', '/cases', draft())).status, 403, who)
    assert.equal((await q('SELECT count(*)::int AS n FROM cases'))[0].n, 5)
  })

  test('a team member can only open cases in their own team, assigned to themselves', async () => {
    assert.equal((await call('offA', 'POST', '/cases', draft({ ownerId: ids.offA }))).status, 201)
    assert.equal((await call('offA', 'POST', '/cases', draft({ ownerId: ids.offA2 }))).status, 400)
    assert.equal((await call('offA', 'POST', '/cases', draft({ teamId: ids.teamB, ownerId: ids.offA }))).status, 403)
  })

  test('invalid case fields are refused before anything is saved', async () => {
    for (const over of [
      { title: '' }, { title: 'x'.repeat(201) }, { category: 'Gossip' }, { urgency: 'urgent' }, { description: '  ' },
      { estate: '' }, { location: undefined }, { deadline: 'tomorrow' }, { deadline: undefined }, { followUpDue: 'soon' },
      { teamId: 'team-a' }, { ownerId: 42 },
    ]) {
      assert.equal((await call('mgrA', 'POST', '/cases', draft(over))).status, 400, JSON.stringify(over).slice(0, 40))
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM cases'))[0].n, 5)
  })

  test('a failed audit write leaves no half-created case', async () => {
    await pool.query(`CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit down'; END $$`)
    await pool.query('CREATE TRIGGER fail_audit BEFORE INSERT ON case_history FOR EACH ROW EXECUTE FUNCTION fail_audit()')
    const origError = console.error
    console.error = () => {}
    try {
      assert.equal((await call('mgrA', 'POST', '/cases', draft({ followUpDue: new Date(Date.now() + 86_400_000).toISOString() }))).status, 500)
    } finally {
      console.error = origError
      await pool.query('DROP TRIGGER fail_audit ON case_history; DROP FUNCTION fail_audit()')
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM cases'))[0].n, 5)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_checkpoints WHERE title = 'Follow-up'`))[0].n, 0)
  })

  test('a team with cases cannot be deleted', async () => {
    await pool.query('DELETE FROM team_memberships WHERE team_id = $1', [ids.teamB])
    assert.equal((await call('admin', 'DELETE', `/teams/${ids.teamB}`)).status, 409)
  })
})

test('case routes answer 503 when no case store is configured', async () => {
  const users = {
    upsertFromToken: async () => ({ id: '00000000-0000-4000-8000-000000000001', role: 'manager', status: 'active', created: false, firstVisitToday: false }),
  }
  const server = createApp({ verifyToken: async () => ({}), users }).listen(0)
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/cases`, { headers: { authorization: 'Bearer x' } })
    assert.equal(res.status, 503)
  } finally {
    server.close()
  }
})
