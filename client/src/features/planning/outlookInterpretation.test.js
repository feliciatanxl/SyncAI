import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listEvents } from '../../lib/graph.js'
import { calendarEventMap, outlookCheck, protectedOverlap } from './calendarEvents.js'

// Phase 3D.2 Sub-batch 4E (B014): the officer's browser reads the same synthetic Graph events as the server's planning
// check (server/test/planningOutlook.test.js) and must agree with it on what is busy, what is free and what can't be
// trusted. Synthetic data only.
const fixture = JSON.parse(readFileSync(new URL('../../../../server/test/fixtures/outlook-graph-events.json', import.meta.url), 'utf8'))
const range = { start: new Date(fixture.range.start), end: new Date(fixture.range.end) }
const getToken = async () => 'graph-fixture'
const minute = 60_000
const shift = (iso, minutes) => new Date(Date.parse(iso) + minutes * minute).toISOString()
const check = (outlook, [startAt, endAt]) => outlookCheck({ startAt, endAt }, outlook)

function graphPages(pages) {
  const fetch = vi.fn(async () => Response.json(pages[fetch.mock.calls.length - 1]))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function readCalendar(pages) {
  graphPages(pages)
  const { events, truncated } = await listEvents({ getToken, ...range })
  return { phase: 'ready', events, truncated }
}

afterEach(() => vi.unstubAllGlobals())

describe('Outlook events read in the browser agree with the planner (shared fixture)', () => {
  for (const { name, event, blocks, complete, client, probe } of fixture.cases) {
    it(name, async () => {
      const outlook = await readCalendar([{ value: [event] }])
      expect(outlook.truncated).toBe(!complete)
      if (!complete) {
        // A calendar that can't be read in full confirms nothing, anywhere.
        expect(check(outlook, [fixture.range.start, fixture.range.end])).toMatchObject({ state: 'unknown', reason: 'unreadable' })
        return
      }
      for (const block of blocks) {
        expect(check(outlook, block).state).toBe(client)
        // Exactly that time: the half hours either side stay free.
        expect(check(outlook, [shift(block[0], -30), block[0]]).state).toBe('verified')
        expect(check(outlook, [block[1], shift(block[1], 30)]).state).toBe('verified')
      }
      if (!blocks.length) expect(check(outlook, probe).state).toBe('verified')
    })
  }

  it('reads every readable event across pages as one complete calendar', async () => {
    const readable = fixture.cases.filter(({ complete }) => complete)
    const half = Math.ceil(readable.length / 2)
    const outlook = await readCalendar([
      { value: readable.slice(0, half).map(({ event }) => event), '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skip=' + half },
      { value: readable.slice(half).map(({ event }) => event) },
    ])
    expect(outlook.truncated).toBe(false)
    // Together some events overlap (the unknown half hour sits inside the busy course), so each is only required to be
    // blocked, never shown as free.
    for (const { blocks } of readable) for (const block of blocks) expect(check(outlook, block).state).not.toBe('verified')
    expect(outlook.events).toHaveLength(readable.filter(({ event }) => !event.isCancelled).length)
  })
})

describe('Private and zero-length Outlook events (Sub-batch 4E)', () => {
  const caseNamed = (name) => fixture.cases.find((item) => item.name === name).event
  const labels = { busy: 'Busy', untitled: 'No title', status: { busy: 'Busy', free: 'Free', oof: 'Away' } }

  it('keeps a private event’s own availability but never its subject or location', async () => {
    const { events } = await readCalendar([{ value: [caseNamed('private free event'), { ...caseNamed('private busy event'), location: { displayName: 'Clinic' } }] }])
    expect(events.map(({ showAs, subject, location, restricted }) => [showAs, subject, location, restricted]))
      .toEqual([['free', null, null, true], ['busy', null, null, true]])
    const shown = [...calendarEventMap({ duties: [], outlook: events, outlookLabels: labels }).values()].map(({ input }) => input.title)
    expect(shown).toEqual(['Free', 'Busy'])
    expect(JSON.stringify(shown)).not.toMatch(/SYNCAI-TEST|Clinic/)
  })

  it('does not mark anything as overlapping a meeting that holds no time', async () => {
    const { events } = await readCalendar([{ value: [caseNamed('zero-length event holds no time')] }])
    const block = { id: 'b1', title: 'Report', startAt: '2099-12-28T01:30:00.000Z', endAt: '2099-12-28T02:30:00.000Z' }
    const entries = [...calendarEventMap({ duties: [], outlook: events, outlookLabels: labels, accepted: [block] }).values()]
    expect(entries.map((entry) => protectedOverlap(entry, entries, true))).toEqual([false, false])
  })
})
