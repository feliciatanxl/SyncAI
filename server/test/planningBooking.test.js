import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAvailability, committedMinutes, DEFAULT_PREFERENCES, singaporeDays } from '../src/planningAvailability.js'
import { assessFixedBooking, commitmentConflicts, requireBookingFits } from '../src/planningBooking.js'
import { editProposal, scheduleRange } from '../src/smartSchedule.js'

// Phase 3D.2 Batch 4A: manager fixed bookings are checked with the planner's own availability, workload and travel
// rules. Times are UTC: on Monday 23 Nov 2026 the default Singapore day of 08:30-17:30 is 00:30-09:30 UTC and lunch
// 12:30-13:30 is 04:30-05:30 UTC.
const monday = '2026-11-23'
const at = (clock, date = monday) => date + 'T' + clock + ':00.000Z'
const visitAt = (id, start, end, location, travelMinutes) => ({ id, start: at(start), end: at(end), title: 'Visit ' + id,
  fieldVisit: true, travelMinutes, location })

function context(startAt, endAt, { preferences = DEFAULT_PREFERENCES, outlook = null, ...sources }) {
  const range = singaporeDays(startAt, endAt)
  return buildAvailability({ range, preferences, outlook: outlook && { range, complete: true, busy: outlook }, ...sources })
}
function assess(startAt, endAt, { booking = {}, ...options } = {}) {
  const preferences = options.preferences ?? DEFAULT_PREFERENCES
  return assessFixedBooking({ availability: context(startAt, endAt, options), maxMinutes: preferences.maxMinutes,
    booking: { id: 'new-booking', title: 'Booking', startAt, endAt, fieldVisit: false, travelMinutes: 0, location: '', ...booking } })
}
const codes = (...args) => assess(...args).map(({ code }) => code)
const field = (location, travelMinutes) => ({ booking: { fieldVisit: true, location, travelMinutes } })

test('shared helpers: whole Singapore days and committed minutes counted once without lunch or absences', () => {
  assert.deepEqual(singaporeDays(at('15:00'), at('17:00')), { start: '2026-11-22T16:00:00.000Z', end: '2026-11-24T16:00:00.000Z' })
  assert.deepEqual(singaporeDays(at('01:00'), at('02:00')), { start: '2026-11-22T16:00:00.000Z', end: '2026-11-23T16:00:00.000Z' })
  assert.equal(committedMinutes(monday, [
    { start: Date.parse(at('01:00')), end: Date.parse(at('02:00')), kind: 'fixed' },
    { start: Date.parse(at('01:30')), end: Date.parse(at('02:30')), kind: 'accepted' },
    { start: Date.parse(at('04:30')), end: Date.parse(at('05:30')), kind: 'lunch' },
    { start: Date.parse(at('06:00')), end: Date.parse(at('07:00')), kind: 'exception' },
  ]), 90)
})

test('bookings follow working days, working and temporary hours, lunch, unavailable periods and commitments', () => {
  assert.deepEqual(codes(at('01:00'), at('02:00')), [])
  assert.deepEqual(codes(at('00:30'), at('01:30')), [], 'starting exactly when work starts')
  assert.deepEqual(codes(at('08:30'), at('09:30')), [], 'ending exactly when work ends')
  assert.deepEqual(codes(at('03:30'), at('04:30')), [], 'ending as lunch starts')
  assert.deepEqual(codes(at('12:00'), at('13:00')), ['outside_hours'])
  assert.match(assess(at('12:00'), at('13:00'))[0].message, /outside the officer’s working hours on Mon 23 Nov \(08:30–17:30\)/)
  assert.deepEqual(codes(at('00:00'), at('01:00')), ['outside_hours'])
  assert.deepEqual(codes(at('02:00', '2026-11-29'), at('03:00', '2026-11-29')), ['non_working_day'])
  assert.match(assess(at('02:00', '2026-11-29'), at('03:00', '2026-11-29'))[0].message, /^Sun 29 Nov is not one of the officer’s working days/)
  // Temporary working hours make a Saturday a working day, or replace a weekday's hours, for that date only.
  const saturday = [{ kind: 'hours', date: '2026-11-28', start: at('01:00', '2026-11-28'), end: at('04:00', '2026-11-28') }]
  assert.deepEqual(codes(at('01:00', '2026-11-28'), at('02:00', '2026-11-28'), { exceptions: saturday }), [])
  assert.match(assess(at('03:30', '2026-11-28'), at('04:30', '2026-11-28'), { exceptions: saturday })[0].message, /09:00–12:00/)
  const shortened = [{ kind: 'hours', date: monday, start: at('02:00'), end: at('06:00') }]
  assert.deepEqual(codes(at('01:00'), at('02:00'), { exceptions: shortened }), ['outside_hours'])
  assert.deepEqual(codes(at('04:30'), at('05:00')), ['lunch'])
  assert.match(assess(at('04:30'), at('05:00'))[0].message, /lunch break \(12:30–13:30\)/)
  const mondayLunch = { ...DEFAULT_PREFERENCES, lunchByDay: { 1: { start: '12:00', end: '13:00' } } }
  assert.deepEqual(codes(at('04:00'), at('04:30'), { preferences: mondayLunch }), ['lunch'])
  assert.deepEqual(codes(at('05:00'), at('05:30'), { preferences: mondayLunch }), [], 'the weekday lunch replaces the default')
  const unavailable = [{ kind: 'unavailable', start: at('01:00'), end: at('04:00') }]
  assert.deepEqual(codes(at('02:00'), at('03:00'), { exceptions: unavailable }), ['unavailable'])
  assert.deepEqual(codes(at('00:30'), at('01:00'), { exceptions: unavailable }), [], 'touching an absence is allowed')
  const block = [{ start: at('02:00'), end: at('03:00') }]
  for (const source of ['fixed', 'accepted', 'completed']) {
    assert.deepEqual(codes(at('02:30'), at('03:30'), { [source]: block }), ['protected_overlap'], source)
    assert.deepEqual(codes(at('03:00'), at('04:00'), { [source]: block }), [], source + ' touching')
  }
  assert.deepEqual(codes(at('02:30'), at('03:30'), { travel: [{ startAt: at('02:00'), endAt: at('03:00') }] }), ['protected_overlap'])
  assert.deepEqual(codes(at('02:00'), at('03:00'), { outlook: block }), ['outlook_busy'], 'trusted Outlook coverage is used when present')
  assert.deepEqual(codes(at('02:00'), at('03:00')), [], 'unknown Outlook is not treated as busy or as verified')
  assert.deepEqual(codes(at('04:00'), at('05:00'), { exceptions: [{ kind: 'unavailable', start: at('04:00'), end: at('06:00') }] }),
    ['unavailable', 'lunch'], 'every conflict is reported, most fundamental first')
})

test('the daily limit counts commitments, recorded work and travel once, at the exact boundary and per day', () => {
  const limit = (maxMinutes) => ({ ...DEFAULT_PREFERENCES, maxMinutes })
  const fixed = [{ start: at('01:00'), end: at('02:00') }]
  assert.deepEqual(codes(at('02:00'), at('03:00'), { preferences: limit(120), fixed }), [])
  assert.deepEqual(codes(at('02:00'), at('03:01'), { preferences: limit(120), fixed }), ['daily_limit'])
  assert.match(assess(at('02:00'), at('03:01'), { preferences: limit(120), fixed })[0].message,
    /committed work on Mon 23 Nov to 121 minutes, over their 120-minute daily limit/)
  assert.deepEqual(codes(at('02:00'), at('03:01'), { preferences: limit(120), completed: fixed }), ['daily_limit'], 'recorded work counts')
  const overlapping = { fixed, accepted: [{ start: at('01:30'), end: at('02:30') }] }
  assert.deepEqual(codes(at('03:00'), at('03:30'), { preferences: limit(120), ...overlapping }), [], 'overlaps count once')
  const travel = [{ startAt: at('00:30'), endAt: at('01:00') }]
  assert.deepEqual(codes(at('03:00'), at('03:31'), { preferences: limit(120), fixed, travel }), ['daily_limit'], 'stored travel counts')
  // A booking across Singapore midnight counts its minutes on each day separately.
  assert.deepEqual(codes(at('15:00'), at('17:00'), { preferences: limit(60) }), ['outside_hours'])
  assert.deepEqual(codes(at('15:00'), at('17:00'), { preferences: limit(59) }), ['outside_hours', 'daily_limit'])
})

test('field-visit bookings need their travel buffer in free working time, once, before and after other visits', () => {
  assert.deepEqual(codes(at('01:00'), at('02:00'), field('Block 101', 30)), [], 'a lone visit with room for its leg')
  assert.deepEqual(codes(at('00:30'), at('01:30'), field('Block 101', 30)), ['travel_gap'], 'the leg would start before work')
  assert.match(assess(at('00:30'), at('01:30'), field('Block 101', 30))[0].message,
    /isn’t 30 minutes of free working time immediately before this field visit/)
  assert.deepEqual(codes(at('00:30'), at('01:30'), field('Block 101', 0)), [], 'a zero-minute buffer reserves nothing')
  assert.deepEqual(codes(at('05:30'), at('06:30'), field('Block 101', 30)), ['travel_gap'], 'the leg would overlap lunch')
  assert.deepEqual(codes(at('06:00'), at('07:00'), field('Block 101', 30)), [])
  const absence = [{ kind: 'unavailable', start: at('00:30'), end: at('01:00') }]
  assert.deepEqual(codes(at('01:00'), at('02:00'), { ...field('Block 101', 30), exceptions: absence }), ['travel_gap'])
  const meeting = [{ start: at('00:30'), end: at('01:00') }]
  assert.deepEqual(codes(at('01:00'), at('02:00'), { ...field('Block 101', 15), fixed: meeting }), ['travel_gap'])
  assert.deepEqual(codes(at('01:15'), at('02:15'), { ...field('Block 101', 15), fixed: meeting }), [])
  // Consecutive visits at different sites need the larger buffer between them; the same site needs none.
  const first = [visitAt('a', '01:00', '02:00', 'Block 101', 30)]
  assert.deepEqual(codes(at('02:00'), at('03:00'), { ...field('Block 102', 15), fixed: first }), ['travel_gap'])
  assert.deepEqual(codes(at('02:15'), at('03:15'), { ...field('Block 102', 15), fixed: first }), ['travel_gap'], 'the larger buffer applies')
  assert.deepEqual(codes(at('02:30'), at('03:30'), { ...field('Block 102', 15), fixed: first }), [])
  assert.deepEqual(codes(at('02:00'), at('03:00'), { ...field(' block  101', 15), fixed: first }), [], 'same location')
  // A booking before an existing visit must leave that visit's leg free.
  const later = [visitAt('a', '03:00', '04:00', 'Block 101', 30)]
  assert.deepEqual(codes(at('01:00'), at('02:30'), { ...field('Block 102', 15), fixed: later }), [])
  assert.deepEqual(codes(at('01:00'), at('02:45'), { ...field('Block 102', 15), fixed: later }), ['travel_gap'])
  assert.match(assess(at('01:00'), at('02:45'), { ...field('Block 102', 15), fixed: later })[0].message, /before the officer’s next field visit/)
  // Office work cannot use the leg an existing visit needs.
  assert.deepEqual(codes(at('00:30'), at('01:00'), { fixed: first }), ['travel_overlap'])
  assert.deepEqual(codes(at('00:00'), at('00:30'), { fixed: first }), ['outside_hours'])
  // Travel counts toward the limit once: 60 of visit plus its 30-minute leg fit 90 exactly.
  assert.deepEqual(codes(at('01:00'), at('02:00'), { ...field('Block 101', 30), preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 90 } }), [])
  assert.deepEqual(codes(at('01:00'), at('02:00'), { ...field('Block 101', 30), preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 89 } }),
    ['daily_limit'])
  // An accepted first visit's stored leg is reused, not reserved again: 60 + 30 + 30 = 120.
  const accepted = [{ ...visitAt('p', '01:00', '02:00', 'Block 101', 30) }]
  const stored = [{ startAt: at('00:30'), endAt: at('01:00'), destinationId: 'p', durationMinutes: 30 }]
  const capped = { ...DEFAULT_PREFERENCES, maxMinutes: 120 }
  assert.deepEqual(codes(at('03:00'), at('03:30'), { accepted, travel: stored, preferences: capped }), [])
  assert.deepEqual(codes(at('03:00'), at('03:31'), { accepted, travel: stored, preferences: capped }), ['daily_limit'])
})

test('requireBookingFits refuses with every conflict and keeps the protected-overlap and Outlook rules', () => {
  const meeting = { start: at('02:00'), end: at('03:00') }
  const touching = { startAt: at('03:00'), endAt: at('04:00') }
  const require = ({ startAt, endAt }, sources, requiresOutlook) => requireBookingFits({
    availability: context(startAt, endAt, sources), maxMinutes: 480, requiresOutlook,
    booking: { id: 'new-booking', title: 'Booking', startAt, endAt, fieldVisit: false, travelMinutes: 0, location: '' },
  })
  const overlapping = { startAt: meeting.start, endAt: meeting.end }
  assert.throws(() => require(overlapping, { fixed: [meeting] }, false), (error) => error.code === 'protected_overlap' && /overlaps/.test(error.message))
  assert.throws(() => require(overlapping, { outlook: [meeting] }, true), (error) => error.code === 'outlook_busy' && /overlaps/.test(error.message))
  assert.throws(() => require(touching, {}, true), (error) => error.code === 'outlook_unverified' && error.status === 409
    && /can’t verify this officer’s Outlook calendar/.test(error.message))
  assert.doesNotThrow(() => require(touching, { fixed: [meeting], outlook: [meeting] }, true))
  assert.doesNotThrow(() => require(touching, {}, false))
  assert.throws(() => require({ startAt: at('04:00'), endAt: at('05:00') }, { exceptions: [{ kind: 'unavailable', start: at('04:00'), end: at('06:00') }] }, true),
    (error) => error.code === 'unavailable' && error.extra.conflicts.map(({ code }) => code).join() === 'unavailable,lunch'
      && error.message === error.extra.conflicts.map(({ message }) => message).join(' '))
})

// Phase 3D.2 Sub-batch 4B (F-52, F-54): existing commitments are checked with the same rules after later changes, and
// each conflict is named. `before` is Sunday 22 Nov, so every block on Monday 23 Nov is still upcoming.
const before = Date.parse('2026-11-22T00:00:00.000Z')
function existing({ preferences = DEFAULT_PREFERENCES, outlook = null, own = true, visible, now = before, ...sources } = {}) {
  const range = { start: '2026-11-22T16:00:00.000Z', end: '2026-11-23T16:00:00.000Z' }
  const availability = buildAvailability({ range, preferences, outlook: outlook && { range, complete: true, busy: outlook }, ...sources })
  return commitmentConflicts({ availability, now, own, visible })
}
const booked = (id, start, end, title, more = {}) => ({ id, start: at(start), end: at(end), title, fieldVisit: false, travelMinutes: 0, location: '', ...more })
const planned = (entryId, assignmentId, start, end, title, more = {}) => ({ ...booked(assignmentId, start, end, title, more), assignmentId, entryId })
const named = (conflicts) => conflicts.map(({ code, message, resolution }) => [code, message, resolution])

test('4B: each later change to hours, lunch, availability, Outlook and the limit is named with its commitment and remedy', () => {
  const preferences = { ...DEFAULT_PREFERENCES, workStart: '10:00', lunchByDay: { 1: { start: '11:30', end: '12:30' } }, maxMinutes: 120 }
  const conflicts = existing({
    preferences, outlook: [{ start: at('02:00'), end: at('02:30') }],
    fixed: [booked('s1', '01:00', '02:00', 'Site inspection')],
    accepted: [planned('e1', 'r1', '03:30', '04:00', 'Repair appointment'), planned('e2', 'w1', '06:30', '07:30', 'Report writing'),
      planned('e3', 'i1', '02:00', '03:00', 'Inspection report')],
    exceptions: [{ kind: 'unavailable', start: at('06:00'), end: at('07:00') }],
  })
  assert.deepEqual(named(conflicts), [
    ['outside_hours', 'Site inspection (Mon 23 Nov, 09:00–10:00) is outside your working hours (10:00–17:30).',
      'Ask your manager to move or reassign Site inspection.'],
    ['unavailable', 'Report writing (Mon 23 Nov, 14:30–15:30) overlaps a period when you’re unavailable (14:00–15:00).',
      'Return Report writing to Unscheduled Tasks to plan it again.'],
    ['lunch', 'Repair appointment (Mon 23 Nov, 11:30–12:00) overlaps your lunch break (11:30–12:30).',
      'Return Repair appointment to Unscheduled Tasks to plan it again.'],
    ['outlook_busy', 'Inspection report (Mon 23 Nov, 10:00–11:00) overlaps an Outlook meeting at 10:00–10:30.',
      'Return Inspection report to Unscheduled Tasks to plan it again.'],
    ['daily_limit', 'Mon 23 Nov: your committed work totals 210 minutes, 90 over your 120-minute daily limit.',
      'Return a planned block to Unscheduled Tasks, or ask your manager to move a booking.'],
  ])
  assert.deepEqual(conflicts.map(({ refs, action, actionRef }) => [refs, action, actionRef ?? null]), [
    [['fixed:s1'], 'manager', 'fixed:s1'], [['entry:e2'], 'release', 'entry:e2'], [['entry:e1'], 'release', 'entry:e1'],
    [['entry:e3'], 'release', 'entry:e3'], [[], 'release', null],
  ])
  // Working days and temporary hours: Monday off, unless temporary hours make it a working day.
  const meter = { fixed: [booked('m1', '01:00', '02:00', 'Meter check')] }
  assert.deepEqual(named(existing({ ...meter, preferences: { ...DEFAULT_PREFERENCES, days: [2, 3, 4, 5] } })), [['non_working_day',
    'Meter check (Mon 23 Nov, 09:00–10:00) is on one of your non-working days.', 'Ask your manager to move or reassign Meter check.']])
  const hours = (start, end) => [{ kind: 'hours', date: monday, start: at(start), end: at(end) }]
  assert.deepEqual(existing({ ...meter, preferences: { ...DEFAULT_PREFERENCES, days: [2, 3, 4, 5] }, exceptions: hours('00:30', '03:00') }), [])
  assert.deepEqual(named(existing({ ...meter, exceptions: hours('02:00', '06:00') })).map(([code, message]) => [code, message]), [['outside_hours',
    'Meter check (Mon 23 Nov, 09:00–10:00) is outside your working hours (10:00–14:00).']])
  // Nothing is reported for valid commitments, for ones that have ended, or for recorded work.
  assert.deepEqual(existing({ fixed: [booked('ok', '01:00', '02:00', 'Valid booking')] }), [])
  assert.deepEqual(existing({ ...meter, preferences, now: Date.parse(at('02:00')) }), [], 'an ended booking is history')
  assert.deepEqual(existing({ preferences, accepted: [planned('done', 'd1', '01:00', '02:00', 'Recorded block', {
    progress: { completedMinutes: 60, plannedMinutes: 60 } })] }), [])
})

test('4B: overlaps and travel are reported once per problem, and recorded history alone is not a conflict', () => {
  const pump = booked('a1', '02:00', '03:00', 'Pump check')
  const valve = planned('e2', 'b1', '02:30', '03:30', 'Valve report')
  assert.deepEqual(existing({ fixed: [pump], accepted: [valve] }).map(({ code, refs, message, resolution }) => [code, refs, message, resolution]), [[
    'protected_overlap', ['fixed:a1', 'entry:e2'], 'Pump check (Mon 23 Nov, 10:00–11:00) overlaps Valve report (Mon 23 Nov, 10:30–11:30).',
    'Return Valve report to Unscheduled Tasks to plan it again.']])
  const twoBookings = existing({ fixed: [pump, booked('a2', '02:30', '03:30', 'Lift check')] })
  assert.deepEqual(named(twoBookings), [['protected_overlap', 'Pump check (Mon 23 Nov, 10:00–11:00) overlaps Lift check (Mon 23 Nov, 10:30–11:30).',
    'Ask your manager to move or reassign Pump check.']])
  const recordedVisit = planned('e9', 'v9', '02:30', '03:00', 'Recorded visit', { fieldVisit: true, progress: { completedMinutes: 30, plannedMinutes: 30 } })
  assert.deepEqual(named(existing({ fixed: [pump], accepted: [recordedVisit] })).map(([, message]) => message),
    ['Pump check (Mon 23 Nov, 10:00–11:00) overlaps recorded work (10:30–11:00).'])
  assert.deepEqual(existing({ completed: [{ start: at('01:00'), end: at('02:00') }, { start: at('01:30'), end: at('02:30') }] }), [])

  // A booked first visit at the start of the day has no free working time for its leg.
  const lift = booked('v1', '00:30', '01:30', 'Lift visit', { fieldVisit: true, travelMinutes: 30, location: 'Block 101' })
  assert.deepEqual(named(existing({ fixed: [lift] })), [['travel_gap',
    'There isn’t enough free working time for the 30-minute travel buffer before Lift visit (Mon 23 Nov, 08:30–09:30).',
    'Ask your manager to move or reassign Lift visit.']])
  // A reserved leg that a new unavailable period now covers: one warning for the visit, not one per check.
  const meterVisit = planned('e3', 'm1', '03:00', '04:00', 'Meter visit', { fieldVisit: true, travelMinutes: 30, location: 'Block 102' })
  const leg = { startAt: at('02:30'), endAt: at('03:00'), destinationId: 'm1', durationMinutes: 30, title: 'Meter visit' }
  assert.deepEqual(existing({ accepted: [meterVisit], travel: [leg] }), [])
  assert.deepEqual(named(existing({ accepted: [meterVisit], travel: [leg], exceptions: [{ kind: 'unavailable', start: at('02:30'), end: at('02:45') }] })), [[
    'travel_gap', 'The 30-minute travel time reserved before Meter visit (Mon 23 Nov, 11:00–12:00) no longer fits your available working time.',
    'Return Meter visit to Unscheduled Tasks to plan it again.']])
  // A visit that is itself outside working hours is reported for that alone.
  const early = booked('v2', '01:00', '02:00', 'Early visit', { fieldVisit: true, travelMinutes: 30, location: 'Block 101' })
  assert.deepEqual(existing({ fixed: [early], preferences: { ...DEFAULT_PREFERENCES, workStart: '10:00' } }).map(({ code }) => code), ['outside_hours'])
})

test('4B: a manager sees only the bookings they manage, with no Outlook or absence details', () => {
  const pump = booked('a1', '02:00', '03:00', 'Pump check')
  const sources = {
    fixed: [pump, booked('c1', '06:00', '07:00', 'Other team duty')],
    accepted: [planned('e2', 'b1', '02:30', '03:30', 'Valve report')],
    exceptions: [{ kind: 'unavailable', start: at('01:30'), end: at('02:15') }, { kind: 'unavailable', start: at('06:00'), end: at('06:30') }],
  }
  const visible = (block) => block.assignmentId === 'a1'
  const manager = existing({ ...sources, own: false, visible, outlook: [{ start: at('02:00'), end: at('02:30') }] })
  assert.deepEqual(named(manager), [
    ['unavailable', 'Pump check (Mon 23 Nov, 10:00–11:00) overlaps a period when the officer is unavailable.', 'Edit or reassign the booking.'],
    ['protected_overlap', 'Pump check (Mon 23 Nov, 10:00–11:00) overlaps planned work (Mon 23 Nov, 10:30–11:30).', 'Edit or reassign the booking.'],
  ])
  assert.doesNotMatch(JSON.stringify(manager), /Valve report|Other team duty|09:30|10:15|Outlook/)
  const limited = existing({ ...sources, own: false, visible, preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 60 } })
  assert.deepEqual(named(limited).at(-1), ['daily_limit', 'Mon 23 Nov: the officer’s committed work totals 150 minutes, 90 over their 60-minute daily limit.',
    'Edit or reassign a booking on this day.'])
  assert.deepEqual(existing({ ...sources, own: false, visible: () => false }), [], 'no booking of theirs, no conflicts')
})

// F-11 (Sub-batch 4B): the manager booking check, the check of existing commitments and the planner's own proposal
// validation agree on the same day under changed preferences, so neither path can accept what another refuses.
test('4B: the booking check, the existing-commitment check and the planner agree under changed preferences', () => {
  const preferences = { ...DEFAULT_PREFERENCES, workStart: '09:00', workEnd: '17:00', lunchByDay: { 1: { start: '12:00', end: '13:00' } }, maxMinutes: 150 }
  const range = scheduleRange({ mode: 'day', date: monday })
  const outlook = { range, complete: true, busy: [] }
  const other = booked('o1', '02:00', '03:30', 'Booked survey')
  const exceptions = [{ kind: 'unavailable', start: at('06:00'), end: at('07:00') }]
  const slots = [['01:00', '02:00', []], ['00:30', '01:30', ['outside_hours']], ['04:00', '05:00', ['lunch']], ['06:00', '07:00', ['unavailable']],
    ['08:30', '09:30', ['outside_hours']], ['07:00', '08:00', []], ['07:00', '08:30', ['daily_limit']], ['03:00', '04:00', ['protected_overlap']]]
  for (const [start, end, expected] of slots) {
    const label = start + '–' + end + ' UTC'
    const minutes = (Date.parse(at(end)) - Date.parse(at(start))) / 60_000
    const without = buildAvailability({ range, preferences, outlook, fixed: [other], exceptions })
    const booking = { id: 'slot', title: 'Slot', startAt: at(start), endAt: at(end), fieldVisit: false, travelMinutes: 0, location: '' }
    const refused = assessFixedBooking({ booking, availability: without, maxMinutes: preferences.maxMinutes }).map(({ code }) => code)
    const withSlot = buildAvailability({ range, preferences, outlook, fixed: [other, booked('slot', start, end, 'Slot')], exceptions })
    const detected = commitmentConflicts({ availability: withSlot, now: before })
      .filter(({ refs }) => !refs.length || refs.includes('fixed:slot')).map(({ code }) => code)
    let planned = true
    try {
      editProposal({ entries: [], tasks: [{ id: 'slot', title: 'Slot', durationMinutes: minutes, factors: {} }], availability: without, range,
        assignmentId: 'slot', startAt: at(start), now: before })
    } catch { planned = false }
    assert.deepEqual(refused, expected, 'booking check ' + label)
    assert.deepEqual(detected, expected, 'existing-commitment check ' + label)
    assert.equal(planned, !expected.length, 'planner ' + label)
  }
})
