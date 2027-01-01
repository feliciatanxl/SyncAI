import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAvailability, DEFAULT_PREFERENCES } from '../src/planningAvailability.js'
import { editProposal, generateSchedule, proposalFits, scheduleRange } from '../src/smartSchedule.js'
import { createPlanningOutlook } from '../src/planningOutlook.js'

const monday = '2026-11-23'
const utc = (clock) => monday + 'T' + clock + ':00.000Z'
const task = (id, options = {}) => ({ id, title: id, durationMinutes: 60, factors: {}, ...options })
const now = Date.parse(utc('00:00'))

test('manual edits validate appointment limits, workload and protected time with the acceptance engine', () => {
  const range = scheduleRange({ mode: 'week', date: monday })
  const tasks = [task('a', { windowStart: utc('02:00'), windowEnd: utc('08:00') }), task('b')]
  const availability = buildAvailability({
    range, preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 150 }, outlook: { range, complete: true, busy: [] },
    fixed: [{ start: utc('02:00'), end: utc('03:00') }],
  })
  const edit = (startAt, assignmentId = 'a', entries = []) =>
    editProposal({ entries, tasks, availability, range, assignmentId, startAt, now })
  assert.throws(() => edit(utc('00:30')), /appointment window/)
  assert.throws(() => edit(utc('02:00')), /protected commitment/)
  const moved = edit(utc('03:00'))
  assert.equal(moved.entries[0].endAt, utc('04:00'))
  assert.throws(() => edit(utc('03:00'), 'b', moved.entries), /another scheduled duty/)
  assert.throws(() => edit(utc('05:30'), 'b', moved.entries), /daily workload limit/)
  const placed = edit('2026-11-24T01:00:00.000Z', 'b', moved.entries)
  assert.equal(placed.summary.scheduledMinutes, 120)
  assert.equal(edit(null, 'b', placed.entries).summary.scheduledMinutes, 60)
})

function plan(tasks, { mode = 'day', date = monday, at = now, preferences = DEFAULT_PREFERENCES, trusted = true, busy = [], fixed = [],
  accepted = [], exceptions = [], travel = [], completed = [] } = {}) {
  const range = scheduleRange({ mode, date })
  const outlook = trusted ? { range, complete: true, busy } : null
  const availability = buildAvailability({ range, outlook, preferences, fixed, accepted, exceptions, travel, completed })
  return generateSchedule({ tasks, range, availability, now: at })
}

test('carry-over preserves hard SLA cutoffs and reports overdue effort instead of extending them', () => {
  const result = plan([task('carry', { carryOver: true, deadline: utc('05:30'), slaDue: utc('00:00') })])
  assert.equal(result.entries.length, 0)
  assert.equal(result.summary.unscheduledMinutes, 60)
  assert.equal(result.summary.unscheduled[0].deadlineRisk, true)
  assert.match(result.summary.unscheduled[0].reason, /has passed/)
})

const visit = (id, location, travelMinutes, options) => task(id, { fieldVisit: true, location, travelMinutes, ...options })

const splitDuty = (options = {}) => task('report', { durationMinutes: 180, minSegmentMinutes: 60, ...options })
const splitBusy = [{ start: utc('01:30'), end: utc('02:00') }, { start: utc('03:00'), end: utc('03:30') }]

test('splitting is opt-in and uses a continuous slot first, including a later day', () => {
  const options = { windowEnd: utc('04:30') }
  const { entries: alone } = plan([splitDuty()])
  assert.equal(alone.length, 1)
  assert.equal(alone[0].durationMinutes, 180)
  const unsplittable = [splitDuty({ ...options, minSegmentMinutes: null }), splitDuty({ ...options, id: 'fixed', type: 'fixed' }),
    visit('field', 'Block 101', 15, { ...options, durationMinutes: 180, minSegmentMinutes: 60 })]
  assert.equal(plan(unsplittable, { busy: splitBusy }).entries.length, 0)
  const week = plan([splitDuty()], { mode: 'week', busy: [...splitBusy, { start: utc('06:30'), end: utc('07:00') }] })
  assert.equal(week.entries.length, 1)
  assert.equal(week.entries[0].startAt, '2026-11-24T00:30:00.000Z')
})

test('split parts preserve effort and stay outside Outlook, lunch, absences and reserved travel', () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const tasks = [splitDuty()]
  const availability = buildAvailability({
    range, preferences: DEFAULT_PREFERENCES,
    outlook: { range, complete: true, busy: [splitBusy[0]] },
    exceptions: [{ kind: 'unavailable', start: utc('02:45'), end: utc('03:30') }, { kind: 'unavailable', start: utc('07:00'), end: utc('08:30') }],
    travel: [{ startAt: utc('06:30'), endAt: utc('07:00') }],
  })
  const result = generateSchedule({ tasks, availability, range, now })
  assert.deepEqual(result.entries.map(({ startAt, durationMinutes, segmentIndex, segmentCount }) =>
    [startAt, durationMinutes, segmentIndex, segmentCount]), [['00:30', 60, 1, 3], ['03:30', 60, 2, 3], ['05:30', 60, 3, 3]]
    .map(([start, ...part]) => [utc(start), ...part]))
  assert.equal(result.summary.scheduledDuties, 1)
  assert.equal(result.summary.scheduledSegments, 3)
  assert.equal(result.summary.scheduledMinutes, 180)
  assert.equal(result.summary.remainingMinutes, result.summary.availableMinutes - 180)
  assert.equal(proposalFits(result.entries, tasks, availability, now), true)
  assert.equal(proposalFits([...result.entries, result.entries[0]], tasks, availability, now), false)
})

test('weekly splitting respects focus, daily limits, appointment windows and SLA with full placement only', () => {
  const preferences = { ...DEFAULT_PREFERENCES, days: [1, 2], maxMinutes: 90, focus: [{ start: '14:00', end: '15:30' }] }
  const result = plan([splitDuty({ requiresFocus: true })], { mode: 'week', preferences })
  assert.deepEqual(result.entries.map(({ startAt, durationMinutes }) => [startAt, durationMinutes]), [
    [utc('06:00'), 90], ['2026-11-24T06:00:00.000Z', 90],
  ])
  assert.equal(result.summary.remainingMinutes, 0)
  assert.equal(plan([splitDuty({ slaDue: utc('09:00'), deadline: '2026-11-25T08:00:00.000Z' })], { mode: 'week', preferences }).entries.length, 0)
  const impossible = plan([splitDuty({ minSegmentMinutes: 61, windowEnd: utc('04:30') })], { busy: splitBusy })
  assert.equal(impossible.entries.length, 0)
  assert.equal(impossible.summary.unscheduledMinutes, 180)
  assert.match(impossible.summary.unscheduled[0].reason, /minimum segment/)
})

test('segment edits retain siblings, validate conflicts and make missing effort explicit until restored', () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const tasks = [splitDuty({ windowEnd: utc('07:00') })]
  const availability = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, outlook: { range, complete: true, busy: splitBusy } })
  const initial = generateSchedule({ tasks, availability, range, now })
  const edit = (startAt, entries = initial.entries, omitted = []) =>
    editProposal({ tasks, availability, range, entries, omitted, assignmentId: 'report', segmentIndex: 2, startAt, now })
  assert.throws(() => edit(utc('01:30')), (error) => /protected/.test(error.message) && error.extra.suggestions.length > 0)
  const moved = edit(utc('05:30'))
  assert.equal(moved.entries.find(({ segmentIndex }) => segmentIndex === 2).startAt, utc('05:30'))
  assert.deepEqual(moved.entries.filter(({ segmentIndex }) => segmentIndex !== 2), initial.entries.filter(({ segmentIndex }) => segmentIndex !== 2))
  const removed = edit(null, moved.entries)
  assert.equal(removed.summary.incompleteDuties, 1)
  assert.equal(removed.summary.unscheduledMinutes, 60)
  assert.equal(removed.summary.scheduledDuties, 1)
  assert.equal(removed.summary.scheduledSegments, 2)
  assert.equal(proposalFits(removed.entries, tasks, availability, now), false)
  const restored = edit(utc('02:00'), removed.entries, [moved.entries.find(({ segmentIndex }) => segmentIndex === 2)])
  assert.equal(proposalFits(restored.entries, tasks, availability, now), true)
})

// Phase 3D.2 Batch 4A (Q3): the day's first visit now reserves its own buffer. Visit a therefore starts at 08:45 SGT,
// after its 15-minute leg from 08:30, instead of at 08:30, and the visits after it move 15 minutes. The lone-visit
// assertion that previously expected no travel is replaced by the explicit Q3 tests below.
test('field visits reserve one configured leg, skip matching sites, and allow ordinary office work', () => {
  const visits = [visit('a', 'Block 101', 15), visit('b', '  BLOCK   101 ', 25), visit('c', 'Block 102', 20), task('d')]
  const { entries, summary } = plan(visits)
  assert.deepEqual(entries.map(({ startAt }) => startAt), ['00:45', '01:45', '03:10', '05:30'].map(utc))
  assert.deepEqual(entries[0].travel.map(({ startAt, durationMinutes }) => [startAt, durationMinutes]), [[utc('00:30'), 15]])
  assert.equal(entries[1].travel, undefined)
  assert.equal(entries[2].travel.length, 1)
  assert.deepEqual([entries[2].travel[0].startAt, entries[2].travel[0].durationMinutes], [utc('02:45'), 25])
  assert.equal(summary.travelMinutes, 40)
  assert.equal(summary.remainingMinutes, summary.availableMinutes - summary.scheduledMinutes - 40)
  assert.equal(plan([visit('a', '', 15), visit('b', '', 20)]).entries[1].startAt, utc('02:05'))
})

// Phase 3D.2 Batch 4A (Q3, approved): a buffer greater than zero is reserved before the first or only field visit of the
// day. It must lie in free working time and counts toward the daily limit, like any other leg. This is an implementation
// assumption pending EM Services confirmation. Times are UTC: Singapore 08:30-17:30 is 00:30-09:30, lunch 04:30-05:30.
test('Q3: a lone or first field visit reserves its own buffer in free working time and within the daily limit', () => {
  const legs = (entry) => (entry.travel ?? []).map(({ startAt, endAt, durationMinutes }) => [startAt, endAt, durationMinutes])
  const lone = plan([visit('v', 'Block 101', 30)])
  assert.deepEqual(lone.entries.map(({ startAt }) => startAt), [utc('01:00')], 'the leg cannot start before working hours')
  assert.deepEqual(legs(lone.entries[0]), [[utc('00:30'), utc('01:00'), 30]])
  assert.equal(lone.summary.travelMinutes, 30)
  assert.equal(lone.summary.remainingMinutes, lone.summary.availableMinutes - 60 - 30)
  const afterOffice = plan([task('a'), visit('b', 'Block 101', 30)])
  assert.deepEqual(afterOffice.entries.map(({ startAt }) => startAt), [utc('00:30'), utc('02:00')])
  assert.deepEqual(legs(afterOffice.entries[1]), [[utc('01:30'), utc('02:00'), 30]])
  const zero = plan([visit('z', 'Block 101', 0)])
  assert.deepEqual([zero.entries[0].startAt, zero.entries[0].travel, zero.summary.travelMinutes], [utc('00:30'), undefined, undefined])
  const lunch = plan([visit('l', 'Block 101', 30, { windowStart: utc('05:00') })])
  assert.deepEqual(legs(lunch.entries[0]), [[utc('05:30'), utc('06:00'), 30]], 'the leg cannot use lunch')
  const unavailable = plan([visit('u', 'Block 101', 30)], { exceptions: [{ kind: 'unavailable', start: utc('00:30'), end: utc('01:00') }] })
  assert.deepEqual(legs(unavailable.entries[0]), [[utc('01:00'), utc('01:30'), 30]], 'the leg cannot use an unavailable period')
  const booked = plan([visit('p', 'Block 101', 30)], { fixed: [{ start: utc('00:30'), end: utc('01:00') }] })
  assert.deepEqual(legs(booked.entries[0]), [[utc('01:00'), utc('01:30'), 30]], 'the leg cannot overlap a protected commitment')
  const exact = plan([visit('e', 'Block 101', 30)], { preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 90 } })
  assert.equal(exact.entries.length, 1, '60 minutes of visit and 30 of travel fit a 90-minute limit exactly')
  const short = plan([visit('s', 'Block 101', 30)], { preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 89 } })
  assert.equal(short.entries.length, 0)
  assert.match(short.summary.unscheduled[0].reason, /travel time/)
})

test('Q3: each visit gets one leg, accepted legs are reused, and a longer leg counts a reserved shorter one once', () => {
  const sites = plan([visit('a', 'Block 101', 15), visit('b', 'Block 102', 20), visit('c', 'Block 103', 10)])
  assert.deepEqual(sites.entries.map(({ travel }) => travel.map(({ durationMinutes }) => durationMinutes)), [[15], [20], [20]])
  assert.equal(sites.summary.travelMinutes, 55)
  const accepted = [{ ...visit('p', 'Block 101', 30), start: utc('01:00'), end: utc('02:00') }]
  const stored = [{ startAt: utc('00:30'), endAt: utc('01:00'), destinationId: 'p', durationMinutes: 30 }]
  const reused = plan([], { accepted, travel: stored })
  assert.equal(reused.summary.travelMinutes, undefined, 'a stored leg before an accepted first visit is not reserved again')
  assert.equal(reused.summary.protectedMinutes, 90)
  const legacy = plan([], { accepted })
  assert.equal(legacy.summary.travelMinutes, 30, 'an accepted first visit without a stored leg still has its leg counted')
  const shorter = [{ ...visit('p', 'Block 101', 15), start: utc('02:00'), end: utc('03:00') }]
  const storedShort = [{ startAt: utc('01:45'), endAt: utc('02:00'), destinationId: 'p', durationMinutes: 15 }]
  const extended = plan([visit('q', 'Block 102', 30, { durationMinutes: 30 })], { accepted: shorter, travel: storedShort })
  assert.equal(extended.entries[0].startAt, utc('01:00'))
  assert.deepEqual(extended.entries[0].travel.map(({ startAt, durationMinutes }) => [startAt, durationMinutes]),
    [[utc('00:30'), 30], [utc('01:30'), 30]])
  // 30 of travel before q, then 30 into p of which 15 is already reserved and counted as protected time.
  assert.equal(extended.summary.remainingMinutes, extended.summary.availableMinutes - 30 - 45)
})

test('daily travel does not cross Outlook, lunch or exceptions and weekly generation can use the next day', () => {
  const first = visit('a', 'Block 101', 30, { windowStart: utc('03:30'), windowEnd: utc('04:30') })
  const second = visit('b', 'Block 102', 30, { windowStart: utc('04:30') })
  assert.equal(plan([first, second]).entries[1].startAt, utc('06:00'))
  const busy = [{ start: utc('05:30'), end: utc('06:15') }]
  const exceptions = [{ start: utc('06:15'), end: utc('08:15'), kind: 'unavailable' }]
  const later = { ...second, windowStart: utc('05:30') }
  assert.equal(plan([first, later], { busy }).entries[1].startAt, utc('06:45'))
  const daily = plan([first, later], { busy, exceptions })
  assert.equal(daily.entries.length, 1)
  assert.match(daily.summary.unscheduled[0].reason, /travel time/)
  // Phase 3D.2 Batch 4A (Q3): each day's first visit now reserves its own 30-minute buffer, so Tuesday's visit starts at
  // 09:00 SGT after its leg from 08:30 (previously 08:30), and the week counts 30 minutes of travel on each day.
  const weekly = plan([first, later], { busy, exceptions, mode: 'week' })
  assert.equal(weekly.entries[1].startAt, '2026-11-24T01:00:00.000Z')
  assert.equal(weekly.summary.travelMinutes, 60)
})

test('fixed field visits reserve travel on both sides of a proposal and edits recalculate the linked legs', () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const tasks = [visit('b', 'Block 102', 20)]
  const fixed = [
    { ...visit('a', 'Block 101', 15), start: utc('00:30'), end: utc('01:30') },
    { ...visit('c', 'Block 103', 30), start: utc('03:30'), end: utc('04:30') },
  ]
  const availability = buildAvailability({ range, fixed, preferences: DEFAULT_PREFERENCES, outlook: { range, complete: true, busy: [] } })
  const result = generateSchedule({ tasks, availability, range, now })
  const place = (startAt, entries = result.entries) => editProposal({ tasks, availability, range, now, entries, assignmentId: 'b', startAt })
  assert.equal(result.entries[0].startAt, utc('01:50'))
  assert.deepEqual(result.entries[0].travel.map(({ durationMinutes }) => durationMinutes), [20, 30])
  assert.throws(() => place(utc('02:15')), (error) => /travel time/.test(error.message) && error.extra.suggestions.includes(utc('01:50')))
  const moved = place(utc('02:00'))
  assert.equal(moved.entries[0].travel[0].startAt, utc('01:40'))
  assert.deepEqual(place(result.entries[0].startAt, moved.entries).entries[0].travel, result.entries[0].travel)
  assert.equal(place(null, moved.entries).summary.fixedTravel[0].durationMinutes, 30)
  assert.equal(proposalFits(moved.entries, tasks, availability, Date.parse(utc('01:45'))), false)
})

test('daily scheduling uses the earlier SLA and manual priority on deadline ties, with protected work and lunch', () => {
  const due = utc('08:00')
  const result = plan([
    task('low', { priority: 'Low', deadline: due, windowStart: utc('04:00'), windowEnd: utc('07:00') }),
    task('high', { priority: 'High', deadline: due }), task('sla', { slaDue: utc('02:30'), deadline: due }),
  ], {
    busy: [{ start: utc('01:30'), end: utc('02:00') }],
    fixed: [{ start: utc('02:00'), end: utc('03:00') }],
    accepted: [{ start: utc('03:00'), end: utc('04:00') }],
  })
  assert.deepEqual(result.entries.map(({ assignmentId, startAt }) => [assignmentId, startAt]), [
    ['sla', utc('00:30')], ['high', utc('05:30')],
  ])
  assert.match(result.summary.unscheduled[0].reason, /appointment window/)
})

test('weekly generation obeys daily caps, prefers focus for marked work, and reports capacity limits', () => {
  const preferences = { ...DEFAULT_PREFERENCES, days: [1, 2], maxMinutes: 60, focus: [{ start: '15:00', end: '16:00' }] }
  const result = plan([task('a', { requiresFocus: true }), task('b', { requiresFocus: true }), task('c')], { mode: 'week', preferences })
  assert.deepEqual(result.entries.map(({ startAt }) => startAt), [utc('07:00'), '2026-11-24T07:00:00.000Z'])
  assert.equal(result.summary.scheduledMinutes, 120)
  assert.equal(result.summary.remainingMinutes, 0)
  assert.match(result.summary.unscheduled[0].reason, /remaining working capacity/)
  assert.match(result.entries[0].placement, /preferred focus/)
  const fallback = plan([task('a', { requiresFocus: true, deadline: utc('05:00') })], { preferences })
  assert.match(fallback.entries[0].placement, /No preferred focus slot/)
})

test('unknown Outlook cannot produce a bookable proposal', () => {
  const result = plan([task('duty')], { trusted: false })
  assert.deepEqual(result.entries, [])
  assert.equal(result.summary.outlookStatus, 'unknown')
  assert.match(result.summary.unscheduled[0].reason, /unverified/)
})

test('Outlook OBO is officer-scoped, requests only busy metadata, and fails closed on incomplete pages', async () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const auth = { tenantId: '11111111-1111-4111-8111-111111111111', officerId: 'officer', assertion: 'api-fixture' }
  const calls = []
  const reader = createPlanningOutlook({ clientId: 'id', clientSecret: 'fixture', maxPages: 1, warn: () => {},
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options })
      if (calls.length === 1) return Response.json({ access_token: 'graph-fixture' })
      const start = { dateTime: monday + 'T00:00:00.0000000', timeZone: 'Singapore Standard Time' }
      const end = { ...start, dateTime: '2026-11-24T00:00:00.0000000' }
      return Response.json({ value: [
        { start, end, isAllDay: true, showAs: 'busy', subject: 'private' },
        { start, end, isAllDay: true, showAs: 'free' },
      ], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?page=2' })
    },
  })
  assert.equal(await reader('colleague', range, auth), null)
  const result = await reader('officer', range, auth)
  assert.equal(calls[0].options.body.get('scope'), 'https://graph.microsoft.com/Calendars.Read')
  assert.notEqual(new URL(calls[1].url).searchParams.get('$select'), null)
  assert.doesNotMatch(calls[1].url, /subject|location/)
  assert.deepEqual(result.busy, [{ start: range.start, end: range.end }])
  assert.equal(result.complete, false)
})

test('missing or rejected OBO setup stays unknown and emits only safe diagnostics', async () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const auth = { tenantId: '11111111-1111-4111-8111-111111111111', officerId: 'officer', assertion: 'private-fixture' }
  const logs = []
  const warn = (data) => logs.push(data)
  const missing = createPlanningOutlook({ clientId: 'id', warn, fetchImpl: () => assert.fail('Missing setup must make no upstream call') })
  const withoutSetup = await missing('officer', range, auth)
  assert.equal(withoutSetup.issue, 'setup_required')
  const availability = buildAvailability({ range, outlook: withoutSetup, preferences: DEFAULT_PREFERENCES })
  const draft = generateSchedule({ tasks: [task('duty')], availability, range, now })
  assert.deepEqual(draft.entries, [])
  assert.match(draft.summary.warnings[0], /planning client secret/)
  for (const [code, issue] of [[7000215, 'credential_rejected'], [65001, 'consent_required']]) {
    const reader = createPlanningOutlook({ clientId: 'id', clientSecret: 'private-fixture', warn,
      fetchImpl: async () => Response.json({ error_codes: [code], error_description: 'private-fixture' }, { status: 400 }),
    })
    const result = await reader('officer', range, auth)
    assert.equal(result.issue, issue)
    assert.equal(result.complete, false)
    assert.deepEqual(logs.at(-1), { stage: 'token_exchange', issue, status: 400, microsoftCode: code })
  }
  assert.doesNotMatch(JSON.stringify(logs), /private-fixture/)
})

// F-01: time-based workload accounting. A block with recorded progress keeps its committed time in that day's
// workload and calendar, whatever effort was confirmed (an implementation assumption, not a confirmed EM Services
// policy). Times are UTC: Singapore 08:30-17:30 is 00:30-09:30 and lunch is 04:30-05:30.
const capped = { ...DEFAULT_PREFERENCES, maxMinutes: 300 }
const morning = { start: utc('00:30'), end: utc('04:30') }
const hourly = (count) => Array.from({ length: count }, (_, i) => task('x' + (i + 1)))
const minutesOn = (entries, date) => entries.filter(({ startAt }) => startAt.startsWith(date))
  .reduce((sum, { durationMinutes }) => sum + durationMinutes, 0)
const inside = (entry, block) => Date.parse(entry.startAt) < Date.parse(block.end) && Date.parse(entry.endAt) > Date.parse(block.start)

test('F-01: work recorded earlier today keeps consuming the daily limit (the 480-against-300 reproduction)', () => {
  const at = Date.parse(utc('04:30'))
  const lost = plan(hourly(5), { preferences: capped, at })
  assert.equal(lost.summary.scheduledMinutes, 240, 'without the recorded block, 240 + 240 = 480 would exceed 300')
  const accepted = plan(hourly(5), { preferences: capped, at, accepted: [morning] })
  const recorded = plan(hourly(5), { preferences: capped, at, completed: [morning] })
  assert.equal(accepted.summary.scheduledMinutes, 60)
  assert.equal(recorded.summary.scheduledMinutes, 60)
  assert.ok(240 + recorded.summary.scheduledMinutes <= 300)
  for (const key of ['protectedMinutes', 'availableMinutes', 'remainingMinutes']) {
    assert.equal(recorded.summary[key], accepted.summary[key], key + ' must not change when progress is recorded')
  }
  assert.deepEqual(recorded.entries, accepted.entries)
  assert.deepEqual(recorded.summary.warnings, [])
})

test('F-01: a future block recorded early keeps its time, so new work cannot reuse it (the 540-against-300 reproduction)', () => {
  const lost = plan(hourly(6), { preferences: capped })
  assert.equal(lost.summary.scheduledMinutes, 300, 'without the recorded block, 240 + 300 = 540 would exceed 300')
  assert.ok(lost.entries.some((entry) => inside(entry, morning)))
  const recorded = plan(hourly(6), { preferences: capped, completed: [morning] })
  assert.equal(recorded.summary.protectedMinutes, 240)
  assert.equal(recorded.summary.scheduledMinutes, 60)
  assert.ok(recorded.entries.every((entry) => !inside(entry, morning)))
})

test('F-01: an unfinished remainder needs new capacity and is placed once, on a day with room', () => {
  const at = Date.parse(utc('04:30'))
  const remainder = task('report', { durationMinutes: 120, carryOver: true })
  const daily = plan([remainder], { preferences: capped, at, completed: [morning] })
  assert.equal(daily.entries.length, 0)
  assert.equal(daily.summary.unscheduledMinutes, 120)
  assert.match(daily.summary.unscheduled[0].reason, /cannot fit in this period .*available capacity/)
  const weekly = plan([remainder], { mode: 'week', preferences: capped, at, completed: [morning] })
  assert.deepEqual(weekly.entries.map(({ assignmentId, startAt, durationMinutes }) => [assignmentId, startAt, durationMinutes]),
    [['report', '2026-11-24T00:30:00.000Z', 120]])
})

test('F-01: manual edits cannot move work into recorded time or past the remaining limit', () => {
  const range = scheduleRange({ mode: 'week', date: monday })
  const tasks = [task('a'), task('b')]
  const availability = buildAvailability({ range, preferences: capped, outlook: { range, complete: true, busy: [] }, completed: [morning] })
  const edit = (startAt, assignmentId = 'a', entries = []) => editProposal({ entries, tasks, availability, range, assignmentId, startAt, now })
  assert.throws(() => edit(utc('01:00')), /protected commitment/)
  const placed = edit(utc('05:30'))
  assert.throws(() => edit(utc('06:30'), 'b', placed.entries), /daily workload limit/)
  assert.equal(edit('2026-11-24T00:30:00.000Z', 'b', placed.entries).summary.scheduledMinutes, 120)
})

test('F-01: acceptance rechecks the limit against recorded work', () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const outlook = { range, complete: true, busy: [] }
  const tasks = hourly(2).map((duty) => ({ ...duty, windowStart: utc('05:30') }))
  const before = buildAvailability({ range, preferences: capped, outlook })
  const after = buildAvailability({ range, preferences: capped, outlook, completed: [morning] })
  const drafted = generateSchedule({ tasks, range, availability: before, now })
  assert.equal(drafted.summary.scheduledMinutes, 120)
  assert.equal(proposalFits(drafted.entries, tasks, before, now), true)
  assert.equal(proposalFits(drafted.entries, tasks, after, now), false)
  assert.equal(proposalFits(drafted.entries.slice(0, 1), tasks.slice(0, 1), after, now), true)
})

test('F-01: split duties count a recorded segment and its active siblings once each', () => {
  const recordedPart = { start: utc('00:30'), end: utc('01:30') }
  const activeParts = [{ start: utc('02:00'), end: utc('03:00') }, { start: utc('03:30'), end: utc('04:30') }]
  const options = { preferences: capped, completed: [recordedPart], accepted: activeParts }
  const result = plan([splitDuty({ id: 'next', durationMinutes: 120 })], options)
  assert.equal(result.summary.protectedMinutes, 180)
  assert.equal(result.summary.scheduledMinutes, 120)
  assert.equal(result.summary.remainingMinutes, 0)
  assert.ok(result.entries.every((entry) => ![recordedPart, ...activeParts].some((block) => inside(entry, block))))
  const tooLarge = plan([splitDuty({ id: 'next' })], options)
  assert.equal(tooLarge.entries.length, 0)
  assert.equal(tooLarge.summary.unscheduledMinutes, 180)
})

test('F-01: recorded work and travel buffers both count toward the limit', () => {
  const recordedBlock = { start: utc('00:30'), end: utc('02:30') }
  const travel = [{ startAt: utc('02:30'), endAt: utc('03:00') }]
  const sites = [visit('a', 'Block 101', 15), visit('c', 'Block 102', 20)]
  // Phase 3D.2 Batch 4A (Q3): the first visit now also reserves its own 15-minute leg, so the limits below are 15 minutes
  // higher than before (305 and 304 instead of 290 and 289) to keep the same exact boundary.
  const roomy = plan(sites, { preferences: { ...capped, maxMinutes: 305 }, completed: [recordedBlock], travel })
  assert.equal(roomy.summary.protectedMinutes, 150)
  assert.equal(roomy.summary.availableMinutes, 155)
  assert.equal(roomy.summary.scheduledMinutes, 120)
  assert.equal(roomy.summary.travelMinutes, 35)
  assert.equal(roomy.summary.remainingMinutes, 155 - 120 - 35)
  // 154 minutes left: after the first visit (60) and its 15-minute leg, the second visit and its 20-minute leg need 80.
  const tight = plan(sites, { preferences: { ...capped, maxMinutes: 304 }, completed: [recordedBlock], travel })
  assert.equal(tight.summary.scheduledMinutes, 60)
  assert.equal(tight.summary.travelMinutes, 15)
})

test('F-01: weekly planning applies each daily limit independently of recorded work on other days', () => {
  const week = plan(hourly(6), { mode: 'week', preferences: capped, completed: [morning] })
  assert.equal(minutesOn(week.entries, monday), 60)
  assert.equal(minutesOn(week.entries, '2026-11-24'), 300)
  assert.ok(week.entries.every((entry) => !inside(entry, morning)))
})

test('F-01: recorded work counts only on its own Singapore day, split at midnight', () => {
  const lateShift = { start: '2026-11-23T14:00:00.000Z', end: '2026-11-23T18:00:00.000Z' }
  const preferences = { ...capped, maxMinutes: 240 }
  const week = plan(hourly(12), { mode: 'week', preferences, completed: [lateShift] })
  assert.equal(minutesOn(week.entries, monday), 120)
  assert.equal(minutesOn(week.entries, '2026-11-24'), 120)
  assert.equal(minutesOn(week.entries, '2026-11-25'), 240)
  assert.equal(plan([], { date: '2026-11-24', preferences, completed: [lateShift] }).summary.protectedMinutes, 120)
  assert.equal(plan([], { date: '2026-11-25', preferences, completed: [lateShift] }).summary.protectedMinutes, 0)
})

test('F-01: overlapping recorded blocks count their shared time once', () => {
  const result = plan(hourly(2), { preferences: capped, completed: [morning, { start: utc('03:30'), end: utc('05:00') }] })
  assert.equal(result.summary.protectedMinutes, 270)
  assert.equal(result.summary.scheduledMinutes, 0)
  // Sub-batch 4B (F-52): warnings now name a commitment that can still be resolved. Two recorded blocks are history, so
  // their overlap is no longer a warning; an upcoming block over recorded work is named, with its day, time and remedy.
  assert.deepEqual(result.summary.warnings, [])
  const upcoming = plan([], { preferences: capped, completed: [morning], accepted: [{ start: utc('04:00'), end: utc('04:30'), title: 'Pump check' }] })
  assert.deepEqual(upcoming.summary.warnings, ['There are no outstanding duties to schedule.', 'Pump check (Mon 23 Nov, 12:00–12:30) overlaps recorded work (08:30–12:30). '
    + 'Return Pump check to Unscheduled Tasks to plan it again.'])
})

test('F-01 boundaries: zero remaining capacity, and recorded work already over the limit, schedule nothing more', () => {
  const full = plan(hourly(2), { preferences: capped, completed: [morning, { start: utc('05:30'), end: utc('06:30') }] })
  assert.equal(full.summary.availableMinutes, 0)
  assert.equal(full.entries.length, 0)
  assert.equal(full.summary.unscheduledMinutes, 120)
  assert.deepEqual(full.summary.warnings, [])
  const over = plan(hourly(2), { preferences: capped, completed: [morning, { start: utc('05:30'), end: utc('07:30') }],
    accepted: [{ start: utc('08:00'), end: utc('09:00') }] })
  assert.equal(over.summary.protectedMinutes, 420)
  assert.equal(over.summary.availableMinutes, 0)
  assert.equal(over.entries.length, 0)
  // Sub-batch 4B (F-52): the warning names the day, the total, the excess and what the officer can do.
  assert.deepEqual(over.summary.warnings, ['Mon 23 Nov: your committed work totals 420 minutes, 120 over your 300-minute daily limit. '
    + 'Return a planned block to Unscheduled Tasks.'])
})

// F-11 (Phase 3D.2 Sub-batch 4B): generation follows each day's own preferences and availability. Week of Monday
// 23 Nov 2026; times are UTC (Singapore minus 8 hours). `at` places a UTC clock time on a given day.
const at = (date, clock) => date + 'T' + clock + ':00.000Z'
const placements = (result) => result.entries.map(({ assignmentId, startAt }) => [assignmentId, startAt])

test('F-11: weekly generation applies temporary hours, per-weekday lunch, non-working days and exceptions day by day', () => {
  const [mon, tue, wed, thu, fri] = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']
  const preferences = { ...DEFAULT_PREFERENCES, days: [1, 2, 3, 5], lunchByDay: { 2: { start: '11:00', end: '12:00' } } }
  const exceptions = [
    { kind: 'hours', date: wed, start: at(wed, '05:00'), end: at(wed, '07:00') }, // Wednesday 13:00-15:00 only
    { kind: 'hours', date: thu, start: at(thu, '01:00'), end: at(thu, '02:00') }, // Thursday is not a working day: 09:00-10:00
    { kind: 'unavailable', start: at(fri, '00:30'), end: at(fri, '04:30') }, // Friday morning away
  ]
  const window = (date, start, end) => ({ windowStart: at(date, start), windowEnd: at(date, end) })
  const tasks = [
    task('mon', window(mon, '00:00', '15:59')), task('tue', window(tue, '03:00', '05:00')), task('wed', window(wed, '00:00', '15:59')),
    task('thu', window(thu, '00:00', '15:59')), task('fri', window(fri, '00:00', '15:59')), task('late', window(thu, '02:00', '15:59')),
  ]
  const result = plan(tasks, { mode: 'week', preferences, exceptions })
  assert.deepEqual(placements(result), [
    ['mon', at(mon, '00:30')], // 08:30, the usual start
    ['tue', at(tue, '04:00')], // 12:00, after Tuesday's own 11:00-12:00 lunch (the usual 12:30 lunch would allow 11:00)
    ['wed', at(wed, '05:30')], // 13:30: Wednesday's temporary hours start at 13:00, and lunch still applies until 13:30
    ['thu', at(thu, '01:00')], // 09:00, temporary hours on a non-working day
    ['fri', at(fri, '05:30')], // 13:30, after the unavailable morning and lunch
  ])
  assert.deepEqual(result.summary.unscheduled.map(({ id, reason }) => [id, /appointment window/.test(reason)]), [['late', true]])
  const usual = plan([task('tue', window(tue, '03:00', '05:00'))], { mode: 'week' })
  assert.deepEqual(placements(usual), [['tue', at(tue, '03:00')]], 'the same duty with the usual lunch')
})

test('F-11: daily limits apply to each day with what it already holds, and a reduced limit changes the next plan', () => {
  const booking = [{ start: utc('01:00'), end: utc('02:00') }]
  const hours = (result, date) => result.entries.filter(({ startAt }) => startAt.startsWith(date)).reduce((sum, { durationMinutes }) => sum + durationMinutes, 0)
  const roomy = plan(hourly(3), { mode: 'week', preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 120 }, fixed: booking })
  assert.deepEqual([hours(roomy, monday), hours(roomy, '2026-11-24'), hours(roomy, '2026-11-25')], [60, 120, 0])
  const reduced = plan(hourly(3), { mode: 'week', preferences: { ...DEFAULT_PREFERENCES, maxMinutes: 60 }, fixed: booking })
  assert.deepEqual([hours(reduced, monday), hours(reduced, '2026-11-24'), hours(reduced, '2026-11-25'), hours(reduced, '2026-11-26')], [0, 60, 60, 60])
})

test('F-11: field-visit travel follows changed working hours and lunch', () => {
  const legs = (result) => result.entries.map(({ startAt, travel }) => [startAt, travel.map(({ startAt: from, durationMinutes }) => [from, durationMinutes])])
  const later = plan([visit('v', 'Block 101', 45)], { preferences: { ...DEFAULT_PREFERENCES, workStart: '10:00' } })
  assert.deepEqual(legs(later), [[utc('02:45'), [[utc('02:00'), 45]]]], 'the leg starts when the changed working day starts')
  const earlyLunch = { ...DEFAULT_PREFERENCES, lunchByDay: { 1: { start: '08:30', end: '09:30' } } }
  assert.deepEqual(legs(plan([visit('v', 'Block 101', 45)], { preferences: earlyLunch })), [[utc('02:15'), [[utc('01:30'), 45]]]],
    'the leg cannot use the changed lunch')
})

test('F-11: manual edits and acceptance use the changed preferences, so a draft made under the old ones no longer fits', () => {
  const range = scheduleRange({ mode: 'day', date: monday })
  const outlook = { range, complete: true, busy: [] }
  const tasks = [task('a')]
  const original = buildAvailability({ range, preferences: DEFAULT_PREFERENCES, outlook })
  const draft = generateSchedule({ tasks, availability: original, range, now })
  assert.deepEqual(placements(draft), [['a', utc('00:30')]])
  const changed = buildAvailability({ range, outlook, preferences: { ...DEFAULT_PREFERENCES, workStart: '09:30', lunchByDay: { 1: { start: '11:00', end: '12:00' } } } })
  assert.equal(proposalFits(draft.entries, tasks, original, now), true)
  assert.equal(proposalFits(draft.entries, tasks, changed, now), false, 'acceptance rechecks the proposal against the new hours')
  const edit = (startAt) => editProposal({ entries: draft.entries, tasks, availability: changed, range, assignmentId: 'a', startAt, now })
  assert.throws(() => edit(utc('00:30')), /working hours/)
  assert.throws(() => edit(utc('03:00')), /lunch/)
  assert.deepEqual(placements(edit(utc('01:30'))), [['a', utc('01:30')]])
  assert.deepEqual(placements(generateSchedule({ tasks, availability: changed, range, now })), [['a', utc('01:30')]], 'regeneration uses the new hours')
})
