// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesProvider } from '../../lib/preferences.jsx'
import { EVENT_SOURCE } from './calendarEvents.js'
import CalendarEventCard from './CalendarEventCard.jsx'
import TeamCalendar from './TeamCalendar.jsx'

// A narrow window, so My Plan opens in Day view as it does on a phone (TeamCalendar's initial view).
vi.hoisted(() => {
  window.matchMedia = (query) => ({ matches: query === '(max-width: 40rem)', media: query,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// PR review of 30d2a82 (1 Jan 2027), finding 1: Team Calendar cards must name their assigned officer, while keeping the
// location or category. Synthetic data only. Monday 28 Dec 2099; 10:00 SGT is 02:00 UTC.
const formatTime = (value) => new Date(value).toISOString()
const meta = (card) => [...card.querySelectorAll('.planning-event-meta > span')].map((item) => [item.className, item.textContent])

let root, node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function render(element) {
  node = document.body.appendChild(document.createElement('div'))
  root = createRoot(node)
  await act(async () => root.render(<FluentProvider theme={webLightTheme}>{element}</FluentProvider>))
}

describe('A calendar card names its officer in the Team Calendar', () => {
  const event = { title: 'Pump room check', start: new Date('2099-12-28T02:00:00.000Z'), end: new Date('2099-12-28T03:00:00.000Z'),
    allDay: false, extendedProps: { source: EVENT_SOURCE.duty } }
  const card = (data, officer) => render(<CalendarEventCard event={event} data={{ title: 'Pump room check', ...data }} viewType="timeGridDay"
    officer={officer} formatTime={formatTime} formatAllDay={formatTime} />)

  it('shows the officer after the time, with the location kept as secondary detail', async () => {
    await card({ category: 'Inspection', location: 'SYNCAI-TEST Block 305' }, 'Officer Two')
    expect(meta(document.querySelector('.planning-event'))).toEqual([
      ['', '10:00–11:00'], ['planning-event-officer', 'Officer Two'], ['planning-event-secondary', 'SYNCAI-TEST Block 305']])
  })

  it('still shows the officer when the duty has a category but no location (the reported case)', async () => {
    await card({ category: 'Inspection' }, 'Officer Two')
    expect(meta(document.querySelector('.planning-event'))).toEqual([
      ['', '10:00–11:00'], ['planning-event-officer', 'Officer Two'], ['planning-event-secondary', 'Inspection']])
    expect(document.querySelector('.planning-event .visually-hidden').textContent).toContain('Officer Two')
  })

  it('names no officer in the officer’s own calendar', async () => {
    await card({ category: 'Inspection', location: 'SYNCAI-TEST Block 305' }, null)
    expect(document.querySelector('.planning-event-officer')).toBeNull()
    expect(meta(document.querySelector('.planning-event'))).toEqual([['', '10:00–11:00'], ['planning-event-secondary', 'SYNCAI-TEST Block 305']])
  })
})

describe('Manager: My Plan → Team Calendar → Day view', () => {
  const manager = { id: 'manager-1', role: 'manager', status: 'active', name: 'Manager One', teams: [{ kind: 'manager' }] }
  const officers = [{ id: 'officer-1', name: 'Officer One' }, { id: 'officer-2', name: 'Officer Two' }]
  const booking = (id, officer, title, startAt, endAt, extra) => ({ id, title, officerId: officer.id, officerName: officer.name, type: 'fixed',
    status: 'protected', revision: 1, durationMinutes: 60, startAt, endAt, ...extra })
  const calendar = {
    officers, fixedHistory: [], conflicts: [], recordedTravel: [], exceptions: [], priorityFactors: [], categories: ['Inspection', 'Resident'],
    accepted: [], bookingTravel: [],
    assignments: [
      booking('a-1', officers[0], 'Lift lobby inspection', '2099-12-28T02:00:00.000Z', '2099-12-28T03:00:00.000Z', { category: 'Inspection' }),
      booking('a-2', officers[1], 'Resident visit', '2099-12-28T05:00:00.000Z', '2099-12-28T06:00:00.000Z',
        { category: 'Resident', location: 'SYNCAI-TEST Block 210' }),
    ],
  }
  const answer = (url) => {
    const { pathname } = new URL(url, 'http://localhost')
    if (pathname.endsWith('/planning/preferences')) return { days: [1, 2, 3, 4, 5], workStart: '08:30', workEnd: '17:30', lunchByDay: {}, focus: [], maxMinutes: 480 }
    if (pathname.endsWith('/planning/drafts')) return { draft: null }
    if (pathname.endsWith('/planning/calendar')) return calendar
    if (pathname.endsWith('/planning/availability')) return { workload: { days: [], period: {}, outlookStatus: 'confirmed', proposal: null } }
    throw new Error('Unexpected request ' + pathname)
  }
  const cards = () => [...node.querySelectorAll('.planning-event[data-source="syncai-duty"]')]
  const until = async (condition) => {
    for (let tries = 0; tries < 100 && !condition(); tries++) await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(Boolean(condition())).toBe(true)
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2099-12-28T00:00:00.000Z'))
    vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(answer(url)), { status: 200, headers: { 'content-type': 'application/json' } })))
    node = document.body.appendChild(document.createElement('div'))
    root = createRoot(node)
    await act(async () => root.render(<PreferencesProvider><FluentProvider theme={webLightTheme}>
      <TeamCalendar me={manager} getToken={async () => 'test-token'} />
    </FluentProvider></PreferencesProvider>))
  })

  it('names the assigned officer on each booking, keeping its location or category', async () => {
    await until(() => node.querySelector('button[aria-label="Team Calendar"]'))
    await act(async () => node.querySelector('button[aria-label="Team Calendar"]').click())
    await until(() => cards().length === 2)
    expect(node.querySelector('.planning-calendar-grid').dataset.view).toBe('timeGridDay')
    expect(cards().map((card) => [card.querySelector('.planning-event-name').textContent, card.querySelector('.planning-event-officer')?.textContent,
      card.querySelector('.planning-event-secondary')?.textContent])).toEqual([
      ['Lift lobby inspection', 'Officer One', 'Inspection'],
      ['Resident visit', 'Officer Two', 'SYNCAI-TEST Block 210'],
    ])
    // Back in the manager's own calendar, no card names an officer.
    await act(async () => node.querySelector('button[aria-label="My Calendar"]').click())
    await until(() => !node.querySelector('.planning-event-officer'))
  })
})
