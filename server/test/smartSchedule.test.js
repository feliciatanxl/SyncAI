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

function plan(tasks, { mode = 'day', preferences = DEFAULT_PREFERENCES, trusted = true, busy = [], fixed = [], accepted = [], exceptions = [] } = {}) {
  const range = scheduleRange({ mode, date: monday })
  const outlook = trusted ? { range, complete: true, busy } : null
  return generateSchedule({ tasks, range, availability: buildAvailability({ range, outlook, preferences, fixed, accepted, exceptions }), now })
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

test('field visits reserve one configured leg, skip matching sites, and allow ordinary office work', () => {
  const visits = [visit('a', 'Block 101', 15), visit('b', '  BLOCK   101 ', 25), visit('c', 'Block 102', 20), task('d')]
  const { entries, summary } = plan(visits)
  assert.deepEqual(entries.map(({ startAt }) => startAt), ['00:30', '01:30', '02:55', '05:30'].map(utc))
  assert.equal(entries[2].travel.length, 1)
  assert.deepEqual([entries[2].travel[0].startAt, entries[2].travel[0].durationMinutes], [utc('02:30'), 25])
  assert.equal(summary.travelMinutes, 25)
  assert.equal(summary.remainingMinutes, summary.availableMinutes - summary.scheduledMinutes - 25)
  assert.equal(plan([visit('a', '', 15), visit('b', '', 20)]).entries[1].startAt, utc('01:50'))
  assert.equal(plan([task('a'), visit('b', 'Block 101', 30)]).summary.travelMinutes, undefined)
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
  const weekly = plan([first, later], { busy, exceptions, mode: 'week' })
  assert.equal(weekly.entries[1].startAt, '2026-11-24T00:30:00.000Z')
  assert.equal(weekly.summary.travelMinutes, undefined)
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
