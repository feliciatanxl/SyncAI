// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesProvider } from '../../lib/preferences.jsx'
import TeamCalendar from './TeamCalendar.jsx'

// jsdom has no matchMedia; the preferences module reads it as it loads, so this runs before the imports.
vi.hoisted(() => {
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// The officer's own Outlook calendar, fully read and empty (synthetic): the hook needs a Microsoft sign-in.
vi.mock('./useOutlookEvents.js', () => ({ default: (enabled) => enabled
  ? { phase: 'ready', truncated: false, events: [], error: null, refresh() {} } : { phase: 'hidden' } }))

// Phase 3D.2 Sub-batch 4D: My Plan mounted for an active officer, with the SyncAI API answered in the page (synthetic data).
const officer = { id: 'officer-1', role: 'member', status: 'active', name: 'Officer One', teams: [{ kind: 'member' }] }
const preferences = { days: [1, 2, 3, 4, 5], workStart: '08:30', workEnd: '17:30', lunchStart: '12:30', lunchEnd: '13:30', lunchByDay: {}, focus: [], maxMinutes: 390 }
const datesOf = (start, end) => {
  const dates = []
  for (let time = Date.parse(start); time < Date.parse(end); time += 86_400_000) dates.push(new Date(time + 8 * 3_600_000).toISOString().slice(0, 10))
  return dates
}
const workDay = (date) => ({ date, working: true, hours: { startAt: date + 'T00:30:00.000Z', endAt: date + 'T09:30:00.000Z', temporary: false },
  workingMinutes: 480, unavailableMinutes: 0, limitMinutes: 390, committedMinutes: 90, recordedMinutes: 0, travelMinutes: 0, recordedTravelMinutes: 0,
  bookedMinutes: 0, plannedMinutes: 90, outlookMinutes: 0, proposedMinutes: 0, proposedTravelMinutes: 0, actualMinutes: 0, remainingMinutes: 300,
  excessMinutes: 0, freeMinutes: 390, outlook: 'confirmed' })
const requests = []
function answer(url) {
  const { pathname, searchParams } = new URL(url, 'http://localhost')
  requests.push(pathname)
  if (pathname.endsWith('/planning/preferences')) return preferences
  if (pathname.endsWith('/planning/drafts')) return { draft: null }
  if (pathname.endsWith('/planning/calendar')) {
    return { officers: [officer], assignments: [], fixedHistory: [], conflicts: [], accepted: [], recordedTravel: [], exceptions: [], categories: [], priorityFactors: [] }
  }
  if (pathname.endsWith('/planning/availability')) {
    const days = datesOf(searchParams.get('start'), searchParams.get('end')).map(workDay)
    return { workload: { days, period: {}, outlookStatus: 'confirmed', proposal: null } }
  }
  throw new Error('Unexpected request ' + pathname)
}

let root
let container
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.unstubAllGlobals()
  requests.length = 0
})

describe('My Plan workload headers (Sub-batch 4D)', () => {
  it('renders for an active officer before the calendar period is known, then shows each day’s workload', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(answer(url)), { status: 200, headers: { 'content-type': 'application/json' } })))
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    // The first render has no period yet, and no workload: it must not read either.
    await act(async () => root.render(<PreferencesProvider><FluentProvider theme={webLightTheme}>
      <TeamCalendar me={officer} getToken={async () => 'test-token'} />
    </FluentProvider></PreferencesProvider>))
    for (let tries = 0; tries < 50 && !container.querySelector('.planning-day-load'); tries++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    }
    expect(requests).toContain('/api/planning/availability')
    const headers = [...container.querySelectorAll('.planning-day-load')]
    expect(headers.length).toBe(5)
    for (const header of headers) {
      expect(header.querySelector('.planning-day-load-full').textContent).toBe('1h 30m / 6h 30m')
      expect(header.dataset.state).toBe('normal')
    }
  })
})
