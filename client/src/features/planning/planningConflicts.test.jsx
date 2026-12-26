// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { blockConflicts, conflictEventId, EVENT_SOURCE, outlookCheck, outlookMessage } from './calendarEvents.js'
import CalendarEventCard from './CalendarEventCard.jsx'
import DutyDetails from './DutyDetails.jsx'
import { ConflictSummary } from './PlanningConflicts.jsx'
import { ProposedDutyDialog } from './ScheduleDraftDialog.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Phase 3D.2 Sub-batch 4B. Synthetic data only. Monday 28 Dec 2099, 10:00–11:00 SGT is 02:00–03:00 UTC.
const block = { startAt: '2099-12-28T02:00:00.000Z', endAt: '2099-12-28T03:00:00.000Z' }
const meeting = (start, end, showAs = 'busy', extra = {}) => ({ id: start, subject: 'Private subject', start: new Date(start), end: new Date(end), allDay: false, showAs, ...extra })
const ready = (events, truncated = false) => ({ phase: 'ready', truncated, events })

describe('Outlook status for the officer’s own blocks', () => {
  it('separates a verified time, a confirmed meeting and availability that cannot be verified, without meeting subjects', () => {
    const verified = outlookCheck(block, ready([meeting('2099-12-28T03:00:00Z', '2099-12-28T04:00:00Z'), meeting('2099-12-28T02:00:00Z', '2099-12-28T02:30:00Z', 'free')]))
    expect([verified.state, outlookMessage(verified)]).toEqual(['verified', 'Checked: no Outlook meetings at this time.'])
    const busy = outlookCheck(block, ready([meeting('2099-12-28T02:00:00Z', '2099-12-28T02:30:00Z', 'tentative')]))
    expect([busy.state, outlookMessage(busy)]).toEqual(['conflict', 'Overlaps an Outlook meeting at 10:00–10:30.'])
    const unknown = outlookCheck(block, ready([meeting('2099-12-28T02:30:00Z', '2099-12-28T03:30:00Z', 'unknown')]))
    expect([unknown.state, outlookMessage(unknown)]).toEqual(['unknown', 'Can’t be confirmed free: an Outlook event at 10:30–11:30 has no availability status.'])
    const allDay = outlookCheck(block, ready([meeting('2099-12-28T00:00:00Z', '2099-12-29T00:00:00Z', 'oof', { allDay: true })]))
    expect(allDay.state).toBe('conflict')
    for (const outlook of [{ phase: 'loading' }, { phase: 'error' }, ready([], true)]) {
      expect(outlookMessage(outlookCheck(block, outlook))).toBe('Not checked: your Outlook calendar couldn’t be read in full.')
    }
    expect(outlookMessage(outlookCheck(block, { phase: 'disconnected' }))).toBe('Not checked: connect Outlook to check this time.')
    expect(JSON.stringify([busy, unknown, outlookMessage(busy), outlookMessage(unknown)])).not.toMatch(/Private subject/)
  })

  it('maps server conflicts to calendar blocks and adds Outlook meetings only as confirmed conflicts on the officer’s blocks', () => {
    expect([conflictEventId('fixed:a1'), conflictEventId('entry:e1')]).toEqual([EVENT_SOURCE.duty + ':a1', EVENT_SOURCE.accepted + ':e1'])
    const server = [{ code: 'lunch', refs: ['entry:e1'], date: '2099-12-28', message: 'Report overlaps your lunch break.', resolution: 'Return it.' },
      { code: 'protected_overlap', refs: ['fixed:a1', 'entry:e2'], date: '2099-12-28', message: 'Pump check overlaps Valve report.' },
      { code: 'daily_limit', refs: [], date: '2099-12-28', message: 'Mon 28 Dec: over the limit.' }]
    const outlook = ready([meeting('2099-12-28T02:00:00Z', '2099-12-28T02:30:00Z'), meeting('2099-12-28T05:00:00Z', '2099-12-28T06:00:00Z', 'unknown')])
    const blocks = [
      { eventId: EVENT_SOURCE.accepted + ':e3', title: 'Inspection report', ...block, releasable: true },
      { eventId: EVENT_SOURCE.duty + ':a2', title: 'Site inspection', ...block, releasable: false },
      { eventId: EVENT_SOURCE.accepted + ':e4', title: 'Unknown status', startAt: '2099-12-28T05:00:00.000Z', endAt: '2099-12-28T06:00:00.000Z', releasable: true },
      { eventId: EVENT_SOURCE.accepted + ':e5', title: 'Ended', startAt: '2099-12-26T02:00:00.000Z', endAt: '2099-12-26T03:00:00.000Z', releasable: false },
    ]
    const { all, byEvent } = blockConflicts({ conflicts: server, blocks, outlook: { ...outlook, events: [...outlook.events,
      meeting('2099-12-26T02:00:00Z', '2099-12-26T03:00:00Z')] }, now: Date.parse('2099-12-27T00:00:00Z') })
    expect(byEvent.get(EVENT_SOURCE.accepted + ':e1').map(({ code }) => code)).toEqual(['lunch'])
    expect(byEvent.get(EVENT_SOURCE.duty + ':a1')).toEqual(byEvent.get(EVENT_SOURCE.accepted + ':e2'))
    expect(all.filter(({ code }) => code === 'outlook_busy').map(({ message, resolution }) => [message, resolution])).toEqual([
      ['Inspection report (Mon 28 Dec, 10:00–11:00) overlaps an Outlook meeting at 10:00–10:30.', 'Return Inspection report to Unscheduled Tasks to plan it again.'],
      ['Site inspection (Mon 28 Dec, 10:00–11:00) overlaps an Outlook meeting at 10:00–10:30.', 'Ask your manager to move or reassign Site inspection.'],
    ])
    expect(byEvent.has(EVENT_SOURCE.accepted + ':e4')).toBe(false)
    expect(byEvent.has(EVENT_SOURCE.accepted + ':e5')).toBe(false)
    expect(all).toHaveLength(5)
  })
})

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
const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label)
const click = (label) => act(async () => button(label).click())
const formatTime = (value) => new Date(value).toISOString()

describe('Conflict markers, explanations and the Return to Unscheduled Tasks action', () => {
  const lunch = { code: 'lunch', message: 'Report writing (Mon 28 Dec, 12:30–13:30) overlaps your lunch break (12:30–13:30).',
    resolution: 'Return Report writing to Unscheduled Tasks to plan it again.' }

  it('marks a conflicting card subtly and reads the conflict out with it', async () => {
    const event = { title: 'Report writing', start: new Date(block.startAt), end: new Date(block.endAt), allDay: false,
      extendedProps: { source: EVENT_SOURCE.accepted } }
    await render(<CalendarEventCard event={event} data={{ title: 'Report writing' }} viewType="timeGridWeek" formatTime={formatTime}
      formatAllDay={formatTime} conflicts={[lunch]} />)
    const card = document.querySelector('.planning-event')
    expect(card.dataset.conflict).toBe('true')
    expect(card.querySelector('.planning-event-conflict')).not.toBeNull()
    expect(card.querySelector('.visually-hidden').textContent).toContain('Conflict: ' + lunch.message)
    await act(async () => root.render(<FluentProvider theme={webLightTheme}><CalendarEventCard event={event} data={{ title: 'Report writing' }}
      viewType="timeGridWeek" formatTime={formatTime} formatAllDay={formatTime} /></FluentProvider>))
    expect(document.querySelector('.planning-event').dataset.conflict).toBeUndefined()
    expect(document.querySelector('.planning-event-conflict')).toBeNull()
  })

  it('explains the conflict and Outlook status, and returns the block only after confirmation', async () => {
    const onRelease = vi.fn(async () => { throw new Error('This block is no longer in your accepted plan. Refresh My Plan to see the current schedule.') })
    const entry = { id: 'e1', assignmentId: 'a1', title: 'Report writing', accepted: true, ...block, durationMinutes: 60, priorityReason: 'Earliest deadline.' }
    await render(<ProposedDutyDialog entry={entry} formatTime={formatTime} priorityFactors={[]} onClose={() => {}} onEdit={() => {}}
      conflicts={[lunch]} outlook="Checked: no Outlook meetings at this time." onRelease={onRelease} />)
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog.querySelector('.planning-block-conflicts').textContent).toContain(lunch.message + ' ' + lunch.resolution)
    expect(dialog.textContent).toContain('OutlookChecked: no Outlook meetings at this time.')
    await click('Return to Unscheduled Tasks')
    expect(onRelease).not.toHaveBeenCalled()
    expect(document.querySelector('.planning-release-confirm').textContent).toMatch(/duty stays assigned to you and its 60 minutes go back to\s+your backlog/)
    expect(document.activeElement).toBe(document.querySelector('.planning-release-confirm'))
    await click('Keep block')
    expect(document.querySelector('.planning-release-confirm')).toBeNull()
    await click('Return to Unscheduled Tasks')
    await click('Confirm return')
    expect(onRelease).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="dialog"]').textContent).toContain('This block is no longer in your accepted plan.')
    expect(button('Confirm return').disabled).toBe(false)
  })

  it('offers no release where the server would refuse it, and guides the officer to their manager for a booking', async () => {
    const entry = { id: 'e1', assignmentId: 'a1', title: 'Recorded block', accepted: true, ...block, durationMinutes: 60,
      progress: { completedMinutes: 60, plannedMinutes: 60 } }
    await render(<ProposedDutyDialog entry={entry} formatTime={formatTime} priorityFactors={[]} onClose={() => {}} onEdit={() => {}} />)
    expect(button('Return to Unscheduled Tasks')).toBeUndefined()
    const booking = { id: 'a2', officerName: 'Officer One', category: 'Inspection', type: 'fixed', status: 'protected', title: 'Site inspection', ...block }
    const outside = { code: 'outside_hours', message: 'Site inspection (Mon 28 Dec, 15:30–16:30) is outside your working hours (08:30–15:00).',
      resolution: 'Ask your manager to move or reassign Site inspection.' }
    await act(async () => root.render(<FluentProvider theme={webLightTheme}><DutyDetails duty={booking} priorityFactors={[]} formatTime={formatTime}
      onClose={() => {}} onEdit={() => {}} onCancel={() => {}} conflicts={[outside]} outlook="Overlaps an Outlook meeting at 10:00–10:30."
      guidance="Fixed appointments stay in your calendar until your manager moves or reassigns them." /></FluentProvider>))
    const text = document.querySelector('[role="dialog"]').textContent
    expect(text).toContain(outside.message + ' ' + outside.resolution)
    expect(text).toContain('Fixed appointments stay in your calendar until your manager moves or reassigns them.')
    expect(text).toContain('OutlookOverlaps an Outlook meeting at 10:00–10:30.')
    expect(button('Return to Unscheduled Tasks')).toBeUndefined()
  })

  it('summarises every conflict compactly, collapsed, with a way to show each one', async () => {
    const onShow = vi.fn()
    const conflicts = [lunch, { code: 'daily_limit', message: 'Mon 28 Dec: your committed work totals 540 minutes, 60 over your 480-minute daily limit.' }]
    await render(<ConflictSummary conflicts={conflicts} onShow={onShow} />)
    const summary = document.querySelector('.planning-conflicts')
    expect(summary.querySelector('summary').textContent).toBe('2 scheduling conflicts with your availability. Nothing has been moved.')
    expect(summary.querySelector('details').open).toBe(false)
    await act(async () => summary.querySelectorAll('button')[1].click())
    expect(onShow).toHaveBeenCalledWith(conflicts[1])
    await act(async () => root.render(<FluentProvider theme={webLightTheme}><ConflictSummary conflicts={[]} onShow={onShow} /></FluentProvider>))
    expect(document.querySelector('.planning-conflicts')).toBeNull()
  })
})
