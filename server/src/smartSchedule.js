import { freeIntervals, overlaps } from './planningAvailability.js'
import { RuleError } from './teams.js'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const iso = (value) => new Date(value).toISOString()
const ORDER = ['Critical', 'High', 'Medium', 'Low']
const rank = (priority) => ORDER.includes(priority) ? ORDER.indexOf(priority) : ORDER.length
const earliest = (...values) => Math.min(...values.filter(Boolean).map((value) => +new Date(value)))

export function scheduleRange({ date, mode } = {}) {
  const start = Date.parse(date + 'T00:00:00+08:00')
  if (!['day', 'week'].includes(mode) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(start) || iso(start + 8 * 3600_000).slice(0, 10) !== date || date.startsWith('0000')) {
    throw new RuleError(400, 'invalid_schedule_range', 'Choose a valid Singapore date and a daily or weekly schedule.')
  }
  const weekday = new Date(start + 8 * 3600_000).getUTCDay() || 7
  const first = mode === 'week' ? start - (weekday - 1) * DAY : start
  return { date, mode, start: iso(first), end: iso(first + (mode === 'week' ? 7 : 1) * DAY) }
}

function capacity(day, commitments, now) {
  const midnight = Date.parse(day.date + 'T00:00:00+08:00')
  const fullDay = { start: midnight, end: midnight + DAY }
  const workload = commitments.filter(({ kind }) => kind !== 'exception' && kind !== 'lunch')
  const minutes = (windows) => Math.floor(windows.reduce((sum, slot) => sum + slot.end - slot.start, 0) / MINUTE)
  const protectedMinutes = 1440 - minutes(freeIntervals(fullDay, workload))
  const slots = day.confirmedFree.map((slot) => ({ ...slot, start: Math.max(slot.start, now) })).filter((slot) => slot.start < slot.end)
  const availableMinutes = Math.max(0, Math.min(minutes(slots), day.maxMinutes - protectedMinutes))
  return { ...day, slots, protectedMinutes, availableMinutes, remainingMinutes: availableMinutes }
}

function fit(slots, bounds, duration) {
  for (const slot of slots) {
    const start = Math.max(slot.start, bounds.start)
    if (start + duration <= Math.min(slot.end, bounds.end)) return { start, end: start + duration }
  }
  return null
}

export function generateSchedule({ tasks, availability, range, now = Date.now() }) {
  const earliestStart = Math.ceil(now / MINUTE) * MINUTE
  const ordered = tasks.map((task) => ({
    ...task,
    due: earliest(task.deadline, task.slaDue),
    bounds: { start: task.windowStart ? +new Date(task.windowStart) : -Infinity, end: earliest(task.windowEnd, task.deadline, task.slaDue) },
  })).sort((a, b) => a.due - b.due || rank(a.priority) - rank(b.priority) || a.id.localeCompare(b.id))
  const commitments = availability.commitments
  const days = availability.days.map((day) => capacity(day, commitments, earliestStart))
  const warnings = []
  if (availability.outlookStatus !== 'confirmed') warnings.push('Outlook availability could not be verified. Check your Microsoft connection or ask an administrator to verify planning consent, then regenerate.')
  if (!days.length) warnings.push('There are no working hours in this period. Select another date or update your schedule preferences.')
  if (!ordered.length) warnings.push('There are no outstanding duties to schedule.')
  if (commitments.some((block, i) => commitments.slice(i + 1).some((other) => overlaps(block, other)))) {
    warnings.push('Existing protected commitments overlap. Review them in your calendar. Both remain protected.')
  }
  if (days.some((day) => day.protectedMinutes > day.maxMinutes)) warnings.push('Protected commitments already exceed a daily workload limit.')
  const entries = []
  const scheduled = new Set()
  for (const day of days) {
    for (const task of ordered) {
      if (scheduled.has(task.id) || task.durationMinutes > day.remainingMinutes) continue
      const duration = task.durationMinutes * MINUTE
      const preferred = task.requiresFocus && day.focus.map((period) => fit(day.slots, {
        start: Math.max(period.start, task.bounds.start), end: Math.min(period.end, task.bounds.end),
      }, duration)).find(Boolean)
      const slot = preferred || fit(day.slots, task.bounds, duration)
      if (!slot) continue
      const placement = preferred ? 'Fits within a preferred focus period.'
        : task.requiresFocus && day.focus.length ? 'No preferred focus slot fits. This working slot meets the task constraints.'
          : 'Fits in a continuous working slot around protected commitments.'
      entries.push({
        assignmentId: task.id, title: task.title, startAt: iso(slot.start), endAt: iso(slot.end),
        durationMinutes: task.durationMinutes, factors: task.factors, placement, priority: task.priority,
        priorityReason: 'Ordered by earliest recorded deadline or SLA, then recorded manual priority when supplied.',
        deadline: task.deadline, slaDue: task.slaDue, windowStart: task.windowStart, windowEnd: task.windowEnd,
      })
      day.slots = day.slots.flatMap((window) => freeIntervals(window, [slot]))
      day.remainingMinutes -= task.durationMinutes
      scheduled.add(task.id)
    }
  }
  const unscheduled = ordered.filter(({ id }) => !scheduled.has(id)).map((task) => ({
    id: task.id, title: task.title,
    deadlineRisk: task.due <= Date.parse(range.end),
    reason: task.due <= now ? 'The recorded deadline or SLA has passed. Review or escalate the duty.'
      : availability.outlookStatus !== 'confirmed' ? 'Outlook availability is unverified.'
        : !days.length ? 'There are no working hours in this period.'
          : days.every((day) => task.durationMinutes > day.maxMinutes) ? 'The estimate exceeds the daily workload limit.'
            : task.windowStart || task.windowEnd ? 'No continuous slot fits the allowed appointment window and remaining capacity.'
              : Number.isFinite(task.due) ? 'No continuous slot fits before the deadline within the remaining capacity.'
                : 'No continuous slot fits the remaining working capacity.',
  }))
  const total = (field) => days.reduce((sum, day) => sum + day[field], 0)
  return {
    entries: entries.sort((a, b) => a.startAt.localeCompare(b.startAt)),
    summary: {
      availableMinutes: total('availableMinutes'), scheduledMinutes: total('availableMinutes') - total('remainingMinutes'),
      remainingMinutes: total('remainingMinutes'), protectedMinutes: total('protectedMinutes'),
      outlookStatus: availability.outlookStatus, warnings, unscheduled,
    },
  }
}

// The acceptance path checks the stored intervals themselves. This also serves
// as the validation boundary for future manual proposal edits.
export function proposalFits(entries, tasks, availability, now = Date.now()) {
  const remaining = new Map(tasks.map((task) => [task.id, task]))
  const days = availability.days.map((day) => capacity(day, availability.commitments, now))
  for (const entry of entries) {
    const task = remaining.get(entry.assignmentId)
    if (!task) return false
    const start = Date.parse(entry.startAt)
    const end = Date.parse(entry.endAt)
    const duration = task.durationMinutes * MINUTE
    if (end - start !== duration || end > earliest(task.deadline, task.slaDue, task.windowEnd)
      || (task.windowStart && start < Date.parse(task.windowStart))) return false
    const day = days.find((item) => item.remainingMinutes >= task.durationMinutes
      && item.slots.some((slot) => slot.start <= start && end <= slot.end))
    if (!day) return false
    day.remainingMinutes -= task.durationMinutes
    day.slots = day.slots.flatMap((slot) => freeIntervals(slot, [{ start, end }]))
    remaining.delete(task.id)
  }
  return true
}
