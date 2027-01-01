import { describe, expect, it } from 'vitest'
import {
  NO_FILTERS, deadlineState, effort, filterTasks, hasFilters, historyPath, linkedCases, nextBlock, nextSingaporeMidnight, schedulingState,
  sortTasks, taskCounts, taskSource,
} from './taskView.js'

// Phase 5B (My Tasks): the page's counters, filters, sorting and descriptions, on a fixed clock. Synthetic data only.
const at = (iso) => new Date(iso)
// 14:00 on Monday 5 April 2100, Singapore time (UTC+8).
const now = at('2100-04-05T06:00:00.000Z')
const progress = (left, total = 60, extra = {}) => ({
  requiredMinutes: total, remainingMinutes: left, futureMinutes: 0, awaitingMinutes: 0, unscheduledMinutes: left, reviewRequired: false, ...extra,
})
let next = 0
const task = (extra = {}) => ({
  id: 'task-' + String(++next).padStart(3, '0'), title: 'Task ' + next, type: 'flexible', status: 'unscheduled', category: 'Inspection',
  deadline: null, slaDue: null, priority: null, linkedCase: null, durationMinutes: 60, progress: progress(60), blocks: [], ...extra,
})

describe('Singapore day boundaries', () => {
  it('finds the next Singapore midnight at, just before and just after midnight', () => {
    expect(new Date(nextSingaporeMidnight(now)).toISOString()).toBe('2100-04-05T16:00:00.000Z')
    expect(new Date(nextSingaporeMidnight(at('2100-04-05T15:59:59.999Z'))).toISOString()).toBe('2100-04-05T16:00:00.000Z')
    expect(new Date(nextSingaporeMidnight(at('2100-04-05T16:00:00.000Z'))).toISOString()).toBe('2100-04-06T16:00:00.000Z')
    expect(new Date(nextSingaporeMidnight(at('2100-04-04T16:00:00.001Z'))).toISOString()).toBe('2100-04-05T16:00:00.000Z')
    // 23:30 UTC is already 07:30 the next morning in Singapore.
    expect(new Date(nextSingaporeMidnight(at('2100-04-05T23:30:00.000Z'))).toISOString()).toBe('2100-04-06T16:00:00.000Z')
  })
})

describe('deadline state (§6, D6: exclusive counters)', () => {
  it('is overdue at or before now with effort left, due today until the next Singapore midnight, then later', () => {
    const state = (deadline, extra) => deadlineState(task({ deadline, ...extra }), now).state
    expect(state('2100-04-05T05:59:59.999Z')).toBe('overdue')
    expect(state('2100-04-05T06:00:00.000Z')).toBe('overdue')
    expect(state('2100-04-05T06:00:00.001Z')).toBe('today')
    expect(state('2100-04-05T15:59:59.999Z')).toBe('today')
    expect(state('2100-04-05T16:00:00.000Z')).toBe('later')
    expect(state(null)).toBe('none')
    // A task with no effort left is never overdue or due today.
    expect(state('2100-04-05T05:00:00.000Z', { progress: progress(0) })).toBe('later')
    expect(state('2100-04-05T10:00:00.000Z', { progress: progress(0) })).toBe('later')
  })

  it('uses the earlier of the deadline and the SLA, and moves from due today to overdue as the clock passes', () => {
    const sla = task({ deadline: '2100-04-09T09:00:00.000Z', slaDue: '2100-04-05T09:00:00.000Z' })
    expect(deadlineState(sla, now)).toEqual({ state: 'today', due: '2100-04-05T09:00:00.000Z', sla: true })
    expect(deadlineState(sla, at('2100-04-05T09:00:00.000Z')).state).toBe('overdue')
    expect(deadlineState(task({ deadline: '2100-04-05T09:00:00.000Z' }), now).sla).toBe(false)
  })

  it('counts each active task in at most one of due today and overdue; completed is the server’s all-time count', () => {
    const tasks = [
      task({ deadline: '2100-04-05T01:00:00.000Z' }), task({ slaDue: '2100-04-04T01:00:00.000Z' }),
      task({ deadline: '2100-04-05T09:00:00.000Z' }), task({ deadline: '2100-04-07T09:00:00.000Z' }), task(),
    ]
    expect(taskCounts(tasks, now, 30)).toEqual({ active: 5, today: 1, overdue: 2, completed: 30 })
    // Seven hours later the task due at 17:00 is overdue too, without reloading.
    expect(taskCounts(tasks, at('2100-04-05T13:00:00.000Z'), 30)).toEqual({ active: 5, today: 0, overdue: 3, completed: 30 })
  })
})

describe('scheduling and effort', () => {
  const blocks = [
    { id: 'b1', startAt: '2100-04-05T02:00:00.000Z', endAt: '2100-04-05T03:00:00.000Z' },
    { id: 'b2', startAt: '2100-04-06T02:00:00.000Z', endAt: '2100-04-06T03:00:00.000Z' },
  ]

  it('describes each task as My Plan derives it: review first, then appointment, scheduled, partly or unscheduled', () => {
    expect(schedulingState(task({ progress: progress(30, 60, { reviewRequired: true }) }), now)).toEqual({ state: 'review', at: null })
    expect(schedulingState(task({ type: 'fixed', status: 'protected', startAt: '2100-04-06T01:00:00.000Z', progress: progress(60, 60, { reviewRequired: true }) }), now).state)
      .toBe('review')
    expect(schedulingState(task({ type: 'fixed', status: 'protected', startAt: '2100-04-06T01:00:00.000Z' }), now))
      .toEqual({ state: 'appointment', at: '2100-04-06T01:00:00.000Z' })
    expect(schedulingState(task({ status: 'scheduled', blocks, progress: progress(120, 120, { futureMinutes: 120, unscheduledMinutes: 0 }) }), now))
      .toEqual({ state: 'scheduled', at: '2100-04-06T02:00:00.000Z' })
    expect(schedulingState(task({ blocks: blocks.slice(1), progress: progress(120, 120, { futureMinutes: 60, unscheduledMinutes: 60 }) }), now))
      .toEqual({ state: 'partly', at: '2100-04-06T02:00:00.000Z' })
    expect(schedulingState(task({ progress: progress(60, 60, { awaitingMinutes: 30, unscheduledMinutes: 30 }) }), now).state).toBe('partly')
    expect(schedulingState(task(), now)).toEqual({ state: 'unscheduled', at: null })
  })

  it('shows the next block that has not ended, or the earliest still waiting for progress', () => {
    expect(nextBlock(blocks, now)).toBe('2100-04-06T02:00:00.000Z')
    expect(nextBlock(blocks, at('2100-04-05T02:30:00.000Z'))).toBe('2100-04-05T02:00:00.000Z')
    expect(nextBlock(blocks, at('2100-04-07T00:00:00.000Z'))).toBe('2100-04-05T02:00:00.000Z')
    expect(nextBlock([], now)).toBe(null)
    expect(nextBlock(undefined, now)).toBe(null)
  })

  it('reads effort left from the server’s effort figures', () => {
    expect(effort(task({ progress: progress(25, 40) }))).toEqual({ left: 25, total: 40 })
    expect(effort(task({ progress: undefined, durationMinutes: 45 }))).toEqual({ left: 45, total: 45 })
  })
})

describe('filters and sorting', () => {
  const leak = { id: 'case-1', number: 'TEST-W1', title: 'Water leakage' }
  const light = { id: 'case-2', number: 'TEST-A2', title: 'Corridor light' }
  const tasks = [
    task({ title: 'Write leak report', addedByOfficer: true, priority: 'High', linkedCase: leak, deadline: '2100-04-07T09:00:00.000Z' }),
    task({ title: 'Pump check', priority: 'Critical', deadline: '2100-04-05T01:00:00.000Z', progress: progress(15, 60) }),
    task({ title: 'Email follow-up', fromEmailImport: true, addedByOfficer: false, linkedCase: light, progress: progress(90, 90) }),
    task({ title: 'Booked visit', type: 'fixed', status: 'protected', startAt: '2100-04-06T01:00:00.000Z', deadline: '2100-04-05T09:00:00.000Z' }),
  ]
  const titles = (list) => list.map((item) => item.title)
  const only = (filters) => titles(filterTasks(tasks, { ...NO_FILTERS, ...filters }, now))

  it('names each source once, as stored', () => {
    expect(tasks.map(taskSource)).toEqual(['added', 'assigned', 'email', 'assigned'])
  })

  it('filters by title or case number, source, priority, case, scheduling and the deadline counters', () => {
    expect(only({})).toEqual(titles(tasks))
    expect(only({ q: '  LEAK ' })).toEqual(['Write leak report'])
    expect(only({ q: 'test-a2' })).toEqual(['Email follow-up'])
    expect(only({ source: 'added' })).toEqual(['Write leak report'])
    expect(only({ source: 'email' })).toEqual(['Email follow-up'])
    expect(only({ source: 'assigned' })).toEqual(['Pump check', 'Booked visit'])
    expect(only({ priority: 'Critical' })).toEqual(['Pump check'])
    expect(only({ priority: 'none' })).toEqual(['Email follow-up', 'Booked visit'])
    expect(only({ caseId: 'case-1' })).toEqual(['Write leak report'])
    expect(only({ scheduling: 'appointment' })).toEqual(['Booked visit'])
    expect(only({ due: 'overdue' })).toEqual(['Pump check'])
    expect(only({ due: 'today' })).toEqual(['Booked visit'])
    expect(only({ q: 'report', source: 'assigned' })).toEqual([])
  })

  it('knows when filters are applied; scheduling and the counters only count for active tasks', () => {
    expect(hasFilters(NO_FILTERS, 'active')).toBe(false)
    expect(hasFilters({ ...NO_FILTERS, q: '   ' }, 'active')).toBe(false)
    expect(hasFilters({ ...NO_FILTERS, q: 'x' }, 'completed')).toBe(true)
    expect(hasFilters({ ...NO_FILTERS, due: 'today' }, 'active')).toBe(true)
    expect(hasFilters({ ...NO_FILTERS, due: 'today', scheduling: 'partly' }, 'completed')).toBe(false)
  })

  it('sorts by deadline (the default and the server’s order), priority, effort left or title', () => {
    expect(titles(sortTasks(tasks, 'deadline'))).toEqual(['Pump check', 'Booked visit', 'Write leak report', 'Email follow-up'])
    expect(titles(sortTasks(tasks, 'unknown'))).toEqual(titles(sortTasks(tasks, 'deadline')))
    expect(titles(sortTasks(tasks, 'priority'))).toEqual(['Pump check', 'Write leak report', 'Booked visit', 'Email follow-up'])
    expect(titles(sortTasks(tasks, 'effort'))).toEqual(['Email follow-up', 'Booked visit', 'Write leak report', 'Pump check'])
    expect(titles(sortTasks(tasks, 'title'))).toEqual(['Booked visit', 'Email follow-up', 'Pump check', 'Write leak report'])
    // Sorting returns a new list; the loaded tasks keep their order.
    expect(titles(tasks)[0]).toBe('Write leak report')
    // Equal tasks keep one order, by id.
    const twins = [task({ title: 'Same', id: 'b' }), task({ title: 'Same', id: 'a' })]
    expect(sortTasks(twins, 'deadline').map(({ id }) => id)).toEqual(['a', 'b'])
    expect(sortTasks(twins, 'title').map(({ id }) => id)).toEqual(['a', 'b'])
  })

  it('lists only the cases the loaded tasks show, once each, by number', () => {
    // Number order differs from title order here: TEST-A2, TEST-B3, TEST-W1 against Alpha, Corridor, Water.
    const drain = { id: 'case-3', number: 'TEST-B3', title: 'Alpha drain blockage' }
    expect(linkedCases(tasks, [task({ linkedCase: leak }), task({ linkedCase: drain })])).toEqual([light, drain, leak])
    expect(linkedCases([], [])).toEqual([])
  })
})

describe('history requests', () => {
  it('asks the server for one page of completed or cancelled tasks, with the filters it applies', () => {
    expect(historyPath('completed', NO_FILTERS)).toBe('/planning/tasks?view=completed&limit=25')
    const filters = { ...NO_FILTERS, q: '  pump room ', source: 'email', priority: 'none', caseId: 'case-1', scheduling: 'partly', due: 'today' }
    expect(historyPath('cancelled', filters, 'abc_-'))
      .toBe('/planning/tasks?view=cancelled&limit=25&q=pump+room&source=email&priority=none&caseId=case-1&cursor=abc_-')
    expect(new URLSearchParams(historyPath('completed', { ...NO_FILTERS, q: 'x'.repeat(150) }).split('?')[1]).get('q')).toHaveLength(100)
  })
})
