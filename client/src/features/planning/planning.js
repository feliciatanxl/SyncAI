export const PLANNING_ZONE = 'Asia/Singapore'
export const DEFAULT_PLANNING_VIEW = 'timeGridWeek'
export const WORKING_WEEK_VIEW = 'timeGridWorkingWeek'

const localParts = new Intl.DateTimeFormat('sv-SE', {
  timeZone: PLANNING_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export const toPlanningInput = (value) => value ? localParts.format(new Date(value)).replace(' ', 'T') : ''

// EMS schedules use Singapore time. The browser's timezone does not change a booking.
export const fromPlanningInput = (value) => value ? new Date(value + ':00+08:00').toISOString() : null

// Preferences use ISO weekdays (Monday = 1, Sunday = 7). FullCalendar uses Sunday = 0.
export function workWeekHiddenDays(preferences) {
  const days = preferences?.days
  if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) return []
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => !days.includes(day || 7))
}

// The data request still covers the full week so off-day duties can be discovered.
export function visibleWeekBounds(period, hiddenDays) {
  const visible = []
  for (let start = Date.parse(period.start); start < Date.parse(period.end); start += 86_400_000) {
    if (!hiddenDays.includes(new Date(start + 8 * 3_600_000).getUTCDay())) visible.push(start)
  }
  return visible.length ? [new Date(visible[0]), new Date(visible.at(-1))] : null
}

export function countEventsOnHiddenDays(events, hiddenDays, period) {
  if (!hiddenDays.length || !period) return 0
  const dayLength = 86_400_000
  const hiddenRanges = []
  for (let start = Date.parse(period.start); start < Date.parse(period.end); start += dayLength) {
    const weekday = new Date(start + 8 * 3_600_000).getUTCDay()
    if (hiddenDays.includes(weekday)) hiddenRanges.push([start, start + dayLength])
  }
  const boundary = (value, allDay) => Date.parse(allDay ? value + 'T00:00:00+08:00' : value)
  return events.filter(({ start, end, allDay }) => {
    const from = boundary(start, allDay)
    const to = boundary(end, allDay)
    return hiddenRanges.some(([dayStart, dayEnd]) => from < dayEnd && to > dayStart)
  }).length
}

export function initialDuty({ officerId, start, duty }) {
  return {
    officerId: duty?.officerId || officerId || '',
    caseId: duty?.linkedCase?.id,
    title: duty?.title || '',
    category: duty?.category || '',
    type: duty?.type || (start ? 'fixed' : 'flexible'),
    description: duty?.description || '',
    aiFixture: duty?.aiFixture ?? null,
    durationMinutes: duty?.durationMinutes ?? 60,
    deadline: toPlanningInput(duty?.deadline),
    slaDue: toPlanningInput(duty?.slaDue),
    priority: duty?.priority ?? '',
    requiresFocus: duty?.requiresFocus ?? false,
    startAt: toPlanningInput(duty?.startAt || start),
    endAt: toPlanningInput(duty?.endAt || (start && new Date(+start + 60 * 60_000))),
    windowStart: toPlanningInput(duty?.windowStart),
    windowEnd: toPlanningInput(duty?.windowEnd),
    requiresOutlook: duty?.requiresOutlook ?? false,
    location: duty?.location || '',
    fieldVisit: duty?.fieldVisit ?? false,
    travelMinutes: duty?.travelMinutes || '',
    splittable: duty?.splittable ?? false,
    minSegmentMinutes: duty?.minSegmentMinutes ?? '',
    approveRebooking: false,
    shareLocation: duty?.shareLocation ?? false,
    factors: duty?.factors || {},
    remarks: duty?.remarks || '',
  }
}

export function dutyPayload(form) {
  const startAt = form.type === 'fixed' ? fromPlanningInput(form.startAt) : null
  const endAt = form.type === 'fixed' ? fromPlanningInput(form.endAt) : null
  const windowStart = fromPlanningInput(form.windowStart)
  const windowEnd = fromPlanningInput(form.windowEnd)
  const deadline = fromPlanningInput(form.deadline)
  const slaDue = fromPlanningInput(form.slaDue)
  const cutoff = [deadline, slaDue].filter(Boolean).sort()[0]
  const durationMinutes = Number(form.durationMinutes)
  const splittable = form.type === 'flexible' && !form.fieldVisit && Boolean(form.splittable)
  const minSegmentMinutes = splittable ? Number(form.minSegmentMinutes) : null
  if (splittable && (!Number.isInteger(minSegmentMinutes) || minSegmentMinutes < 1 || minSegmentMinutes > durationMinutes)) {
    throw Object.assign(new Error('Enter a minimum segment duration within the total estimated effort.'), { dutyField: 'minSegmentMinutes' })
  }
  if (form.type === 'fixed' && (!startAt || !endAt || endAt <= startAt)) {
    throw Object.assign(new Error('Enter a start time and an end time after it.'), { dutyField: 'startAt' })
  }
  if (windowStart || windowEnd) {
    const latest = cutoff && cutoff < windowEnd ? cutoff : windowEnd
    if (!windowStart || !windowEnd || Date.parse(latest) - Date.parse(windowStart) < durationMinutes * 60_000) {
      throw Object.assign(new Error('The appointment window must fit the estimated duration before the deadline.'), { dutyField: 'windowStart' })
    }
    if (startAt && (startAt < windowStart || endAt > latest)) {
      throw Object.assign(new Error('The fixed booking must stay inside the appointment window and end by its deadline.'), { dutyField: 'windowStart' })
    }
  }
  // Matches the server: a fixed booking ends by the earlier of the deadline and SLA, with or without a window.
  if (startAt && cutoff && endAt > cutoff) {
    throw Object.assign(new Error('The appointment must end by its deadline or SLA.'), { dutyField: 'startAt' })
  }
  if (startAt && Date.parse(endAt) - Date.parse(startAt) < durationMinutes * 60_000) {
    throw Object.assign(new Error('The booked time is shorter than the estimated duration.'), { dutyField: 'startAt' })
  }
  return {
    ...form, startAt, endAt, deadline, slaDue, priority: form.priority || null, durationMinutes, windowStart, windowEnd,
    requiresOutlook: form.type === 'fixed' && form.requiresOutlook,
    fieldVisit: Boolean(form.fieldVisit), travelMinutes: form.fieldVisit ? Number(form.travelMinutes) : 0,
    splittable, minSegmentMinutes,
  }
}

export function dutyEditPayload(form, duty) {
  const payload = dutyPayload(form)
  if (!duty) return payload
  const original = initialDuty({ duty })
  for (const key of ['startAt', 'endAt', 'windowStart', 'windowEnd', 'deadline', 'slaDue']) {
    if (payload[key] && form[key] === original[key]) payload[key] = duty[key]
  }
  if ((form.caseId ?? null) === (original.caseId ?? null)) delete payload.caseId
  else payload.previousCaseId = original.caseId ?? null
  return payload
}

export function visibleDuties(assignments, { mine, userId, officers, category }) {
  return assignments.filter((duty) =>
    (mine ? duty.officerId === userId : !officers.length || officers.includes(duty.officerId))
    && (!category || duty.category === category),
  )
}

// The cases a new or changed task or duty link may use, by the same rule the server applies when it saves one
// (refuseInactiveCase in server/src/dutyStore.js): archived, cancelled (a cancellation time or the cancelled stage)
// and closed cases are left out. The Case Action Centre list already leaves out archived and cancelled cases, and the
// server checks the case again on save, so this only keeps the pickers from offering a case that would be refused.
export const linkableCase = (kase) => !kase.archivedAt && !kase.cancelledAt && kase.stage !== 'cancelled' && kase.stage !== 'closed'
