// Security, route isolation, read-only schema check, signature, deduplication,
// out-of-order status, unauthorised business ID, and DB failure tests for webhookServer.js.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import { createCaseStore } from '../src/cases.js'
import { createPool, isTransientConnectionError, migrate, MIGRATIONS, retryTransientDbOperation, runTransactionBeforeBeginRetry, verifySchema } from '../src/db.js'
import { databaseHost } from '../src/dbTarget.js'
import { createWebhookApp, verifyWebhookDatabaseReadOnly } from '../src/webhookServer.js'
import { createWhatsAppService } from '../src/whatsapp.js'

const signWebhook = (rawBody, appSecret) =>
  `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`

const listenLocal = (app) => new Promise((resolve, reject) => {
  const srv = app.listen(0, '127.0.0.1', () => resolve(srv))
  srv.on('error', reject)
})

const closeLocal = (srv) => new Promise((resolve) => {
  if (!srv) return resolve()
  srv.closeAllConnections?.()
  srv.close(() => resolve())
})

const url = process.env.TEST_DATABASE_URL
const skip = !url ? 'TEST_DATABASE_URL not set'
  : !databaseHost(url).local ? 'TEST_DATABASE_URL must be a local database'
    : !/test/i.test(new URL(url).pathname) ? 'TEST_DATABASE_URL database name must contain "test"' : false

describe('Standalone Webhook Server Unit Tests', () => {
  const APP_SECRET = 'unit-webhook-secret'
  const VERIFY_TOKEN = 'unit-verify-token'

  test('returns 503 fail-closed when verify token or app secret is missing, and handles DB failure without leaks', async () => {
    const unconfiguredWa = createWhatsAppService({ verifyToken: '', appSecret: '' })
    const failServer = await listenLocal(createWebhookApp({
      whatsapp: unconfiguredWa,
      processWebhook: async () => ({ processed: 0 }),
      checkHealth: async () => {},
    }))

    try {
      const port = failServer.address().port
      const h = await fetch(`http://127.0.0.1:${port}/health`)
      assert.equal(h.status, 200)
      assert.equal((await h.json()).webhookConfigured, false)

      const getChallenge = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=any&hub.challenge=abc`)
      assert.equal(getChallenge.status, 503)

      const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
      const postUnconfigured = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': signWebhook(Buffer.from(raw), APP_SECRET) },
        body: raw,
      })
      assert.equal(postUnconfigured.status, 503)
    } finally {
      await closeLocal(failServer)
    }

    // DB failure in /health (503) and POST /api/webhooks/whatsapp (500) must not leak SQL/secrets
    const configuredWa = createWhatsAppService({ verifyToken: VERIFY_TOKEN, appSecret: APP_SECRET })
    const dbFailServer = await listenLocal(createWebhookApp({
      whatsapp: configuredWa,
      processWebhook: async () => {
        const err = new Error('password authentication failed for postgres://user:topsecret@postgres.railway.internal/railway')
        err.code = '28P01'
        throw err
      },
      checkHealth: async () => {
        throw new Error('relation "whatsapp_webhook_events" does not exist')
      },
    }))

    try {
      const port = dbFailServer.address().port
      const hDown = await fetch(`http://127.0.0.1:${port}/health`)
      assert.equal(hDown.status, 503)
      const hJson = await hDown.json()
      assert.deepEqual(hJson, { ok: false, service: 'whatsapp-webhook', db: 'down', schema: 'unverified' })
      assert.ok(!JSON.stringify(hJson).includes('whatsapp_webhook_events'))

      const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
      const postDbErr = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': signWebhook(Buffer.from(raw), APP_SECRET) },
        body: raw,
      })
      assert.equal(postDbErr.status, 500)
      const errJson = await postDbErr.json()
      assert.equal(errJson.message, 'Something went wrong on our side.')
      assert.ok(!JSON.stringify(errJson).includes('topsecret'))
      assert.ok(!JSON.stringify(errJson).includes('railway.internal'))
    } finally {
      await closeLocal(dbFailServer)
    }
  })

  test('exposes ONLY /health and /api/webhooks/whatsapp; blocks all other SyncAI endpoints', async () => {
    const wa = createWhatsAppService({ verifyToken: VERIFY_TOKEN, appSecret: APP_SECRET })
    const srv = await listenLocal(createWebhookApp({
      whatsapp: wa,
      processWebhook: async () => ({ processed: 0, deduplicated: 0, unmatched: 0, ignored: 0 }),
      checkHealth: async () => {},
    }))

    try {
      const port = srv.address().port
      const hiddenPaths = [
        ['GET', '/'],
        ['GET', '/api/health'],
        ['GET', '/api/me'],
        ['POST', '/api/signin'],
        ['GET', '/api/users'],
        ['GET', '/api/activity'],
        ['POST', '/api/assistant'],
        ['GET', '/api/cases'],
        ['POST', '/api/cases'],
        ['GET', '/api/notifications'],
        ['GET', '/api/whatsapp/status'],
        ['GET', '/api/whatsapp/unmatched'],
      ]
      for (const [method, path] of hiddenPaths) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {}),
        })
        assert.equal(res.status, 404, `Expected 404 for ${method} ${path}, got ${res.status}`)
      }

      const badHealthMethod = await fetch(`http://127.0.0.1:${port}/health`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      assert.equal(badHealthMethod.status, 405)
      assert.equal(badHealthMethod.headers.get('allow'), 'GET')

      const badHookMethod = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, { method: 'DELETE' })
      assert.equal(badHookMethod.status, 405)
      assert.equal(badHookMethod.headers.get('allow'), 'GET, POST')

      const nonJson = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'hello',
      })
      assert.equal(nonJson.status, 415)
    } finally {
      await closeLocal(srv)
    }
  })

  test('retries cold database health & pre-BEGIN connect with exponential backoff, never retries post-BEGIN, and returns 503 when exhausted', async () => {
    // 1. Non-transient error classification safety check
    assert.equal(isTransientConnectionError(Object.assign(new Error('auth failed'), { code: '28P01' })), false)
    assert.equal(isTransientConnectionError(Object.assign(new Error('column timeout missing'), { code: '42703' })), false)
    assert.equal(isTransientConnectionError(Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })), true)
    assert.equal(isTransientConnectionError(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })), true)

    // 2. Cold DB health check recovers cleanly after transient ETIMEDOUT -> ECONNREFUSED with exponential backoff
    let healthAttempt = 0
    const recordedDelays = []
    const coldPool = {
      query: async () => {
        healthAttempt++
        if (healthAttempt === 1) throw Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
        if (healthAttempt === 2) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
        return { rows: [{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }] }
      },
    }
    const coldHealthServer = await listenLocal(createWebhookApp({
      whatsapp: createWhatsAppService({ verifyToken: VERIFY_TOKEN, appSecret: APP_SECRET }),
      processWebhook: async () => ({ processed: 0 }),
      checkHealth: () => retryTransientDbOperation(async () => {
        const res = await coldPool.query('SELECT version FROM schema_migrations')
        if (res.rows.length < 4) throw new Error('incomplete')
      }, {
        maxAttempts: 4,
        initialDelayMs: 15,
        maxDelayMs: 60,
        maxTotalMs: 500,
        onRetry: (_e, _a, _m, delayMs) => recordedDelays.push(delayMs),
      }),
    }))
    try {
      const port = coldHealthServer.address().port
      const h = await fetch(`http://127.0.0.1:${port}/health`)
      assert.equal(h.status, 200)
      assert.equal((await h.json()).ok, true)
      assert.equal(healthAttempt, 3)
      assert.deepEqual(recordedDelays, [15, 30])
    } finally {
      await closeLocal(coldHealthServer)
    }

    // 3. Pre-BEGIN transient connect/socket failure retries and evicts broken client via release(true); never retries after BEGIN
    let connectCalls = 0
    let brokenReleasedWithDestroy = null
    let committed = false
    const recoveringPool = {
      connect: async () => {
        connectCalls++
        if (connectCalls === 1) throw Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
        if (connectCalls === 2) {
          return {
            query: async () => { throw Object.assign(new Error('socket ECONNRESET on BEGIN'), { code: 'ECONNRESET' }) },
            release: (destroy) => { brokenReleasedWithDestroy = destroy },
          }
        }
        return {
          query: async (sql) => {
            if (sql === 'COMMIT') committed = true
            return { rows: [] }
          },
          release: () => {},
        }
      },
    }
    const txResult = await runTransactionBeforeBeginRetry(
      recoveringPool,
      async () => 'stored_ok',
      { maxAttempts: 4, initialDelayMs: 10, maxDelayMs: 40, maxTotalMs: 500 },
    )
    assert.equal(txResult, 'stored_ok')
    assert.equal(connectCalls, 3)
    assert.equal(brokenReleasedWithDestroy, true)
    assert.equal(committed, true)

    // 4. Error AFTER BEGIN (e.g. COMMIT ETIMEDOUT) must NEVER blindly retry a potentially-committed transaction
    let postBeginConnects = 0
    let postBeginRollbacks = 0
    const postBeginPool = {
      connect: async () => {
        postBeginConnects++
        return {
          query: async (sql) => {
            if (sql === 'COMMIT') throw Object.assign(new Error('commit ETIMEDOUT'), { code: 'ETIMEDOUT' })
            if (sql === 'ROLLBACK') postBeginRollbacks++
            return { rows: [] }
          },
          release: () => {},
        }
      },
    }
    await assert.rejects(
      () => runTransactionBeforeBeginRetry(postBeginPool, async () => 'ran_sql', { maxAttempts: 5, initialDelayMs: 10, maxTotalMs: 500 }),
      (e) => e.code === 'ETIMEDOUT' && e.status === 503 && e.retryable === true,
    )
    assert.equal(postBeginConnects, 1)
    assert.equal(postBeginRollbacks, 1)

    // 5. Exhausted retries during webhook POST return retryable HTTP 503 + Retry-After (never 200) and never leak connection info
    let exhaustedConnects = 0
    const deadPool = {
      connect: async () => {
        exhaustedConnects++
        throw Object.assign(new Error('connect ETIMEDOUT postgres://postgres:secretpw@postgres.railway.internal:5432/railway'), { code: 'ETIMEDOUT' })
      },
    }
    const wa = createWhatsAppService({ verifyToken: VERIFY_TOKEN, appSecret: APP_SECRET })
    const downServer = await listenLocal(createWebhookApp({
      whatsapp: wa,
      processWebhook: () => runTransactionBeforeBeginRetry(deadPool, async () => ({ processed: 1 }), {
        maxAttempts: 3,
        initialDelayMs: 10,
        maxDelayMs: 30,
        maxTotalMs: 300,
      }),
      checkHealth: () => retryTransientDbOperation(async () => {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
      }, { maxAttempts: 2, initialDelayMs: 10, maxTotalMs: 200 }),
    }))
    try {
      const port = downServer.address().port
      const hDown = await fetch(`http://127.0.0.1:${port}/health`)
      assert.equal(hDown.status, 503)

      const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
      const postRes = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': signWebhook(Buffer.from(raw), APP_SECRET),
        },
        body: raw,
      })
      assert.equal(postRes.status, 503)
      assert.equal(postRes.headers.get('retry-after'), '5')
      const body = await postRes.json()
      assert.equal(body.message, 'Database temporarily unavailable. Please retry.')
      assert.ok(!JSON.stringify(body).includes('secretpw'))
      assert.ok(!JSON.stringify(body).includes('railway.internal'))
      assert.equal(exhaustedConnects, 3)
    } finally {
      await closeLocal(downServer)
    }
  })
})

describe('Standalone Webhook Server PostgreSQL Integration Tests', { skip }, () => {
  let pool, server, base
  const APP_SECRET = 'railway-webhook-secret-test'
  const VERIFY_TOKEN = 'railway-verify-tok-test'
  const PHONE_NUMBER_ID = '5544332211'
  const WABA_ID = 'waba-syncai-test'
  const ids = {}

  const q = async (sql, params) => (await pool.query(sql, params)).rows

  const postSigned = async (payload) => {
    const raw = JSON.stringify(payload)
    const res = await fetch(`${base}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signWebhook(Buffer.from(raw), APP_SECRET),
      },
      body: raw,
    })
    return { status: res.status, headers: res.headers, body: await res.json() }
  }

  before(async () => {
    pool = createPool(url)
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
    await migrate(pool)

    const whatsapp = createWhatsAppService({
      enabled: false,
      apiVersion: 'v21.0',
      accessToken: '',
      phoneNumberId: PHONE_NUMBER_ID,
      businessAccountId: WABA_ID,
      verifyToken: VERIFY_TOKEN,
      appSecret: APP_SECRET,
      retentionDays: 180,
    })
    const cases = createCaseStore(pool, { whatsapp })
    const app = createWebhookApp({
      whatsapp,
      processWebhook: (parsed) => cases.processWebhookPayload(parsed),
      checkHealth: () => verifySchema(pool),
      trustProxy: 1,
    })
    server = await listenLocal(app)
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    await closeLocal(server)
    await pool?.end()
  })

  beforeEach(async () => {
    await pool.query('TRUNCATE user_notification_reads, whatsapp_conversation_routes, whatsapp_webhook_events, case_whatsapp_messages, case_evidence_files, case_history, case_events, case_evidence, case_checkpoints, case_blockers, case_contacts, cases, team_memberships, teams, activity, users CASCADE')
    ids.offA = (await q(`INSERT INTO users (tenant_id, object_id, email, display_name, role, status) VALUES ('t', 'offA', 'offA@example.test', 'Officer A', 'member', 'active') RETURNING id`))[0].id
    ids.teamA = (await q(`INSERT INTO teams (name) VALUES ('Team A') RETURNING id`))[0].id
    await q(`INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, 'member')`, [ids.teamA, ids.offA])
    ids.case1 = (await q(
      `INSERT INTO cases (number, team_id, owner_id, title, category, estate, block, location, urgency, stage, description)
       VALUES ('CAS-2026-W1', $1, $2, 'Lift lobby leak', 'Plumbing', 'West', 'Blk 101', '#02-01', 'high', 'in_progress', 'Seepage') RETURNING id`,
      [ids.teamA, ids.offA],
    ))[0].id
    ids.case2 = (await q(
      `INSERT INTO cases (number, team_id, owner_id, title, category, estate, block, location, urgency, stage, description)
       VALUES ('CAS-2026-W2', $1, $2, 'Roof gutter choke', 'Maintenance', 'West', 'Blk 102', 'Roof', 'medium', 'open', 'Choke') RETURNING id`,
      [ids.teamA, ids.offA],
    ))[0].id
  })

  test('verifies read-only schema health check and detects missing migration without auto-migrating', async () => {
    const okHealth = await fetch(`${base}/health`)
    assert.equal(okHealth.status, 200)
    const body = await okHealth.json()
    assert.deepEqual(body, {
      ok: true,
      service: 'whatsapp-webhook',
      db: 'up',
      schema: 'verified',
      webhookConfigured: true,
    })

    // Simulate missing Migration 4 on a separate schema check -> must throw (never auto-migrate!)
    const partialPool = {
      query: async (sql) => {
        if (String(sql).includes('schema_migrations')) {
          return { rows: MIGRATIONS.filter(({ version }) => version !== 4).map(({ version, name }) => ({ version, name })) }
        }
        return { rows: [] }
      },
    }
    await assert.rejects(() => verifyWebhookDatabaseReadOnly(partialPool, { maxRetries: 1 }), /Pending migrations: 4 whatsapp_communication_intelligence/)
  })

  test('handles Meta verification, invalid signatures, unauthorised WABA/phone IDs, deduplication, inbound persistence & out-of-order statuses', async () => {
    // 1. Meta GET verification
    const badVerify = await fetch(`${base}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=ch1`)
    assert.equal(badVerify.status, 403)
    const okVerify = await fetch(`${base}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=ch_ok_42`)
    assert.equal(okVerify.status, 200)
    assert.equal(await okVerify.text(), 'ch_ok_42')

    // 2. Invalid/tampered signature rejected
    const tampered = await fetch(`${base}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signWebhook(Buffer.from('{"a":1}'), APP_SECRET),
      },
      body: '{"a":2}',
    })
    assert.equal(tampered.status, 403)

    // 3. Unauthorised WABA ID and unauthorised Phone Number ID (e.g. from another project under same Meta App) are ignored safely
    await q(
      `INSERT INTO case_contacts (case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status)
       VALUES ($1, 'Resident One', 'resident', '+6591234567', true, 'granted')`,
      [ids.case1],
    )

    const wrongWaba = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: 'other-project-waba',
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            messages: [{ id: 'wamid.foreign.waba', from: '6591234567', timestamp: '1760000000', type: 'text', text: { body: 'Other project msg' } }],
          },
        }],
      }],
    })
    assert.equal(wrongWaba.status, 200)
    assert.equal(wrongWaba.body.ignored, 1)
    assert.equal(wrongWaba.body.processed, 0)

    const wrongPhone = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: 'other-project-phone' },
            messages: [{ id: 'wamid.foreign.phone', from: '6591234567', timestamp: '1760000001', type: 'text', text: { body: 'Other phone msg' } }],
          },
        }],
      }],
    })
    assert.equal(wrongPhone.status, 200)
    assert.equal(wrongPhone.body.ignored, 1)
    assert.equal((await q('SELECT count(*)::int AS c FROM case_whatsapp_messages'))[0].c, 0)

    const missingPhone = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            messages: [{ id: 'wamid.missing.phone', from: '6591234567', timestamp: '1760000002', type: 'text', text: { body: 'No phone id' } }],
          },
        }],
      }],
    })
    assert.equal(missingPhone.body.ignored, 1)
    assert.equal((await q('SELECT count(*)::int AS c FROM case_whatsapp_messages'))[0].c, 0)

    const auditReasons = (await q(`SELECT detail_code, processing_status FROM whatsapp_webhook_events ORDER BY id`)).map((r) => [r.processing_status, r.detail_code])
    assert.deepEqual(auditReasons, [['ignored', 'waba_mismatch'], ['ignored', 'phone_mismatch'], ['ignored', 'phone_missing']])

    // 4. Valid inbound single-case message saved & duplicate webhook retry safely deduplicated (no auto-AI reply created)
    const inboundPayload = {
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            messages: [{ id: 'wamid.in.valid.1', from: '6591234567', timestamp: '1760000100', type: 'text', text: { body: 'Please inspect corridor' } }],
          },
        }],
      }],
    }
    const rValid = await postSigned(inboundPayload)
    assert.equal(rValid.status, 200)
    assert.equal(rValid.body.processed, 1)

    const rRetry = await postSigned(inboundPayload)
    assert.equal(rRetry.status, 200)
    assert.equal(rRetry.body.deduplicated, 1)

    const inMsgs = await q(`SELECT case_id, direction, match_status, status, body FROM case_whatsapp_messages`)
    assert.equal(inMsgs.length, 1)
    assert.equal(inMsgs[0].case_id, ids.case1)
    assert.equal(inMsgs[0].direction, 'inbound')
    assert.equal(inMsgs[0].match_status, 'matched')
    assert.equal(inMsgs[0].status, 'received')

    // 5. Ambiguous multi-case phone -> quarantined as unmatched
    await q(
      `INSERT INTO case_contacts (case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status)
       VALUES ($1, 'Contractor X', 'contractor', '+6582223333', true, 'granted'),
              ($2, 'Contractor X', 'contractor', '+6582223333', true, 'granted')`,
      [ids.case1, ids.case2],
    )
    const ambRes = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            messages: [{ id: 'wamid.in.amb.1', from: '6582223333', timestamp: '1760000200', type: 'text', text: { body: 'Arriving at 2pm' } }],
          },
        }],
      }],
    })
    assert.equal(ambRes.body.unmatched, 1)

    // 6. Out-of-order delivery status updates: 'read' before 'delivered' then 'sent' -> monotonic 'read' & delivered_at backfilled
    await q(
      `INSERT INTO case_whatsapp_messages (case_id, direction, message_mode, body, status, provider_message_id, to_phone_e164)
       VALUES ($1, 'outbound', 'template', 'Appointment reminder', 'accepted', 'wamid.out.track.1', '+6591234567')`,
      [ids.case1],
    )
    const stRead = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            statuses: [{ id: 'wamid.out.track.1', status: 'read', timestamp: '1760000320' }],
          },
        }],
      }],
    })
    assert.equal(stRead.body.processed, 1)

    const stDelivLate = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            statuses: [{ id: 'wamid.out.track.1', status: 'delivered', timestamp: '1760000310' }],
          },
        }],
      }],
    })
    assert.equal(stDelivLate.body.processed, 1)

    const stSentLate = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            statuses: [{ id: 'wamid.out.track.1', status: 'sent', timestamp: '1760000300' }],
          },
        }],
      }],
    })
    assert.equal(stSentLate.body.processed, 1)

    const tracked = (await q(`SELECT status, sent_at, delivered_at, read_at FROM case_whatsapp_messages WHERE provider_message_id = 'wamid.out.track.1'`))[0]
    assert.equal(tracked.status, 'read')
    assert.ok(tracked.delivered_at)
    assert.ok(tracked.read_at)
    assert.equal(tracked.sent_at, null)

    const outOfOrderRows = await q(`SELECT processing_status FROM whatsapp_webhook_events WHERE provider_message_id = 'wamid.out.track.1' ORDER BY id`)
    assert.deepEqual(outOfOrderRows.map((r) => r.processing_status), ['processed', 'out_of_order', 'out_of_order'])

    // 7. Failed outbound status logs privacy-safe activity record without PII
    await q(
      `INSERT INTO case_whatsapp_messages (case_id, direction, message_mode, body, status, provider_message_id, to_phone_e164)
       VALUES ($1, 'outbound', 'template', 'Private message body', 'accepted', 'wamid.out.fail.1', '+6591234567')`,
      [ids.case1],
    )
    const stFail = await postSigned({
      object: 'whatsapp_business_account',
      entry: [{
        id: WABA_ID,
        changes: [{
          value: {
            metadata: { phone_number_id: PHONE_NUMBER_ID },
            statuses: [{ id: 'wamid.out.fail.1', status: 'failed', timestamp: '1760000400', errors: [{ code: 131047, title: 'Re-engagement message' }] }],
          },
        }],
      }],
    })
    assert.equal(stFail.body.processed, 1)
    const actRows = await q(`SELECT action, details FROM activity WHERE action = 'case_whatsapp_failed'`)
    assert.equal(actRows.length, 1)
    assert.deepEqual(actRows[0].details, { caseId: ids.case1 })
  })

  test('recovers from simulated sleeping-DB cold connection failures before storing inbound webhook cleanly & deduplicates retries', async () => {
    await q(
      `INSERT INTO case_contacts (case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status)
       VALUES ($1, 'Cold Retry Resident', 'resident', '+6593334444', true, 'granted')`,
      [ids.case1],
    )

    let coldAttempts = 0
    const flakeyPool = {
      connect: async () => {
        coldAttempts++
        if (coldAttempts === 1) throw Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
        if (coldAttempts === 2) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
        return pool.connect()
      },
      query: (...args) => pool.query(...args),
    }

    const whatsapp = createWhatsAppService({
      enabled: false,
      phoneNumberId: PHONE_NUMBER_ID,
      businessAccountId: WABA_ID,
      verifyToken: VERIFY_TOKEN,
      appSecret: APP_SECRET,
      retentionDays: 180,
    })
    const resilientCases = createCaseStore(flakeyPool, {
      whatsapp,
      webhookRetry: { maxAttempts: 4, initialDelayMs: 15, maxDelayMs: 50, maxTotalMs: 500 },
    })
    const resilientSrv = await listenLocal(createWebhookApp({
      whatsapp,
      processWebhook: (parsed) => resilientCases.processWebhookPayload(parsed),
      checkHealth: () => verifyWebhookDatabaseReadOnly(flakeyPool, { maxAttempts: 3, initialDelayMs: 10, maxTotalMs: 250 }),
    }))

    try {
      const port = resilientSrv.address().port
      const payload = {
        object: 'whatsapp_business_account',
        entry: [{
          id: WABA_ID,
          changes: [{
            value: {
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [{ id: 'wamid.cold.retry.1', from: '6593334444', timestamp: '1760000900', type: 'text', text: { body: 'Sleeping DB wakeup test' } }],
            },
          }],
        }],
      }
      const raw = JSON.stringify(payload)
      const headers = {
        'content-type': 'application/json',
        'x-hub-signature-256': signWebhook(Buffer.from(raw), APP_SECRET),
      }

      const r1 = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, { method: 'POST', headers, body: raw })
      assert.equal(r1.status, 200)
      assert.equal((await r1.json()).processed, 1)
      assert.equal(coldAttempts, 3)

      // Duplicate delivery after successful cold wakeup retry must still deduplicate cleanly
      const r2 = await fetch(`http://127.0.0.1:${port}/api/webhooks/whatsapp`, { method: 'POST', headers, body: raw })
      assert.equal(r2.status, 200)
      assert.equal((await r2.json()).deduplicated, 1)

      const stored = await q(`SELECT body, match_status FROM case_whatsapp_messages WHERE provider_message_id = 'wamid.cold.retry.1'`)
      assert.equal(stored.length, 1)
      assert.equal(stored[0].match_status, 'matched')
      assert.equal(stored[0].body, 'Sleeping DB wakeup test')
    } finally {
      await closeLocal(resilientSrv)
    }
  })
})
