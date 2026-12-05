import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAvailability, DEFAULT_PREFERENCES } from '../src/planningAvailability.js'
import { generateSchedule, scheduleRange } from '../src/smartSchedule.js'
import { createPlanningOutlook } from '../src/planningOutlook.js'

const monday = '2026-11-23'
const utc = (clock) => monday + 'T' + clock + ':00.000Z'
const task = (id, options = {}) => ({ id, title: id, durationMinutes: 60, factors: {}, ...options })
const now = Date.parse(utc('00:00'))

function plan(tasks, { mode = 'day', preferences = DEFAULT_PREFERENCES, trusted = true, busy = [], fixed = [], accepted = [] } = {}) {
  const range = scheduleRange({ mode, date: monday })
  const outlook = trusted ? { range, complete: true, busy } : null
  return generateSchedule({ tasks, range, availability: buildAvailability({ range, outlook, preferences, fixed, accepted }), now })
}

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
  const reader = createPlanningOutlook({ clientId: 'id', clientSecret: 'fixture', maxPages: 1,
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
