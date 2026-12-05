import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAvailability, DEFAULT_PREFERENCES, preferencesInput, validateFixedAvailability } from '../src/planningAvailability.js'

const range = { start: '2026-11-22T16:00:00Z', end: '2026-11-23T16:00:00Z' }
const meeting = { start: '2026-11-23T02:00:00Z', end: '2026-11-23T03:00:00Z' }
const confirmed = { complete: true, range, busy: [meeting] }

test('preference rules preserve weekday lunch, focus separation and workload bounds', () => {
  const base = DEFAULT_PREFERENCES
  assert.deepEqual(preferencesInput(base), base)
  assert.throws(() => preferencesInput({ ...base, days: [] }), /working day/)
  assert.throws(() => preferencesInput({ ...base, lunchEnd: '19:00' }), /within working/)
  assert.throws(() => preferencesInput({ ...base, focus: [{ start: '17:00', end: '19:00' }] }), /within working/)
  const focus = [{ start: '09:00', end: '10:00' }]
  assert.throws(() => preferencesInput({ ...base, focus: [...focus, { start: '09:45', end: '10:15' }] }), /separate/)
  assert.throws(() => preferencesInput({ ...base, focus, lunchByDay: { 1: focus[0] } }), /Monday/)
  assert.throws(() => preferencesInput({ ...base, maxMinutes: 1441 }), /1440/)
})

test('availability combines protected sources and never presents partial coverage as confirmed', () => {
  const accepted = [{ start: '2026-11-23T03:00:00Z', end: '2026-11-23T04:00:00Z' }]
  const exceptions = [{ start: '2026-11-23T06:00:00Z', end: '2026-11-23T07:00:00Z' }]
  const inputs = { range, preferences: DEFAULT_PREFERENCES, accepted, exceptions, fixed: [meeting] }
  const available = buildAvailability({ ...inputs, outlook: confirmed })
  assert.equal(available.outlookStatus, 'confirmed')
  const [day] = available.days
  assert.equal(day.date, '2026-11-23')
  assert.equal(day.working.start, Date.parse('2026-11-23T00:30:00Z'))
  assert.deepEqual(day.protected.map(({ kind }) => kind), ['outlook', 'fixed', 'accepted', 'exception', 'lunch'])
  assert.deepEqual(day.confirmedFree.map(({ end }) => end), ['02:00', '04:30', '06:00', '09:30'].map((time) =>
    Date.parse('2026-11-23T' + time + ':00Z')))
  const partial = buildAvailability({ ...inputs, outlook: { ...confirmed, complete: false } })
  assert.equal(partial.outlookStatus, 'unknown')
  assert.deepEqual(partial.days[0].confirmedFree, [])
  assert.deepEqual(partial.days[0].unverifiedWindows, day.confirmedFree)
  const malformed = buildAvailability({ ...inputs, outlook: { ...confirmed, range: { ...range, start: null } } })
  assert.equal(malformed.outlookStatus, 'unknown')
})

test('fixed bookings block protected overlaps and require complete Outlook coverage when requested', () => {
  const touching = { start: meeting.end, end: '2026-11-23T04:00:00Z' }
  assert.throws(() => validateFixedAvailability(meeting, [meeting], null, false), /overlaps/)
  assert.throws(() => validateFixedAvailability(meeting, [], confirmed, true), /overlaps/)
  assert.throws(() => validateFixedAvailability(touching, [], null, true), /could not be verified/)
  assert.doesNotThrow(() => validateFixedAvailability(touching, [meeting], confirmed, true))
})
