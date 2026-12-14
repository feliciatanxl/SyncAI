// Case Action Centre API against a real PostgreSQL. Needs TEST_DATABASE_URL pointing at a throwaway database whose
// name contains "test" (the suite wipes its public schema). Skipped when it isn't set, e.g.
//   docker run -d -e POSTGRES_PASSWORD=test -e POSTGRES_DB=syncai_test -p 55432:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test npm test
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import { createApp } from '../src/app.js'
import { createAssistant } from '../src/assistant.js'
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
  let pool, server, base, sentToGroq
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
    const isForm = body instanceof FormData
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        ...(who && { authorization: `Bearer t/${who}` }),
        ...(!isForm && body !== undefined && !headers['content-type'] && { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : (isForm || typeof body === 'string') ? body : JSON.stringify(body),
    })
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('application/json') || res.status === 204) {
      const text = await res.text()
      return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null }
    }
    return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) }
  }
  const q = async (sql, params) => (await pool.query(sql, params)).rows

  before(async () => {
    pool = createPool(url)
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
    await migrate(pool)
    const assistant = createAssistant({
      apiKey: 'test-groq-key',
      fetchImpl: async (_u, init) => {
        sentToGroq = JSON.parse(init.body)
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                summary: 'Case summary generated from non-PII status signals.',
                priorityAssessment: { level: 'high', rationale: 'Active operational gaps require follow-up.' },
                risks: ['Unresolved gaps may delay closure readiness.'],
                recommendations: [{
                  action: 'Follow up on active case bottleneck',
                  why: 'Open gaps hold progression.',
                  basedOn: 'Stage and gap metrics',
                  impact: 'Advances case toward Closure Ready',
                  priority: 'high',
                  tab: 'blockers',
                }],
              }),
            },
          }],
        }), { status: 200 })
      },
    })
    const app = createApp({ verifyToken, users: createUserStore(pool), cases: createCaseStore(pool), assistant, emailIntake: createEmailIntake(pool, intakeConfig)  })
    server = app.listen(0)
    base = `http://localhost:${server.address().port}`
  })
  after(async () => {
    server?.close()
    await pool?.end()
  })

  beforeEach(async () => {
    sentToGroq = null
    await pool.query('TRUNCATE user_notification_reads, whatsapp_webhook_events, case_whatsapp_messages, case_evidence_files, case_history, case_events, case_evidence, case_checkpoints, case_blockers, case_contacts, cases, team_memberships, teams, activity, users CASCADE')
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

  test('migration 6 adds the intake queue to version 5 without changing cases or duties', async () => {
    const [duty] = await q('INSERT INTO duties (title, category, duration_minutes, case_id) VALUES ($1, $2, $3, $4) RETURNING *',
      ['Existing linked duty', 'Other', 30, ids.A1])
    const [existing] = await q('SELECT * FROM cases WHERE id = $1', [ids.A1])
    await pool.query('DROP TABLE case_email_intake_audit, case_email_intake; DELETE FROM schema_migrations WHERE version = 6')
    try {
      await assert.rejects(verifySchema(pool), /Pending migrations: 6 case_email_intake_foundation/)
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
      const { status, body } = await deliver()
      assert.deepEqual({ status, body }, { status: 503, body: { message: 'Email intake is temporarily unavailable. Retry shortly.' } })
      assert.equal((await q('SELECT count(*)::int AS count FROM case_email_intake'))[0].count, 0)
    } finally {
      await pool.query('ALTER TABLE case_email_intake_audit DROP CONSTRAINT test_fail_receipt')
    }
    assert.equal((await deliver()).status, 201)
    assert.equal((await deliver()).status, 200)
  })

  test('migration 5 upgrades an existing case and duty database without rewriting records', async () => {
    // Reproduce the pre-link migration boundary inside this disposable database.
    await pool.query('ALTER TABLE duties DROP COLUMN case_id; DELETE FROM schema_migrations WHERE version = 5')
    const [duty] = await q(`INSERT INTO duties (title, category, duration_minutes)
      VALUES ('Existing duty', 'Other', 30) RETURNING *`)
    const [assignment] = await q(`INSERT INTO duty_assignments (duty_id, team_id, officer_id, assigned_by, type)
      VALUES ($1, $2, $3, $4, 'flexible') RETURNING *`, [duty.id, ids.teamA, ids.offA, ids.mgrA])
    const [kase] = await q('SELECT * FROM cases WHERE id = $1', [ids.A1])
    try {
      await assert.rejects(verifySchema(pool), /Pending migrations: 5 planning_duty_case_link/)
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

  test('concurrent sign-in retries register the account and write each event exactly once', async () => {
    const eventId = randomUUID()
    const retry = await Promise.all(Array.from({ length: 4 }, () => call('new', 'POST', '/signin', { eventId })))
    assert.ok(retry.every((res) => res.status === 200 && res.body.id === retry[0].body.id))
    const signedIn = retry[0].body.id
    for (let n = 0; n < 9; n += 1) {
      assert.equal((await call('new', 'POST', '/signin', { eventId: randomUUID() })).status, 200)
    }
    for (let n = 0; n < 10; n += 1) {
      const signoutId = randomUUID()
      for (let attempt = 0; attempt < 2; attempt += 1) {
        assert.equal((await call('new', 'POST', '/signout', { eventId: signoutId })).status, 204)
      }
    }
    await call('new', 'GET', '/me')
    const openedId = randomUUID()
    await call('new', 'POST', '/workspace-open', { eventId: openedId })
    await call('new', 'POST', '/workspace-open', { eventId: openedId })
    await call('new', 'POST', '/workspace-open', { eventId: randomUUID() })
    const actions = await q('SELECT action, count(*)::int AS n FROM activity WHERE actor_id = $1 GROUP BY action ORDER BY action', [signedIn])
    assert.deepEqual(actions, [{ action: 'opened', n: 2 }, { action: 'signed_in', n: 10 }, { action: 'signed_out', n: 10 }, { action: 'signed_up', n: 1 }])

    await call('mgrA', 'POST', '/signin', { eventId: randomUUID(), switched: true })
    // Legacy rows without event keys remain valid. Put older data outside the Singapore day.
    await q(`INSERT INTO activity (action, at) VALUES ('signed_in', now() - interval '24 hours')`)
    const first = (await call('admin', 'GET', '/activity?limit=1&action=signed_out')).body
    const second = (await call('admin', 'GET', `/activity?limit=1&action=signed_out&before=${first.nextBefore}`)).body
    assert.notEqual(first.items[0].id, second.items[0].id)
    assert.deepEqual(first.summary, { total: 25, signIns: 11, signedInUsers: 2 })
    assert.deepEqual(second.summary, first.summary)
  })

  test('multiple approved members can be placed and audited without relaxing placement rules', async () => {
    const created = await call('admin', 'POST', '/teams', { name: 'Additional team' })
    const target = `/teams/${created.body.id}/members`
    const add = (userId, who = 'admin') => call(who, 'POST', target, { userId, kind: 'member' })
    const pending = (await call('pending', 'GET', '/me')).body.id
    assert.equal((await add(pending)).body.code, 'approval_required')
    assert.equal((await add(ids.offA)).body.code, 'member_has_team')
    assert.equal((await add(pending, 'mgrA')).status, 403)
    for (const name of ['firstMember', 'secondMember']) {
      const { id } = (await call(name, 'GET', '/me')).body
      assert.equal((await call('admin', 'PATCH', `/users/${id}`, { status: 'active' })).status, 200)
      assert.equal((await add(id)).status, 204)
      assert.equal((await add(id)).body.code, 'already_in_team')
    }
    const teams = (await call('admin', 'GET', '/teams')).body
    assert.deepEqual(teams.find((team) => team.id === created.body.id).people.map((p) => p.displayName), ['firstMember', 'secondMember'])
    const feed = (await call('admin', 'GET', '/activity?action=team_member_added')).body
    assert.deepEqual(feed.items.map((row) => row.targetName).sort(), ['firstMember', 'secondMember'])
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

  test('the admin timeline contains only safe case metadata for real operations', async () => {
    const target = `/cases/${ids.A1}`
    for (const [endpoint, payload] of [
      ['notes', { text: 'Private resident note and unit number' }],
      ['communications', { channel: 'Phone', direction: 'outbound', party: 'Private resident name', summary: 'Private discussion' }],
      ['stage', { target: 'pending_external', reason: 'Private case reason' }],
    ]) {
      assert.equal((await call('mgrA', 'POST', `${target}/${endpoint}`, payload)).status, 200)
    }
    assert.equal((await call('mgrA', 'POST', `${target}/reassignment`, {})).status, 501)
    assert.equal((await call('mgrA', 'GET', '/activity')).status, 403)
    const feed = (await call('admin', 'GET', '/activity')).body
    assert.deepEqual(feed.items.map(({ action, actorId, details }) => ({ action, actorId, details })), [
      'case_stage_changed', 'case_communication_logged', 'case_note_added',
    ].map((action) => ({ action, actorId: ids.mgrA, details: { caseId: ids.A1 } })))
    assert.doesNotMatch(JSON.stringify(feed), /Private|Fictional resident/)
  })

  test('an admin activity insert failure rolls back both the case write and private history', async () => {
    await pool.query("CREATE FUNCTION fail_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$")
    await pool.query('CREATE TRIGGER fail_admin_audit BEFORE INSERT ON activity FOR EACH ROW EXECUTE FUNCTION fail_admin_audit()')
    const original = console.error
    console.error = () => {}
    try {
      assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/notes`, { text: 'example note' })).status, 500)
    } finally {
      console.error = original
      await pool.query('DROP TRIGGER fail_admin_audit ON activity; DROP FUNCTION fail_admin_audit()')
    }
    assert.deepEqual((await call('mgrA', 'GET', `/cases/${ids.A1}`)).body.timeline, [])
    assert.equal((await q('SELECT count(*)::int AS n FROM case_history'))[0].n, 0)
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
    const adminAudit = (await call('admin', 'GET', '/activity?action=case_created')).body
    assert.deepEqual(adminAudit.items.map(({ actorId, details }) => [actorId, details]), [[ids.mgrA, { caseId: res.body.id }]])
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

  // ---- Edit, Reassign, Archive & Duplicate Submission ----
  test('duplicate case creation retries with the same requestId return the single created case', async () => {
    const requestId = randomUUID()
    const [r1, r2] = await Promise.all([
      call('mgrA', 'POST', '/cases', draft({ requestId })),
      call('mgrA', 'POST', '/cases', draft({ requestId })),
    ])
    assert.ok([200, 201].includes(r1.status) && [200, 201].includes(r2.status))
    assert.equal(r1.body.id, r2.body.id)
    assert.equal(r1.body.number, r2.body.number)
    assert.equal((await q('SELECT count(*)::int AS n FROM cases WHERE client_request_id = $1', [requestId]))[0].n, 1)
  })

  test('managers edit permitted fields with concurrency checks, history snapshots and privacy-safe audit; members cannot edit', async () => {
    const current = (await call('mgrA', 'GET', `/cases/${ids.A1}`)).body
    // Members cannot edit cases
    assert.equal((await call('offA', 'PATCH', `/cases/${ids.A1}`, { title: 'Officer edit', expectedVersion: current.version })).status, 403)
    // Mass assignment of stage/ownerId/teamId is refused
    assert.equal((await call('mgrA', 'PATCH', `/cases/${ids.A1}`, { stage: 'closed', expectedVersion: current.version })).status, 400)
    // Consequential change (urgency / deadline) requires reason
    assert.equal((await call('mgrA', 'PATCH', `/cases/${ids.A1}`, { urgency: 'critical', expectedVersion: current.version })).status, 400)
    // Cross-team case is invisible
    assert.equal((await call('mgrB', 'PATCH', `/cases/${ids.A1}`, { title: 'Sneaky', expectedVersion: current.version })).status, 404)

    const newDeadline = new Date(Date.now() + 3 * 86_400_000).toISOString()
    const edited = await call('mgrA', 'PATCH', `/cases/${ids.A1}`, {
      title: 'Updated ceiling leak', block: 'Blk 211', urgency: 'critical', deadline: newDeadline,
      reason: 'Joint site assessment escalated urgency', expectedVersion: current.version,
    })
    assert.equal(edited.status, 200)
    assert.equal(edited.body.title, 'Updated ceiling leak')
    assert.equal(edited.body.block, 'Blk 211')
    assert.equal(edited.body.version, current.version + 1)
    assert.ok(edited.body.history.some((h) => h.field === 'Title' && h.before === 'Case A1' && h.after === 'Updated ceiling leak'))
    assert.ok(edited.body.history.some((h) => h.field === 'Urgency' && h.before === 'High' && h.after === 'Critical'))

    // Stale expectedVersion detects concurrent modification
    const conflict = await call('mgrA', 'PATCH', `/cases/${ids.A1}`, { title: 'Lost update', expectedVersion: current.version })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.code, 'concurrent_modification')
  })

  test('managers reassign within their team with history; members, self and cross-team officers are refused', async () => {
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/assignee`, { toOfficerId: ids.offA2, reason: 'Handover' })).status, 403)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/assignee`, { toOfficerId: ids.mgrA, reason: 'Self' })).body.code, 'self_reassign_not_allowed')
    const listed = (await call('mgrA', 'GET', '/cases')).body
    assert.equal(listed.reassignableOfficers.some((o) => o.id === ids.mgrA), false)
    assert.equal(listed.reassignableOfficers.some((o) => o.id === ids.offA2 && o.teamId === ids.teamA), true)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/assignee`, { toOfficerId: ids.offB, reason: 'Wrong team' })).status, 400)
    const res = await call('mgrA', 'POST', `/cases/${ids.A1}/assignee`, { toOfficerId: ids.offA2, reason: 'Officer on leave' })
    assert.equal(res.status, 200)
    assert.equal(res.body.ownerId, ids.offA2)
    assert.ok(res.body.history.some((h) => h.field === 'Assigned officer' && h.before === 'offA' && h.after === 'offA2' && h.reason === 'Officer on leave'))
  })

  test('archive prevents bypassing closure rules and preserves history until restored', async () => {
    // Open / blocked / incomplete cases cannot be archived
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/archive`, { reason: 'Skip closure' })).status, 409)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A2}/archive`, { reason: 'Blocked' })).status, 409)
    assert.equal((await call('offA', 'POST', `/cases/${ids.A3}/archive`, { reason: 'Member try' })).status, 403)

    // Close A3 properly first, then archive
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'ready_for_closure' })).status, 200)
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A3}/stage`, { target: 'closed' })).status, 200)
    const archived = await call('mgrA', 'POST', `/cases/${ids.A3}/archive`, { reason: 'Completed and filed for quarter' })
    assert.equal(archived.status, 200)
    assert.ok(archived.body.archivedAt)
    assert.equal(archived.body.archiveReason, 'Completed and filed for quarter')

    // Excluded from default active list, included in archived filter and direct GET
    const activeList = (await call('mgrA', 'GET', '/cases')).body
    assert.ok(!activeList.cases.some((c) => c.id === ids.A3))
    assert.equal(activeList.archivedCount, 1)
    const archivedList = (await call('mgrA', 'GET', '/cases?archived=archived')).body
    assert.deepEqual(archivedList.cases.map((c) => c.id), [ids.A3])

    // Restoring returns it to active list while preserving audit trail
    assert.equal((await call('offA', 'POST', `/cases/${ids.A3}/restore`, { reason: 'Member try' })).status, 403)
    const restored = await call('mgrA', 'POST', `/cases/${ids.A3}/restore`, { reason: 'Audit follow-up needed' })
    assert.equal(restored.status, 200)
    assert.equal(restored.body.archivedAt, null)
    assert.ok(restored.body.history.some((h) => h.field === 'Archive status' && h.after === 'Active'))
  })

  // ---- Blockers & Checkpoints CRUD ----
  test('blockers can be added, updated, resolved (recalculating stage) and withdrawn with audit trail', async () => {
    // Move case stage to pending_external first, then record blocker and resolve it
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/stage`, { target: 'pending_external', reason: 'Waiting on quote' })).status, 200)
    const added = await call('offA', 'POST', `/cases/${ids.A1}/blockers`, {
      title: 'Awaiting SP Power quote', responsibleParty: 'SP Group', partyType: 'agency',
    })
    assert.equal(added.status, 201)
    assert.equal(added.body.blockers.length, 1)
    const blockerId = added.body.blockers[0].id

    const updated = await call('offA', 'PATCH', `/cases/${ids.A1}/blockers/${blockerId}`, {
      title: 'Awaiting contractor revised quote', partyType: 'contractor', reason: 'Vendor assigned',
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.body.blockers[0].partyType, 'contractor')

    // Resolving last blocker automatically moves pending_external back to in_progress
    const resolved = await call('offA', 'POST', `/cases/${ids.A1}/blockers/${blockerId}/resolve`, {
      resolutionNote: 'Revised quote received and approved',
    })
    assert.equal(resolved.status, 200)
    assert.equal(resolved.body.blockers[0].resolved, true)
    assert.equal(resolved.body.stage, 'in_progress')

    // Adding another blocker and withdrawing it keeps audit trail without deleting DB row
    const second = await call('mgrA', 'POST', `/cases/${ids.A1}/blockers`, { title: 'Duplicate entry', partyType: 'internal' })
    const secondId = second.body.blockers.find((b) => b.title === 'Duplicate entry').id
    const withdrawn = await call('mgrA', 'POST', `/cases/${ids.A1}/blockers/${secondId}/withdraw`, { reason: 'Entered on wrong case' })
    assert.equal(withdrawn.status, 200)
    assert.ok(withdrawn.body.blockers.find((b) => b.id === secondId).withdrawnAt)
    assert.equal((await q('SELECT count(*)::int AS n FROM case_blockers WHERE case_id = $1', [ids.A1]))[0].n, 2)
  })

  test('checkpoints enforce dependencies, cycle prevention, manager sign-off and closure integrity', async () => {
    const c1 = await call('offA', 'POST', `/cases/${ids.A1}/checkpoints`, {
      kind: 'inspection', title: 'Initial moisture check', requiredForClosure: true, requiresManager: false,
    })
    assert.equal(c1.status, 201)
    const cp1Id = c1.body.checkpoints[0].id

    const c2 = await call('mgrA', 'POST', `/cases/${ids.A1}/checkpoints`, {
      kind: 'contractor', title: 'Final repair sign-off', requiredForClosure: true, requiresManager: true, dependsOnId: cp1Id,
    })
    assert.equal(c2.status, 201)
    const cp2Id = c2.body.checkpoints.find((x) => x.title === 'Final repair sign-off').id

    // Circular dependency rejected
    assert.equal((await call('mgrA', 'PATCH', `/cases/${ids.A1}/checkpoints/${cp1Id}`, { dependsOnId: cp2Id })).status, 409)
    // Member cannot weaken mandatory checkpoint or withdraw it
    assert.equal((await call('offA', 'PATCH', `/cases/${ids.A1}/checkpoints/${cp1Id}`, { requiredForClosure: false, reason: 'skip' })).status, 403)
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/checkpoints/${cp1Id}/withdraw`, { reason: 'skip' })).status, 403)
    // Cannot complete cp2 while prerequisite cp1 is incomplete
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/checkpoints/${cp2Id}/complete`, { completed: true, notes: 'ok' })).status, 409)
    // Inspection checkpoint requires completion notes
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/checkpoints/${cp1Id}/complete`, { completed: true })).status, 400)
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/checkpoints/${cp1Id}/complete`, { completed: true, notes: 'Moisture meter 45%' })).status, 200)
    // Member cannot complete manager-only checkpoint
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/checkpoints/${cp2Id}/complete`, { completed: true, notes: 'ok' })).status, 403)
    // Manager completes cp2 then reopens with reason
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/checkpoints/${cp2Id}/complete`, { completed: true, notes: 'Verified on site' })).status, 200)
    const reopened = await call('mgrA', 'POST', `/cases/${ids.A1}/checkpoints/${cp2Id}/complete`, { completed: false, reason: 'Need additional photo' })
    assert.equal(reopened.status, 200)
    assert.equal(reopened.body.checkpoints.find((x) => x.id === cp2Id).completed, false)
  })

  // ---- Evidence Attachments CRUD ----
  test('evidence uploads validate magic bytes, enforce download scope, support verification and stay out of admin activity', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
    const fd = new FormData()
    fd.append('title', 'Private unit seepage photo')
    fd.append('description', 'Resident unit #05-12 master bath ceiling')
    fd.append('type', 'Photo')
    fd.append('requiredForClosure', 'true')
    fd.append('file', new Blob([pngBytes], { type: 'image/png' }), 'seepage_unit_0512.png')

    const uploaded = await call('offA', 'POST', `/cases/${ids.A1}/evidence`, fd)
    assert.equal(uploaded.status, 201)
    const ev = uploaded.body.evidence[0]
    assert.equal(ev.status, 'pending_review')
    assert.equal(ev.hasFile, true)

    // Disguised executable rejected
    const badFd = new FormData()
    badFd.append('title', 'Bad upload')
    badFd.append('file', new Blob([Buffer.from('MZ\x90\x00')], { type: 'image/png' }), 'malware.png')
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/evidence`, badFd)).status, 400)

    // Download authorised for team, 404 cross-team, 403 admin
    const dl = await call('offA', 'GET', `/cases/${ids.A1}/evidence/${ev.id}/file`)
    assert.equal(dl.status, 200)
    assert.deepEqual(dl.buffer, pngBytes)
    assert.equal((await call('mgrB', 'GET', `/cases/${ids.A1}/evidence/${ev.id}/file`)).status, 404)
    assert.equal((await call('admin', 'GET', `/cases/${ids.A1}/evidence/${ev.id}/file`)).status, 403)

    // Members cannot verify; managers verify
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/evidence/${ev.id}/verify`, { decision: 'verify' })).status, 403)
    const verified = await call('mgrA', 'POST', `/cases/${ids.A1}/evidence/${ev.id}/verify`, { decision: 'verify' })
    assert.equal(verified.status, 200)
    assert.equal(verified.body.evidence[0].status, 'verified')

    // Admin activity feed contains NO filenames, resident descriptions, or file contents
    const feed = (await call('admin', 'GET', '/activity')).body
    assert.doesNotMatch(JSON.stringify(feed), /seepage_unit_0512|#05-12|Private unit/)
  })

  // ---- Notifications & Privacy-Safe AI Case Brief ----
  test('notifications are persisted per user and AI case brief excludes PII from Groq', async () => {
    const n1 = await call('offA', 'GET', '/notifications')
    assert.equal(n1.status, 200)
    assert.ok(n1.body.items.length > 0)
    const firstId = n1.body.items[0].id
    assert.equal(n1.body.items[0].read, false)
    assert.equal((await call('offA', 'POST', '/notifications/read', { ids: [firstId] })).status, 200)
    const n2 = await call('offA', 'GET', '/notifications')
    assert.equal(n2.body.items.find((x) => x.id === firstId).read, true)
    assert.equal(n2.body.unreadCount, n1.body.unreadCount - 1)

    // Add private note & check AI Case Brief returns explainable AI guidance while sending zero PII/free text to Groq
    await call('offA', 'POST', `/cases/${ids.A1}/notes`, { text: 'Spoke to Mdm Tan 91234567 at Blk 211 #05-12' })
    const brief = await call('offA', 'POST', `/cases/${ids.A1}/brief`, { language: 'en' })
    assert.equal(brief.status, 200)
    assert.equal(brief.body.aiSource, 'groq')
    assert.equal(brief.body.aiPriority?.level, 'high')
    assert.ok(Array.isArray(brief.body.aiRisks) && brief.body.aiRisks.length > 0)
    assert.ok(Array.isArray(brief.body.aiRecommendations) && brief.body.aiRecommendations[0].source === 'groq')
    assert.ok(brief.body.aiRecommendations[0].why && brief.body.aiRecommendations[0].basedOn && brief.body.aiRecommendations[0].impact)
    assert.ok(brief.body.deterministicPriority?.level)
    assert.ok(brief.body.deterministicSummary.includes('A1'))
    assert.ok(Array.isArray(brief.body.recordedFacts))
    assert.ok(Array.isArray(brief.body.calculatedFindings))
    assert.ok(Array.isArray(brief.body.missingInfo))
    assert.ok(Array.isArray(brief.body.recommendations) && brief.body.recommendations[0].source === 'rule')
    const groqPayloadA1 = JSON.stringify(sentToGroq)
    assert.doesNotMatch(groqPayloadA1, /Mdm Tan|91234567|#05-12|Fictional resident/)

    const briefA2 = await call('mgrA', 'POST', `/cases/${ids.A2}/brief`, { language: 'en' })
    assert.equal(briefA2.status, 200)
    const groqPayloadA2 = JSON.stringify(sentToGroq)
    assert.match(groqPayloadA2, /contractor/)
    assert.doesNotMatch(groqPayloadA2, /Waiting on contractor/)
  })

  // ---- Query filters & empty database states ----
  test('list filters work cleanly and empty database returns clean empty payloads', async () => {
    const filtered = await call('mgrA', 'GET', `/cases?q=A2&urgency=high&stage=pending_external`)
    assert.equal(filtered.status, 200)
    assert.deepEqual(filtered.body.cases.map((c) => c.number), ['A2'])
    assert.equal((await call('mgrA', 'GET', '/cases?urgency=bogus')).status, 400)

    await pool.query('TRUNCATE case_history, case_events, case_evidence, case_checkpoints, case_blockers, case_contacts, cases CASCADE')
    const emptyCases = await call('mgrA', 'GET', '/cases')
    assert.equal(emptyCases.status, 200)
    assert.deepEqual(emptyCases.body.cases, [])
    assert.equal((await call('mgrA', 'GET', '/notifications')).body.items.length, 0)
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
