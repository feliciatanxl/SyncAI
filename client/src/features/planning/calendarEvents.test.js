import { describe, expect, it } from 'vitest'
import { calendarEventMap, EVENT_SOURCE, overlappingEventIds, overflowEventIds, protectedOverlap } from './calendarEvents.js'

const outlookLabels = { busy: 'Busy', untitled: 'No title' }
const duty = { id: 'shared', title: 'Duty', startAt: '2026-11-23T02:00:00.000Z', endAt: '2026-11-23T03:00:00.000Z' }
const meeting = { id: 'shared', subject: 'Meeting', start: new Date(duty.startAt), end: new Date(duty.endAt), allDay: false }

describe('unified calendar events', () => {
  it('includes visible and hidden overlapping events, but leaves adjacent and all-day events outside a timed overflow group', () => {
    const start = '2026-11-23T02:00:00Z'
    const end = '2026-11-23T03:00:00Z'
    const events = [
      { id: 'visible', start: '2026-11-23T01:30:00Z', end },
      { id: 'hidden', start, end },
      { id: 'adjacent', start: end, end: '2026-11-23T04:00:00Z' },
      { id: 'all-day', start: '2026-11-23', end: '2026-11-24', allDay: true },
    ]
    const hiddenSegs = [{ event: { id: 'hidden' }, start: new Date(start), end: new Date(end) }]
    expect(overflowEventIds(events, { allSegs: hiddenSegs, hiddenSegs, allDay: false })).toEqual(['visible', 'hidden'])
  })

  it('labels coincident protected time only within the same officer scope and excludes free Outlook time', () => {
    const entry = (id, source, data) => ({ input: { id, start: duty.startAt, end: duty.endAt, extendedProps: { source } }, data })
    const fixed = entry('fixed', EVENT_SOURCE.duty, { officerId: 'a' })
    const otherOfficer = entry('other', EVENT_SOURCE.duty, { officerId: 'b' })
    const free = entry('free', EVENT_SOURCE.outlook, { showAs: 'free' })
    const busy = entry('busy', EVENT_SOURCE.outlook, { showAs: 'busy' })
    expect(protectedOverlap(fixed, [fixed, otherOfficer], false)).toBe(false)
    expect(protectedOverlap(fixed, [fixed, free], true)).toBe(false)
    expect(protectedOverlap(fixed, [fixed, busy], true)).toBe(true)
  })
  it('identifies genuinely overlapping timed cards without treating adjacent or all-day events as overlaps', () => {
    const events = [
      { id: 'long', start: '2026-11-23T02:00:00Z', end: '2026-11-23T04:00:00Z' },
      { id: 'first', start: '2026-11-23T02:15:00Z', end: '2026-11-23T02:45:00Z' },
      { id: 'second', start: '2026-11-23T03:15:00Z', end: '2026-11-23T03:45:00Z' },
      { id: 'adjacent', start: '2026-11-23T04:00:00Z', end: '2026-11-23T05:00:00Z' },
      { id: 'all-day', start: '2026-11-23', end: '2026-11-24', allDay: true },
    ]
    expect([...overlappingEventIds(events)]).toEqual(['long', 'first', 'second'])
  })
  it('namespaces identities, deduplicates repeated instances and leaves distinct occurrences visible', () => {
    const events = calendarEventMap({ duties: [duty, duty], outlook: [meeting, meeting, { ...meeting, id: 'next-occurrence' }], outlookLabels })
    expect([...events.keys()]).toEqual(['syncai-duty:shared', 'outlook:shared', 'outlook:next-occurrence'])
    for (const { input } of events.values()) expect(input).toMatchObject({ editable: false, startEditable: false, durationEditable: false })
  })

  it('preserves the exclusive end for all-day events and labels restricted events Busy', () => {
    const allDay = { ...meeting, allDay: true, restricted: true, start: new Date('2026-11-23'), end: new Date('2026-11-25') }
    const events = calendarEventMap({ duties: [], outlook: [allDay], outlookLabels })
    expect(events.get('outlook:shared').input).toMatchObject({
      title: 'Busy', start: '2026-11-23', end: '2026-11-25', allDay: true, extendedProps: { source: 'outlook' },
    })
  })

  it('renders linked travel once as a protected calendar block while the proposal stays draggable', () => {
    const travel = { ...duty, id: 'earlier:shared', title: 'Lift inspection', durationMinutes: 20 }
    const proposed = [{ ...duty, travel: [travel, travel] }]
    const events = calendarEventMap({ duties: [], outlook: [], outlookLabels, proposed })
    expect([...events.keys()]).toEqual(['proposed-duty:shared', 'field-visit-travel:earlier:shared'])
    expect(events.get('proposed-duty:shared').input.startEditable).toBe(true)
    expect(events.get('field-visit-travel:earlier:shared')).toMatchObject({
      data: { status: 'Proposed' },
      input: { title: '20 min · Lift inspection', editable: false, startEditable: false, durationEditable: false },
    })
  })

  it('keeps separately draggable parts linked to one parent without duplicating calendar identities', () => {
    const parent = { ...duty, assignmentId: duty.id, segmentCount: 2, requiredMinutes: 120, durationMinutes: 60 }
    const proposed = [{ ...parent, id: 'first', segmentIndex: 1 }, { ...parent, id: 'second', segmentIndex: 2 }]
    const events = calendarEventMap({ duties: [], outlook: [], outlookLabels, proposed })
    expect([...events.keys()]).toEqual(['proposed-duty:first', 'proposed-duty:second'])
    expect([...events.values()].map(({ data, input }) => [data.assignmentId, data.segmentIndex, input.startEditable]))
      .toEqual([['shared', 1, true], ['shared', 2, true]])
  })
})
