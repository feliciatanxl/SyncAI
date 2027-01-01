import { describe, expect, it } from 'vitest'
import { blockConflicts, EVENT_SOURCE, fixedTravelShown, ownCommitments } from './calendarEvents.js'

// Phase 3D.2 Sub-batch 4E (B014): Outlook meetings added after a plan was accepted, checked for every one of the officer's
// own blocks loaded for the period and the travel reserved before them. Synthetic data only. Tuesday 29 Dec 2099;
// Singapore is UTC+8, so 10:00 SGT is 02:00 UTC.
const at = (time) => '2099-12-29T' + time + ':00.000Z'
const meeting = (start, end, showAs = 'busy') => ({ id: start, subject: 'Private subject', start: new Date(at(start)), end: new Date(at(end)), allDay: false, showAs })
const ready = (events) => ({ phase: 'ready', truncated: false, events })
const now = Date.parse('2099-12-28T00:00:00Z')
const leg = { id: 'start:visit', destinationId: 'visit', title: 'Lift visit', startAt: at('01:30'), endAt: at('02:00'), durationMinutes: 30 }
const visit = { id: 'entry-visit', assignmentId: 'visit', title: 'Lift visit', startAt: at('02:00'), endAt: at('03:00'), travel: [leg] }
const report = { id: 'entry-report', assignmentId: 'report', title: 'Inspection report', startAt: at('06:00'), endAt: at('07:00'), travel: [] }
const recorded = { id: 'entry-done', assignmentId: 'done', title: 'Pump check', startAt: at('05:00'), endAt: at('05:30'), progress: { completedMinutes: 30 } }
const booking = { id: 'fixed-1', officerId: 'me', status: 'protected', title: 'Resident appointment', startAt: at('08:00'), endAt: at('08:30') }

describe('Every own block is checked against Outlook', () => {
  it('lists the officer’s unrecorded accepted blocks with their travel and their own protected bookings, whatever is filtered', () => {
    const blocks = ownCommitments({
      accepted: [visit, report, recorded],
      duties: [booking, { ...booking, id: 'fixed-2', officerId: 'colleague' }, { ...booking, id: 'fixed-3', blockProgress: { completedMinutes: 30 } },
        { ...booking, id: 'flexible', status: 'scheduled' }],
      officerId: 'me', releasable: (entry) => entry.assignmentId !== 'report',
    })
    expect(blocks.map(({ eventId, travel, releasable }) => [eventId, travel.length, releasable])).toEqual([
      [EVENT_SOURCE.accepted + ':entry-visit', 1, true],
      [EVENT_SOURCE.accepted + ':entry-report', 0, false],
      [EVENT_SOURCE.duty + ':fixed-1', 0, false],
    ])
  })

  it('names a meeting added during the travel before a visit, and marks both the visit and its travel', () => {
    const blocks = ownCommitments({ accepted: [visit], officerId: 'me', releasable: () => true })
    const [conflict] = blockConflicts({ blocks, outlook: ready([meeting('01:40', '01:50')]), now }).all
    expect(conflict).toMatchObject({
      code: 'outlook_busy', date: '2099-12-29', action: 'release', actionRef: EVENT_SOURCE.accepted + ':entry-visit',
      eventIds: [EVENT_SOURCE.accepted + ':entry-visit', EVENT_SOURCE.travel + ':start:visit'],
      message: 'Travel before Lift visit (Tue 29 Dec, 09:30–10:00) overlaps an Outlook meeting at 09:40–09:50.',
      resolution: 'Return Lift visit to Unscheduled Tasks to plan it again.',
    })
    expect(JSON.stringify(conflict)).not.toMatch(/Private subject/)
  })

  it('names the visit itself once when the meeting overlaps it, and clears when the meeting is removed or is free', () => {
    const blocks = ownCommitments({ accepted: [visit], officerId: 'me', releasable: () => true })
    const overlapping = blockConflicts({ blocks, outlook: ready([meeting('01:45', '02:15')]), now }).all
    expect(overlapping.map(({ message, eventIds }) => [message, eventIds])).toEqual([
      ['Lift visit (Tue 29 Dec, 10:00–11:00) overlaps an Outlook meeting at 09:45–10:15.', [EVENT_SOURCE.accepted + ':entry-visit']],
    ])
    expect(blockConflicts({ blocks, outlook: ready([]), now }).all).toEqual([])
    expect(blockConflicts({ blocks, outlook: ready([meeting('01:40', '01:50', 'free')]), now }).all).toEqual([])
    // Unknown status is not a confirmed conflict, and unread Outlook confirms nothing either way.
    expect(blockConflicts({ blocks, outlook: ready([meeting('01:40', '01:50', 'unknown')]), now }).all).toEqual([])
    expect(blockConflicts({ blocks, outlook: { phase: 'ready', truncated: true, events: [meeting('01:40', '01:50')] }, now }).all).toEqual([])
  })

  it('asks for the manager when a protected booking overlaps, and ignores blocks and travel already over', () => {
    const blocks = ownCommitments({ accepted: [visit], duties: [booking], officerId: 'me', releasable: () => true })
    const outlook = ready([meeting('08:15', '08:45'), meeting('01:40', '01:50')])
    expect(blockConflicts({ blocks, outlook, now }).all.map(({ action }) => action)).toEqual(['release', 'manager'])
    expect(blockConflicts({ blocks, outlook, now: Date.parse(at('02:00')) }).all.map(({ action }) => action)).toEqual(['manager'])
  })
})

// Phase 3D.2 Sub-batch 4E.1: the travel the server reserves before an accepted booking (`bookingTravel` in the calendar
// listing), checked with no draft open. The booking is 16:00-16:30 SGT on Tuesday 29 Dec; its first-visit travel 15:30-16:00.
const bookingLeg = { id: 'start:fixed-1', destinationId: 'fixed-1', title: 'Resident appointment', startAt: at('07:30'), endAt: at('08:00'),
  durationMinutes: 30, assignmentId: null }
const bookingId = EVENT_SOURCE.duty + ':fixed-1'

describe('Travel before an accepted booking', () => {
  it('belongs only to its own unrecorded booking at that start time', () => {
    const later = { ...booking, id: 'fixed-2', startAt: at('09:00'), endAt: at('09:30') }
    const done = { ...booking, id: 'fixed-3', blockProgress: { completedMinutes: 30 } }
    const blocks = ownCommitments({ duties: [booking, later, done, { ...booking, id: 'fixed-4', officerId: 'colleague' }], officerId: 'me',
      bookingTravel: [bookingLeg, { ...bookingLeg, id: 'start:fixed-3', destinationId: 'fixed-3' },
        { ...bookingLeg, id: 'start:fixed-4', destinationId: 'fixed-4' }, { ...bookingLeg, id: 'earlier', endAt: at('07:45') }] })
    expect(blocks.map(({ eventId, travel, releasable }) => [eventId, travel.map(({ id }) => id), releasable])).toEqual([
      [bookingId, ['start:fixed-1'], false],
      [EVENT_SOURCE.duty + ':fixed-2', [], false],
    ])
  })

  it('names a meeting during that travel with no draft open, marks the booking and its travel, and leaves it to the manager', () => {
    const blocks = ownCommitments({ duties: [booking], officerId: 'me', bookingTravel: [bookingLeg] })
    const [conflict, ...others] = blockConflicts({ blocks, outlook: ready([meeting('07:40', '07:50')]), now }).all
    expect(others).toEqual([])
    expect(conflict).toMatchObject({
      code: 'outlook_busy', date: '2099-12-29', action: 'manager', actionRef: bookingId,
      eventIds: [bookingId, EVENT_SOURCE.travel + ':start:fixed-1'],
      message: 'Travel before Resident appointment (Tue 29 Dec, 15:30–16:00) overlaps an Outlook meeting at 15:40–15:50.',
      resolution: 'Ask your manager to move or reassign Resident appointment.',
    })
    expect(JSON.stringify(conflict)).not.toMatch(/Private subject/)
    // A meeting over the appointment itself is named once, on the appointment.
    expect(blockConflicts({ blocks, outlook: ready([meeting('07:45', '08:15')]), now }).all.map(({ message, eventIds }) => [message, eventIds]))
      .toEqual([['Resident appointment (Tue 29 Dec, 16:00–16:30) overlaps an Outlook meeting at 15:45–16:15.', [bookingId]]])
    // Unknown status, an incomplete read, a removed meeting and travel already over confirm no conflict.
    expect(blockConflicts({ blocks, outlook: ready([meeting('07:40', '07:50', 'unknown')]), now }).all).toEqual([])
    expect(blockConflicts({ blocks, outlook: { phase: 'ready', truncated: true, events: [meeting('07:40', '07:50')] }, now }).all).toEqual([])
    expect(blockConflicts({ blocks, outlook: ready([]), now }).all).toEqual([])
    expect(blockConflicts({ blocks, outlook: ready([meeting('07:40', '07:50')]), now: Date.parse(at('08:00')) }).all).toEqual([])
  })

  it('names the booking, not the accepted block, for travel that block holds into the booking', () => {
    const into = { ...bookingLeg, id: 'visit:fixed-1', originId: 'visit' }
    const blocks = ownCommitments({ accepted: [{ ...visit, travel: [leg, into] }], duties: [booking], officerId: 'me', releasable: () => true })
    const [conflict, ...others] = blockConflicts({ blocks, outlook: ready([meeting('07:40', '07:50')]), now }).all
    expect(others).toEqual([])
    expect(conflict).toMatchObject({
      action: 'release', eventIds: [EVENT_SOURCE.accepted + ':entry-visit', EVENT_SOURCE.travel + ':visit:fixed-1'],
      message: 'Travel before Resident appointment (Tue 29 Dec, 15:30–16:00) overlaps an Outlook meeting at 15:40–15:50.',
      resolution: 'Return Lift visit to Unscheduled Tasks to plan it again.',
    })
  })

  it('draws the accepted layout outside a draft and the draft’s own on the days the draft covers, never both', () => {
    // Monday 28 Dec 2099 starts the week; Singapore dates decide the day, so 23:00 Sunday SGT is still that week.
    const thursday = { ...bookingLeg, id: 'start:fixed-5', destinationId: 'fixed-5', startAt: '2099-12-31T01:30:00.000Z', endAt: '2099-12-31T02:00:00.000Z' }
    const sundayNight = { ...bookingLeg, id: 'start:fixed-6', destinationId: 'fixed-6', startAt: '2100-01-03T14:30:00.000Z', endAt: '2100-01-03T15:00:00.000Z' }
    const mondayEarly = { ...bookingLeg, id: 'start:fixed-7', destinationId: 'fixed-7', startAt: '2100-01-03T16:30:00.000Z', endAt: '2100-01-03T17:00:00.000Z' }
    const proposedLayout = { ...bookingLeg, id: 'proposal:fixed-1', startAt: at('07:15'), durationMinutes: 45 }
    const listed = [bookingLeg, thursday, sundayNight, mondayEarly]
    expect(fixedTravelShown({ bookingTravel: listed })).toEqual(listed)
    const ids = (draft) => fixedTravelShown({ bookingTravel: listed, draft }).map(({ id }) => id)
    expect(ids({ date: '2099-12-29', mode: 'day', summary: { fixedTravel: [proposedLayout] } }))
      .toEqual(['proposal:fixed-1', 'start:fixed-5', 'start:fixed-6', 'start:fixed-7'])
    expect(ids({ date: '2099-12-31', mode: 'week', summary: {} })).toEqual(['start:fixed-7'])
  })
})
