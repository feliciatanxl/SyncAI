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

export function buildAvailability({ range, preferences, outlook, fixed = [], accepted = [], exceptions = [], travel = [] }) {
  const bounds = asInterval(range)
  const outlookState = outlookCoverage(range, outlook)
  const commitments = [
    ...outlookState.busy.map((block) => ({ ...block, kind: 'outlook' })),
    ...[[fixed, 'fixed'], [accepted, 'accepted'], [travel.map(({ startAt: start, endAt: end }) => ({ start, end })), 'travel'],
      [exceptions.filter(({ kind }) => kind !== 'hours'), 'exception']].flatMap(([entries, kind]) =>
      entries.map((entry) => ({ ...asInterval(entry), kind }))),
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
      date, maxMinutes: preferences.maxMinutes, working: { start, end }, protected: blocked.filter((block) => overlaps(block, { start, end })),
      confirmedFree: outlookState.status === 'confirmed' ? windows : [],
      unverifiedWindows: outlookState.status === 'unknown' ? windows : [],
      focus: preferences.focus.map((period) => ({ start: zonedInstant(date, period.start), end: zonedInstant(date, period.end) })),
    })
  }
  const visits = [...fixed, ...accepted].filter(({ fieldVisit }) => fieldVisit)
    .map((entry) => ({ ...entry, ...asInterval(entry) }))
  return { timeZone: 'Asia/Singapore', outlookStatus: outlookState.status, visits, travel,
    ...(outlookState.status === 'unknown' && outlook?.issue && { outlookIssue: outlook.issue }), commitments, days }
}

export function validateFixedAvailability(range, fixed, snapshot, requiresOutlook) {
  const candidate = asInterval(range)
  const outlook = outlookCoverage(range, snapshot)
  if ([...fixed.map(asInterval), ...outlook.busy].some((block) => overlaps(candidate, block))) {
    throw new RuleError(409, 'protected_overlap', 'This appointment overlaps a protected commitment.')
  }
  if (requiresOutlook && outlook.status !== 'confirmed') {
    throw new RuleError(409, 'outlook_unverified', 'Outlook availability could not be verified for this officer. Save an allowed window as flexible work instead.')
  }
}
