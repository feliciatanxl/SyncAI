import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildAvailability, committedMinutes, DEFAULT_PREFERENCES } from '../src/planningAvailability.js'
import { createPlanningOutlook } from '../src/planningOutlook.js'

// Phase 3D.2 Sub-batch 4E (B014): how the planner reads the officer's own Outlook calendar. The same synthetic Graph events
// are read by the officer's browser in client/src/features/planning/outlookInterpretation.test.js, and both must agree.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/outlook-graph-events.json', import.meta.url), 'utf8'))
const auth = { tenantId: '11111111-1111-4111-8111-111111111111', officerId: 'officer', assertion: 'api-fixture' }
const GRAPH = 'https://graph.microsoft.com/v1.0/me/calendarView'

// A reader whose Graph pages are given in order; the token exchange always succeeds.
function readerWith(pages, options = {}) {
  const calls = []
  const read = createPlanningOutlook({ clientId: 'id', clientSecret: 'fixture', warn: () => {}, ...options,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init })
      if (calls.length === 1) return Response.json({ access_token: 'graph-fixture' })
      const page = pages[calls.length - 2]
      return typeof page === 'function' ? page() : Response.json(page)
    },
  })
  return { read: (range = fixture.range) => read('officer', range, auth), calls }
}

for (const { name, event, blocks, complete } of fixture.cases) {
  test(`4E Outlook interpretation: ${name}`, async () => {
    const result = await readerWith([{ value: [event] }]).read()
    assert.equal(result.complete, complete)
    if (complete) assert.deepEqual(result.busy, blocks.map(([start, end]) => ({ start, end })))
    else assert.equal(result.issue, 'incomplete')
  })
}

test('4E: every readable event together, across pages, gives each busy period once and keeps the read complete', async () => {
  const readable = fixture.cases.filter(({ complete }) => complete)
  const half = Math.ceil(readable.length / 2)
  const { read, calls } = readerWith([
    { value: readable.slice(0, half).map(({ event }) => event), '@odata.nextLink': GRAPH + '?$skip=' + half },
    { value: readable.slice(half).map(({ event }) => event) },
  ])
  const result = await read()
  assert.equal(result.complete, true)
  assert.deepEqual(result.busy, readable.flatMap(({ blocks }) => blocks.map(([start, end]) => ({ start, end }))))
  assert.equal(calls[2].url, GRAPH + '?$skip=' + half)
  // Only availability metadata is requested: no subject, location, body or attendees.
  assert.equal(new URL(calls[1].url).searchParams.get('$select'), 'start,end,isAllDay,isCancelled,showAs')
  assert.match(calls[1].init.headers.Prefer, /Singapore Standard Time/)
  // Overlapping meetings are counted once by the planner: the busy hour and the tentative half hour after it.
  const range = { start: '2099-12-28T00:00:00.000Z', end: '2099-12-28T04:00:00.000Z' }
  const overlapping = await readerWith([{ value: [
    { ...fixture.cases[0].event, end: { dateTime: '2099-12-28T10:30:00.0000000', timeZone: 'Singapore Standard Time' } },
    fixture.cases[1].event,
  ] }]).read(range)
  const availability = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, outlook: overlapping })
  assert.equal(availability.outlookStatus, 'confirmed')
  assert.equal(availability.commitments.filter(({ kind }) => kind === 'outlook').length, 2)
  assert.equal(committedMinutes('2099-12-28', availability.commitments), 90)
})

test('4E: paging that stops early, leaves Graph or returns no list is never treated as a complete calendar', async () => {
  const busy = fixture.cases[0].event
  const cut = await readerWith([{ value: [busy], '@odata.nextLink': GRAPH + '?$skip=1' }], { maxPages: 1 }).read()
  assert.deepEqual([cut.complete, cut.issue, cut.busy.length], [false, 'incomplete', 1])
  for (const nextLink of ['https://example.com/v1.0/me/calendarView', 'https://graph.microsoft.com/v1.0/users/other/calendarView',
    'https://user:secret@graph.microsoft.com/v1.0/me/calendarView']) {
    const result = await readerWith([{ value: [busy], '@odata.nextLink': nextLink }, { value: [] }]).read()
    assert.deepEqual([result.complete, result.issue], [false, 'incomplete'], nextLink)
  }
  for (const page of [{}, { value: null }, { value: 'busy' }]) {
    assert.equal((await readerWith([page]).read()).issue, 'incomplete')
  }
  // An incomplete read leaves no time confirmed free.
  const availability = buildAvailability({ range: fixture.range, preferences: DEFAULT_PREFERENCES, outlook: cut })
  assert.equal(availability.outlookStatus, 'unknown')
  assert.ok(availability.days.every(({ confirmedFree }) => confirmedFree.length === 0))
})

test('4E: Graph failures are reported by kind, with nothing confirmed free and no Graph detail logged', async () => {
  const logs = []
  for (const [status, body, issue] of [
    [401, { error: { code: 'InvalidAuthenticationToken', message: 'secret-detail' } }, 'sign_in_required'],
    [403, { error: { code: 'ErrorAccessDenied', message: 'secret-detail' } }, 'calendar_access_denied'],
    [404, { error: { code: 'ErrorItemNotFound', message: 'secret-detail' } }, 'mailbox_unavailable'],
    [503, { error: { code: 'ServiceUnavailable', message: 'secret-detail' } }, 'upstream_unavailable'],
  ]) {
    const { read } = readerWith([() => Response.json(body, { status })], { warn: (entry) => logs.push(entry) })
    const result = await read()
    assert.deepEqual([result.complete, result.issue, result.busy], [false, issue, []])
  }
  const thrown = await readerWith([() => { throw new TypeError('network down') }]).read()
  assert.deepEqual([thrown.complete, thrown.issue], [false, 'upstream_unavailable'])
  assert.doesNotMatch(JSON.stringify(logs), /secret-detail|graph-fixture|api-fixture/)
})

test('4E: only the signed-in officer’s own calendar is read, never a colleague’s, and only with their own sign-in', async () => {
  const { calls } = readerWith([{ value: [] }])
  const read = createPlanningOutlook({ clientId: 'id', clientSecret: 'fixture', warn: () => {}, fetchImpl: async (url) => {
    calls.push(String(url))
    return Response.json({ access_token: 'graph-fixture', value: [] })
  } })
  assert.equal(await read('colleague', fixture.range, auth), null)
  assert.equal(await read('officer', fixture.range, null), null)
  assert.equal(await read('officer', fixture.range, { ...auth, assertion: '' }), null)
  assert.equal(calls.length, 0)
  const own = await read('officer', fixture.range, auth)
  assert.equal(own.complete, true)
  assert.ok(calls.every((url) => !url.includes('/users/')))
})
