// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesProvider } from '../../lib/preferences.jsx'
import TeamCalendar from './TeamCalendar.jsx'

vi.hoisted(() => {
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Phase 3D.2 Sub-batch 4E (B014): My Plan for an active officer whose own Outlook has a meeting added after their plan
// was accepted. Synthetic data only. Monday 28 Dec 2099; Tuesday 10:00-12:00 SGT is 02:00-04:00 UTC.
const outlook = vi.hoisted(() => ({ refresh: null, events: [] }))
vi.mock('./useOutlookEvents.js', () => ({ default: (enabled) => enabled
  ? { phase: 'ready', truncated: false, events: outlook.events, error: null, refresh: outlook.refresh } : { phase: 'hidden' } }))

const officer = { id: 'officer-1', role: 'member', status: 'active', name: 'Officer One', teams: [{ kind: 'member' }] }
const preferences = { days: [1, 2, 3, 4, 5], workStart: '08:30', workEnd: '17:30', lunchStart: '12:30', lunchEnd: '13:30', lunchByDay: {}, focus: [], maxMinutes: 480 }
const duty = (id, title, category) => ({ id, title, category, officerId: officer.id, type: 'flexible', status: 'scheduled', revision: 1, durationMinutes: 60 })
const block = (id, assignmentId, title, startAt, endAt) => ({ id, assignmentId, title, startAt, endAt, durationMinutes: 60, travel: [] })
// Sub-batch 4E.1: an accepted field-visit booking on Wednesday 10:00-11:00 SGT, with the first-visit travel the server
// reserves before it (09:30-10:00) listed as bookingTravel.
const booking = { ...duty('a-visit', 'Resident appointment', 'Resident'), type: 'fixed', status: 'protected',
  startAt: '2099-12-30T02:00:00.000Z', endAt: '2099-12-30T03:00:00.000Z', fieldVisit: true, travelMinutes: 30, location: 'SYNCAI-TEST Block 1' }
const calendar = {
  officers: [officer], fixedHistory: [], conflicts: [], recordedTravel: [], exceptions: [], priorityFactors: [], categories: ['Inspection', 'Resident'],
  assignments: [duty('a-report', 'Inspection report', 'Inspection'), duty('a-call', 'Resident call', 'Resident'), booking],
  bookingTravel: [{ id: 'start:a-visit', destinationId: 'a-visit', title: 'Resident appointment', assignmentId: null, durationMinutes: 30,
    startAt: '2099-12-30T01:30:00.000Z', endAt: '2099-12-30T02:00:00.000Z' }],
  accepted: [block('e-report', 'a-report', 'Inspection report', '2099-12-29T02:00:00.000Z', '2099-12-29T03:00:00.000Z'),
    block('e-call', 'a-call', 'Resident call', '2099-12-29T03:00:00.000Z', '2099-12-29T03:30:00.000Z')],
}
const requests = []
function answer(url) {
  const { pathname } = new URL(url, 'http://localhost')
  requests.push(pathname)
  if (pathname.endsWith('/planning/preferences')) return preferences
  if (pathname.endsWith('/planning/drafts')) return { draft: null }
  if (pathname.endsWith('/planning/calendar')) return calendar
  if (pathname.endsWith('/planning/availability')) return { workload: { days: [], period: {}, outlookStatus: 'confirmed', proposal: null } }
  throw new Error('Unexpected request ' + pathname)
}
const count = (path) => requests.filter((pathname) => pathname === '/api/planning/' + path).length
const until = async (condition) => {
  for (let tries = 0; tries < 100 && !condition(); tries++) await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(condition()).toBe(true)
}
const summary = () => container.querySelector('.planning-conflicts summary')?.textContent ?? ''
const items = () => [...container.querySelectorAll('.planning-conflicts li')].map((item) => item.textContent)
const chooseCategory = async (value) => {
  await act(async () => container.querySelector('button[aria-label="Filters"]').click())
  const select = document.querySelector('.planning-filter-popover select')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const refreshOutlook = async () => {
  await act(async () => container.querySelector('button[aria-label="Calendar options"]').click())
  const refresh = [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === 'Refresh Outlook')
  await act(async () => refresh.click())
}

let root
let container
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2099-12-28T00:00:00.000Z'))
  outlook.refresh = vi.fn()
  outlook.events = [{ id: 'added', subject: 'SYNCAI-TEST meeting', start: new Date('2099-12-29T02:00:00Z'), end: new Date('2099-12-29T04:00:00Z'), allDay: false, showAs: 'busy' }]
  vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(answer(url)), { status: 200, headers: { 'content-type': 'application/json' } })))
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root.render(<PreferencesProvider><FluentProvider theme={webLightTheme}>
    <TeamCalendar me={officer} getToken={async () => 'test-token'} />
  </FluentProvider></PreferencesProvider>))
  await until(() => summary().length > 0)
})
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  requests.length = 0
})

describe('Outlook meetings added after acceptance, in My Plan', () => {
  it('names every overlapping block, including ones the category filter hides, and moves nothing', async () => {
    expect(summary()).toBe('2 scheduling conflicts with your availability. Nothing has been moved.')
    expect(items()[0]).toMatch(/^Inspection report \(Tue 29 Dec, 10:00–11:00\) overlaps an Outlook meeting at 10:00–12:00\./)
    expect(items().join(' ')).not.toMatch(/SYNCAI-TEST/)
    await chooseCategory('Inspection')
    expect(summary()).toBe('2 scheduling conflicts with your availability. Nothing has been moved.')
    expect(items().some((item) => item.startsWith('Resident call'))).toBe(true)
  })

  it('reads Outlook again with the workload and commitments when the officer refreshes it', async () => {
    await until(() => count('availability') > 0)
    const before = { availability: count('availability'), calendar: count('calendar') }
    await act(async () => container.querySelector('button[aria-label="Calendar options"]').click())
    const refresh = [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === 'Refresh Outlook')
    // The meeting was removed in Outlook: once it is read again, its conflicts clear.
    outlook.events = []
    await act(async () => refresh.click())
    expect(outlook.refresh).toHaveBeenCalledTimes(1)
    await until(() => count('availability') > before.availability && count('calendar') > before.calendar)
    await until(() => container.querySelector('.planning-calendar').getAttribute('aria-busy') === 'false')
    expect(summary()).toBe('')
    expect(container.querySelectorAll('.planning-conflicts li')).toHaveLength(0)
  })

  it('draws and checks the travel before an accepted booking with no draft open, also while the booking is filtered out', async () => {
    const travelCards = () => [...container.querySelectorAll('.planning-event[data-source="field-visit-travel"]')]
    await until(() => travelCards().length === 1)
    expect(travelCards()[0].textContent).toMatch(/30 min · Resident appointment/)
    // A site call is added in Outlook during that travel and the officer refreshes.
    outlook.events = [{ id: 'site-call', subject: 'SYNCAI-TEST site call', start: new Date('2099-12-30T01:40:00Z'),
      end: new Date('2099-12-30T01:50:00Z'), allDay: false, showAs: 'busy' }]
    const calendarReads = count('calendar')
    await refreshOutlook()
    await until(() => count('calendar') > calendarReads && summary() === '1 scheduling conflict with your availability. Nothing has been moved.')
    expect(items()).toHaveLength(1)
    expect(items()[0]).toMatch(/^Travel before Resident appointment \(Wed 30 Dec, 09:30–10:00\) overlaps an Outlook meeting at 09:40–09:50\. Ask your manager to move or reassign Resident appointment\./)
    expect(items()[0]).not.toMatch(/SYNCAI-TEST|Return/)
    // The booking and its travel card are hidden by the category filter, and the travel is still checked.
    await chooseCategory('Inspection')
    expect(travelCards()).toHaveLength(0)
    expect(items()).toHaveLength(1)
    expect(items()[0]).toMatch(/^Travel before Resident appointment/)
  })
})
