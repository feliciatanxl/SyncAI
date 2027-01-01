import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordedVisit } from '../src/dutyProgress.js'
import { buildAvailability, committedMinutes, DEFAULT_PREFERENCES } from '../src/planningAvailability.js'
import { commitmentConflicts } from '../src/planningBooking.js'
import { travelLayout } from '../src/planningTravel.js'
import { dailyWorkload, workloadTotals } from '../src/planningWorkload.js'
import { editProposal, generateSchedule, scheduleRange } from '../src/smartSchedule.js'

// Phase 3D.2 Sub-batch 4D (B012, F-07, F-47): each day's workload, counted with the planner's own rules. Synthetic data only.
// Week of Monday 23 Nov 2026. Times are UTC (Singapore minus 8 hours): 08:30-17:30 is 00:30-09:30 and lunch is 04:30-05:30.
const [mon, tue, wed, thu, fri, sat, sun] = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']
const at = (date, clock) => date + 'T' + clock + ':00.000Z'
const week = scheduleRange({ mode: 'week', date: mon })
const before = Date.parse(at(mon, '00:00')) - 86_400_000 // a moment before the week, so all its working time is still ahead
const confirmed = (range, busy = []) => ({ range, complete: true, busy })
const task = (id, options = {}) => ({ id, title: id, durationMinutes: 60, factors: {}, ...options })
const dayOf = (days, date) => days.find((item) => item.date === date)
const parts = (day) => day.recordedMinutes + day.travelMinutes + day.bookedMinutes + day.plannedMinutes + day.outlookMinutes
const pick = (day, ...fields) => fields.map((field) => day[field])
// An accepted block as the store passes it to availability (acceptedCommitments).
const acceptedBlock = (assignmentId, entryId, title, startAt, endAt, extra = {}) =>
  ({ ...extra, assignmentId, id: assignmentId, entryId, title, startAt, endAt, start: startAt, end: endAt })
const workloadFor = (options, extra = {}) => {
  const availability = buildAvailability({ range: week, preferences: DEFAULT_PREFERENCES, outlook: confirmed(week), ...options })
  return dailyWorkload({ availability, range: week, now: before, ...extra })
}

test('4D: empty, non-working and temporary-hours days show each day’s own limit, working time and free time', () => {
  const days = workloadFor({ preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 300 },
    exceptions: [{ kind: 'hours', date: wed, start: at(wed, '02:00'), end: at(wed, '04:00') }],
    fixed: [{ id: 'weekend', title: 'Weekend check', start: at(sat, '02:00'), end: at(sat, '03:00') }] })
  assert.deepEqual(days.map(({ date }) => date), [mon, tue, wed, thu, fri, sat, sun], 'every day of the week, working or not')
  // An empty working day: nothing committed, the whole configured limit remains, and 8 h of free working time (9 h less lunch).
  assert.deepEqual(pick(dayOf(days, mon), 'working', 'committedMinutes', 'limitMinutes', 'remainingMinutes', 'excessMinutes', 'workingMinutes', 'freeMinutes'),
    [true, 0, 300, 300, 0, 480, 480])
  // Temporary hours (10:00-12:00) leave 2 h to schedule in, while the 300-minute limit is unchanged: capacity is not free time.
  assert.deepEqual(pick(dayOf(days, wed), 'limitMinutes', 'remainingMinutes', 'workingMinutes', 'freeMinutes'), [300, 300, 120, 120])
  assert.deepEqual(dayOf(days, wed).hours, { startAt: at(wed, '02:00'), endAt: at(wed, '04:00'), temporary: true })
  assert.equal(dayOf(days, mon).hours.temporary, false)
  // A non-working day has no limit or remaining capacity, but still shows work booked on it.
  assert.deepEqual(pick(dayOf(days, sat), 'working', 'limitMinutes', 'remainingMinutes', 'excessMinutes', 'freeMinutes', 'committedMinutes', 'bookedMinutes'),
    [false, null, null, 0, null, 60, 60])
  assert.deepEqual(pick(dayOf(days, sun), 'working', 'committedMinutes'), [false, 0])
  assert.deepEqual(workloadTotals(days), { workingDays: 5, limitMinutes: 1500, committedMinutes: 60, proposedMinutes: 0, remainingMinutes: 1500,
    excessMinutes: 0, overLimit: [], freeMinutes: 4 * 480 + 120, actualMinutes: 0, outlook: 'confirmed' })
  // Another officer's configured limit is shown as it is, never a fixed 8 hours.
  assert.equal(dayOf(workloadFor({ preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 420 } }), mon).limitMinutes, 420)
})

test('4D: partial, full and over-limit days are reported day by day, and weekly totals never net an overload away', () => {
  const days = workloadFor({ preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 240 }, fixed: [
    { id: 'm', title: 'Monday visit', start: at(mon, '01:00'), end: at(mon, '03:00') },
    { id: 't', title: 'Tuesday audit', start: at(tue, '00:30'), end: at(tue, '04:30') },
    { id: 'w', title: 'Wednesday audit', start: at(wed, '00:30'), end: at(wed, '04:30') },
  ], accepted: [acceptedBlock('w2', 'e1', 'Report', at(wed, '05:30'), at(wed, '06:30'))] })
  assert.deepEqual(pick(dayOf(days, mon), 'committedMinutes', 'remainingMinutes', 'excessMinutes'), [120, 120, 0], 'partly occupied')
  assert.deepEqual(pick(dayOf(days, tue), 'committedMinutes', 'remainingMinutes', 'excessMinutes'), [240, 0, 0], 'exactly full')
  assert.deepEqual(pick(dayOf(days, wed), 'committedMinutes', 'bookedMinutes', 'plannedMinutes', 'remainingMinutes', 'excessMinutes'), [300, 240, 60, 0, 60], 'over')
  const totals = workloadTotals(days)
  // 120 + 0 + 0 + 240 + 240 remains; netting Wednesday's 60-minute excess against other days would claim 540.
  assert.equal(totals.remainingMinutes, 600)
  assert.notEqual(totals.remainingMinutes, totals.limitMinutes - totals.committedMinutes)
  assert.deepEqual([totals.excessMinutes, totals.overLimit], [60, [{ date: wed, excessMinutes: 60 }]])
})

test('4D (F-47): recorded work keeps its whole calendar time, and actual effort is reported beside it, not instead of it', () => {
  const completed = [{ start: at(mon, '01:00'), end: at(mon, '03:00') }]
  const days = workloadFor({ completed }, { actual: { [mon]: 60 } })
  assert.deepEqual(pick(dayOf(days, mon), 'recordedMinutes', 'committedMinutes', 'actualMinutes', 'remainingMinutes'), [120, 120, 60, 360])
  assert.equal(workloadTotals(days).actualMinutes, 60)
  // The draft's own summary carries the same figures, with the actual effort the snapshot read.
  const availability = { ...buildAvailability({ range: week, preferences: DEFAULT_PREFERENCES, outlook: confirmed(week), completed }), actual: { [mon]: 60 } }
  const draft = generateSchedule({ tasks: [], availability, range: week, now: before })
  assert.deepEqual(pick(dayOf(draft.summary.days, mon), 'recordedMinutes', 'actualMinutes', 'remainingMinutes'), [120, 60, 360])
})

test('4D: recorded fixed and flexible visits count their captured travel (migration 10) once; legacy progress keeps 4C’s travel', () => {
  const snapshot = (start, end, minutes) => ({ fieldVisit: true, travelMinutes: 30, location: 'Block 1001',
    reserved: [{ startAt: start, endAt: end, durationMinutes: minutes }] })
  const days = workloadFor({
    fixed: [
      // A recorded appointment whose progress captured a 45-minute leg (10:15-11:00).
      { id: 'r', title: 'Lift lobby visit', start: at(mon, '03:00'), end: at(mon, '04:00'), fieldVisit: true, travelMinutes: 30,
        location: 'Block 1001', recorded: true, progressTravel: snapshot(at(mon, '02:15'), at(mon, '03:00'), 45) },
      // Recorded before migration 10, so nothing was captured: its travel follows the rules (30 minutes, 10:30-11:00).
      { id: 'l', title: 'Legacy visit', start: at(tue, '03:00'), end: at(tue, '04:00'), fieldVisit: true, travelMinutes: 30,
        location: 'Block 2001', recorded: true, progressTravel: null },
    ],
    // A recorded flexible visit with captured travel (13:30-14:00).
    accepted: [acceptedBlock('f', 'e1', 'Pump room visit', at(mon, '06:00'), at(mon, '07:00'), { fieldVisit: true, travelMinutes: 30,
      location: 'Block 1002', progress: { completedMinutes: 30, plannedMinutes: 60 }, progressTravel: snapshot(at(mon, '05:30'), at(mon, '06:00'), 30) })],
  })
  assert.deepEqual(pick(dayOf(days, mon), 'recordedMinutes', 'travelMinutes', 'recordedTravelMinutes', 'bookedMinutes', 'plannedMinutes', 'committedMinutes'),
    [120, 75, 75, 0, 0, 195])
  assert.deepEqual(pick(dayOf(days, tue), 'recordedMinutes', 'travelMinutes', 'recordedTravelMinutes', 'committedMinutes'), [60, 30, 30, 90])
})

test('4D: overlapping active and historical travel, Outlook and bookings count once, and the parts add up to the total', () => {
  const kept = recordedVisit({ assignmentId: 'h', title: 'Earlier visit', startAt: at(wed, '03:00'), endAt: at(wed, '04:00'), travelMinutes: 45,
    location: 'Block 9', reserved: [{ startAt: at(wed, '02:15'), endAt: at(wed, '03:00'), durationMinutes: 45 }] })
  const days = workloadFor({
    outlook: confirmed(week, [{ start: at(mon, '01:00'), end: at(mon, '02:00') }, { start: at(mon, '01:30'), end: at(mon, '02:30') }]),
    fixed: [{ id: 'b', title: 'Booking', start: at(mon, '02:00'), end: at(mon, '03:00') }],
    completed: [{ start: at(wed, '03:00'), end: at(wed, '04:00') }],
    historical: [kept],
    // A leg held by accepted work into another visit, overlapping the kept leg for 30 minutes.
    travel: [{ id: 'held', startAt: at(wed, '02:30'), endAt: at(wed, '03:00'), destinationId: 'v2', durationMinutes: 30 }],
  })
  // 09:00-11:00: an Outlook hour, then the booking; the half-hour where they overlap is the booking's.
  assert.deepEqual(pick(dayOf(days, mon), 'outlookMinutes', 'bookedMinutes', 'committedMinutes'), [60, 60, 120])
  // The kept 45-minute leg and the held 30-minute leg share 30 minutes: 45 minutes of travel, not 75.
  assert.deepEqual(pick(dayOf(days, wed), 'recordedMinutes', 'travelMinutes', 'recordedTravelMinutes', 'committedMinutes'), [60, 45, 45, 105])
  for (const day of days) assert.equal(parts(day), day.committedMinutes, day.date)
})

test('4D: Outlook that can’t be verified is never shown as free capacity, while the meetings it did return still count', () => {
  const partial = { range: week, complete: false, busy: [{ start: at(mon, '01:00'), end: at(mon, '02:00') }] }
  for (const outlook of [partial, null]) {
    const days = workloadFor({ outlook })
    assert.ok(days.every((day) => day.outlook === 'unknown' && day.freeMinutes === null))
    assert.equal(dayOf(days, mon).outlookMinutes, outlook ? 60 : 0)
    assert.deepEqual(pick(workloadTotals(days), 'freeMinutes', 'outlook'), [null, 'unknown'])
  }
  // A field visit's travel is still laid out, in unverified working time, as the 4B conflict check lays it out.
  const visit = { id: 'v', title: 'Visit', start: at(tue, '03:00'), end: at(tue, '04:00'), fieldVisit: true, travelMinutes: 30, location: 'Block 3' }
  assert.equal(dayOf(workloadFor({ outlook: null, fixed: [visit] }), tue).travelMinutes, 30)
})

test('4D: lunch and unavailable periods limit free time but are not committed work', () => {
  const days = workloadFor({ exceptions: [
    { kind: 'unavailable', start: at(mon, '06:00'), end: at(mon, '08:00') },
    { kind: 'unavailable', start: at(tue, '00:00'), end: at(tue, '10:00') },
  ] })
  assert.deepEqual(pick(dayOf(days, mon), 'committedMinutes', 'workingMinutes', 'unavailableMinutes', 'freeMinutes', 'remainingMinutes'), [0, 480, 120, 360, 480])
  assert.deepEqual(pick(dayOf(days, tue), 'unavailableMinutes', 'workingMinutes', 'freeMinutes', 'remainingMinutes'), [480, 480, 0, 480])
})

test('4D: recorded work over midnight counts on each Singapore day it touches', () => {
  // 23:00-01:00 Singapore time, Monday into Tuesday.
  const days = workloadFor({ completed: [{ start: at(mon, '15:00'), end: at(mon, '17:00') }] })
  assert.deepEqual([dayOf(days, mon).recordedMinutes, dayOf(days, tue).recordedMinutes], [60, 60])
})

test('4D (AC-4D-1, AC-4D-2): a draft’s days keep accepted and proposed work apart, sum to its totals and match what the planner enforces', () => {
  const preferences = { ...DEFAULT_PREFERENCES, maxMinutes: 120 }
  const availability = buildAvailability({ range: week, preferences, outlook: confirmed(week),
    accepted: [acceptedBlock('a', 'e1', 'Accepted block', at(mon, '01:00'), at(mon, '02:00'))] })
  const tasks = [task('report', { durationMinutes: 180, minSegmentMinutes: 60 }), task('carry', { carryOver: true, durationMinutes: 60 })]
  const draft = generateSchedule({ tasks, availability, range: week, now: before })
  const days = draft.summary.days
  assert.deepEqual(days.filter(({ working }) => working).map(({ date }) => date), [mon, tue, wed, thu, fri])
  // Accepted work is committed; the draft's blocks (a split duty over two days and carried-over effort) are proposed.
  assert.deepEqual(pick(dayOf(days, mon), 'plannedMinutes', 'committedMinutes', 'proposedMinutes', 'remainingMinutes'), [60, 60, 60, 0])
  const proposedOn = Object.fromEntries(days.map(({ date, proposedMinutes }) => [date, proposedMinutes]))
  assert.deepEqual(proposedOn, Object.fromEntries(days.map(({ date }) => [date, draft.entries.filter(({ startAt }) => startAt.startsWith(date))
    .reduce((sum, { durationMinutes }) => sum + durationMinutes, 0)])))
  assert.equal(days.reduce((sum, day) => sum + day.proposedMinutes - day.proposedTravelMinutes, 0), draft.summary.scheduledMinutes)
  assert.deepEqual(draft.summary.period, workloadTotals(days))
  // What the planner can still place on each day is the smaller of the remaining capacity and the confirmed free time.
  assert.equal(draft.summary.remainingMinutes, days.filter(({ working }) => working)
    .reduce((sum, day) => sum + Math.min(day.remainingMinutes, day.freeMinutes), 0))
  // Editing a proposal moves its proposed minutes with it; the accepted block stays committed.
  const carried = draft.entries.find(({ assignmentId }) => assignmentId === 'carry')
  const moved = editProposal({ entries: draft.entries, tasks, availability, range: week, assignmentId: 'carry', startAt: at(fri, '06:00'), now: before })
  assert.equal(dayOf(moved.summary.days, fri).proposedMinutes, 60)
  assert.equal(dayOf(moved.summary.days, carried.startAt.slice(0, 10)).proposedMinutes, proposedOn[carried.startAt.slice(0, 10)] - 60)
  assert.equal(dayOf(moved.summary.days, mon).plannedMinutes, 60)
})

test('4D (AC-4D-2): exactly the remaining capacity can be placed and one more minute cannot, by generation or by an edit', () => {
  const range = scheduleRange({ mode: 'day', date: mon })
  const availability = buildAvailability({ range, preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 200 }, outlook: confirmed(range),
    fixed: [{ id: 'b', title: 'Booking', start: at(mon, '01:00'), end: at(mon, '02:40') }] })
  const [day] = dailyWorkload({ availability, range, now: before })
  assert.deepEqual(pick(day, 'committedMinutes', 'remainingMinutes'), [100, 100])
  const exact = generateSchedule({ tasks: [task('exact', { durationMinutes: 100 })], availability, range, now: before })
  assert.deepEqual([exact.summary.scheduledMinutes, exact.summary.days[0].remainingMinutes, exact.summary.days[0].excessMinutes], [100, 0, 0])
  assert.equal(generateSchedule({ tasks: [task('more', { durationMinutes: 101 })], availability, range, now: before }).entries.length, 0)
  const edit = (durationMinutes) => editProposal({ entries: [], tasks: [task('x', { durationMinutes })], availability, range, assignmentId: 'x',
    startAt: at(mon, '05:30'), now: before })
  assert.equal(edit(100).summary.days[0].remainingMinutes, 0)
  assert.throws(() => edit(101), /daily workload limit/)
})

test('4D: a proposed field visit’s travel is proposed workload, kept apart from committed time, in the draft and the live view', () => {
  const availability = buildAvailability({ range: week, preferences: DEFAULT_PREFERENCES, outlook: confirmed(week) })
  const plan = generateSchedule({ availability, range: week, now: before, tasks: [task('visit', { fieldVisit: true, location: 'Block 9',
    travelMinutes: 30, windowStart: at(tue, '02:00'), windowEnd: at(tue, '03:00') })] })
  assert.deepEqual(plan.entries.map(({ startAt, travel }) => [startAt, travel.map(({ startAt: from, endAt: to }) => [from, to])]),
    [[at(tue, '02:00'), [[at(tue, '01:30'), at(tue, '02:00')]]]])
  // The 60-minute visit and its 30-minute leg are both proposed: nothing is committed yet, and both use the day's limit.
  const day = dayOf(plan.summary.days, tue)
  assert.deepEqual(pick(day, 'committedMinutes', 'travelMinutes', 'proposedMinutes', 'proposedTravelMinutes', 'remainingMinutes', 'freeMinutes'),
    [0, 0, 90, 30, 390, 390])
  assert.deepEqual(dailyWorkload({ availability, range: week, entries: plan.entries, now: before }), plan.summary.days)
})

test('4D: the committed total is the 4B daily-limit count, so the day the warning names shows the same minutes', () => {
  const availability = buildAvailability({ range: week, preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 240 }, outlook: confirmed(week), fixed: [
    { id: 'p', title: 'Pump audit', start: at(tue, '00:30'), end: at(tue, '04:30') },
    { id: 'v', title: 'Visit', start: at(tue, '06:00'), end: at(tue, '07:00'), fieldVisit: true, travelMinutes: 30, location: 'Block 5' },
  ] })
  const days = dailyWorkload({ availability, range: week, now: before })
  const tuesday = dayOf(days, tue)
  assert.deepEqual(pick(tuesday, 'bookedMinutes', 'travelMinutes', 'committedMinutes', 'excessMinutes'), [300, 30, 330, 90])
  const [warning] = commitmentConflicts({ availability, now: before }).filter(({ code }) => code === 'daily_limit')
  assert.match(warning.message, /^Tue 24 Nov: your committed work totals 330 minutes, 90 over your 240-minute daily limit\./)
  // Independently: the commitments plus the travel the rules lay out, counted as the booking check counts them.
  const day = availability.days.find(({ date }) => date === tue)
  const legs = travelLayout({ ...day, availableMinutes: Infinity }, [], availability.visits, availability.travel, -Infinity).blocks
  assert.equal(committedMinutes(tue, [...availability.commitments, ...legs]), tuesday.committedMinutes)
})
