// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { DailyWorkloadTable, DayLoad, WorkloadDetails } from './DailyWorkload.jsx'
import DutyProgressDialog from './DutyProgress.jsx'
import ScheduleDraftDialog from './ScheduleDraftDialog.jsx'
import { describeDay, duration, headerLabels, liveDraftWorkload, loadState, meterParts } from './workload.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Phase 3D.2 Sub-batch 4D (B012, F-07, F-47). Synthetic data only: the week of Monday 15 Feb 2100, as the server returns it.
const day = (date, fields = {}) => ({
  date, working: true, hours: { startAt: date + 'T00:30:00.000Z', endAt: date + 'T09:30:00.000Z', temporary: false }, workingMinutes: 480,
  unavailableMinutes: 0, limitMinutes: 480, committedMinutes: 0, recordedMinutes: 0, travelMinutes: 0, recordedTravelMinutes: 0, bookedMinutes: 0,
  plannedMinutes: 0, outlookMinutes: 0, proposedMinutes: 0, proposedTravelMinutes: 0, actualMinutes: 0, remainingMinutes: 480, excessMinutes: 0,
  freeMinutes: 480, outlook: 'confirmed', ...fields,
})
const offDay = (date, fields = {}) => day(date, { working: false, hours: null, workingMinutes: 0, limitMinutes: null, remainingMinutes: null, freeMinutes: null, ...fields })
const normal = day('2100-02-15', { committedMinutes: 150, recordedMinutes: 60, travelMinutes: 30, recordedTravelMinutes: 30, bookedMinutes: 60,
  actualMinutes: 45, proposedMinutes: 60, remainingMinutes: 270, freeMinutes: 240 })
const near = day('2100-02-16', { committedMinutes: 420, plannedMinutes: 420, remainingMinutes: 60, freeMinutes: 60 })
const over = day('2100-02-17', { committedMinutes: 540, bookedMinutes: 480, outlookMinutes: 60, remainingMinutes: 0, excessMinutes: 60, freeMinutes: 0 })
const temporary = day('2100-02-18', { hours: { startAt: '2100-02-18T02:00:00.000Z', endAt: '2100-02-18T04:00:00.000Z', temporary: true },
  workingMinutes: 120, freeMinutes: 120 })
const saturday = offDay('2100-02-20', { committedMinutes: 60, bookedMinutes: 60 })
const sunday = offDay('2100-02-21')
const days = [normal, near, over, temporary, day('2100-02-19'), saturday, sunday]
const period = { workingDays: 5, limitMinutes: 2400, committedMinutes: 1170, proposedMinutes: 60, remainingMinutes: 270 + 60 + 0 + 480 + 480,
  excessMinutes: 60, overLimit: [{ date: '2100-02-17', excessMinutes: 60 }], freeMinutes: 900, actualMinutes: 45, outlook: 'confirmed' }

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
const textOf = (selector) => [...document.querySelectorAll(selector)].map((item) => item.textContent.replace(/\s+/g, ' ').trim())
// Each table row as its cells' text, separated by ' | '.
const rowsOf = (selector) => [...document.querySelectorAll(selector)].map((row) => [...row.children].map((cell) => cell.textContent.trim()).join(' | '))

describe('Per-day workload presentation', () => {
  it('formats the server’s figures and states without counting anything itself', () => {
    expect([duration(0), duration(45), duration(60), duration(330), duration(-5)]).toEqual(['0m', '45m', '1h', '5h 30m', '0m'])
    expect([normal, near, over, saturday].map(loadState)).toEqual(['normal', 'near', 'over', 'off'])
    // A draft can bring a day near its limit: 5h committed plus 2h proposed is 7h of 8h (87.5%), while 5h alone is not.
    const nearWithDraft = day('2100-02-18', { committedMinutes: 300, proposedMinutes: 120, remainingMinutes: 60 })
    expect([loadState({ ...nearWithDraft, proposedMinutes: 0 }), loadState(nearWithDraft)]).toEqual(['normal', 'near'])
    expect(headerLabels(normal)).toEqual({ full: '2h 30m + 1h / 8h', short: '3h 30m', extra: ' · 4h 30m left · 1h proposed' })
    expect(headerLabels(over)).toMatchObject({ full: '9h / 8h', short: '1h over', extra: ' · 1h over' })
    expect(headerLabels(saturday)).toEqual({ full: 'Non-working · 1h', short: 'Off', extra: '' })
    expect(headerLabels(temporary).extra).toBe(' · 8h left · Temporary hours')
    expect(meterParts(normal)).toEqual({ committed: 31.25, proposed: 12.5 })
    expect(meterParts(over)).toEqual({ committed: 100, proposed: 0 })
    // Proposed work fills only what the committed part leaves, so the meter never runs past the limit.
    expect(meterParts(day('2100-02-18', { committedMinutes: 360, proposedMinutes: 240 }))).toEqual({ committed: 75, proposed: 25 })
  })

  it('describes the whole day in words: committed, proposed, excess, its parts, temporary hours and Outlook', () => {
    expect(describeDay(normal)).toBe('Mon 15 Feb: 2h 30m committed of a 8h daily limit, plus 1h proposed in your draft. 4h 30m remaining. '
      + 'Includes 1h recorded work and 30m travel. Recorded work keeps its calendar reservation; actual effort was 45m. '
      + '4h of confirmed free working time left.')
    expect(describeDay(over)).toContain('1h over the limit. Includes 1h Outlook meetings.')
    expect(describeDay(temporary)).toContain('Temporary working hours 10:00–12:00.')
    expect(describeDay({ ...normal, outlook: 'unknown', freeMinutes: null })).toContain('Outlook unverified, so meetings may be missing and free time isn’t confirmed.')
    expect(describeDay(saturday)).toBe('Sat 20 Feb: non-working day. 1h committed.')
  })

  it('shows a compact header line and meter whose state is in words and icons, never colour alone', async () => {
    await render(<div>{[normal, over, saturday, { ...near, outlook: 'unknown', freeMinutes: null }].map((item) => <DayLoad key={item.date} day={item} />)}</div>)
    const loads = [...document.querySelectorAll('.planning-day-load')]
    expect(loads.map((item) => [item.dataset.state, item.dataset.outlook, item.dataset.proposed])).toEqual([
      ['normal', 'confirmed', 'true'], ['over', 'confirmed', undefined], ['off', 'confirmed', undefined], ['near', 'unknown', undefined]])
    expect(textOf('.planning-day-load-full')).toEqual(['2h 30m + 1h / 8h', '9h / 8h', 'Non-working · 1h', '7h / 8h'])
    expect(loads[1].querySelector('.planning-day-load-icon')).not.toBeNull()
    expect(loads[0].querySelector('.planning-day-meter-proposed')).not.toBeNull()
    expect(loads[2].querySelector('.planning-day-meter')).toBeNull()
    expect(loads[3].querySelector('.planning-day-load-unknown').textContent).toBe('?')
    expect(loads[1].querySelector('.visually-hidden').textContent).toBe('Workload. ' + describeDay(over))
    expect(loads[1].title).toBe(describeDay(over))
  })

  it('lists each day with committed, proposed, limit and remaining, and reports excess separately from the weekly total', async () => {
    await render(<DailyWorkloadTable days={days} period={period} />)
    expect(textOf('thead th')).toEqual(['Day', 'Committed', 'Proposed', 'Limit', 'Remaining'])
    expect(rowsOf('tbody tr')).toEqual(['Mon 15 Feb | 2h 30m | +1h | 8h | 4h 30m', 'Tue 16 Feb | 7h | — | 8h | 1h', 'Wed 17 Feb | 9h | — | 8h | 1h over',
      'Thu 18 Feb | 0m | — | 8h | 8h', 'Fri 19 Feb | 0m | — | 8h | 8h', 'Sat 20 Feb | 1h | — | — | Non-working day'])
    expect(document.querySelector('tbody tr[data-state="over"]')).not.toBeNull()
    // The week's remaining capacity adds each day's own remaining minutes; Wednesday's excess is not taken off it.
    expect(rowsOf('tfoot tr')).toEqual(['Total | 19h 30m | +1h | 40h | 21h 30m'])
    expect(textOf('.planning-workload-over')).toEqual(['Over the daily limit: Wed 17 Feb by 1h. Remaining capacity on other days doesn’t offset it.'])
    expect(document.body.textContent).not.toContain('Outlook couldn’t be verified')
    // Monday's travel is part of its committed time, and the table says so once.
    expect(textOf('.planning-workload-travel')).toEqual(['Committed and proposed times include travel before field visits.'])
  })

  it('says when Outlook could not be verified and explains recorded work, travel and free time in the collapsed details', async () => {
    await render(<>
      <DailyWorkloadTable days={[{ ...normal, outlook: 'unknown', freeMinutes: null }]} period={{ ...period, overLimit: [], outlook: 'unknown', freeMinutes: null }} />
      <WorkloadDetails days={days} period={{ ...period, freeMinutes: null }} />
    </>)
    expect(document.body.textContent).toContain('Outlook couldn’t be verified, so meetings may be missing and free time isn’t confirmed.')
    expect(textOf('.planning-workload-note')).toEqual(['Recorded work keeps its original calendar reservation. Actual effort determines how much '
      + 'of the duty remains unfinished. Travel before field visits also uses the daily limit.'])
    expect(document.body.textContent).toContain('Not confirmed: Outlook unverified')
    expect(textOf('.planning-workload-breakdown li')[0]).toBe('Mon 15 Feb Recorded work 1h (actual effort 45m) · Travel 30m (30m recorded) · '
      + 'Booked appointments 1h · Working time 8h · Free time 4h')
    expect(textOf('.planning-workload-breakdown li')[3]).toContain('Working time 2h (temporary hours)')
  })

  it('mentions travel only when a day holds some', async () => {
    await render(<DailyWorkloadTable days={[over]} period={{ ...period, overLimit: [] }} />)
    expect(document.querySelector('.planning-workload-travel')).toBeNull()
  })
})

describe('Workload in the schedule review', () => {
  const draft = { id: 'd1', revision: 2, date: '2100-02-15', mode: 'week', status: 'draft', omittedSegments: [],
    entries: [{ assignmentId: 'a1', title: 'Report', startAt: '2100-02-15T06:00:00.000Z', endAt: '2100-02-15T07:00:00.000Z', durationMinutes: 60 }],
    summary: { scheduledMinutes: 60, unscheduledMinutes: 0, incompleteDuties: 0, outlookStatus: 'confirmed', warnings: [], conflicts: [], unscheduled: [],
      availableMinutes: 1, protectedMinutes: 2, remainingMinutes: 3, days, period } }
  const show = (props) => render(<ScheduleDraftDialog draft={draft} now={new Date('2100-02-14T00:00:00Z')} getToken={async () => 'token'}
    onClose={() => {}} onGenerated={() => {}} onResolved={() => {}} {...props} />)

  it('uses the calendar’s live figures only when they are for this draft revision and its days', () => {
    const live = { days: days.map((item) => ({ ...item, committedMinutes: item.committedMinutes + 30 })), period, proposal: { draftId: 'd1', revision: 2 } }
    expect(liveDraftWorkload(live, draft)).toBe(live)
    expect(liveDraftWorkload({ ...live, proposal: { draftId: 'd1', revision: 1 } }, draft)).toBeNull()
    expect(liveDraftWorkload({ ...live, days: days.slice(1) }, draft)).toBeNull()
    expect(liveDraftWorkload({ ...live, proposal: null }, draft)).toBeNull()
    expect(liveDraftWorkload({ ...live, proposal: null }, { ...draft, entries: [] })).toEqual({ ...live, proposal: null })
    expect(liveDraftWorkload(live, { ...draft, summary: { ...draft.summary, days: undefined } })).toBeNull()
  })

  it('shows the day-by-day table with the live figures, and the stored ones otherwise, replacing the old mixed totals', async () => {
    const live = { days: [{ ...normal, committedMinutes: 210 }, ...days.slice(1)], period, proposal: { draftId: 'd1', revision: 2 } }
    await show({ workload: live })
    expect(rowsOf('tbody tr')[0]).toBe('Mon 15 Feb | 3h 30m | +1h | 8h | 4h 30m')
    expect(document.body.textContent).not.toContain('Available working capacity')
    expect(document.querySelector('.planning-review-disclosure .planning-workload-note')).not.toBeNull()
    act(() => root.unmount())
    node.remove()
    await show({ workload: { ...live, proposal: { draftId: 'other', revision: 1 } } })
    expect(rowsOf('tbody tr')[0]).toBe('Mon 15 Feb | 2h 30m | +1h | 8h | 4h 30m')
  })

  it('keeps the earlier capacity rows for a draft made before per-day workload existed', async () => {
    await show({ draft: { ...draft, summary: { ...draft.summary, days: undefined, period: undefined } } })
    expect(document.querySelector('.planning-workload-table')).toBeNull()
    expect(document.body.textContent).toContain('Available working capacity')
  })
})

describe('Recording less effort than the block (F-47)', () => {
  it('says the block keeps its calendar time only when the outcome is partial or unfinished', async () => {
    await render(<DutyProgressDialog title="Water tank inspection" maximum={60} reviewRequired={false} onSave={async () => {}} onClose={() => {}} />)
    const note = 'The block keeps its calendar time, which still counts toward that day’s workload.'
    const choose = (value) => act(async () => {
      const select = document.querySelector('select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value)
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(document.body.textContent).not.toContain(note)
    await choose('partial')
    expect(document.body.textContent).toContain(note)
    await choose('unfinished')
    expect(document.body.textContent).toContain(note)
    await choose('complete')
    expect(document.body.textContent).not.toContain(note)
  })
})
