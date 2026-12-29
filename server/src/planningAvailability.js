import { capturedVisit } from './dutyProgress.js'
import { RuleError } from './teams.js'

export const WORKING_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const DEFAULT_PREFERENCES = {
  days: [1, 2, 3, 4, 5], workStart: '08:30', workEnd: '17:30',
  lunchStart: '12:30', lunchEnd: '13:30', lunchByDay: {}, focus: [], maxMinutes: 480,
}
const isTime = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value)
export const overlaps = (a, b) => a.start < b.end && b.start < a.end

function invalid(message) {
  throw new RuleError(400, 'invalid_schedule_preferences', message)
}

export function preferencesInput(input) {
  const { days, workStart, workEnd, lunchStart = '', lunchEnd = '', lunchByDay = {}, focus = [], maxMinutes } = input ?? {}
  if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    invalid('Select at least one valid working day.')
  }
  if (!isTime(workStart) || !isTime(workEnd) || workStart >= workEnd) invalid('Set working hours with the end after the start.')
  if (!Array.isArray(focus) || !isRecord(lunchByDay)) invalid('Enter valid lunch and focus periods.')
  function period(start, end, label) {
    if (start === '' && end === '') return null
    if (!isTime(start) || !isTime(end) || start >= end || start < workStart || end > workEnd) {
      invalid(label + ' must start and end within working hours.')
    }
    return { start, end }
  }
  const lunch = period(lunchStart, lunchEnd, 'Lunch break')
  const workingDays = [...new Set(days)].sort((a, b) => a - b)
  const overrides = {}
  for (const day of workingDays) {
    const override = lunchByDay[day]
    if (override === undefined) continue
    const window = period(override?.start, override?.end, WORKING_DAYS[day - 1] + ' lunch')
    if (window && (window.start !== lunch?.start || window.end !== lunch?.end)) overrides[day] = window
  }
  const windows = focus.map((slot) => period(slot?.start, slot?.end, 'Each focus period')).filter(Boolean)
    .sort((a, b) => a.start.localeCompare(b.start))
  if (windows.some((slot, index) => index > 0 && overlaps(slot, windows[index - 1]))) {
    invalid('Focus periods must be separate from each other.')
  }
  for (const day of workingDays) {
    const window = overrides[day] ?? lunch
    if (window && windows.some((slot) => overlaps(slot, window))) {
      invalid('Focus periods must be separate from lunch on ' + WORKING_DAYS[day - 1] + '.')
    }
  }
  if (!Number.isInteger(maxMinutes) || maxMinutes < 1 || maxMinutes > 1440) {
    invalid('Enter a maximum between 1 and 1440 minutes per day.')
  }
  return { days: workingDays, workStart, workEnd, lunchStart, lunchEnd, lunchByDay: overrides, focus: windows, maxMinutes }
}

const DAY = 86_400_000
const SINGAPORE_OFFSET = 8 * 3_600_000
const zonedInstant = (date, time) => Date.parse(date + 'T' + time + ':00+08:00')
const asInterval = ({ start, end }) => ({
  start: start == null ? NaN : +new Date(start),
  end: end == null ? NaN : +new Date(end),
})
const validInterval = ({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start < end
export const singaporeDate = (value) => new Date(+new Date(value) + SINGAPORE_OFFSET).toISOString().slice(0, 10)

// The whole Singapore days that [startAt, endAt) touches, so working hours, lunch and the daily limit are read for
// complete days.
export function singaporeDays(startAt, endAt) {
  const first = zonedInstant(singaporeDate(startAt), '00:00')
  const last = zonedInstant(singaporeDate(+new Date(endAt) - 1), '00:00') + DAY
  return { start: new Date(first).toISOString(), end: new Date(last).toISOString() }
}

// Committed minutes on one Singapore day: the union of every block that counts toward the daily workload limit
// (everything except unavailable periods and lunch), so overlapping blocks count once. The planner's capacity and the
// manager booking check both use this, so the limit they enforce is the same.
export function committedMinutes(date, blocks) {
  const midnight = zonedInstant(date, '00:00')
  const workload = blocks.filter(({ kind }) => kind !== 'exception' && kind !== 'lunch')
  const free = freeIntervals({ start: midnight, end: midnight + DAY }, workload)
  return 1440 - Math.floor(free.reduce((sum, slot) => sum + slot.end - slot.start, 0) / 60_000)
}

export function planningInstant(value) {
  const valid = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.000)?Z$/.test(value)
  const stamp = valid ? Date.parse(value) : NaN
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 19) !== value.slice(0, 19)
    || value.startsWith('0000') || stamp % 60_000 !== 0) {
    throw new RuleError(400, 'invalid_planning_time', 'Choose a valid date and time to the nearest minute.')
  }
  return new Date(stamp).toISOString()
}

export function exceptionInput({ kind, startAt, endAt } = {}) {
  const start = planningInstant(startAt)
  const end = planningInstant(endAt)
  const date = singaporeDate(start)
  if (!['unavailable', 'hours'].includes(kind) || end <= start || Date.parse(end) - Date.parse(start) > 366 * DAY
    || (kind === 'hours' && date !== singaporeDate(Date.parse(end) - 1))) {
    throw new RuleError(400, 'invalid_exception', 'Choose an end after the start. Temporary working hours must fit within one Singapore day, and unavailable periods can span up to 366 days.')
  }
  return { kind, start, end, date }
}

// Only trusted server adapters may supply Outlook coverage. Clipped, malformed
// or partial coverage retains any known busy intervals but cannot confirm gaps.
export function outlookCoverage(range, snapshot) {
  const bounds = asInterval(range)
  const intervals = Array.isArray(snapshot?.busy) ? snapshot.busy : []
  const busy = intervals.map((interval) => interval ? asInterval(interval) : { start: NaN, end: NaN })
  const coverage = snapshot?.range && asInterval(snapshot.range)
  const complete = snapshot?.complete === true && Array.isArray(snapshot.busy) && coverage
    && coverage.start <= bounds.start && coverage.end >= bounds.end && busy.every(validInterval)
  return { status: complete ? 'confirmed' : 'unknown', busy: busy.filter(validInterval) }
}

export function freeIntervals(window, blocked) {
  let cursor = window.start
  const free = []
  for (const block of blocked.filter((item) => overlaps(item, window)).sort((a, b) => a.start - b.start)) {
    if (block.start > cursor) free.push({ start: cursor, end: block.start })
    cursor = Math.max(cursor, block.end)
  }
  if (cursor < window.end) free.push({ start: cursor, end: window.end })
  return free
}

export function buildAvailability({ range, preferences, outlook, fixed = [], accepted = [], exceptions = [], travel = [], completed = [],
  historical = [] }) {
  const bounds = asInterval(range)
  const outlookState = outlookCoverage(range, outlook)
  // The day's field visits. A recorded visit keeps its place in the sequence, so the next visit still needs travel from its
  // site, and keeps the travel reserved before it, which is never laid out again (Phase 3D.2 Sub-batch 4C): a visit no
  // longer in the plan (historical, see historicalVisits); since migration 10, a booking or accepted block still in the plan
  // whose progress captured its travel (Sub-batch 4C.1, every planning path reads it here); and a block recorded before
  // that, which keeps exactly the legs stored with it.
  const inPlan = (visit) => visit.progressTravel ? capturedVisit(visit) : visit
  const visits = [...fixed.map(inPlan), ...accepted.map((entry) => entry.progress ? { ...inPlan(entry), historical: true } : entry),
    ...historical.map((visit) => ({ ...visit, historical: true }))].filter(({ fieldVisit }) => fieldVisit)
    .map((entry) => ({ ...entry, ...asInterval(entry) }))
  // The travel those recorded visits keep: reserved travel, marked recorded, counted once with everything else.
  const kept = visits.flatMap(({ keptTravel }) => keptTravel ?? [])
  // Completed: blocks with recorded progress, which still occupy their time (see completedBlocks).
  const commitments = [
    ...outlookState.busy.map((block) => ({ ...block, kind: 'outlook' })),
    ...[[fixed, 'fixed'], [accepted, 'accepted'], [completed, 'completed'], [travel.map(({ startAt: start, endAt: end }) => ({ start, end })), 'travel'],
      [exceptions.filter(({ kind }) => kind !== 'hours'), 'exception']].flatMap(([entries, kind]) =>
      entries.map((entry) => ({ ...asInterval(entry), kind }))),
    ...kept.map(({ startAt: start, endAt: end }) => ({ ...asInterval({ start, end }), kind: 'travel', recorded: true })),
  ].filter((block) => validInterval(block) && overlaps(block, bounds))
  const days = []
  const firstDate = Math.floor((bounds.start + SINGAPORE_OFFSET) / DAY) * DAY
  for (let midnight = firstDate; midnight - SINGAPORE_OFFSET < bounds.end; midnight += DAY) {
    const localDate = new Date(midnight)
    const date = localDate.toISOString().slice(0, 10)
    const weekday = localDate.getUTCDay() || 7
    const override = exceptions.find((item) => item.kind === 'hours' && item.date === date)
    if (!override && !preferences.days.includes(weekday)) continue
    const start = Math.max(bounds.start, override ? +new Date(override.start) : zonedInstant(date, preferences.workStart))
    const end = Math.min(bounds.end, override ? +new Date(override.end) : zonedInstant(date, preferences.workEnd))
    if (start >= end) continue
    const lunch = preferences.lunchByDay?.[weekday] ?? { start: preferences.lunchStart, end: preferences.lunchEnd }
    const blocked = lunch.start ? [...commitments, {
      start: zonedInstant(date, lunch.start), end: zonedInstant(date, lunch.end), kind: 'lunch',
    }] : commitments
    const windows = freeIntervals({ start, end }, blocked)
    days.push({
      date, maxMinutes: preferences.maxMinutes, working: { start, end }, temporary: Boolean(override),
      protected: blocked.filter((block) => overlaps(block, { start, end })),
      confirmedFree: outlookState.status === 'confirmed' ? windows : [],
      unverifiedWindows: outlookState.status === 'unknown' ? windows : [],
      focus: preferences.focus.map((period) => ({ start: zonedInstant(date, period.start), end: zonedInstant(date, period.end) })),
    })
  }
  // The bookings and accepted blocks that start in this range, with what names them, so a conflict found later
  // can say which commitment it concerns (Phase 3D.2 Sub-batch 4B). Recorded ones are history, not conflicts.
  const bookings = [[fixed, 'fixed'], [accepted, 'accepted']].flatMap(([entries, kind]) => entries.map((entry) => ({
    ...asInterval(entry), kind, assignmentId: kind === 'fixed' ? entry.id : entry.assignmentId ?? entry.id,
    entryId: kind === 'accepted' ? entry.entryId ?? null : null, title: entry.title ?? null,
    fieldVisit: Boolean(entry.fieldVisit), recorded: Boolean(entry.recorded || entry.progress),
  }))).filter((block) => validInterval(block) && block.start >= bounds.start && block.start < bounds.end)
  // Which bookings and accepted blocks among the commitments hold recorded work, for the per-day workload breakdown
  // (Phase 3D.2 Sub-batch 4D). They are counted once, as commitments; this only names them.
  const recordedWork = [...fixed.filter(({ recorded }) => recorded), ...accepted.filter(({ progress }) => progress)]
    .map((entry) => ({ ...asInterval(entry), kind: 'recorded' })).filter((block) => validInterval(block) && overlaps(block, bounds))
  return { timeZone: 'Asia/Singapore', outlookStatus: outlookState.status, visits, travel: [...travel, ...kept],
    ...(outlookState.status === 'unknown' && outlook?.issue && { outlookIssue: outlook.issue }), commitments, days,
    bookings, recordedWork, maxMinutes: preferences.maxMinutes }
}
