// @vitest-environment jsdom
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Phase 3D.2 Sub-batch 4E (B014): the officer's Outlook as My Plan loads it. Only the latest request for the current
// account and period is ever shown. Synthetic data only.
const graph = vi.hoisted(() => ({ accountId: 'account-a', calls: [], tokenFor: {} }))
// Like the real hook, the token function stays the same for an account and changes with it.
vi.mock('../../auth/useGraph.js', () => ({
  useGraph: () => ({ accountId: graph.accountId,
    tokenFor: graph.tokenFor[graph.accountId] ??= (scopes, interactive) => `token:${graph.accountId}:${interactive}` }),
}))
vi.mock('../../auth/msal.js', () => ({
  GRAPH_SCOPES: { calendar: ['Calendars.Read'] },
  graphReturnError: () => null, clearGraphReturnError: () => {}, markReturnSection: () => {}, clearReturnSection: () => {},
}))
vi.mock('../../lib/graph.js', async (original) => ({
  ...(await original()),
  // Each read waits until the test settles it, so responses can arrive in any order.
  listEvents: ({ getToken, start, signal }) => new Promise((resolve, reject) => {
    graph.calls.push({ token: getToken, start: start.toISOString(), signal, resolve, reject })
  }),
}))
const { default: useOutlookEvents } = await import('./useOutlookEvents.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const week = (start, revision) => ({ start, end: start.replace('-28T', '-31T'), revision })
const periodA = week('2099-12-28T00:00:00.000Z', 1)
const periodB = week('2100-01-04T00:00:00.000Z', 2)
const meeting = (id) => ({ id, subject: null, start: new Date('2099-12-29T02:00:00Z'), end: new Date('2099-12-29T03:00:00Z'), allDay: false, showAs: 'busy' })

let root
let latest
// Records what the hook returned after each render, without changing anything during render.
function Probe({ enabled = true, period, scope = 0, onValue }) {
  const value = useOutlookEvents(enabled, period, scope)
  useLayoutEffect(() => onValue(value))
  return null
}
const render = async (props) => act(async () => root.render(<Probe {...props} onValue={(value) => { latest = value }} />))
const settle = async (call, value) => act(async () => call.resolve(value))
const ids = () => (latest.events ?? []).map(({ id }) => id)

beforeEach(() => {
  graph.accountId = 'account-a'
  graph.calls.length = 0
  root = createRoot(document.createElement('div'))
})
afterEach(() => act(async () => root.unmount()))

describe('Loading the officer’s own Outlook in My Plan', () => {
  it('shows only the latest period: an older response arriving late never replaces it', async () => {
    await render({ period: periodA })
    await render({ period: periodB })
    expect(graph.calls.map(({ start }) => start)).toEqual([periodA.start, periodB.start])
    expect(graph.calls[0].signal.aborted).toBe(true)
    await settle(graph.calls[1], { events: [meeting('week-b')], truncated: false })
    await settle(graph.calls[0], { events: [meeting('week-a')], truncated: false })
    expect([latest.phase, ids()]).toEqual(['ready', ['week-b']])
  })

  it('reads again on refresh, so an added meeting appears and a removed one disappears, and a slower earlier read is ignored', async () => {
    await render({ period: periodA })
    await settle(graph.calls[0], { events: [], truncated: false })
    expect([latest.phase, ids()]).toEqual(['ready', []])
    await act(async () => latest.refresh())
    expect(latest.phase).toBe('loading')
    await act(async () => latest.refresh())
    expect(graph.calls[1].signal.aborted).toBe(true)
    await settle(graph.calls[2], { events: [meeting('added')], truncated: false })
    await settle(graph.calls[1], { events: [], truncated: false })
    expect(ids()).toEqual(['added'])
    await act(async () => latest.refresh())
    await settle(graph.calls[3], { events: [], truncated: false })
    expect(ids()).toEqual([])
  })

  it('never shows one account’s calendar after switching to another', async () => {
    await render({ period: periodA })
    await settle(graph.calls[0], { events: [meeting('account-a-meeting')], truncated: false })
    expect(ids()).toEqual(['account-a-meeting'])
    graph.accountId = 'account-b'
    await render({ period: periodA })
    expect([latest.phase, ids()]).toEqual(['loading', []])
    expect(graph.calls.at(-1).token).toBe('token:account-b:false')
    await settle(graph.calls[0], { events: [meeting('late-a')], truncated: false })
    expect(ids()).toEqual([])
    await settle(graph.calls.at(-1), { events: [meeting('account-b-meeting')], truncated: false })
    expect(ids()).toEqual(['account-b-meeting'])
  })

  it('reports an incomplete or failed read as such, never as an empty calendar', async () => {
    await render({ period: periodA })
    await settle(graph.calls[0], { events: [meeting('partial')], truncated: true })
    expect([latest.phase, latest.truncated]).toEqual(['ready', true])
    await act(async () => latest.refresh())
    await act(async () => graph.calls[1].reject(Object.assign(new Error('Graph down'), { name: 'GraphError' })))
    expect(latest.phase).toBe('error')
    expect(latest.events).toBeUndefined()
  })

  it('reads nothing when Outlook is hidden or there is no Microsoft account', async () => {
    await render({ enabled: false, period: periodA })
    expect(latest).toEqual({ phase: 'hidden' })
    graph.accountId = undefined
    await render({ period: periodA })
    expect(latest).toEqual({ phase: 'error', error: { kind: 'account' } })
    expect(graph.calls).toEqual([])
  })
})
