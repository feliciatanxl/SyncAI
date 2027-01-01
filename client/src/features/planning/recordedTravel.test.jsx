// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { EVENT_SOURCE } from './calendarEvents.js'
import CalendarEventCard from './CalendarEventCard.jsx'
import { TravelDetailsDialog } from './ScheduleDraftDialog.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Phase 3D.2 Sub-batch 4C. Synthetic data only. Monday 4 Jan 2100, 10:00–10:30 SGT is 02:00–02:30 UTC.
const leg = { id: 'recorded:visit', title: 'Lift lobby visit', durationMinutes: 30, startAt: '2100-01-04T02:00:00.000Z', endAt: '2100-01-04T02:30:00.000Z' }
const event = { title: '30 min · Lift lobby visit', start: new Date(leg.startAt), end: new Date(leg.endAt), allDay: false,
  extendedProps: { source: EVENT_SOURCE.travel } }
const formatTime = (value) => new Date(value).toISOString()

let root, node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
})
async function render(element) {
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root.render(<FluentProvider theme={webLightTheme}>{element}</FluentProvider>))
}

describe('Travel kept with recorded field-visit work', () => {
  it('marks recorded travel subtly on the calendar and reads its status out, leaving other travel unmarked', async () => {
    await render(<CalendarEventCard event={event} data={{ ...leg, status: 'Recorded' }} viewType="timeGridWeek" formatTime={formatTime} formatAllDay={formatTime} />)
    const card = document.querySelector('.planning-event')
    expect([card.dataset.source, card.dataset.recorded]).toEqual([EVENT_SOURCE.travel, 'true'])
    expect(card.querySelector('.visually-hidden').textContent).toContain('Recorded')
    act(() => root.unmount())
    node.remove()
    await render(<CalendarEventCard event={event} data={{ ...leg, status: 'Accepted' }} viewType="timeGridWeek" formatTime={formatTime} formatAllDay={formatTime} />)
    expect(document.querySelector('.planning-event').dataset.recorded).toBeUndefined()
  })

  it('explains in its details that recorded travel stays and offers no action but Close', async () => {
    await render(<TravelDetailsDialog entry={{ ...leg, status: 'Recorded' }} formatTime={formatTime} onClose={() => {}} />)
    const text = document.body.textContent
    expect(text).toContain('Travel for a field visit with recorded progress. It stays in your calendar and daily workload and can’t be moved or returned.')
    expect([...document.querySelectorAll('button')].map((item) => item.textContent.trim()).filter(Boolean)).toEqual(['Close'])
    act(() => root.unmount())
    node.remove()
    await render(<TravelDetailsDialog entry={{ ...leg, status: 'Accepted' }} formatTime={formatTime} onClose={() => {}} />)
    expect(document.body.textContent).not.toContain('recorded progress')
  })
})
