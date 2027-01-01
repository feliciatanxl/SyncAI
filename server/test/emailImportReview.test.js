import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { format } from 'node:util'
import { createApp, emailImportFailure } from '../src/app.js'
import { EMAIL_TASK_FIXTURES } from '../src/emailTaskAi.js'
import { createPlanningAdvisor } from '../src/planningAdvisor.js'

// PR review (1 Jan 2027): the duplicate review's AI comparisons have a per-person limit that never blocks the review,
// and a failed email import is logged with a safe summary. Synthetic data only.
const pairs = EMAIL_TASK_FIXTURES.flatMap((incoming) => EMAIL_TASK_FIXTURES.filter((candidate) => candidate !== incoming)
  .map((candidate) => ({ incoming: incoming.id, candidate: candidate.id })))

test('duplicate comparisons stop asking the AI after 12 in 10 minutes per person, and then resume', async () => {
  let time = Date.parse('2027-01-01T09:00:00Z')
  let calls = 0
  const advisor = createPlanningAdvisor({ now: () => time, assistant: { configured: true, structuredPlanning: async () => {
    calls++
    return { assessment: 'different issues' }
  } } })
  assert.ok(pairs.length > 14)
  for (const pair of pairs.slice(0, 12)) assert.equal((await advisor.compareDuplicate(pair, 'manager-1')).status, 'available')
  assert.equal(calls, 12)
  // The 13th comparison is busy and the AI is not asked.
  assert.deepEqual(await advisor.compareDuplicate(pairs[12], 'manager-1'), { status: 'busy' })
  assert.equal(calls, 12)
  // A cached answer, a restricted pair and another person are not held back, and do not use up this person's limit.
  assert.equal((await advisor.compareDuplicate(pairs[0], 'manager-1')).status, 'available')
  assert.equal((await advisor.compareDuplicate({ incoming: 'injected', candidate: pairs[0].candidate }, 'manager-1')).status, 'restricted')
  assert.equal((await advisor.compareDuplicate(pairs[12], 'manager-2')).status, 'available')
  assert.equal(calls, 13)
  // A busy answer is not cached: after the window the same pair is compared.
  time += 10 * 60_000
  assert.equal((await advisor.compareDuplicate(pairs[12], 'manager-1')).status, 'available')
  assert.equal(calls, 14)
  // Without a configured assistant nothing is asked or counted.
  const disabled = createPlanningAdvisor({ now: () => time })
  for (const pair of pairs.slice(0, 14)) assert.equal((await disabled.compareDuplicate(pair, 'manager-1')).status, 'disabled')
})

test('a duplicate review past the AI limit still opens, with the pairs marked busy', async () => {
  const id = randomUUID()
  const manager = { id: randomUUID(), email: 'manager@x.com', displayName: 'manager@x.com', role: 'manager', status: 'active', lastActiveAt: new Date() }
  const users = { async upsertFromToken() { return { ...manager } } }
  const reviewPairs = pairs.slice(0, 5).map((pair, index) => ({ ...pair, id: 'match-' + index }))
  const duties = {
    emailImportDuplicates: async () => Object.defineProperty({ matches: [], reviewToken: 'token' }, 'pairs', { value: reviewPairs }),
  }
  let calls = 0
  const assistant = { configured: true, structuredPlanning: async () => { calls++; return { assessment: 'different issues' } } }
  const server = createApp({ verifyToken: async (token) => ({ tenantId: 't1', objectId: token, email: token, displayName: token }), users, duties, assistant })
    .listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const review = async () => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/planning/email-imports/${id}/duplicates`,
        { headers: { authorization: 'Bearer manager@x.com' } })
      assert.equal(response.status, 200)
      return (await response.json()).ai.map(({ status }) => status)
    }
    assert.deepEqual(await review(), Array(5).fill('available'))
    // The same pairs again come from the cache; the AI is asked only once per pair.
    assert.deepEqual(await review(), Array(5).fill('available'))
    duties.emailImportDuplicates = async () => Object.defineProperty({ matches: [], reviewToken: 'token' }, 'pairs',
      { value: pairs.slice(5, 15).map((pair, index) => ({ ...pair, id: 'later-' + index })) })
    assert.deepEqual(await review(), [...Array(7).fill('available'), ...Array(3).fill('busy')])
    assert.equal(calls, 12)
  } finally {
    server.close()
  }
})

test('a failed email import is logged with its route and error code, never the email text', async () => {
  const id = randomUUID()
  const manager = { id: randomUUID(), email: 'manager@x.com', displayName: 'manager@x.com', role: 'manager', status: 'active', lastActiveAt: new Date() }
  const users = { async upsertFromToken() { return { ...manager } } }
  const failure = Object.assign(new Error('new row violates check constraint: Confidential synthetic email text'), {
    code: '23514', detail: 'Failing row contains (Confidential synthetic email text).', table: 'planning_email_imports' })
  const duties = { approveEmailImport: async () => { throw failure } }
  const server = createApp({ verifyToken: async (token) => ({ tenantId: 't1', objectId: token, email: token, displayName: token }), users, duties })
    .listen(0, '127.0.0.1')
  await once(server, 'listening')
  const logged = []
  const consoleError = console.error
  console.error = (...args) => logged.push(format(...args))
  let response
  try {
    response = await fetch(`http://127.0.0.1:${server.address().port}/api/planning/email-imports/${id}/approve`, {
      method: 'POST', headers: { authorization: 'Bearer manager@x.com', 'content-type': 'application/json' }, body: '{}' })
  } finally {
    console.error = consoleError
    server.close()
  }
  assert.equal(response.status, 503)
  const body = await response.text()
  assert.equal(logged.length, 1)
  assert.match(logged[0], /^Email duty import failed: /)
  assert.match(logged[0], /method: 'POST'/)
  assert.match(logged[0], /route: '\/api\/planning\/email-imports\/:id\/approve'/)
  assert.match(logged[0], /errorName: 'Error'/)
  assert.match(logged[0], /errorCode: '23514'/)
  for (const text of [logged[0], body]) {
    assert.equal(text.includes('Confidential'), false)
    assert.equal(text.includes(id), false, 'the import id is left out of the route')
  }

  // Values that are not plain names or codes are dropped, and a request outside a route still has a safe summary.
  assert.deepEqual(emailImportFailure({ method: 'GET', path: '/api/planning/email-imports/x' }, { name: 'Bad name: Confidential', code: 'x y' }),
    { method: 'GET', route: '/api/planning/email-imports', errorName: 'Error' })
  assert.deepEqual(emailImportFailure({ method: 'POST' }, null), { method: 'POST', route: '/api/planning/email-imports', errorName: 'Error' })
})
