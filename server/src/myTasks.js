import { UUID } from './duties.js'
import { RuleError } from './teams.js'

// Phase 5B (My Tasks, approved 31 Dec 2026, decisions D1–D14 of MY_TASKS_PROPOSAL.md). The officer's own task list is
// read from the same duty records, columns and effort rules as My Plan's calendar listing (dutyStore.js); this module
// only checks the request, sorts, filters and pages what the store derived. It never changes, copies or stores a task.

export const TASK_VIEWS = ['active', 'completed', 'cancelled']
export const TASK_SOURCES = ['added', 'assigned', 'email']
export const TASK_PRIORITIES = ['Critical', 'High', 'Medium', 'Low', 'none']
// D2: active tasks come back complete, so the page's counters, search and filters are exact. The cap only guards against
// an unexpected volume, and the response says when it applied.
export const ACTIVE_TASK_CAP = 500
export const HISTORY_PAGE_SIZE = 25
export const HISTORY_PAGE_MAX = 100
const HISTORY_PARAMS = ['limit', 'cursor', 'q', 'source', 'priority', 'caseId']
const SEARCH_LIMIT = 100
const CURSOR_LIMIT = 200
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

function invalid(message) {
  throw new RuleError(400, 'invalid_task_query', message)
}

// GET /planning/tasks?view=active|completed|cancelled. Completed and cancelled tasks are paged, newest first, and may be
// filtered here; active tasks take no other parameter. Anything else is refused by name rather than ignored.
export function taskListQuery(query = {}) {
  const keys = Object.keys(query)
  const unknown = keys.filter((key) => key !== 'view' && !HISTORY_PARAMS.includes(key))
  if (unknown.length) invalid('Unknown task list parameter: ' + unknown.join(', ') + '.')
  if (keys.some((key) => typeof query[key] !== 'string')) invalid('Send each task list parameter once, as text.')
  const view = query.view ?? 'active'
  if (!TASK_VIEWS.includes(view)) invalid('Choose active, completed or cancelled tasks.')
  if (view === 'active') {
    if (keys.length > (query.view === undefined ? 0 : 1)) invalid('Active tasks are returned in full; search and filter them in the page.')
    return { view }
  }
  const limit = query.limit ?? String(HISTORY_PAGE_SIZE)
  if (!/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > HISTORY_PAGE_MAX) invalid(`Choose a page size from 1 to ${HISTORY_PAGE_MAX}.`)
  const q = (query.q ?? '').trim()
  if (q.length > SEARCH_LIMIT || q.includes('\0')) invalid(`Search for at most ${SEARCH_LIMIT} characters.`)
  const source = query.source ?? null
  if (source !== null && !TASK_SOURCES.includes(source)) invalid('Choose a task source: added, assigned or email.')
  const priority = query.priority ?? null
  if (priority !== null && !TASK_PRIORITIES.includes(priority)) invalid('Choose a priority: Critical, High, Medium, Low or none.')
  const caseId = query.caseId ?? null
  if (caseId !== null && !UUID.test(caseId)) invalid('Choose a valid case.')
  return {
    view, limit: Number(limit), q, source, priority, caseId: caseId?.toLowerCase() ?? null,
    cursor: query.cursor === undefined ? null : decodeTaskCursor(query.cursor),
  }
}

// The opaque position after the last task of a page: its completion or cancellation time and id. It is checked as
// strictly as any input, so a changed or invented cursor is refused instead of silently paging from somewhere else.
export function encodeTaskCursor(at, id) {
  return Buffer.from(JSON.stringify([new Date(at).toISOString(), id]), 'utf8').toString('base64url')
}

export function decodeTaskCursor(value) {
  const refuse = () => invalid('This page reference is not valid. Reload the list.')
  if (typeof value !== 'string' || !value || value.length > CURSOR_LIMIT || !/^[A-Za-z0-9_-]+$/.test(value)) refuse()
  let parsed
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
  } catch {
    refuse()
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) refuse()
  const [at, id] = parsed
  if (typeof at !== 'string' || !ISO.test(at) || Number.isNaN(Date.parse(at)) || new Date(at).toISOString() !== at) refuse()
  if (typeof id !== 'string' || !UUID.test(id)) refuse()
  if (encodeTaskCursor(at, id) !== value) refuse()
  return { at: Date.parse(at), id: id.toLowerCase() }
}

// Where a task came from, as stored: an approved email request (D12), added by the officer for themselves (A001), or
// otherwise assigned by their manager. Exactly one applies.
export const taskSource = (task) => (task.fromEmailImport ? 'email' : task.addedByOfficer ? 'added' : 'assigned')

// The planner's hard deadline: the earlier of the deadline and the SLA due time, where they exist (smartSchedule.js).
export function effectiveDeadline(task) {
  const times = [task.deadline, task.slaDue].filter(Boolean).map((value) => +new Date(value))
  return times.length ? Math.min(...times) : null
}

// Active, completed or cancelled. Completion is the effort rule My Plan uses (effortBalance): all required effort
// confirmed. A fixed appointment keeps its 'protected' status, so its completion is read from the same effort figures.
export function taskState(task) {
  if (task.cancelledAt) return 'cancelled'
  return task.progress?.status === 'completed' ? 'completed' : 'active'
}

// Ids are compared as plain strings everywhere, the same way the cursor compares them, so a page boundary never depends
// on locale rules.
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const byDeadline = (a, b) => {
  const first = effectiveDeadline(a)
  const second = effectiveDeadline(b)
  if (first !== second) return first === null ? 1 : second === null ? -1 : first - second
  return a.title.localeCompare(b.title) || byId(a, b)
}

function matches({ q, source, priority, caseId }) {
  const text = q.toLowerCase()
  return (task) => (!text || task.title.toLowerCase().includes(text) || Boolean(task.linkedCase?.number.toLowerCase().includes(text)))
    && (!source || taskSource(task) === source)
    && (!priority || (priority === 'none' ? !task.priority : task.priority === priority))
    && (!caseId || task.linkedCase?.id === caseId)
}

// One view of the officer's tasks, with the all-time completed and cancelled totals (D7). Active tasks are sorted by
// effective deadline; history newest first by completion or cancellation time, paged by (time, id).
export function selectTasks(tasks, query) {
  const completedCount = tasks.filter((task) => taskState(task) === 'completed').length
  const cancelledCount = tasks.filter((task) => taskState(task) === 'cancelled').length
  const inView = tasks.filter((task) => taskState(task) === query.view)
  if (query.view === 'active') {
    const sorted = inView.sort(byDeadline)
    return { tasks: sorted.slice(0, ACTIVE_TASK_CAP), truncated: sorted.length > ACTIVE_TASK_CAP, completedCount, cancelledCount }
  }
  const at = (task) => +new Date(query.view === 'completed' ? task.completedAt : task.cancelledAt)
  const sorted = inView.filter(matches(query)).sort((a, b) => at(b) - at(a) || byId(b, a))
  const after = query.cursor ? sorted.filter((task) => at(task) < query.cursor.at || (at(task) === query.cursor.at && task.id < query.cursor.id)) : sorted
  const page = after.slice(0, query.limit)
  const last = page.at(-1)
  return {
    tasks: page, nextCursor: after.length > query.limit ? encodeTaskCursor(at(last), last.id) : null, completedCount, cancelledCount,
  }
}
