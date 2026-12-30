import { dutyPayload, toPlanningInput } from './planning.js'

// Phase 5A (A001 Quick Task Capture): the fields an officer sets on their own task. The server fixes the rest (their own
// flexible work, no booked time, SLA, EM Services priority factors, rebooking approval or AI example) and refuses them if
// they are sent, so they are never sent.
export const OWN_TASK_FIELDS = ['title', 'description', 'category', 'durationMinutes', 'priority', 'deadline', 'windowStart', 'windowEnd',
  'requiresFocus', 'splittable', 'minSegmentMinutes', 'fieldVisit', 'travelMinutes', 'location', 'remarks']
export const OWN_TASK_LIMIT = 10

// A task draft as the dialog edits it. `values` may come from a saved task or, later, from a reviewed suggestion: either
// way only these fields are taken, and nothing is filled in that was not given. A new task defaults to 60 minutes.
export function initialTask(values = {}) {
  return {
    title: values.title || '',
    description: values.description || '',
    category: values.category || '',
    durationMinutes: values.durationMinutes ?? 60,
    priority: values.priority ?? '',
    deadline: toPlanningInput(values.deadline),
    windowStart: toPlanningInput(values.windowStart),
    windowEnd: toPlanningInput(values.windowEnd),
    requiresFocus: values.requiresFocus ?? false,
    splittable: values.splittable ?? false,
    minSegmentMinutes: values.minSegmentMinutes ?? '',
    fieldVisit: values.fieldVisit ?? false,
    travelMinutes: values.travelMinutes || '',
    location: values.location || '',
    remarks: values.remarks || '',
  }
}

// The request body for one draft. It is checked first by the same browser rules as a manager's duty (appointment window
// against the effort and deadline, minimum segment), then by the server.
export function ownTaskPayload(form) {
  const payload = dutyPayload({ ...form, type: 'flexible', slaDue: '', requiresOutlook: false })
  return Object.fromEntries(OWN_TASK_FIELDS.map((key) => [key, payload[key]]))
}

export const totalMinutes = (drafts) => drafts.reduce((sum, { durationMinutes }) => sum + (Number(durationMinutes) || 0), 0)

export function effortLabel(minutes) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours && `${hours} h`, (rest || !hours) && `${rest} min`].filter(Boolean).join(' ')
}

const STAGES = { open: 'Open', in_progress: 'In progress', pending_external: 'Blocked', ready_for_closure: 'Closure ready', closed: 'Closed' }
export const caseStage = (stage) => STAGES[stage] ?? stage

// Why a task the officer added is no longer theirs to change, by the server's `ownTask` state.
const NOT_OWN = {
  changed: 'Your manager has changed this task, so only they can edit or delete it now.',
  other_team: 'You added this task while on another team, so it can no longer be edited or deleted from your plan.',
}

// What the officer may still do with a task they added to their own plan: edit or delete it only while it is theirs,
// unscheduled and without recorded progress, as the server requires; otherwise why not.
export function ownTaskState(duty) {
  if (!duty?.ownTask || duty.status === 'cancelled') return null
  if (duty.ownTask !== 'own' || duty.taskRevision == null) {
    return { editable: false, reason: NOT_OWN[duty.ownTask] ?? NOT_OWN.changed }
  }
  if (duty.progress?.recorded) return { editable: false, reason: 'Work has been recorded on this task, so it stays as it is.' }
  if (duty.status !== 'unscheduled') {
    return { editable: false, reason: 'This task is in your schedule. Return it to Unscheduled Tasks from your calendar to edit or delete it.' }
  }
  return { editable: true }
}
