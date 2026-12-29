import { committedMinutes, freeIntervals, overlaps } from './planningAvailability.js'
import { commitmentConflicts } from './planningBooking.js'
import { outlookAvailabilityMessage } from './planningOutlook.js'
import { dailyWorkload, workloadTotals } from './planningWorkload.js'
import { travelLayout } from './planningTravel.js'
import { allocateSegments } from './scheduleSegments.js'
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
  const minutes = (windows) => Math.floor(windows.reduce((sum, slot) => sum + slot.end - slot.start, 0) / MINUTE)
  const protectedMinutes = committedMinutes(day.date, commitments)
  const slots = day.confirmedFree.map((slot) => ({ ...slot, start: Math.max(slot.start, now) })).filter((slot) => slot.start < slot.end)
  const availableMinutes = Math.max(0, Math.min(minutes(slots), day.maxMinutes - protectedMinutes))
  return { ...day, slots, protectedMinutes, availableMinutes, remainingMinutes: availableMinutes }
}

function onDay(day, entries) {
  return entries.filter((entry) => day.working.start <= Date.parse(entry.startAt) && Date.parse(entry.endAt) <= day.working.end)
}

function layout(day, entries, availability, now) {
  if (availability.outlookStatus !== 'confirmed') return { blocks: [], minutes: 0 }
  return travelLayout(day, entries, availability.visits ?? [], availability.travel ?? [], now)
}

// Travel laid out for existing visits that has already ended still counts toward the day's limit, as recorded work does
// (time-based accounting), though it needs no free slot; travel still to come is counted where it is laid out. The
// booking check and conflict detection count the whole day the same way (Phase 3D.2 Sub-batch 4C).
function dayCommitments(day, availability, now) {
  const ended = (layout(day, [], availability, -Infinity).blocks ?? []).filter(({ end }) => end <= now)
  return [...availability.commitments, ...ended.map(({ start, end }) => ({ start, end, kind: 'travel' }))]
}

function fit(day, bounds, task, entries, availability, now, travelBlocked) {
  const duration = task.durationMinutes * MINUTE
  const work = onDay(day, entries)
  // Every field visit needs its travel buffer before it, even as the day's only visit (Phase 3D.2 Batch 4A).
  const findTravel = task.fieldVisit
  const existing = layout(day, work, availability, now)
  const slots = findTravel ? day.slots : day.slots.flatMap((window) => freeIntervals(window, existing.blocks ?? []))
  if (!findTravel && task.durationMinutes + (existing.minutes ?? 0) > day.remainingMinutes) {
    if (existing.minutes) travelBlocked.add(task.id)
    return null
  }
  for (const slot of slots) {
    let start = Math.max(slot.start, bounds.start)
    const latest = Math.min(slot.end, bounds.end) - duration
    while (start <= latest) {
      const end = start + duration
      if (!findTravel || !layout(day, [...work, proposalEntry(task, start, end, '')], availability, now).error) return { start, end }
      travelBlocked.add(task.id)
      start = (Math.floor(start / MINUTE) + 1) * MINUTE
    }
  }
  if (!findTravel && existing.minutes && day.slots.some((slot) => Math.max(slot.start, bounds.start) + duration <= Math.min(slot.end, bounds.end))) {
    travelBlocked.add(task.id)
  }
  return null
}

function orderTasks(tasks) {
  return tasks.map((task) => ({
    ...task,
    due: earliest(task.deadline, task.slaDue),
    bounds: { start: task.windowStart ? +new Date(task.windowStart) : -Infinity, end: earliest(task.windowEnd, task.deadline, task.slaDue) },
  })).sort((a, b) => a.due - b.due || rank(a.priority) - rank(b.priority) || a.id.localeCompare(b.id))
}

export function proposalEntry(task, start, end, placement) {
  return {
    assignmentId: task.id, title: task.title, startAt: iso(start), endAt: iso(end),
    durationMinutes: task.durationMinutes, factors: task.factors, placement, priority: task.priority,
    priorityReason: 'Ordered by earliest recorded deadline or SLA, then recorded manual priority when supplied.',
    deadline: task.deadline, slaDue: task.slaDue, windowStart: task.windowStart, windowEnd: task.windowEnd,
    ...(task.carryOver && { carryOver: true }),
    ...(task.fieldVisit && { fieldVisit: true, travelMinutes: task.travelMinutes, location: task.location, assignmentRevision: task.revision }),
  }
}

const effectiveMinimum = (task) => task.fieldVisit || task.type === 'fixed' ? null : task.minSegmentMinutes
const segmentNumber = (entry) => entry.segmentIndex ?? 1

function commit(day, slot, entry, entries) {
  entries.push(entry)
  day.slots = day.slots.flatMap((window) => freeIntervals(window, [slot]))
  day.remainingMinutes -= entry.durationMinutes
}

function splitSlots(task, days, entries, availability, now, focusOnly) {
  const minimum = effectiveMinimum(task)
  return days.map((day) => {
    const travel = layout(day, onDay(day, entries), availability, now)
    const windows = day.slots.flatMap((window) => freeIntervals(window, travel.blocks ?? []))
      .flatMap((slot) => (focusOnly ? day.focus : [slot]).map((period) => ({
        start: Math.ceil(Math.max(slot.start, period.start, task.bounds.start) / MINUTE) * MINUTE,
        end: Math.min(slot.end, period.end, task.bounds.end),
        focus: !focusOnly && task.requiresFocus ? day.focus : undefined,
      }))).filter(({ start, end }) => end - start >= minimum * MINUTE)
    return { windows, capacity: Math.max(0, day.remainingMinutes - (travel.minutes ?? 0)) }
  })
}

export function generateSchedule({ tasks, availability, range, now = Date.now() }) {
  const earliestStart = Math.ceil(now / MINUTE) * MINUTE
  const ordered = orderTasks(tasks)
  const days = availability.days.map((day) => capacity(day, dayCommitments(day, availability, earliestStart), earliestStart))
  const entries = []
  const travelBlocked = new Set()
  for (const task of ordered) {
    const continuous = days.some((day) => {
      if (task.durationMinutes > day.remainingMinutes) return false
      const preferred = task.requiresFocus && day.focus.map((period) => fit(day, {
        start: Math.max(period.start, task.bounds.start), end: Math.min(period.end, task.bounds.end),
      }, task, entries, availability, earliestStart, travelBlocked)).find(Boolean)
      const slot = preferred || fit(day, task.bounds, task, entries, availability, earliestStart, travelBlocked)
      if (!slot) return false
      const placement = preferred ? 'Fits within a preferred focus period.'
        : task.requiresFocus && day.focus.length ? 'No preferred focus slot fits. This working slot meets the task constraints.'
          : 'Fits in a continuous working slot around protected commitments.'
      commit(day, slot, proposalEntry(task, slot.start, slot.end, placement), entries)
      return true
    })
    const minimum = effectiveMinimum(task)
    if (continuous || !minimum) continue
    const focused = task.requiresFocus
      ? allocateSegments(splitSlots(task, days, entries, availability, earliestStart, true), task.durationMinutes, minimum) : []
    const segments = focused.length ? focused
      : allocateSegments(splitSlots(task, days, entries, availability, earliestStart, false), task.durationMinutes, minimum)
    const explanation = focused.length
      ? 'No continuous slot fits. The full effort is split across preferred focus periods.'
      : 'No continuous slot fits. The full effort is split around protected time and workload limits.'
    segments.forEach((slot, index) => {
      const day = days.find(({ working }) => working.start <= slot.start && slot.end <= working.end)
      const entry = proposalEntry({ ...task, durationMinutes: slot.durationMinutes }, slot.start, slot.end, explanation)
      commit(day, slot, { ...entry, segmentIndex: index + 1, segmentCount: segments.length,
        requiredMinutes: task.durationMinutes, splitReason: explanation }, entries)
    })
  }
  return summarize(ordered, entries, days, availability, range, now, false, travelBlocked)
}

function summarize(ordered, entries, days, availability, range, now, edited = false, travelBlocked = new Set()) {
  const scheduled = new Map()
  for (const { assignmentId, durationMinutes } of entries) {
    scheduled.set(assignmentId, (scheduled.get(assignmentId) ?? 0) + durationMinutes)
  }
  const warnings = []
  if (availability.outlookStatus !== 'confirmed') warnings.push(outlookAvailabilityMessage(availability.outlookIssue))
  if (!days.length) warnings.push('There are no working hours in this period. Select another date or update your schedule preferences.')
  if (!ordered.length) warnings.push('There are no outstanding duties to schedule.')
  // Existing commitments that no longer fit, each named with its day, time, constraint and resolution (Phase 3D.2
  // Sub-batch 4B, replacing three generic warnings). They stay in place: nothing here moves or removes them.
  const conflicts = commitmentConflicts({ availability, now })
  warnings.push(...conflicts.map(({ message, resolution }) => resolution ? message + ' ' + resolution : message))
  const layouts = days.map((day) => layout(day, onDay(day, entries), availability, now))
  const allTravel = layouts.flatMap(({ blocks = [] }) => blocks.map(({ start, end, ...block }) => block))
  const travelMinutes = allTravel.reduce((sum, block) => sum + block.durationMinutes, 0)
  const unscheduled = ordered.filter((task) => (scheduled.get(task.id) ?? 0) < task.durationMinutes).map((task) => ({
    id: task.id, title: task.title,
    unscheduledMinutes: task.durationMinutes - (scheduled.get(task.id) ?? 0),
    incomplete: scheduled.has(task.id),
    deadlineRisk: task.due <= Date.parse(range.end),
    reason: scheduled.has(task.id) ? 'Part of the duty is unscheduled. Restore the missing effort or regenerate before accepting.'
      : task.due <= now ? 'The recorded deadline or SLA has passed. Review or escalate the duty.'
      : availability.outlookStatus !== 'confirmed' ? 'Outlook availability is unverified.'
        : travelBlocked.has(task.id) ? 'There is insufficient continuous field-visit travel time within the available slots and workload limit.'
          : edited ? 'This duty is in the backlog. Place it in the draft or regenerate the schedule.'
        : !days.length ? 'There are no working hours in this period.'
          : task.carryOver ? 'The outstanding effort cannot fit in this period within its existing appointment limits, deadline, SLA and available capacity.'
          : effectiveMinimum(task) ? 'The full effort cannot fit in eligible slots at the minimum segment length before the applicable deadline or appointment cutoff.'
          : days.every((day) => task.durationMinutes > day.maxMinutes) ? 'The estimate exceeds the daily workload limit.'
            : task.windowStart || task.windowEnd ? 'No continuous slot fits the allowed appointment window and remaining capacity.'
              : Number.isFinite(task.due) ? 'No continuous slot fits before the deadline within the remaining capacity.'
                : 'No continuous slot fits the remaining working capacity.',
  }))
  const total = (field) => days.reduce((sum, day) => sum + day[field], 0)
  // Each day’s workload, counted as the limit is enforced, with the draft kept apart from what is committed (Phase 3D.2
  // Sub-batch 4D, B012). It is stored with the draft, so the review shows what acceptance checks.
  const workload = dailyWorkload({ availability, range, entries, actual: availability.actual, now })
  return {
    entries: entries.map((entry) => {
      const { travel: priorTravel, ...fields } = entry
      const travel = allTravel.filter(({ assignmentId }) => assignmentId === entry.assignmentId)
      return travel.length ? { ...fields, travel } : fields
    }).sort((a, b) => a.startAt.localeCompare(b.startAt)),
    summary: {
      availableMinutes: total('availableMinutes'), scheduledMinutes: total('availableMinutes') - total('remainingMinutes'),
      scheduledDuties: scheduled.size, scheduledSegments: entries.length,
      unscheduledMinutes: unscheduled.reduce((sum, entry) => sum + entry.unscheduledMinutes, 0),
      ...(availability.progress && { progress: availability.progress }),
      incompleteDuties: unscheduled.filter(({ incomplete }) => incomplete).length,
      remainingMinutes: days.reduce((sum, day, index) => sum + Math.max(0, day.remainingMinutes - (layouts[index].minutes ?? 0)), 0),
      protectedMinutes: total('protectedMinutes'),
      ...(travelMinutes > 0 && { travelMinutes, fixedTravel: allTravel.filter(({ assignmentId }) => assignmentId === null) }),
      outlookStatus: availability.outlookStatus, warnings, conflicts, unscheduled,
      days: workload, period: workloadTotals(workload),
    },
  }
}

// The acceptance path checks the stored intervals themselves. This also serves
// as the validation boundary for future manual proposal edits.
function validateProposal(entries, tasks, availability, now) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const groups = new Map()
  const days = availability.days.map((day) => capacity(day, dayCommitments(day, availability, now), now))
  for (const entry of entries) {
    const task = byId.get(entry.assignmentId)
    if (!task) return { error: 'This duty is no longer available for this draft.' }
    const part = segmentNumber(entry)
    const count = entry.segmentCount ?? 1
    const minimum = count > 1 ? effectiveMinimum(task) : task.durationMinutes
    const group = groups.get(task.id) ?? { parts: new Set(), count, effort: 0, required: task.durationMinutes }
    if (!minimum || !Number.isInteger(part) || !Number.isInteger(count) || part < 1 || part > count
      || count > Math.floor(task.durationMinutes / minimum) || group.count !== count || group.parts.has(part)
      || !Number.isInteger(entry.durationMinutes) || entry.durationMinutes < minimum
      || group.effort + entry.durationMinutes > task.durationMinutes
      || (count > 1 && entry.requiredMinutes !== task.durationMinutes)) {
      return { error: 'This change would duplicate a segment or change the required duty effort.' }
    }
    group.parts.add(part)
    group.effort += entry.durationMinutes
    groups.set(task.id, group)
    const start = Date.parse(entry.startAt)
    const end = Date.parse(entry.endAt)
    const duration = entry.durationMinutes * MINUTE
    if (!Number.isFinite(start) || end - start !== duration || start < now) return { error: 'Choose a future time that preserves the duty duration.' }
    if ((task.windowEnd && end > Date.parse(task.windowEnd)) || (task.windowStart && start < Date.parse(task.windowStart))) {
      return { error: 'This time falls outside the allowed appointment window.' }
    }
    if (end > earliest(task.deadline, task.slaDue)) return { error: 'Choose a slot that ends by the deadline or SLA.' }
    const day = days.find((item) => item.working.start <= start && end <= item.working.end)
    if (!day) return { error: 'Choose a slot within working hours and the selected draft period.' }
    const protectedClashes = day.protected.filter((item) => overlaps(item, { start, end }))
    if (protectedClashes.some(({ kind }) => kind === 'exception')) return { error: 'This slot overlaps an unavailable period.' }
    if (protectedClashes.length) return { error: 'This slot overlaps a protected commitment or lunch break.' }
    if (!day.slots.some((slot) => slot.start <= start && end <= slot.end)) return { error: 'This slot overlaps another scheduled duty.' }
    if (day.remainingMinutes < entry.durationMinutes) return { error: 'This change exceeds the daily workload limit.' }
    day.remainingMinutes -= entry.durationMinutes
    day.slots = day.slots.flatMap((slot) => freeIntervals(slot, [{ start, end }]))
  }
  for (const day of days) {
    const travel = layout(day, onDay(day, entries), availability, now)
    if (travel.error) return { error: travel.error }
  }
  const incomplete = [...groups.values()].some(({ parts, count, effort, required }) => parts.size !== count || effort !== required)
  return { days, incomplete }
}

export function proposalFits(entries, tasks, availability, now = Date.now()) {
  if (availability.outlookStatus !== 'confirmed') return false
  const review = validateProposal(entries, tasks, availability, now)
  return !review.error && !review.incomplete
}

export function editProposal({ entries, omitted = [], tasks, availability, range, assignmentId, segmentIndex = 1, startAt, now = Date.now() }) {
  const task = tasks.find(({ id }) => id === assignmentId)
  if (!task) throw new RuleError(404, 'proposal_duty_not_found', 'This duty is no longer available for this draft.')
  const samePart = (entry) => entry.assignmentId === assignmentId && segmentNumber(entry) === segmentIndex
  const stored = entries.find(samePart) ?? omitted.find(samePart)
  if (!stored && (segmentIndex !== 1 || entries.some((entry) => entry.assignmentId === assignmentId))) {
    throw new RuleError(404, 'proposal_segment_not_found', 'This segment is no longer available for this draft.')
  }
  const durationMinutes = stored?.durationMinutes ?? task.durationMinutes
  const others = entries.filter((entry) => !samePart(entry))
  let next = others
  if (startAt) {
    if (availability.outlookStatus !== 'confirmed') throw new RuleError(409, 'outlook_unverified', outlookAvailabilityMessage(availability.outlookIssue))
    const start = Date.parse(startAt)
    const end = start + durationMinutes * MINUTE
    const window = availability.days.find((day) => day.working.start <= start && end <= day.working.end)
    const outsideFocus = task.requiresFocus && window?.focus.length && !window.focus.some((period) => period.start <= start && end <= period.end)
    const placement = outsideFocus ? 'Manually placed outside a preferred focus period.' : 'Manually placed in the draft.'
    const entry = proposalEntry({ ...task, durationMinutes }, start, end, placement)
    if (stored?.segmentCount > 1) {
      entry.segmentIndex = stored.segmentIndex
      entry.segmentCount = stored.segmentCount
      entry.requiredMinutes = stored.requiredMinutes
      entry.splitReason = stored.splitReason
    }
    next = [...others, { ...entry, priorityReason: 'Placement selected by the officer.' }]
  }
  const review = validateProposal(next, tasks, availability, now)
  if (review.error) {
    const open = validateProposal(others, tasks, availability, now)
    const bounds = { start: task.windowStart ? Date.parse(task.windowStart) : -Infinity, end: earliest(task.windowEnd, task.deadline, task.slaDue) }
    const suggestions = (open.days ?? []).flatMap((day) => {
      if (day.remainingMinutes < durationMinutes) return []
      const slot = fit(day, { ...bounds, start: Math.max(bounds.start, Math.ceil(now / MINUTE) * MINUTE) },
        { ...task, durationMinutes }, others, availability, now, new Set())
      return slot ? [iso(slot.start)] : []
    }).slice(0, 3)
    throw new RuleError(409, 'proposal_conflict', review.error, { suggestions })
  }
  return summarize(orderTasks(tasks), next, review.days, availability, range, now, true)
}
