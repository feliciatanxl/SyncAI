import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordedVisit } from '../src/dutyProgress.js'
import { buildAvailability, committedMinutes, DEFAULT_PREFERENCES } from '../src/planningAvailability.js'
import { assessFixedBooking, commitmentConflicts } from '../src/planningBooking.js'
import { travelBefore, travelLayout } from '../src/planningTravel.js'
import { dailyWorkload } from '../src/planningWorkload.js'
import { editProposal, generateSchedule, proposalEntry, proposalFits, scheduleRange } from '../src/smartSchedule.js'

// F-56 (29 Dec 2026): something that overlaps the travel before a booking or accepted visit (here mostly an Outlook meeting,
// as in live step E13) no longer releases that travel. The leg stays reserved and counted once, the conflict is named,
// and the workload, the planner's capacity, edits, acceptance and the booking check agree. Synthetic data only.
// Thursday 26 Nov 2026. Times are UTC (Singapore minus 8 hours): 08:30-17:30 is 00:30-09:30 and lunch is 04:30-05:30.
// The booking is 10:00-11:00 Singapore time (02:00-03:00) with 30 minutes of travel before it (01:30-02:00).
const thu = '2026-11-26'
const at = (clock) => thu + 'T' + clock + ':00.000Z'
const range = scheduleRange({ mode: 'day', date: thu })
const before = Date.parse(at('00:00')) - 86_400_000
const booking = { id: 'b', title: 'Lift lobby inspection', start: at('02:00'), end: at('03:00'), fieldVisit: true, travelMinutes: 30,
  location: 'Block 118' }
const busy = (...spans) => spans.map(([start, end]) => ({ start: at(start), end: at(end) }))
const E13 = busy(['01:40', '01:50'])
const confirmed = (meetings, options = {}) => buildAvailability({ range, preferences: DEFAULT_PREFERENCES,
  outlook: { range, complete: true, busy: meetings }, fixed: [booking], ...options })
const workloadOf = (availability, extra = {}) => dailyWorkload({ availability, range, now: before, ...extra })[0]
const layoutOf = (availability, free = 'confirmedFree') => {
  const [day] = availability.days
  return travelLayout({ ...day, confirmedFree: day[free], availableMinutes: Infinity }, [], availability.visits, availability.travel, -Infinity)
}
const spans = (layout) => (layout.blocks ?? []).map(({ startAt, endAt, durationMinutes }) => [startAt, endAt, durationMinutes])
const pick = (day, ...fields) => fields.map((field) => day[field])
const parts = (day) => day.recordedMinutes + day.travelMinutes + day.bookedMinutes + day.plannedMinutes + day.outlookMinutes
const named = (conflicts) => conflicts.map(({ code, message, resolution }) => [code, message, resolution])
const task = (id, options = {}) => ({ id, title: id, durationMinutes: 60, factors: {}, ...options })
const GAP = ['travel_gap', 'There isn’t enough free working time for the 30-minute travel buffer before Lift lobby inspection (Thu 26 Nov, 10:00–11:00).',
  'Ask your manager to move or reassign Lift lobby inspection.']

test('F-56 (E13): a meeting inside a booking’s travel keeps all of it reserved, counted once, and names the conflict', () => {
  const free = confirmed([])
  const met = confirmed(E13)
  const fields = ['committedMinutes', 'bookedMinutes', 'travelMinutes', 'outlookMinutes', 'remainingMinutes', 'freeMinutes']
  // 90, not the 70 seen live: the 60-minute booking and its 30-minute leg, with the 10-minute meeting inside the leg.
  assert.deepEqual(pick(workloadOf(met), ...fields), [90, 60, 30, 0, 390, 390])
  assert.deepEqual(pick(workloadOf(met), ...fields), pick(workloadOf(free), ...fields), 'the meeting adds no time and frees none')
  // The leg the engine keeps is the travel card the calendar draws, which is laid out from SyncAI data only.
  const leg = [[at('01:30'), at('02:00'), 30]]
  assert.deepEqual(spans(layoutOf(met)), leg)
  const card = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, fixed: [booking] })
  assert.deepEqual(spans(layoutOf(card, 'unverifiedWindows')), leg)
  assert.equal(committedMinutes(thu, [...met.commitments, ...layoutOf(met).blocks]), workloadOf(met).committedMinutes)
  // One named conflict, with the manager as the remedy. The meeting itself is not reported again.
  assert.equal(layoutOf(met).protectedConflicts.length, 1)
  assert.deepEqual(named(commitmentConflicts({ availability: met, now: before })), [GAP])
  assert.deepEqual(commitmentConflicts({ availability: free, now: before }), [])
})

test('F-56: partial and complete overlaps keep the whole leg; a meeting that also overlaps the booking counts once', () => {
  const cases = [
    ['the start of the travel', busy(['01:30', '01:45']), 90, 0],
    ['the end of the travel', busy(['01:50', '02:00']), 90, 0],
    ['the whole travel', busy(['01:30', '02:00']), 90, 0],
    ['two meetings, one running into the booking', busy(['01:30', '01:35'], ['01:55', '02:05']), 90, 0],
    ['the travel, 15 minutes before it and 15 minutes of the booking', busy(['01:15', '02:15']), 105, 15],
  ]
  for (const [label, meetings, committed, outlook] of cases) {
    const availability = confirmed(meetings)
    const day = workloadOf(availability)
    assert.deepEqual(spans(layoutOf(availability)), [[at('01:30'), at('02:00'), 30]], label)
    assert.deepEqual(pick(day, 'committedMinutes', 'travelMinutes', 'bookedMinutes', 'outlookMinutes', 'remainingMinutes'),
      [committed, 30, 60, outlook, 480 - committed], label)
    assert.equal(parts(day), day.committedMinutes, label + ': the parts add up to the total')
    assert.equal(day.freeMinutes, 480 - committed, label + ': none of the leg is free time')
    // The overlap with the booking itself is a separate Outlook conflict on the booking.
    assert.deepEqual(commitmentConflicts({ availability, now: before }).map(({ code }) => code),
      meetings.some(({ end }) => end > at('02:00')) ? ['outlook_busy', 'travel_gap'] : ['travel_gap'], label)
  }
})

test('F-56: generation, edits and acceptance keep other work out of the travel, and the capacity matches the header', () => {
  const availability = confirmed(E13)
  // Ten minutes that would fit only inside the travel, between its start and the meeting.
  const squeezed = task('squeezed', { durationMinutes: 10, windowStart: at('01:30'), windowEnd: at('01:40') })
  assert.equal(generateSchedule({ tasks: [squeezed], availability, range, now: before }).entries.length, 0)
  // The planner can place exactly what the header says remains, and not a minute more.
  const limited = confirmed(E13, { preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 150 } })
  assert.equal(workloadOf(limited).remainingMinutes, 60)
  const exact = generateSchedule({ tasks: [task('exact')], availability: limited, range, now: before })
  assert.deepEqual([exact.entries.length, exact.summary.days[0].remainingMinutes, exact.summary.remainingMinutes], [1, 0, 0])
  assert.equal(generateSchedule({ tasks: [task('more', { durationMinutes: 61 })], availability: limited, range, now: before }).entries.length, 0)
  const draft = generateSchedule({ tasks: [task('report')], availability, range, now: before })
  const [day] = draft.summary.days
  assert.equal(draft.summary.remainingMinutes, Math.min(day.remainingMinutes, day.freeMinutes))
  // An edit into what is left of the travel is refused, either side of the meeting; outside it, it is accepted.
  const edit = (startAt) => editProposal({ entries: [], tasks: [task('x', { durationMinutes: 10 })], availability, range, assignmentId: 'x',
    startAt: at(startAt), now: before })
  assert.throws(() => edit('01:30'), /travel time/)
  assert.throws(() => edit('01:50'), /travel time/)
  assert.equal(edit('03:00').entries.length, 1)
  // A draft made before the meeting existed cannot be accepted once the meeting appears.
  const stale = [proposalEntry(task('x', { durationMinutes: 10 }), Date.parse(at('01:30')), Date.parse(at('01:40')), '')]
  assert.equal(proposalFits(stale, [task('x', { durationMinutes: 10 })], availability, before), false)
})

test('F-56: an accepted visit’s stored travel stays reserved; proposed work and a proposed visit’s own travel are unchanged', () => {
  const visit = { assignmentId: 'v', id: 'v', entryId: 'e1', title: 'Pump room visit', startAt: at('02:00'), endAt: at('03:00'),
    start: at('02:00'), end: at('03:00'), fieldVisit: true, travelMinutes: 30, location: 'Block 9' }
  const stored = { id: 'start:v', startAt: at('01:30'), endAt: at('02:00'), destinationId: 'v', durationMinutes: 30, title: 'Pump room visit' }
  const accepted = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, outlook: { range, complete: true, busy: E13 },
    accepted: [visit], travel: [stored] })
  assert.deepEqual(pick(workloadOf(accepted), 'committedMinutes', 'plannedMinutes', 'travelMinutes', 'outlookMinutes', 'remainingMinutes'),
    [90, 60, 30, 0, 390])
  assert.deepEqual(named(commitmentConflicts({ availability: accepted, now: before })), [['travel_gap',
    'The 30-minute travel time reserved before Pump room visit (Thu 26 Nov, 10:00–11:00) no longer fits your available working time.',
    'Return Pump room visit to Unscheduled Tasks to plan it again.']])
  // A draft on the E13 day: its block is proposed, the booking and all its travel stay committed, nothing is counted twice.
  const availability = confirmed(E13)
  const draft = generateSchedule({ tasks: [task('report')], availability, range, now: before })
  assert.deepEqual(pick(draft.summary.days[0], 'committedMinutes', 'proposedMinutes', 'proposedTravelMinutes', 'remainingMinutes'), [90, 60, 0, 330])
  assert.deepEqual(dailyWorkload({ availability, range, entries: draft.entries, now: before }), draft.summary.days)
  // A proposed field visit whose own travel a meeting overlaps is still not placed there.
  const own = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, outlook: { range, complete: true, busy: E13 } })
  const proposed = generateSchedule({ availability: own, range, now: before, tasks: [task('site', { fieldVisit: true, location: 'Block 7',
    travelMinutes: 30, windowStart: at('02:00'), windowEnd: at('03:00') })] })
  assert.deepEqual([proposed.entries.length, proposed.summary.unscheduled[0].reason],
    [0, 'There is insufficient continuous field-visit travel time within the available slots and workload limit.'])
})

test('F-56: recorded travel is kept as captured under a later meeting, and travel captured during a conflict is what was counted', () => {
  const reserved = [{ startAt: at('01:30'), endAt: at('02:00'), durationMinutes: 30 }]
  const recorded = { ...booking, recorded: true, progressTravel: { fieldVisit: true, travelMinutes: 30, location: 'Block 118', reserved } }
  const kept = recordedVisit({ assignmentId: 'b', title: booking.title, startAt: booking.start, endAt: booking.end, travelMinutes: 30,
    location: 'Block 118', reserved })
  const fields = ['committedMinutes', 'recordedMinutes', 'travelMinutes', 'recordedTravelMinutes', 'outlookMinutes']
  for (const [label, sources] of [['in the plan', { fixed: [recorded] }], ['taken out of the plan', { fixed: [], historical: [kept],
    completed: [{ start: booking.start, end: booking.end }] }]]) {
    const availability = confirmed(E13, sources)
    assert.deepEqual(pick(workloadOf(availability), ...fields), [90, 60, 30, 30, 0], label)
    assert.deepEqual(spans(layoutOf(availability)), [], label + ': never laid out again')
    assert.deepEqual(commitmentConflicts({ availability, now: before }), [], label + ': history is not a conflict')
  }
  // Progress captures travel from SyncAI data only. With an absence over part of the leg, it captures the whole leg the
  // workload counted, not nothing.
  const absent = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, fixed: [booking],
    exceptions: [{ kind: 'unavailable', start: at('01:30'), end: at('01:45') }] })
  assert.deepEqual(travelBefore(absent, 'b', booking.start), { startAt: at('01:30'), endAt: at('02:00'), durationMinutes: 30 })
  assert.equal(workloadOf(absent).travelMinutes, 30)
})

test('F-56: a manager’s booking cannot use what is left of a conflicting leg, and the daily limit counts the leg once', () => {
  // A manager’s check has no Outlook. Here an absence overlaps the leg.
  const sources = { fixed: [booking], exceptions: [{ kind: 'unavailable', start: at('01:40'), end: at('01:50') }] }
  const codes = (startAt, endAt, maxMinutes = 480) => assessFixedBooking({ maxMinutes, availability: buildAvailability({ range,
    preferences: { ...DEFAULT_PREFERENCES, maxMinutes }, ...sources }), booking: { id: 'new', title: 'New booking', startAt: at(startAt),
    endAt: at(endAt), fieldVisit: false, travelMinutes: 0, location: '' } }).map(({ code }) => code)
  assert.deepEqual(codes('01:30', '01:40'), ['travel_overlap'])
  assert.deepEqual(codes('01:50', '02:00'), ['travel_overlap'])
  // 60 booked, 30 of travel and the new 60: 150 fits a 150-minute limit exactly, and 149 is refused.
  assert.deepEqual(codes('03:00', '04:00', 150), [])
  assert.deepEqual(codes('03:00', '04:00', 149), ['daily_limit'])
})

test('F-56: as before, no travel is reserved outside working hours or before the previous visit ends, and a shortened leg is named as short', () => {
  const availabilityOf = (fixed, travel = []) => buildAvailability({ range, preferences: DEFAULT_PREFERENCES,
    outlook: { range, complete: true, busy: [] }, fixed, travel })
  const lay = (fixed) => {
    const availability = availabilityOf(fixed)
    return [spans(layoutOf(availability)), workloadOf(availability).committedMinutes]
  }
  const messages = (availability, own = true) => commitmentConflicts({ availability, now: before, own }).map(({ code, message }) => [code, message])
  const visitAt = (id, start, end, travelMinutes, location) => ({ id, title: 'Visit ' + id, start: at(start), end: at(end), fieldVisit: true,
    travelMinutes, location })
  const first = visitAt('a', '00:30', '01:30', 30, 'Block 1')
  const later = visitAt('a', '00:45', '01:45', 30, 'Block 1')
  const pair = [visitAt('a', '01:00', '01:20', 0, 'Block 1'), visitAt('b', '01:30', '02:30', 30, 'Block 2')]
  // A first visit at 08:30: its leg would be before working hours, so none is reserved, and the warning says none of it fits.
  assert.deepEqual(lay([first]), [[], 60])
  assert.deepEqual(messages(availabilityOf([first])), [['travel_gap',
    'None of the 30 minutes of travel needed before Visit a (Thu 26 Nov, 08:30–09:30) fall within your working hours.']])
  // At 08:45: only the 15 minutes inside working hours are reserved and counted, and the warning names the shortfall, for
  // the officer and, worded for them, for the manager.
  assert.deepEqual(lay([later]), [[[at('00:30'), at('00:45'), 15]], 75])
  assert.deepEqual(messages(availabilityOf([later])), [['travel_gap',
    'Only 15 of the 30 minutes of travel needed before Visit a (Thu 26 Nov, 08:45–09:45) fall within your working hours.']])
  assert.deepEqual(messages(availabilityOf([later]), false), [['travel_gap',
    'Only 15 of the 30 minutes of travel needed before Visit a (Thu 26 Nov, 08:45–09:45) fall within the officer’s working hours.']])
  // A stored 15-minute leg into it is not taken as the 30 minutes it needs either.
  const stored = { id: 'start:a', startAt: at('00:30'), endAt: at('00:45'), destinationId: 'a', durationMinutes: 15, title: 'Visit a' }
  assert.deepEqual(messages(availabilityOf([later], [stored])), messages(availabilityOf([later])))
  // Two visits ten minutes apart: the 30-minute leg between them is reserved from the end of the first, and named as short.
  assert.deepEqual(lay(pair), [[[at('01:20'), at('01:30'), 10]], 90])
  assert.deepEqual(messages(availabilityOf(pair)), [['travel_gap',
    'Only 10 of the 30 minutes of travel needed before Visit b (Thu 26 Nov, 09:30–10:30) fit after the previous field visit ends.']])
  // New work never accepts a shortened leg: the booking check refuses an 08:45 visit, and the planner leaves one unscheduled.
  const check = assessFixedBooking({ maxMinutes: 480, availability: availabilityOf([]), booking: { id: 'new', title: 'New visit',
    startAt: at('00:45'), endAt: at('01:45'), fieldVisit: true, travelMinutes: 30, location: 'Block 5' } })
  assert.deepEqual(check.map(({ code, message }) => [code, message]), [['travel_gap',
    'There isn’t 30 minutes of free working time immediately before this field visit for travel.']])
  const draft = generateSchedule({ availability: availabilityOf([]), range, now: before, tasks: [task('site', { fieldVisit: true,
    location: 'Block 5', travelMinutes: 30, windowStart: at('00:45'), windowEnd: at('01:45') })] })
  assert.deepEqual([draft.entries.length, draft.summary.unscheduled[0].reason],
    [0, 'There is insufficient continuous field-visit travel time within the available slots and workload limit.'])
})
