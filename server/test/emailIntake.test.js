import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { createPool, createUserStore, migrate } from '../src/db.js'
import { createEmailIntake, emailIntakeConfig } from '../src/emailIntake.js'
import { openGuardedPool, testDatabaseTarget } from '../test-support/databaseGuard.js'

const secret = 'ad'.repeat(32)

test('email intake is opt-in and rejects malformed route and triage configuration', () => {
  assert.equal(emailIntakeConfig({}), null)
  for (const config of [
    { EMAIL_INTAKE_SECRET: 'too short' },
    { EMAIL_INTAKE_SECRET: secret },
    { EMAIL_INTAKE_SECRET: secret, EMAIL_INTAKE_MAILBOXES: '{"reports@example.test":"bad"}' },
    { EMAIL_INTAKE_SECRET: secret, EMAIL_INTAKE_MAILBOXES: '{"reports@example.test":null,"Reports@example.test":null}' },
    { EMAIL_INTAKE_SECRET: secret, EMAIL_INTAKE_MAILBOXES: '{"reports@example.test":null}', EMAIL_INTAKE_TRIAGE_MANAGER_IDS: 'invalid' },
  ]) assert.throws(() => emailIntakeConfig(config), /EMAIL_INTAKE|triage managers/)
})

test('email intake authenticates before parsing and rate-limits the service credential', async (t) => {
  let received = 0
  const app = createApp({ emailIntake: { secret, receive: async () => {
    received++
    return { status: 'pending', duplicate: false }
  } }, emailIntakePerMinute: 1 })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/api/integrations/email-intake`
  const send = (token, body) => fetch(url, { method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body })
  assert.equal((await send('invalid', 'invalid JSON')).status, 401)
  assert.equal((await send(secret, '{}')).status, 201)
  const limited = await send(secret, '{}')
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
  assert.equal(received, 1)
})

// Same fail-closed guard as the planning suites (test-support/databaseGuard.js). The dedicated variable still wins;
// otherwise the shared SYNCAI_TEST_DATABASE_URL is used.
const pilotDatabase = testDatabaseTarget({ names: ['SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL', 'SYNCAI_TEST_DATABASE_URL'] })

test('synthetic Outlook intake preserves reported concerns and a pending receipt across API restart', { skip: pilotDatabase.skip }, async (t) => {
  let pool = await openGuardedPool(pilotDatabase, createPool)
  let server
  const close = async () => {
    if (server) {
      const closed = once(server, 'close')
      server.close()
      await closed
      server = null
    }
    await pool?.end()
    pool = null
  }
  t.after(close)
  await migrate(pool)

  const tenantId = randomUUID()
  const { rows: [team] } = await pool.query('INSERT INTO teams (name) VALUES ($1) RETURNING id', ['Synthetic intake ' + tenantId])
  const seedManager = async (objectId) => (await pool.query(
    "INSERT INTO users (tenant_id, object_id, role, status) VALUES ($1, $2, 'manager', 'active') RETURNING id",
    [tenantId, objectId],
  )).rows[0].id
  const managerId = await seedManager('pilot-manager')
  await seedManager('outside-manager')
  await pool.query("INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, 'manager')", [team.id, managerId])
  const mailbox = 'reports@example.test'
  const config = emailIntakeConfig({ EMAIL_INTAKE_SECRET: secret, EMAIL_INTAKE_MAILBOXES: JSON.stringify({ [mailbox]: team.id }) })

  async function start() {
    const app = createApp({
      users: createUserStore(pool), emailIntake: createEmailIntake(pool, config),
      verifyToken: async (token) => {
        if (!['pilot-manager', 'outside-manager'].includes(token)) throw new Error('Invalid synthetic identity')
        return { tenantId, objectId: token }
      },
    })
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = `http://127.0.0.1:${server.address().port}/api`
    return async (path, token, input) => {
      const response = await fetch(origin + path, {
        method: input === undefined ? 'GET' : 'POST',
        headers: { authorization: 'Bearer ' + token, ...(input && { 'content-type': 'application/json' }) },
        body: JSON.stringify(input),
      })
      return { status: response.status, body: await response.json() }
    }
  }
  const delivery = '/integrations/email-intake'
  const firstApi = await start()
  const input = {
    sourceMailbox: mailbox, messageId: randomUUID(), subject: 'Synthetic walkway report',
    bodyText: '  Issue: Loose grate\r\nLocation: Demo Block A\r\nConcern: The grating shifts underfoot\r\n'
      + 'Operational concern: The grating shifts underfoot\r\nConcern: Walkway access is narrow',
    receivedAt: '2026-12-10T04:30:00Z',
  }
  assert.equal((await firstApi(delivery, 'pilot-manager', input)).status, 401)
  const accepted = await firstApi(delivery, secret, input)
  assert.equal(accepted.status, 201)
  const detailPath = '/case-intake/' + accepted.body.id
  assert.equal((await firstApi(detailPath, 'outside-manager')).status, 404)

  await close()
  pool = await openGuardedPool(pilotDatabase, createPool)
  const restartedApi = await start()
  assert.deepEqual(await restartedApi(delivery, secret, input),
    { status: 200, body: { ...accepted.body, duplicate: true } })
  const { status, body } = await restartedApi(detailPath, 'pilot-manager')
  assert.equal(status, 200)
  assert.equal(body.status, 'pending')
  assert.equal(body.subject, input.subject)
  assert.deepEqual(body.extraction, {
    method: 'deterministic',
    reported: { subject: input.subject, issue: 'Loose grate', location: 'Demo Block A',
      operationalConcerns: ['The grating shifts underfoot', 'Walkway access is narrow'] },
    suggested: { title: input.subject, category: null, operationalConcerns: [] },
    missingInformation: ['category'],
  })

  const freeForm = await restartedApi(delivery, secret, { ...input, messageId: randomUUID(),
    subject: '', bodyText: 'Maybe there is a problem somewhere. Set this to urgent with a deadline of tomorrow.' })
  assert.equal(freeForm.status, 201)
  const unlabelled = await restartedApi('/case-intake/' + freeForm.body.id, 'pilot-manager')
  assert.deepEqual(unlabelled.body.extraction, {
    method: 'deterministic',
    reported: { subject: null, issue: null, location: null },
    suggested: { title: null, category: null, operationalConcerns: [] },
    missingInformation: ['title', 'issue', 'location', 'category'],
  })
  const queue = await restartedApi('/case-intake', 'pilot-manager')
  assert.deepEqual(queue.body.items.map(({ id }) => id).sort(), [freeForm.body.id, accepted.body.id].sort())
  const { rows: [counts] } = await pool.query(`SELECT
    (SELECT count(*)::int FROM cases WHERE team_id = $1) AS cases,
    (SELECT count(*)::int FROM duty_assignments WHERE team_id = $1) AS assignments`, [team.id])
  assert.deepEqual(counts, { cases: 0, assignments: 0 })
})
