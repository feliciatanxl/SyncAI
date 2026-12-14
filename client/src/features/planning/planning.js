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
