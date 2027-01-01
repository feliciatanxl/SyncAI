import { effectiveDue, isOverdue } from '../planning/deadlines.js'

// Phase 5B (My Tasks, approved 31 Dec 2026, D1–D14). How the page counts, filters, sorts and describes the officer's tasks.
// Pure: every rule takes the clock as an argument, so it can be tested at exact moments. The tasks themselves, their status
// and their effort come from the server (GET /planning/tasks), which reads them as My Plan does; nothing here changes one.

export const VIEWS = ['active', 'completed', 'cancelled']
export const SOURCES = ['added', 'assigned', 'email']
export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low']
export const SCHEDULING = ['unscheduled', 'partly', 'scheduled', 'review', 'appointment']
export const SORTS = ['deadline', 'priority', 'effort', 'title']
export const HISTORY_PAGE = 25
export const SEARCH_LIMIT = 100
// Filters that apply to every view. Scheduling and the deadline counters only describe active tasks.
export const NO_FILTERS = { q: '', source: '', priority: '', caseId: '', scheduling: '', due: '' }
const HISTORY_FILTERS = ['source', 'priority', 'caseId']

const DAY = 86_400_000
const SINGAPORE_OFFSET = 8 * 3_600_000

// Where a task came from, as stored (D12): an approved email request, added by the officer, or assigned by their manager.
export const taskSource = (task) => (task.fromEmailImport ? 'email' : task.addedByOfficer ? 'added' : 'assigned')

// The first Singapore midnight after `now`. Singapore keeps UTC+8 all year.
export function nextSingaporeMidnight(now) {
  const local = +now + SINGAPORE_OFFSET
  return local - (((local % DAY) + DAY) % DAY) + DAY - SINGAPORE_OFFSET
}

// The task's deadline badge (§6, D6). Overdue once the effective deadline is at or before now with effort remaining, as
// in Unscheduled Tasks; due today when it falls after now and before the next Singapore midnight. A task is in at most one
// of the two, and moves from due today to overdue as its time passes. A task with no effort left is never overdue.
export function deadlineState(task, now) {
  const { due, sla } = effectiveDue(task)
  if (!due) return { state: 'none', due: null, sla: false }
  const remaining = (task.progress?.remainingMinutes ?? task.durationMinutes) > 0
  const state = !remaining ? 'later' : isOverdue(due, now) ? 'overdue' : Date.parse(due) < nextSingaporeMidnight(now) ? 'today' : 'later'
  return { state, due, sla: Boolean(sla) }
}

// The next accepted block that has not ended, or else the earliest one still waiting for its progress.
export function nextBlock(blocks = [], now) {
  return (blocks.find((block) => Date.parse(block.endAt) > +now) ?? blocks[0])?.startAt ?? null
}

// How far the task is planned, from the status the server derived (My Plan's rule) and its accepted blocks. A task
// waiting for manager review (B019) is marked so whatever its type, and is still active.
export function schedulingState(task, now) {
  if (task.progress?.reviewRequired) return { state: 'review', at: null }
  if (task.type === 'fixed') return { state: 'appointment', at: task.startAt }
  if (task.status === 'scheduled') return { state: 'scheduled', at: nextBlock(task.blocks, now) }
  const booked = (task.progress?.futureMinutes ?? 0) + (task.progress?.awaitingMinutes ?? 0)
  return booked > 0 ? { state: 'partly', at: nextBlock(task.blocks, now) } : { state: 'unscheduled', at: null }
}

// Minutes of effort left, and the effort the task needs.
export function effort(task) {
  const total = task.progress?.requiredMinutes ?? task.durationMinutes
  return { left: task.progress?.remainingMinutes ?? total, total }
}

// The counter strip. Active, due today and overdue are counted from the active tasks on the live clock; completed is
// the all-time total the server sends (D7).
export function taskCounts(tasks, now, completedCount) {
  const counts = { active: tasks.length, today: 0, overdue: 0, completed: completedCount }
  for (const task of tasks) {
    const { state } = deadlineState(task, now)
    if (state === 'today' || state === 'overdue') counts[state]++
  }
  return counts
}

export const searchText = (q) => q.trim().slice(0, SEARCH_LIMIT)

// Active tasks are filtered in the page (D2), by the same fields the server filters history by.
export function filterTasks(tasks, filters, now) {
  const text = searchText(filters.q).toLowerCase()
  return tasks.filter((task) => (!text || task.title.toLowerCase().includes(text) || Boolean(task.linkedCase?.number.toLowerCase().includes(text)))
    && (!filters.source || taskSource(task) === filters.source)
    && (!filters.priority || (filters.priority === 'none' ? !task.priority : task.priority === filters.priority))
    && (!filters.caseId || task.linkedCase?.id === filters.caseId)
    && (!filters.scheduling || schedulingState(task, now).state === filters.scheduling)
    && (!filters.due || deadlineState(task, now).state === filters.due))
}

export function hasFilters(filters, view) {
  return Boolean(searchText(filters.q) || filters.source || filters.priority || filters.caseId
    || (view === 'active' && (filters.scheduling || filters.due)))
}

// Ids are compared as plain strings, as the server does, so equal tasks keep one order everywhere.
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const dueTime = (task) => {
  const { due } = effectiveDue(task)
  return due ? Date.parse(due) : Infinity
}
const byDeadline = (a, b) => (dueTime(a) - dueTime(b)) || a.title.localeCompare(b.title) || byId(a, b)
const rank = (task) => (task.priority ? PRIORITIES.indexOf(task.priority) : PRIORITIES.length)
const COMPARE = {
  // The server's order: effective deadline, then title; tasks without a deadline last.
  deadline: byDeadline,
  priority: (a, b) => (rank(a) - rank(b)) || byDeadline(a, b),
  effort: (a, b) => (effort(b).left - effort(a).left) || byDeadline(a, b),
  title: (a, b) => a.title.localeCompare(b.title) || byId(a, b),
}
export const sortTasks = (tasks, sort) => [...tasks].sort(COMPARE[sort] ?? byDeadline)

// The cases the officer's loaded tasks are linked to, for the case filter. It lists only cases the tasks already show.
export function linkedCases(...lists) {
  const cases = new Map(lists.flat().filter((task) => task.linkedCase).map(({ linkedCase }) => [linkedCase.id, linkedCase]))
  return [...cases.values()].sort((a, b) => a.number.localeCompare(b.number))
}

// GET /planning/tasks for a history page: the server pages and filters completed and cancelled tasks (D2).
export function historyPath(view, filters, cursor = null) {
  const params = new URLSearchParams({ view, limit: String(HISTORY_PAGE) })
  const q = searchText(filters.q)
  if (q) params.set('q', q)
  for (const key of HISTORY_FILTERS) if (filters[key]) params.set(key, filters[key])
  if (cursor) params.set('cursor', cursor)
  return '/planning/tasks?' + params
}
