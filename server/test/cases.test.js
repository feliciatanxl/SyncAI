// Case Action Centre API against a real PostgreSQL. Needs TEST_DATABASE_URL pointing at a throwaway database whose
// name contains "test" (the suite wipes its public schema). Skipped when it isn't set, e.g.
//   docker run -d -e POSTGRES_PASSWORD=test -e POSTGRES_DB=syncai_test -p 55432:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test npm test
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import { createApp } from '../src/app.js'
import { createAssistant } from '../src/assistant.js'
import { CASE_SCHEMA, CASE_SCHEMA_V2, CASE_SCHEMA_V4, CASE_SCHEMA_V7, CASE_SCHEMA_V8, CASE_SCHEMA_V9, createCaseStore } from '../src/cases.js'
import { createDutyStore } from '../src/dutyStore.js'
import {
  CASE_EMAIL_INTAKE_FOUNDATION_SQL, PLANNING_DUTY_CASE_LINK_SQL,
  createPool, createUserStore, getMigrationStatus, migrate, MIGRATIONS, verifySchema,
} from '../src/db.js'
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
    await pool.query('TRUNCATE user_notification_reads, whatsapp_webhook_events, case_whatsapp_drafts, case_whatsapp_messages, case_evidence_revisions, case_evidence_files, case_event_revisions, case_history, case_events, case_evidence, case_checkpoints, case_blockers, case_contacts, cases, case_email_intake_audit, case_email_intake, team_memberships, teams, activity, users CASCADE')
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
    const res = await migrate(pool)
    assert.deepEqual(res.applied, [])
    assert.equal(res.skipped.length, 14)
    assert.deepEqual(await q('SELECT version, name FROM schema_migrations ORDER BY version'), MIGRATIONS.map(({ version, name }) => ({ version, name })))
    assert.deepEqual(MIGRATIONS.map(({ version, name }) => ({ version, name })), [
      { version: 1, name: 'case_action_centre_v1' },
      { version: 2, name: 'activity_event_idempotency' },
      { version: 3, name: 'case_action_centre_v2_crud' },
      { version: 4, name: 'whatsapp_communication_intelligence' },
      { version: 5, name: 'planning_duty_case_link' },
      { version: 6, name: 'case_email_intake_foundation' },
      { version: 7, name: 'case_action_centre_v3_complete_crud' },
      { version: 8, name: 'whatsapp_persistent_conversation_routing' },
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    assert.equal((await q('SELECT count(*)::int AS n FROM users'))[0].n, 9)

    // Verify all required V7/V8/V9 schema objects and V6 intake tables physically exist
    const requiredObjs = await q(`
      SELECT
        to_regclass('public.case_evidence_revisions') IS NOT NULL AS ev_rev,
        to_regclass('public.case_event_revisions') IS NOT NULL AS event_rev,
        to_regclass('public.case_whatsapp_drafts') IS NOT NULL AS wa_drafts,
        to_regclass('public.whatsapp_conversation_routes') IS NOT NULL AS wa_routes,
        to_regclass('public.case_whatsapp_message_reads') IS NOT NULL AS wa_reads,
        to_regclass('public.whatsapp_org_settings') IS NOT NULL AS wa_org_settings,
        to_regclass('public.case_email_intake') IS NOT NULL AS email_intake,
        to_regclass('public.case_email_intake_audit') IS NOT NULL AS email_audit
    `)
    assert.deepEqual(requiredObjs[0], {
      ev_rev: true, event_rev: true, wa_drafts: true, wa_routes: true,
      wa_reads: true, wa_org_settings: true, email_intake: true, email_audit: true,
    })
    const cols = await q(`
      SELECT table_name || '.' || column_name AS col
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (table_name, column_name) IN (
          ('cases', 'cancelled_at'),
          ('case_checkpoints', 'responsible_party'),
          ('case_evidence', 'current_revision'),
          ('case_events', 'withdrawn_at'),
          ('case_contacts', 'active'),
          ('case_whatsapp_messages', 'retry_of_message_id'),
          ('case_whatsapp_messages', 'sender_role'),
          ('case_whatsapp_messages', 'send_method')
        )
      ORDER BY 1
    `)
    assert.deepEqual(cols.map((r) => r.col), [
      'case_checkpoints.responsible_party',
      'case_contacts.active',
      'case_events.withdrawn_at',
      'case_evidence.current_revision',
      'case_whatsapp_messages.retry_of_message_id',
      'case_whatsapp_messages.send_method',
      'case_whatsapp_messages.sender_role',
      'cases.cancelled_at',
    ])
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

  // ---- V5 CRUD Completion: Cancel/Reinstate, Revisions, Reopen/Reinstate, Contact Deactivate, Audit Immutability ----
  test('cancel/void and reinstate preserve records, enforce safety gates, and exclude cancelled cases from active workload', async () => {
    // Officer cannot cancel; critical safety case with active mandatory inspection cannot be cancelled
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/cancel`, { reason: 'Duplicate' })).status, 403)
    const createdCrit = await call('mgrA', 'POST', '/cases', draft({
      title: 'Critical gas smell report', urgency: 'critical', ownerId: ids.offA,
    }))
    assert.equal(createdCrit.status, 201)
    const critId = createdCrit.body.id
    await call('mgrA', 'POST', `/cases/${critId}/checkpoints`, {
      kind: 'inspection', title: 'Safety site inspection', requiredForClosure: true, requiresManager: true,
    })
    assert.equal((await call('mgrA', 'POST', `/cases/${critId}/cancel`, { reason: 'Skip safety' })).status, 409)

    // Regular open duplicate case CAN be cancelled with mandatory reason and preserves notes
    await call('offA', 'POST', `/cases/${ids.A1}/notes`, { text: 'Duplicate report note preserved' })
    assert.equal((await call('mgrA', 'POST', `/cases/${ids.A1}/cancel`, {})).status, 400)
    const cancelled = await call('mgrA', 'POST', `/cases/${ids.A1}/cancel`, { reason: 'Duplicate report merged into CAS-2026-0002' })
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.stage, 'cancelled')
    assert.ok(cancelled.body.cancelledAt)
    assert.equal(cancelled.body.timeline.length, 2)

    const activeList = (await call('mgrA', 'GET', '/cases')).body
    assert.ok(!activeList.cases.some((c) => c.id === ids.A1))
    assert.equal(activeList.cancelledCount, 1)
    const cancelledList = (await call('mgrA', 'GET', '/cases?archived=cancelled')).body
    assert.deepEqual(cancelledList.cases.map((c) => c.id), [ids.A1])

    // Mutations rejected while cancelled; manager can reinstate
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/notes`, { text: 'Blocked' })).status, 409)
    const reinstated = await call('mgrA', 'POST', `/cases/${ids.A1}/reinstate`, { reason: 'Resident confirmed separate location' })
    assert.equal(reinstated.status, 200)
    assert.equal(reinstated.body.stage, 'open')
    assert.equal(reinstated.body.cancelledAt, null)
  })

  test('notes, manual comms, blockers, checkpoints, and verified evidence preserve full revision & audit history', async () => {
    const nRes = await call('offA', 'POST', `/cases/${ids.A1}/notes`, { text: 'Initial inspection finding' })
    const noteId = nRes.body.timeline.at(-1).id
    // Another member cannot edit or withdraw offA note; manager correction requires reason
    assert.equal((await call('offA2', 'PATCH', `/cases/${ids.A1}/notes/${noteId}`, { text: 'Tamper' })).status, 404)
    assert.equal((await call('mgrA', 'PATCH', `/cases/${ids.A1}/notes/${noteId}`, { text: 'No reason correction' })).status, 400)
    const nEdit = await call('mgrA', 'PATCH', `/cases/${ids.A1}/notes/${noteId}`, { text: 'Corrected finding: Level 4 corridor', reason: 'Corrected floor number' })
    assert.equal(nEdit.status, 200)
    assert.equal(nEdit.body.timeline.at(-1).revisionCount, 2)
    assert.equal(nEdit.body.timeline.at(-1).revisions.length, 2)
    const nWithdraw = await call('mgrA', 'POST', `/cases/${ids.A1}/notes/${noteId}/withdraw`, { reason: 'Posted under wrong block' })
    assert.equal(nWithdraw.status, 200)
    assert.ok(nWithdraw.body.timeline.at(-1).withdrawnAt)

    // Manual communication log correction and void
    const cAdd = await call('offA', 'POST', `/cases/${ids.A1}/communications`, {
      channel: 'Phone', direction: 'inbound', party: 'Resident Mdm Lim', summary: 'Reported damp ceiling',
    })
    const commId = cAdd.body.communications.at(-1).id
    const cEdit = await call('offA', 'PATCH', `/cases/${ids.A1}/communications/${commId}`, {
      summary: 'Reported damp bathroom ceiling near stack 4', reason: 'Added exact stack location',
    })
    assert.equal(cEdit.status, 200)
    assert.equal(cEdit.body.communications.at(-1).revisions.length, 2)
    const cVoid = await call('mgrA', 'POST', `/cases/${ids.A1}/communications/${commId}/void`, { reason: 'Wrong case log' })
    assert.equal(cVoid.status, 200)
    assert.ok(cVoid.body.communications.at(-1).withdrawnAt)

    // Blocker reopen & reinstate
    const bAdd = await call('offA', 'POST', `/cases/${ids.A1}/blockers`, { title: 'Scaffold permit needed', partyType: 'agency', responsibleParty: 'LTA' })
    const bId = bAdd.body.blockers.at(-1).id
    await call('offA', 'POST', `/cases/${ids.A1}/blockers/${bId}/resolve`, { resolutionNote: 'Permit approved' })
    const bReopen = await call('mgrA', 'POST', `/cases/${ids.A1}/blockers/${bId}/reopen`, { reason: 'Permit expired before crane arrival' })
    assert.equal(bReopen.status, 200)
    assert.equal(bReopen.body.blockers.find((b) => b.id === bId).resolved, false)
    await call('mgrA', 'POST', `/cases/${ids.A1}/blockers/${bId}/withdraw`, { reason: 'Duplicate blocker' })
    const bReinstate = await call('mgrA', 'POST', `/cases/${ids.A1}/blockers/${bId}/reinstate`, { reason: 'Still active' })
    assert.equal(bReinstate.status, 200)
    assert.equal(bReinstate.body.blockers.find((b) => b.id === bId).withdrawnAt, null)

    // Evidence verified replacement creates Revision 2 and resets to pending_review
    const png1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04])
    const png2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x05, 0x06, 0x07, 0x08])
    const fd1 = new FormData()
    fd1.append('title', 'Ceiling photo')
    fd1.append('type', 'Photo')
    fd1.append('requiredForClosure', 'true')
    fd1.append('file', new Blob([png1], { type: 'image/png' }), 'rev1.png')
    const ev1 = await call('offA', 'POST', `/cases/${ids.A1}/evidence`, fd1)
    const evId = ev1.body.evidence[0].id
    await call('mgrA', 'POST', `/cases/${ids.A1}/evidence/${evId}/verify`, { decision: 'verify' })
    const fd2 = new FormData()
    fd2.append('file', new Blob([png2], { type: 'image/png' }), 'rev2.png')
    assert.equal((await call('offA', 'POST', `/cases/${ids.A1}/evidence/${evId}/file`, fd2)).status, 400)
    fd2.append('reason', 'Higher-resolution daylight retake requested by supervisor')
    const ev2 = await call('offA', 'POST', `/cases/${ids.A1}/evidence/${evId}/file`, fd2)
    assert.equal(ev2.status, 200)
    assert.equal(ev2.body.evidence[0].status, 'pending_review')
    assert.equal(ev2.body.evidence[0].currentRevision, 2)
    assert.equal(ev2.body.evidence[0].revisions.length, 2)
    assert.deepEqual((await call('offA', 'GET', `/cases/${ids.A1}/evidence/${evId}/file?revision=1`)).buffer, png1)

    // Contacts: agency, deactivate & reactivate never auto-grants consent, drafts save/discard
    const agency = await call('offA', 'POST', `/cases/${ids.A1}/contacts`, {
      name: 'PUB Officer', contactType: 'agency', roleLabel: 'Water Ops', phone: '+6598887777', consentStatus: 'granted', whatsappEligible: true,
    })
    assert.equal(agency.status, 201)
    const cid = agency.body.contact.id
    const deact = await call('offA', 'POST', `/cases/${ids.A1}/contacts/${cid}/deactivate`, { reason: 'Officer rotated' })
    assert.equal(deact.status, 200)
    assert.equal(deact.body.contact.active, false)
    assert.equal(deact.body.contact.whatsappEligible, false)
    const react = await call('offA', 'POST', `/cases/${ids.A1}/contacts/${cid}/reactivate`, { reason: 'Reassigned to sector' })
    assert.equal(react.status, 200)
    assert.equal(react.body.contact.active, true)
    assert.equal(react.body.contact.whatsappEligible, false)

    // Audit history cannot be edited or deleted via any route
    assert.equal((await call('mgrA', 'DELETE', `/cases/${ids.A1}`)).status, 405)
    assert.equal((await call('mgrA', 'DELETE', `/cases/${ids.A1}/history`)).status, 404)
  })

  test('upgrades an existing V6 PostgreSQL database cleanly to V7 preserving data and detects version-name collisions', async () => {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')

    // Recreate a simulated Railway V6 database state (baseline + duties + V1..V4 + V5 planning + V6 email intake + existing rows)
    await pool.query(`
      CREATE TABLE users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id TEXT NOT NULL, object_id TEXT NOT NULL,
        email TEXT, display_name TEXT, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_active_at TIMESTAMPTZ, UNIQUE (tenant_id, object_id)
      );
      CREATE TABLE activity (
        id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID REFERENCES users (id) ON DELETE SET NULL, action TEXT NOT NULL,
        target_id UUID REFERENCES users (id) ON DELETE SET NULL, details JSONB NOT NULL DEFAULT '{}'
      );
      CREATE TABLE teams (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by UUID REFERENCES users (id) ON DELETE SET NULL
      );
      CREATE TABLE team_memberships (
        team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('manager', 'member')),
        added_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (team_id, user_id)
      );
      CREATE TABLE duties (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE schema_migrations (
        version INT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `)
    await pool.query(CASE_SCHEMA)
    await pool.query('ALTER TABLE activity ADD COLUMN IF NOT EXISTS event_id UUID; CREATE UNIQUE INDEX IF NOT EXISTS activity_event_once ON activity (actor_id, action, event_id)')
    await pool.query(CASE_SCHEMA_V2)
    await pool.query(CASE_SCHEMA_V4)
    await pool.query(PLANNING_DUTY_CASE_LINK_SQL)
    await pool.query(CASE_EMAIL_INTAKE_FOUNDATION_SQL)
    await pool.query(`
      INSERT INTO schema_migrations (version, name) VALUES
        (1, 'case_action_centre_v1'),
        (2, 'activity_event_idempotency'),
        (3, 'case_action_centre_v2_crud'),
        (4, 'whatsapp_communication_intelligence'),
        (5, 'planning_duty_case_link'),
        (6, 'case_email_intake_foundation')
    `)

    // Seed existing data before V7 upgrade
    const uId = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', 'u', 'u@test', 'User', 'manager', 'active') RETURNING id`))[0].id
    const tmId = (await q(`INSERT INTO teams (name) VALUES ('Planning Team') RETURNING id`))[0].id
    const cId = (await q(`INSERT INTO cases (number, team_id, owner_id, title, urgency, stage) VALUES ('CAS-V6-1', $1, $2, 'Pre-V7 case', 'high', 'in_progress') RETURNING id`, [tmId, uId]))[0].id
    await q(`INSERT INTO duties (title, case_id) VALUES ('Inspect lift', $1)`, [cId])
    await q(`INSERT INTO case_email_intake (source_mailbox, message_id, subject, body_text, received_at, team_id, extraction) VALUES ('ops@tc.test', 'msg-1', 'Subj', 'Body', now(), $1, '{}'::jsonb)`, [tmId])
    const evId = (await q(`INSERT INTO case_evidence (case_id, title, file_name, status, uploaded_by) VALUES ($1, 'Legacy Photo', 'legacy.png', 'verified', 'User') RETURNING id`, [cId]))[0].id
    await q(`INSERT INTO case_evidence_files (evidence_id, content_type, size_bytes, sha256, data) VALUES ($1, 'image/png', 4, 'abcd', '\\x89504e47'::bytea)`, [evId])

    // Verify status detects pending V7 + V8 + V9 with ZERO conflicts before migrating
    const preStatus = await getMigrationStatus(pool)
    assert.deepEqual(preStatus.conflicts, [])
    assert.deepEqual(preStatus.pending, [
      { version: 7, name: 'case_action_centre_v3_complete_crud' },
      { version: 8, name: 'whatsapp_persistent_conversation_routing' },
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await assert.rejects(verifySchema(pool), /Pending migrations: 7 case_action_centre_v3_complete_crud, 8 whatsapp_persistent_conversation_routing, 9 whatsapp_shared_collaboration_v9, 10 planning_duty_case_link_repair, 11 whatsapp_message_ordering_and_attribution_v11/)

    // Apply upgrade: skips V1..V6, applies V7..V11 cleanly
    const res = await migrate(pool, { maxRetries: 1 })
    assert.equal(res.skipped.length, 6)
    assert.deepEqual(res.applied, [
      { version: 7, name: 'case_action_centre_v3_complete_crud' },
      { version: 8, name: 'whatsapp_persistent_conversation_routing' },
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await verifySchema(pool)

    // Existing records across planning, email intake & cases survive, and legacy evidence backfills to rev 1
    assert.equal((await q(`SELECT case_id FROM duties WHERE case_id = $1`, [cId])).length, 1)
    assert.equal((await q(`SELECT message_id FROM case_email_intake`))[0].message_id, 'msg-1')
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_evidence_revisions WHERE evidence_id = $1`, [evId]))[0].n, 1)

    // Version conflict detection: corrupt V5 name in ledger -> both verifySchema & migrate fail explicitly without skipping!
    await pool.query(`UPDATE schema_migrations SET name = 'wrong_migration_name' WHERE version = 5`)
    await assert.rejects(verifySchema(pool), /Migration conflicts: version 5 is recorded in schema_migrations as "wrong_migration_name" but code registers "planning_duty_case_link"/)
    await assert.rejects(migrate(pool, { maxRetries: 1 }), /Migration version conflict detected: version 5/)
    await pool.query(`UPDATE schema_migrations SET name = 'planning_duty_case_link' WHERE version = 5`)
    await verifySchema(pool)
  })

  test('upgrades an existing V7 PostgreSQL database cleanly to V8 preserving cases, contacts, WhatsApp messages and audit records idempotently', async () => {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')

    // Recreate an exact Railway V7 database state with existing operational data before V8 runs
    await pool.query(`
      CREATE TABLE users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id TEXT NOT NULL, object_id TEXT NOT NULL,
        email TEXT, display_name TEXT, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_active_at TIMESTAMPTZ, UNIQUE (tenant_id, object_id)
      );
      CREATE TABLE activity (
        id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID REFERENCES users (id) ON DELETE SET NULL, action TEXT NOT NULL,
        target_id UUID REFERENCES users (id) ON DELETE SET NULL, details JSONB NOT NULL DEFAULT '{}'
      );
      CREATE TABLE teams (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by UUID REFERENCES users (id) ON DELETE SET NULL
      );
      CREATE TABLE team_memberships (
        team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('manager', 'member')),
        added_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (team_id, user_id)
      );
      CREATE TABLE duties (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE schema_migrations (
        version INT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `)
    await pool.query(CASE_SCHEMA)
    await pool.query('ALTER TABLE activity ADD COLUMN IF NOT EXISTS event_id UUID; CREATE UNIQUE INDEX IF NOT EXISTS activity_event_once ON activity (actor_id, action, event_id)')
    await pool.query(CASE_SCHEMA_V2)
    await pool.query(CASE_SCHEMA_V4)
    await pool.query(PLANNING_DUTY_CASE_LINK_SQL)
    await pool.query(CASE_EMAIL_INTAKE_FOUNDATION_SQL)
    await pool.query(CASE_SCHEMA_V7)
    await pool.query(`
      INSERT INTO schema_migrations (version, name) VALUES
        (1, 'case_action_centre_v1'),
        (2, 'activity_event_idempotency'),
        (3, 'case_action_centre_v2_crud'),
        (4, 'whatsapp_communication_intelligence'),
        (5, 'planning_duty_case_link'),
        (6, 'case_email_intake_foundation'),
        (7, 'case_action_centre_v3_complete_crud')
    `)

    // Seed pre-V8 operational records: users, cases, contacts, WhatsApp messages (matched & unmatched), webhook events, drafts, and audit logs
    const mgrId = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', 'v7-mgr', 'mgr@test', 'Manager V7', 'manager', 'active') RETURNING id`))[0].id
    const tmId = (await q(`INSERT INTO teams (name) VALUES ('V7 Ops Team') RETURNING id`))[0].id
    await q(`INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, 'manager')`, [tmId, mgrId])
    const activeCaseId = (await q(`
      INSERT INTO cases (number, team_id, owner_id, title, urgency, stage)
      VALUES ('CAS-V7-1', $1, $2, 'Active water leak case', 'high', 'in_progress') RETURNING id
    `, [tmId, mgrId]))[0].id
    const cancelledCaseId = (await q(`
      INSERT INTO cases (number, team_id, owner_id, title, urgency, stage, cancelled_at, cancelled_by, cancel_reason, pre_cancel_stage)
      VALUES ('CAS-V7-2', $1, $2, 'Duplicate leak report', 'medium', 'cancelled', now(), $2, 'Merged duplicate', 'open') RETURNING id
    `, [tmId, mgrId]))[0].id
    const contactId = (await q(`
      INSERT INTO case_contacts (case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status, active)
      VALUES ($1, 'Mdm Tan', 'resident', '+6591112222', true, 'granted', true) RETURNING id
    `, [activeCaseId]))[0].id
    const msgOutId = (await q(`
      INSERT INTO case_whatsapp_messages (case_id, contact_id, direction, message_mode, body, status, match_status, provider_message_id, to_phone_e164, sender_user_id, sender_label)
      VALUES ($1, $2, 'outbound', 'freeform', 'Plumber dispatched at 2pm', 'delivered', 'matched', 'wamid.pre_v8_out', '+6591112222', $3, 'Manager V7') RETURNING id
    `, [activeCaseId, contactId, mgrId]))[0].id
    const msgInId = (await q(`
      INSERT INTO case_whatsapp_messages (case_id, contact_id, direction, message_mode, body, status, match_status, provider_message_id, from_phone_e164)
      VALUES ($1, $2, 'inbound', 'inbound', 'Thank you officer', 'received', 'matched', 'wamid.pre_v8_in', '+6591112222') RETURNING id
    `, [activeCaseId, contactId]))[0].id
    const msgUnmatchedId = (await q(`
      INSERT INTO case_whatsapp_messages (case_id, contact_id, direction, message_mode, body, status, match_status, candidate_case_ids, provider_message_id, from_phone_e164)
      VALUES (NULL, NULL, 'inbound', 'inbound', 'Which block is this?', 'received', 'unmatched', ARRAY[$1::uuid], 'wamid.pre_v8_unmatched', '+6593334444') RETURNING id
    `, [activeCaseId]))[0].id
    await q(`
      INSERT INTO case_whatsapp_drafts (case_id, contact_id, mode, body, updated_by, updated_by_label)
      VALUES ($1, $2, 'freeform', 'Saved draft text before V8', $3, 'Manager V7')
    `, [activeCaseId, contactId, mgrId])
    await q(`
      INSERT INTO whatsapp_webhook_events (dedup_key, event_type, provider_message_id, processing_status)
      VALUES ('pre_v8_evt', 'message', 'wamid.pre_v8_in', 'processed')
    `)
    await q(`
      INSERT INTO case_history (case_id, actor_id, actor_label, action, field, before_value, after_value, reason)
      VALUES ($1, $2, 'Manager V7', 'case_created', 'stage', NULL, 'in_progress', 'Initial pre-V8 audit')
    `, [activeCaseId, mgrId])
    await q(`
      INSERT INTO activity (actor_id, action, target_id, details)
      VALUES ($1, 'case_whatsapp_sent', $1, '{"caseNumber":"CAS-V7-1"}'::jsonb)
    `, [mgrId])

    // Before V8: getMigrationStatus reports only V8 + V9 pending with zero conflicts, and verifySchema rejects cleanly
    const preStatus = await getMigrationStatus(pool)
    assert.deepEqual(preStatus.conflicts, [])
    assert.equal(preStatus.applied.length, 7)
    assert.deepEqual(preStatus.pending, [
      { version: 8, name: 'whatsapp_persistent_conversation_routing' },
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await assert.rejects(
      verifySchema(pool),
      /Pending migrations: 8 whatsapp_persistent_conversation_routing, 9 whatsapp_shared_collaboration_v9, 10 planning_duty_case_link_repair, 11 whatsapp_message_ordering_and_attribution_v11/,
    )

    // Upgrade V7 -> V11
    const firstRun = await migrate(pool, { maxRetries: 1 })
    assert.equal(firstRun.skipped.length, 7)
    assert.deepEqual(firstRun.applied, [
      { version: 8, name: 'whatsapp_persistent_conversation_routing' },
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await verifySchema(pool)

    // Verify all seeded pre-V8 records survived intact + default V8 columns backfilled safely
    assert.equal((await q(`SELECT count(*)::int AS n FROM cases`))[0].n, 2)
    assert.equal((await q(`SELECT stage, cancel_reason FROM cases WHERE id = $1`, [cancelledCaseId]))[0].cancel_reason, 'Merged duplicate')
    assert.deepEqual(
      (await q(`SELECT name, phone_e164, consent_status, whatsapp_eligible, active FROM case_contacts WHERE id = $1`, [contactId]))[0],
      { name: 'Mdm Tan', phone_e164: '+6591112222', consent_status: 'granted', whatsapp_eligible: true, active: true },
    )
    const preservedMsgs = await q(`
      SELECT id, case_id, body, status, match_status, candidate_case_ids, business_phone_number_id, business_phone_e164
      FROM case_whatsapp_messages ORDER BY created_at, id
    `)
    assert.equal(preservedMsgs.length, 3)
    const byId = new Map(preservedMsgs.map((r) => [r.id, r]))
    assert.equal(byId.get(msgOutId).body, 'Plumber dispatched at 2pm')
    assert.equal(byId.get(msgOutId).business_phone_number_id, 'default')
    assert.equal(byId.get(msgOutId).business_phone_e164, null)
    assert.equal(byId.get(msgInId).status, 'received')
    assert.equal(byId.get(msgUnmatchedId).match_status, 'unmatched')
    assert.deepEqual(byId.get(msgUnmatchedId).candidate_case_ids, [activeCaseId])
    assert.equal((await q(`SELECT body FROM case_whatsapp_drafts WHERE case_id = $1`, [activeCaseId]))[0].body, 'Saved draft text before V8')
    assert.equal((await q(`SELECT processing_status FROM whatsapp_webhook_events WHERE dedup_key = 'pre_v8_evt'`))[0].processing_status, 'processed')
    assert.equal((await q(`SELECT reason FROM case_history WHERE case_id = $1`, [activeCaseId]))[0].reason, 'Initial pre-V8 audit')
    assert.equal((await q(`SELECT action FROM activity WHERE actor_id = $1`, [mgrId]))[0].action, 'case_whatsapp_sent')

    // Verify trigger & routing table exist and work cleanly
    const [triggerRow] = await q(`
      SELECT t.tgname FROM pg_trigger t
      WHERE t.tgrelid = 'case_whatsapp_messages'::regclass AND t.tgname = 'trg_case_whatsapp_messages_notify' AND NOT t.tgisinternal
    `)
    assert.equal(triggerRow.tgname, 'trg_case_whatsapp_messages_notify')
    await q(`
      INSERT INTO whatsapp_conversation_routes (sender_phone_e164, business_phone_number_id, case_id, contact_id, assigned_by)
      VALUES ('+6591112222', 'default', $1, $2, $3)
    `, [activeCaseId, contactId, mgrId])

    // Verify subsequent runs are strictly idempotent (zero re-applied migrations, direct V8/V9 SQL re-runnable, zero data mutation)
    const secondRun = await migrate(pool, { maxRetries: 1 })
    assert.deepEqual(secondRun.applied, [])
    assert.equal(secondRun.skipped.length, 14)
    await pool.query(CASE_SCHEMA_V8)
    await pool.query(CASE_SCHEMA_V9)
    await verifySchema(pool)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_whatsapp_messages`))[0].n, 3)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_history`))[0].n, 1)
    assert.equal((await q(`SELECT count(*)::int AS n FROM activity`))[0].n, 1)
    assert.equal((await q(`SELECT count(*)::int AS n FROM whatsapp_conversation_routes`))[0].n, 1)
  })

  test('upgrades an existing V8 PostgreSQL database cleanly to V9 preserving records and backfilling per-user reads and attribution idempotently', async () => {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')

    // Recreate exact V8 Railway schema state BEFORE V9 exists
    await pool.query(`
      CREATE TABLE users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id TEXT NOT NULL, object_id TEXT NOT NULL,
        email TEXT, display_name TEXT, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_active_at TIMESTAMPTZ, UNIQUE (tenant_id, object_id)
      );
      CREATE TABLE activity (
        id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID REFERENCES users (id) ON DELETE SET NULL, action TEXT NOT NULL,
        target_id UUID REFERENCES users (id) ON DELETE SET NULL, details JSONB NOT NULL DEFAULT '{}'
      );
      CREATE TABLE teams (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by UUID REFERENCES users (id) ON DELETE SET NULL
      );
      CREATE TABLE team_memberships (
        team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('manager', 'member')),
        added_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (team_id, user_id)
      );
      CREATE TABLE duties (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE schema_migrations (
        version INT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `)
    await pool.query(CASE_SCHEMA)
    await pool.query('ALTER TABLE activity ADD COLUMN IF NOT EXISTS event_id UUID; CREATE UNIQUE INDEX IF NOT EXISTS activity_event_once ON activity (actor_id, action, event_id)')
    await pool.query(CASE_SCHEMA_V2)
    await pool.query(CASE_SCHEMA_V4)
    await pool.query(PLANNING_DUTY_CASE_LINK_SQL)
    await pool.query(CASE_EMAIL_INTAKE_FOUNDATION_SQL)
    await pool.query(CASE_SCHEMA_V7)
    await pool.query(CASE_SCHEMA_V8)
    await pool.query(`
      INSERT INTO schema_migrations (version, name) VALUES
        (1, 'case_action_centre_v1'),
        (2, 'activity_event_idempotency'),
        (3, 'case_action_centre_v2_crud'),
        (4, 'whatsapp_communication_intelligence'),
        (5, 'planning_duty_case_link'),
        (6, 'case_email_intake_foundation'),
        (7, 'case_action_centre_v3_complete_crud'),
        (8, 'whatsapp_persistent_conversation_routing')
    `)

    // Seed pre-V9 data (manager read one inbound message; officer has unread; outbound from manager)
    const mgrId = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', 'v8-mgr', 'mgr@test', 'Manager V8', 'manager', 'active') RETURNING id`))[0].id
    const offId = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', 'v8-off', 'off@test', 'Officer V8', 'member', 'active') RETURNING id`))[0].id
    const tmId = (await q(`INSERT INTO teams (name) VALUES ('V8 Team') RETURNING id`))[0].id
    await q(`INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, 'manager'), ($1, $3, 'member')`, [tmId, mgrId, offId])
    const cId = (await q(`INSERT INTO cases (number, team_id, owner_id, title, urgency, stage) VALUES ('CAS-V8-1', $1, $2, 'Lift leak', 'high', 'in_progress') RETURNING id`, [tmId, offId]))[0].id
    const ctId = (await q(`INSERT INTO case_contacts (case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status) VALUES ($1, 'Mrs Lim', 'resident', '+6592223333', true, 'granted') RETURNING id`, [cId]))[0].id
    const inReadByMgrId = (await q(`
      INSERT INTO case_whatsapp_messages (case_id, contact_id, direction, message_mode, body, status, match_status, provider_message_id, from_phone_e164, staff_read_at, staff_read_by)
      VALUES ($1, $2, 'inbound', 'inbound', 'Legacy read inbound', 'received', 'matched', 'wamid.v8.in', '+6592223333', now(), $3) RETURNING id
    `, [cId, ctId, mgrId]))[0].id
    const outLegacyId = (await q(`
      INSERT INTO case_whatsapp_messages (case_id, contact_id, direction, message_mode, body, status, match_status, provider_message_id, to_phone_e164, sender_user_id, sender_label)
      VALUES ($1, $2, 'outbound', 'freeform', 'Legacy outbound reply', 'delivered', 'matched', 'wamid.v8.out', '+6592223333', $3, 'Manager V8') RETURNING id
    `, [cId, ctId, mgrId]))[0].id
    await q(`INSERT INTO case_history (case_id, actor_id, actor_label, action, field, before_value, after_value, reason) VALUES ($1, $2, 'Manager V8', 'case_created', 'stage', NULL, 'in_progress', 'Pre-V9 history')`, [cId, mgrId])

    // Before V9: only V9 pending, verifySchema rejects cleanly
    const preStatus = await getMigrationStatus(pool)
    assert.deepEqual(preStatus.conflicts, [])
    assert.equal(preStatus.applied.length, 8)
    assert.deepEqual(preStatus.pending, [
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await assert.rejects(
      verifySchema(pool),
      (err) => {
        for (const token of [
          'case_whatsapp_message_reads',
          'whatsapp_org_settings',
          'planning_email_imports',
          'planning_email_import_sources',
          'planning_email_imports.duplicate_review',
          'duty_progress.travel',
          'case_whatsapp_messages.sender_role',
          'case_whatsapp_messages.send_method',
          'case_whatsapp_messages.event_seq',
          'Pending migrations: 9 whatsapp_shared_collaboration_v9, 10 planning_duty_case_link_repair, 11 whatsapp_message_ordering_and_attribution_v11, 12 planning_email_imports, 13 planning_email_duplicate_review, 14 planning_progress_travel_snapshot',
        ]) {
          assert.ok(err.message.includes(token), `expected ${token} in ${err.message}`)
        }
        return true
      },
    )

    // Apply V8 -> V11 upgrade
    const upRes = await migrate(pool, { maxRetries: 1 })
    assert.equal(upRes.skipped.length, 8)
    assert.deepEqual(upRes.applied, [
      { version: 9, name: 'whatsapp_shared_collaboration_v9' },
      { version: 10, name: 'planning_duty_case_link_repair' },
      { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
      { version: 12, name: 'planning_email_imports' },
      { version: 13, name: 'planning_email_duplicate_review' },
      { version: 14, name: 'planning_progress_travel_snapshot' },
    ])
    await verifySchema(pool)

    // Data preserved + legacy read backfilled ONLY for Manager V8 (not Officer V8!) + sender_role/send_method backfilled accurately
    assert.equal((await q(`SELECT count(*)::int AS n FROM cases`))[0].n, 1)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_history`))[0].n, 1)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_whatsapp_message_reads WHERE message_id = $1 AND user_id = $2`, [inReadByMgrId, mgrId]))[0].n, 1)
    assert.equal((await q(`SELECT count(*)::int AS n FROM case_whatsapp_message_reads WHERE message_id = $1 AND user_id = $2`, [inReadByMgrId, offId]))[0].n, 0)
    const [inMeta] = await q(`SELECT sender_role, send_method FROM case_whatsapp_messages WHERE id = $1`, [inReadByMgrId])
    assert.deepEqual(inMeta, { sender_role: null, send_method: 'inbound' })
    const [outMeta] = await q(`SELECT sender_role, send_method FROM case_whatsapp_messages WHERE id = $1`, [outLegacyId])
    assert.deepEqual(outMeta, { sender_role: 'manager', send_method: 'manual' })
    assert.equal((await q(`SELECT id FROM whatsapp_org_settings WHERE id = 'default'`))[0].id, 'default')

    // Subsequent runs strictly idempotent
    const secondRun = await migrate(pool, { maxRetries: 1 })
    assert.deepEqual(secondRun.applied, [])
    assert.equal(secondRun.skipped.length, 14)
    await pool.query(CASE_SCHEMA_V9)
    await verifySchema(pool)
  })

  test('V5/V10 schema-aware duties migration respects search_path, repairs missing case_id, and never records success when duties is missing', async (t) => {
    const schemaA = 'mig_a_' + randomUUID().replaceAll('-', '')
    const schemaB = 'mig_b_' + randomUUID().replaceAll('-', '')
    await pool.query(`CREATE SCHEMA ${schemaA}; CREATE SCHEMA ${schemaB}`)
    t.after(async () => {
      await pool.query(`DROP SCHEMA IF EXISTS ${schemaA} CASCADE; DROP SCHEMA IF EXISTS ${schemaB} CASCADE`)
    })

    const urlA = new URL(url)
    urlA.searchParams.set('options', `-c search_path=${schemaA}`)
    const poolA = createPool(urlA.href)
    const urlB = new URL(url)
    urlB.searchParams.set('options', `-c search_path=${schemaB},${schemaA}`)
    const poolB = createPool(urlB.href)
    t.after(async () => {
      await poolA.end()
      await poolB.end()
    })

    // 1. Fresh non-public schemaA: V1..V10 apply cleanly and duties.case_id + index exist
    await migrate(poolA, { maxRetries: 1 })
    await verifySchema(poolA)
    const { rows: colA } = await poolA.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'duties' AND column_name = 'case_id'`,
      [schemaA],
    )
    assert.equal(colA.length, 1)

    // 2. If schemaB has cases & schema_migrations (at V4) WITHOUT duties, even with schemaA on search_path,
    // V5 must NOT touch schemaA.duties and must NOT record V5 as applied in schemaB.
    await poolB.query(`
      CREATE TABLE ${schemaB}.users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id TEXT NOT NULL, object_id TEXT NOT NULL, email TEXT, display_name TEXT, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_active_at TIMESTAMPTZ);
      CREATE TABLE ${schemaB}.teams (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by UUID);
      CREATE TABLE ${schemaB}.activity (id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), actor_id UUID, action TEXT NOT NULL, target_id UUID, details JSONB NOT NULL DEFAULT '{}');
      CREATE TABLE ${schemaB}.schema_migrations (version INT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
    `)
    await poolB.query(CASE_SCHEMA)
    await assert.rejects(
      poolB.query(PLANNING_DUTY_CASE_LINK_SQL),
      new RegExp(`duties table is missing in schema ${schemaB}`),
    )

    // 3. Simulate a legacy DB in schemaB where V5 was previously recorded without duties.case_id, upgrading to V11 repairs it.
    await poolB.query(`CREATE TABLE ${schemaB}.duties (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`)
    await poolB.query('ALTER TABLE activity ADD COLUMN IF NOT EXISTS event_id UUID; CREATE UNIQUE INDEX IF NOT EXISTS activity_event_once ON activity (actor_id, action, event_id)')
    await poolB.query(CASE_SCHEMA_V2)
    await poolB.query(CASE_SCHEMA_V4)
    await poolB.query(`INSERT INTO ${schemaB}.schema_migrations (version, name) VALUES (1, 'case_action_centre_v1'), (2, 'activity_event_idempotency'), (3, 'case_action_centre_v2_crud'), (4, 'whatsapp_communication_intelligence'), (5, 'planning_duty_case_link')`)
    await migrate(poolB, { maxRetries: 1 })
    await verifySchema(poolB)
    const { rows: colB } = await poolB.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'duties' AND column_name = 'case_id'`,
      [schemaB],
    )
    assert.equal(colB.length, 1)
  })

  test('QA-04: hydrates authorised linked Category B planning duties with team/officer RBAC and computed status', async (t) => {
    const qaSchema = 'qa04_' + randomUUID().replaceAll('-', '')
    await pool.query(`CREATE SCHEMA ${qaSchema}`)
    const qaUrl = new URL(url)
    qaUrl.searchParams.set('options', `-c search_path=${qaSchema}`)
    const qaPool = createPool(qaUrl.href)
    t.after(async () => {
      await qaPool.end()
      await pool.query(`DROP SCHEMA IF EXISTS ${qaSchema} CASCADE`)
    })
    await migrate(qaPool, { maxRetries: 1 })

    const addUser = async (name, role) => (
      await qaPool.query(
        `INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', $1, $2, $1, $3, 'active') RETURNING id`,
        [name, `${name}@example.test`, role],
      )
    ).rows[0].id
    const qaIds = {
      mgrA: await addUser('mgrA', 'manager'),
      mgrB: await addUser('mgrB', 'manager'),
      offA: await addUser('offA', 'member'),
      offA2: await addUser('offA2', 'member'),
      offB: await addUser('offB', 'member'),
      admin: await addUser('admin', 'admin'),
      teamA: (await qaPool.query(`INSERT INTO teams (name) VALUES ('Team A') RETURNING id`)).rows[0].id,
      teamB: (await qaPool.query(`INSERT INTO teams (name) VALUES ('Team B') RETURNING id`)).rows[0].id,
    }
    await qaPool.query(
      `INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $3, 'manager'), ($1, $4, 'member'), ($1, $5, 'member'), ($2, $6, 'manager'), ($2, $7, 'member')`,
      [qaIds.teamA, qaIds.teamB, qaIds.mgrA, qaIds.offA, qaIds.offA2, qaIds.mgrB, qaIds.offB],
    )
    qaIds.A1 = (
      await qaPool.query(
        `INSERT INTO cases (number, team_id, owner_id, title, urgency, stage, deadline) VALUES ('CAS-QA04-1', $1, $2, 'Case A1', 'high', 'in_progress', now() + interval '1 day') RETURNING id`,
        [qaIds.teamA, qaIds.offA],
      )
    ).rows[0].id

    const pApp = createApp({
      verifyToken,
      users: createUserStore(qaPool),
      cases: createCaseStore(qaPool),
      duties: createDutyStore(qaPool),
      assistant: createAssistant({ apiKey: null }),
    })
    const pServer = pApp.listen(0)
    const pBase = `http://localhost:${pServer.address().port}`
    t.after(async () => {
      await new Promise((resolve) => pServer.close(resolve))
    })

    const pCall = async (who, method, path, body) => {
      const res = await fetch(`${pBase}/api${path}`, {
        method,
        headers: {
          ...(who && { authorization: `Bearer t/${who}` }),
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await res.text()
      return { status: res.status, body: text ? JSON.parse(text) : null }
    }

    const baseDuty = {
      description: 'Inspect corridor issue linked to case',
      category: 'Inspection',
      deadline: '2027-01-15T09:00:00.000Z',
      location: 'Blk 211 #05-12',
      factors: { service: 'Follow up with resident' },
      remarks: 'Carry checklist',
    }
    const unschedRes = await pCall('mgrA', 'POST', '/planning/assignments', {
      ...baseDuty, title: 'OffA unscheduled check', officerId: qaIds.offA, caseId: qaIds.A1, type: 'flexible', durationMinutes: 45,
    })
    assert.equal(unschedRes.status, 201)

    const teammateRes = await pCall('mgrA', 'POST', '/planning/assignments', {
      ...baseDuty, title: 'OffA2 future site visit', officerId: qaIds.offA2, caseId: qaIds.A1, type: 'fixed', durationMinutes: 60, startAt: '2027-01-11T02:00:00.000Z', endAt: '2027-01-11T03:00:00.000Z',
    })
    assert.equal(teammateRes.status, 201)

    const elapsedRes = await pCall('mgrA', 'POST', '/planning/assignments', {
      ...baseDuty, title: 'OffA elapsed visit', officerId: qaIds.offA, caseId: qaIds.A1, type: 'fixed', durationMinutes: 30, startAt: '2027-01-11T05:30:00.000Z', endAt: '2027-01-11T06:00:00.000Z',
    })
    assert.equal(elapsedRes.status, 201)
    const progRes = await pCall('offA', 'PUT', `/planning/assignments/${elapsedRes.body.id}/progress`, {
      completedMinutes: 30,
      assignmentRevision: 1,
    })
    assert.equal(progRes.status, 200)

    // Cross-team link must be rejected
    const crossLink = await pCall('mgrB', 'POST', '/planning/assignments', {
      ...baseDuty, title: 'Unauthorized cross-team', officerId: qaIds.offB, caseId: qaIds.A1, type: 'flexible', durationMinutes: 30,
    })
    assert.ok(crossLink.status === 403 || crossLink.status === 404)

    // Officer A sees only their own linked duties on Case A1 (never OffA2's duty); GET /cases exposes integrations.tasksApi = true
    const offAList = await pCall('offA', 'GET', '/cases?summary=1')
    assert.equal(offAList.status, 200)
    assert.equal(offAList.body.integrations?.tasksApi, true)
    const offADetail = await pCall('offA', 'GET', `/cases/${qaIds.A1}`)
    assert.equal(offADetail.status, 200)
    assert.equal(offADetail.body.linkedDuties.length, 2)
    assert.equal(offADetail.body.linkedDuties.some((d) => d.officerId === qaIds.offA2), false)
    assert.equal(offADetail.body.linkedDuties.find((d) => d.title === 'OffA unscheduled check')?.status, 'unscheduled')
    assert.equal(offADetail.body.linkedDuties.find((d) => d.title === 'OffA elapsed visit')?.status, 'completed')

    // Manager A sees all 3 Team A linked duties on Case A1 (in both detail and summary list)
    const mgrADetail = await pCall('mgrA', 'GET', `/cases/${qaIds.A1}`)
    assert.equal(mgrADetail.status, 200)
    assert.equal(mgrADetail.body.linkedDuties.length, 3)
    assert.equal(mgrADetail.body.linkedDuties.find((d) => d.title === 'OffA2 future site visit')?.status, 'protected')

    const mgrAList = await pCall('mgrA', 'GET', '/cases?summary=1')
    assert.equal(mgrAList.status, 200)
    assert.equal(mgrAList.body.integrations?.tasksApi, true)
    const listA1 = mgrAList.body.cases.find((c) => c.id === qaIds.A1)
    assert.equal(listA1.linkedDuties.length, 3)

    // Cross-team & unassigned peer remain blocked on Case A1
    for (const outsider of ['offA2', 'mgrB', 'offB']) {
      assert.equal((await pCall(outsider, 'GET', `/cases/${qaIds.A1}`)).status, 404)
    }
    assert.equal((await pCall('admin', 'GET', `/cases/${qaIds.A1}`)).status, 403)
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
