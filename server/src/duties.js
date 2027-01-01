import { RuleError } from './teams.js'
import { PLANNING_AI_FIXTURES } from './planningAiFixtures.js'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const CATEGORIES = ['Inspection', 'Resident Feedback', 'Cleaning', 'Horticulture', 'Contractor', 'Maintenance', 'Admin', 'Other']
export const PRIORITY_FACTORS = [
  { key: 'service', label: 'Service impact' },
  { key: 'safety', label: 'Safety' },
  { key: 'residents', label: "Residents’ well-being" },
  { key: 'concern', label: 'Actual concern' },
]

function invalid(message) {
  throw new RuleError(400, 'invalid_duty', message)
}

function text(value, label, limit, required = false) {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.includes('\0')) invalid(label + ' must be text.')
  const cleaned = value.trim()
  if ((required && !cleaned) || cleaned.length > limit) invalid(label + ' must be ' + (required ? '1 to ' : 'at most ') + limit + ' characters.')
  return cleaned
}

function instant(value, label, required = false) {
  if (value == null && !required) return null
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) {
    invalid(label + ' must be a valid UTC timestamp.')
  }
  const date = new Date(value)
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 19) !== value.slice(0, 19) || date.getUTCFullYear() < 1) {
    invalid(label + ' must be a valid UTC timestamp.')
  }
  return date.toISOString()
}

export function calendarRange(query) {
  const start = instant(query.start, 'Range start', true)
  const end = instant(query.end, 'Range end', true)
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000
  if (days <= 0 || days > 62) invalid('Select a calendar range of up to 62 days.')
  return { start, end }
}

export function dutyInput(body) {
  const {
    officerId, category, type, durationMinutes, shareLocation = false, factors = {},
    startAt, endAt, windowStart, windowEnd, requiresOutlook = false, deadline, title, description, location, remarks,
    slaDue, priority = null, requiresFocus = false, fieldVisit = false, travelMinutes = fieldVisit ? null : 0,
    splittable = false, minSegmentMinutes = null,
    approveRebooking = false, aiFixture = null, caseId, previousCaseId,
  } = body ?? {}
  if (typeof officerId !== 'string' || !UUID.test(officerId)) invalid('Choose an officer.')
  if (caseId != null && (typeof caseId !== 'string' || !UUID.test(caseId))) invalid('Choose a valid case.')
  if (previousCaseId != null && (typeof previousCaseId !== 'string' || !UUID.test(previousCaseId))) invalid('Choose a valid previous case.')
  if (!CATEGORIES.includes(category)) invalid('Choose a duty category.')
  if (!['flexible', 'fixed'].includes(type)) invalid('Choose Flexible or Fixed time.')
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    invalid('Estimated duration must be between 1 and 1440 minutes.')
  }
  if (typeof shareLocation !== 'boolean') invalid('Choose whether the location is shared.')
  if (typeof approveRebooking !== 'boolean') invalid('Confirm whether unfinished work can be rebooked.')
  const fixture = typeof aiFixture === 'string' && Object.hasOwn(PLANNING_AI_FIXTURES, aiFixture) && PLANNING_AI_FIXTURES[aiFixture]
  if (aiFixture !== null && (!fixture || title !== fixture.title || description !== fixture.description || category !== fixture.category)) {
    invalid('Use an unchanged synthetic example or clear the synthetic example designation.')
  }
  if (typeof fieldVisit !== 'boolean' || !Number.isInteger(travelMinutes)
    || (fieldVisit ? travelMinutes < 1 || travelMinutes > 1440 : travelMinutes !== 0)) {
    invalid('Enter a travel buffer of 1 to 1440 minutes for a field visit. Office-based duties have no travel buffer.')
  }
  if (!factors || typeof factors !== 'object' || Array.isArray(factors)) invalid('Provide priority factors as text fields.')
  const fixed = type === 'fixed'
  if (typeof splittable !== 'boolean' || (splittable && (fixed || fieldVisit))) {
    invalid('Only flexible office-based duties can be split.')
  }
  if (splittable ? !Number.isInteger(minSegmentMinutes) || minSegmentMinutes < 1 || minSegmentMinutes > durationMinutes
    : minSegmentMinutes !== null) {
    invalid('The minimum segment duration must be between 1 minute and the total estimated effort.')
  }
  if (!fixed && (startAt != null || endAt != null)) invalid('Flexible duties cannot have a booked time.')
  const start = fixed ? instant(startAt, 'Start time', true) : null
  const end = fixed ? instant(endAt, 'End time', true) : null
  if (fixed && end <= start) invalid('End time must be after start time.')
  if (typeof requiresOutlook !== 'boolean' || (requiresOutlook && !fixed)) invalid('Outlook verification applies only to fixed appointments.')
  const hasWindow = windowStart != null || windowEnd != null
  const earliest = hasWindow ? instant(windowStart, 'Appointment window start', true) : null
  const latest = hasWindow ? instant(windowEnd, 'Appointment window end', true) : null
  const due = instant(deadline, 'Deadline')
  const sla = instant(slaDue, 'SLA deadline')
  const cutoff = [due, sla].filter(Boolean).sort()[0]
  if (priority !== null && !['Critical', 'High', 'Medium', 'Low'].includes(priority)) invalid('Choose a valid manual priority.')
  if (typeof requiresFocus !== 'boolean') invalid('Choose whether this duty needs focus time.')
  const durationMs = durationMinutes * 60_000
  if (hasWindow && Date.parse(cutoff && cutoff < latest ? cutoff : latest) - Date.parse(earliest) < durationMs) {
    invalid('The appointment window must fit the estimated duration before the deadline.')
  }
  if (fixed && Date.parse(end) - Date.parse(start) < durationMs) invalid('The booked time is shorter than the estimated duration.')
  if (fixed && hasWindow && (start < earliest || end > latest)) invalid('The fixed booking must stay inside the appointment window.')
  // The planner treats the earlier of the deadline and SLA as a hard end for scheduled work, so a fixed booking must end
  // by it too, with or without an appointment window (Phase 3D.2 Batch 4A). Priority remains advisory.
  if (fixed && cutoff && end > cutoff) invalid('The appointment must end by its deadline or SLA.')
  return {
    officerId, category, type, durationMinutes, shareLocation, fieldVisit, travelMinutes, splittable, minSegmentMinutes,
    approveRebooking, aiFixture, caseId: caseId?.toLowerCase() ?? caseId,
    previousCaseId: previousCaseId?.toLowerCase() ?? previousCaseId,
    title: text(title, 'Title', 160, true),
    description: text(description, 'Description', 4000),
    location: text(location, 'Location', 250),
    remarks: text(remarks, 'Remarks', 2000),
    factors: Object.fromEntries(PRIORITY_FACTORS.map(({ key, label }) => [key, text(factors[key], label, 500)])),
    deadline: due,
    slaDue: sla, priority, requiresFocus,
    startAt: start,
    endAt: end,
    windowStart: earliest,
    windowEnd: latest,
    requiresOutlook,
  }
}

// Phase 5A (A001 Quick Task Capture): the fields an officer sets on a task they add for themselves. The rest is fixed here:
// it is their own flexible work, so a request cannot name another officer, book a fixed time, verify Outlook, set an SLA,
// EM Services priority factors or location sharing, approve rebooking or carry an AI example. Every value then goes
// through dutyInput, the same rules a manager's duty follows.
const OWN_TASK_FIELDS = ['title', 'description', 'category', 'durationMinutes', 'priority', 'deadline', 'windowStart', 'windowEnd',
  'requiresFocus', 'splittable', 'minSegmentMinutes', 'fieldVisit', 'travelMinutes', 'location', 'remarks']
export const OWN_TASK_LIMIT = 10

function onlyFields(value, allowed, what) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Provide ' + what + ' as an object.')
  const fields = Object.keys(value).filter((key) => !allowed.includes(key))
  if (fields.length) {
    throw new RuleError(400, 'task_field_not_allowed', 'A task you add is flexible work for you only. It can’t set the assigned officer, '
      + 'a booked time, Outlook verification, an SLA deadline, EM Services priority factors, location sharing, rebooking approval '
      + 'or an AI example.', { fields })
  }
}

export function ownTaskInput(task, officerId) {
  onlyFields(task, OWN_TASK_FIELDS, 'the task')
  return dutyInput({
    ...task, officerId, type: 'flexible', factors: {}, slaDue: null, requiresOutlook: false, shareLocation: false,
    approveRebooking: false, aiFixture: null,
  })
}

const caseIdOf = (caseId) => {
  if (caseId != null && (typeof caseId !== 'string' || !UUID.test(caseId))) invalid('Choose a valid case.')
  return caseId == null ? null : caseId.toLowerCase()
}

// A breakdown is saved together or not at all, so every task is checked first; a refusal names the task it concerns.
export function ownTaskBatch(body, officerId) {
  onlyFields(body, ['tasks', 'caseId'], 'the tasks')
  const { tasks, caseId } = body
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > OWN_TASK_LIMIT) invalid(`Add 1 to ${OWN_TASK_LIMIT} tasks at a time.`)
  return {
    caseId: caseIdOf(caseId),
    tasks: tasks.map((task, index) => {
      try {
        return ownTaskInput(task, officerId)
      } catch (error) {
        if (error instanceof RuleError && tasks.length > 1) {
          error.message = `Task ${index + 1}: ${error.message}`
          error.extra = { ...error.extra, taskIndex: index }
        }
        throw error
      }
    }),
  }
}

// An edit sends the whole task with its revision. `caseId` left out keeps the link as it is; null removes it. A
// cancellation sends only the revision.
export function ownTaskChange(body, officerId) {
  const { revision, cancel, caseId, ...task } = body ?? {}
  if (!Number.isInteger(revision) || revision < 1 || revision >= 2147483647) invalid('Provide the current task revision.')
  if (cancel !== undefined && typeof cancel !== 'boolean') invalid('Cancel must be true or false.')
  if (cancel) {
    if (Object.keys(task).length || caseId !== undefined) invalid('Send only the revision to delete a task.')
    return { revision, cancel: true, input: null }
  }
  return { revision, cancel: false, input: { ...ownTaskInput(task, officerId), caseId: caseId === undefined ? undefined : caseIdOf(caseId) } }
}

export function dutyChange(body) {
  const { revision, cancel } = body ?? {}
  if (!Number.isInteger(revision) || revision < 1 || revision >= 2147483647) invalid('Provide the current assignment revision.')
  if (cancel !== undefined && typeof cancel !== 'boolean') invalid('Cancel must be true or false.')
  return { revision, cancel: cancel === true, input: cancel ? null : dutyInput(body) }
}
