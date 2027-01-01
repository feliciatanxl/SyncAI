// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../../lib/i18n.js'
import MemberPortal from '../../pages/MemberPortal.jsx'
import MyTasks from './MyTasks.jsx'

vi.hoisted(() => {
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
// Fel's Microsoft To Do panel is not changed by My Tasks; the stand-in records what the page passes it.
const todo = vi.hoisted(() => ({ calls: [] }))
vi.mock('../../components/MicrosoftToDo.jsx', () => ({
  default: (props) => {
    todo.calls.push(props)
    return <section data-testid="todo-panel">Microsoft To Do panel</section>
  },
}))

// Phase 5B (My Tasks): the officer's page. Synthetic data only. The clock is fixed at 14:00 on Monday 5 April 2100,
// Singapore time; only Date is faked, so timers and requests run as usual.
const NOW = '2100-04-05T06:00:00.000Z'
const me = { id: 'officer-1', status: 'active', role: 'member', displayName: 'Officer One', email: 'officer@example.test',
  teams: [{ id: 'team-1', name: 'Zone A', kind: 'member' }] }
const manager = { ...me, id: 'manager-1', role: 'manager', displayName: 'Manager One', teams: [{ id: 'team-1', name: 'Zone A', kind: 'manager' }] }
const progress = (left, total, extra = {}) => ({ requiredMinutes: total, completedMinutes: total - left, remainingMinutes: left, futureMinutes: 0,
  awaitingMinutes: 0, unscheduledMinutes: left, reviewRequired: false, status: left ? 'outstanding' : 'completed', ...extra })
const base = { type: 'flexible', status: 'unscheduled', category: 'Inspection', officerId: me.id, deadline: null, slaDue: null, priority: null,
  linkedCase: null, addedByOfficer: false, fromEmailImport: false, blocks: [], cancelledAt: null, completedAt: null }
const TASKS = [
  { ...base, id: 't1', title: 'Write leak report', category: 'Admin', addedByOfficer: true, priority: 'High', deadline: '2100-04-07T09:00:00.000Z',
    linkedCase: { id: 'case-1', number: 'TEST-W1', title: 'Water leakage at Block 118', deadline: null, stage: 'open' }, durationMinutes: 40,
    progress: progress(25, 40, { status: 'in_progress' }) },
  { ...base, id: 't2', title: 'Pump check', status: 'scheduled', priority: 'Critical', deadline: '2100-04-05T01:00:00.000Z', durationMinutes: 60,
    progress: progress(60, 60, { futureMinutes: 60, unscheduledMinutes: 0 }),
    blocks: [{ id: 'b1', segmentIndex: 0, startAt: '2100-04-06T02:00:00.000Z', endAt: '2100-04-06T03:00:00.000Z', minutes: 60, recorded: false }] },
  { ...base, id: 't3', title: 'Email request: corridor light', fromEmailImport: true, slaDue: '2100-04-05T09:00:00.000Z', durationMinutes: 30,
    progress: progress(30, 30) },
  { ...base, id: 't4', title: 'Booked visit', type: 'fixed', status: 'protected', startAt: '2100-04-06T01:00:00.000Z',
    endAt: '2100-04-06T02:00:00.000Z', durationMinutes: 60, progress: progress(60, 60, { futureMinutes: 60, unscheduledMinutes: 0 }) },
]
const done = (id, title, completedAt) => ({ ...base, id, title, completedAt, durationMinutes: 30, progress: progress(0, 30) })
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const activePage = (extra = {}) => ({ view: 'active', tasks: TASKS, truncated: false, completedCount: 7, cancelledCount: 2,
  categories: ['Inspection', 'Contractor', 'Admin'], ...extra })

// Answers the page's requests and records them. `respond(request)` may answer one first.
function server(respond = () => null) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const { pathname, search } = new URL(String(url), 'http://localhost')
    const request = { path: pathname.replace(/^.*?\/planning\//, '/planning/') + search, method: init.method ?? 'GET',
      body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.Authorization }
    calls.push(request)
    const answer = respond(request)
    if (answer) return answer
    if (request.path === '/planning/tasks' && request.method === 'GET') return json(activePage())
    if (request.path === '/planning/tasks' && request.method === 'POST') return json({ tasks: request.body.tasks.map((_, n) => ({ id: 'new-' + n })) }, 201)
    if (request.path.startsWith('/planning/tasks?')) return json({ view: 'completed', tasks: [], nextCursor: null, completedCount: 7, cancelledCount: 2 })
    return json({}, 404)
  }))
  return calls
}
const tasksCalls = (calls) => calls.filter(({ path }) => path.startsWith('/planning/tasks'))

let root
let node
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  todo.calls.length = 0
})
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
  root = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function show(element, language = 'en') {
  node = document.body.appendChild(document.createElement('div'))
  root = createRoot(node)
  await act(async () => root.render(
    <MemoryRouter>
      <PreferencesContext.Provider value={{ language }}>
        <FluentProvider theme={webLightTheme}>{element}</FluentProvider>
      </PreferencesContext.Provider>
    </MemoryRouter>,
  ))
}
const getToken = async () => 'token'
const page = (props = {}, language) => show(<MyTasks me={me} getToken={getToken} onOpenPlan={() => {}} {...props} />, language)
const until = async (condition) => {
  for (let tries = 0; tries < 150 && !condition(); tries++) await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(Boolean(condition())).toBe(true)
}
const click = (element) => act(async () => element.click())
const press = (element, key) => act(async () => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
const setValue = (element, value) => act(async () => {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
const button = (text, scope = document) => [...scope.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
const control = (label) => document.getElementById([...document.querySelectorAll('label')].find((item) => item.textContent.trim() === label)?.htmlFor)
const rows = () => [...document.querySelectorAll('.my-task')]
const titles = () => rows().map((row) => row.querySelector('.my-task-title').textContent)
const counter = (label) => [...document.querySelectorAll('.my-tasks-counter')].find((item) => item.querySelector('.my-tasks-counter-label').textContent === label)
const counters = () => [...document.querySelectorAll('.my-tasks-counter')]
  .map((item) => [item.querySelector('.my-tasks-counter-label').textContent, item.querySelector('.my-tasks-counter-value').textContent, item.getAttribute('aria-pressed')])
const row = (title) => rows().find((item) => item.querySelector('.my-task-title').textContent === title)
const heading = () => document.querySelector('.my-tasks-list-title').textContent
const count = () => document.querySelector('.my-tasks-count').textContent
// The toolbar: search opens from its button, the filters are in a popover and the sort order is in a menu.
const searchButton = () => document.querySelector('.my-tasks-tools button[aria-label="Search tasks"]')
const searchBox = () => document.querySelector('input[aria-label="Search tasks"]')
const openSearch = async () => {
  if (!searchBox()) await click(searchButton())
  return searchBox()
}
const filtersButton = () => document.querySelector('.my-tasks-filters-button')
const filtersSurface = () => document.querySelector('.my-tasks-filters-surface')
const openFilters = async () => {
  if (!filtersSurface()) await click(filtersButton())
  await until(filtersSurface)
}
const sortButton = () => document.querySelector('.my-tasks-sort-button')
const sortItems = () => [...document.querySelectorAll('[role="menuitemradio"]')]
const chooseSort = async (label) => {
  await click(sortButton())
  await until(() => sortItems().length === 4)
  await click(sortItems().find((item) => item.textContent.trim() === label))
}
const todoHeader = () => document.querySelector('.my-tasks-todo button')

describe('My Tasks page', () => {
  it('lists the officer’s own tasks with exact counters, sources, deadlines, effort and scheduling, above Fel’s To Do panel', async () => {
    const calls = server()
    const onOpenPlan = vi.fn()
    await page({ onOpenPlan })
    await until(() => rows().length === 4)
    expect(document.querySelector('h1').textContent.trim()).toBe('My tasks')
    // One heading for the page and one for the list: no description under the title.
    expect(document.querySelector('.page-hero')).toBeNull()
    expect([heading(), count()]).toEqual(['Active tasks', '4 tasks'])
    expect(counters()).toEqual([['Active', '4', 'true'], ['Due today', '1', 'false'], ['Overdue', '1', 'false'], ['Completed', '7', 'false']])
    // Sorted by effective deadline: overdue first, then the SLA due today, then later; no deadline last.
    expect(titles()).toEqual(['Pump check', 'Email request: corridor light', 'Write leak report', 'Booked visit'])
    expect(rows().map((item) => item.dataset.tone)).toEqual(['overdue', 'today', 'later', 'none'])

    const leak = row('Write leak report')
    for (const text of ['Added by you', 'Admin', 'High priority', '25 min remaining', '25 of 40 min left', 'Unscheduled']) expect(leak.textContent).toContain(text)
    expect(leak.querySelector('.my-task-case').textContent).toBe('TEST-W1')
    expect(leak.querySelector('.my-task-priority').dataset.priority).toBe('High')
    expect(leak.querySelector('.my-task-due').textContent).toMatch(/^Due \S/)
    // 15 of the 40 minutes are done.
    expect(leak.querySelector('.my-task-progress').getAttribute('aria-valuenow')).toBe('0.375')
    expect(row('Pump check').querySelector('.my-task-due').textContent).toMatch(/^Overdue · \S/)
    expect(row('Pump check').querySelector('.my-task-due').dataset.state).toBe('overdue')
    expect(row('Pump check').querySelector('.my-task-scheduling').textContent).toMatch(/^Scheduled · .*10:00$/)
    expect(row('Pump check').textContent).toContain('Critical priority')
    expect(row('Email request: corridor light').querySelector('.my-task-due').textContent).toBe('SLA due today · 17:00')
    expect(row('Email request: corridor light').textContent).toContain('From an email request')
    expect(row('Email request: corridor light').querySelector('.my-task-priority')).toBeNull()
    expect(row('Booked visit').querySelector('.my-task-scheduling').textContent).toMatch(/^Appointment · .*09:00$/)
    expect(row('Booked visit').textContent).toContain('Assigned to you')
    expect(row('Booked visit').querySelector('.my-task-due').textContent).toBe('No deadline')
    // Rows only describe their task in Stage 1: nothing in the list is a button.
    expect(document.querySelectorAll('.my-tasks-list button')).toHaveLength(0)

    // Fel's panel sits in its own section below, closed, so nothing is read from Microsoft until the officer opens it.
    expect([todoHeader().textContent, todoHeader().getAttribute('aria-expanded')]).toEqual(['Microsoft To Do', 'false'])
    expect([document.querySelector('[data-testid="todo-panel"]'), todo.calls.length]).toEqual([null, 0])
    await click(todoHeader())
    expect(todoHeader().getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('.my-tasks-todo [data-testid="todo-panel"]')).not.toBeNull()
    expect(document.querySelector('.my-tasks-todo').textContent).toContain('Only an email task you send for planning becomes a SyncAI task.')
    // It gets the same props as before, and its Plan link still opens My Plan.
    const props = todo.calls.at(-1)
    expect([props.me, props.getToken, Object.keys(props).sort()]).toEqual([me, getToken, ['getToken', 'me', 'onOpenPlan']])
    props.onOpenPlan({ assignmentId: 't2' })
    expect(onOpenPlan).toHaveBeenCalledWith({ assignmentId: 't2' })
    // One read, signed in, and nothing else.
    expect(tasksCalls(calls)).toEqual([{ path: '/planning/tasks', method: 'GET', body: undefined, auth: 'Bearer token' }])
  })

  it('keeps the cards’ places, without numbers, while the list first loads', async () => {
    let release
    const late = new Promise((resolve) => { release = resolve })
    server(({ path, method }) => path === '/planning/tasks' && method === 'GET' && late.then(() => json(activePage())))
    await page()
    expect(document.querySelectorAll('.my-tasks-card-placeholder')).toHaveLength(4)
    expect(counters()).toEqual([])
    expect(document.querySelector('.my-tasks-summary').getAttribute('aria-busy')).toBe('true')
    expect(document.querySelector('.my-tasks-loading[role="status"]').textContent).toBe('Loading tasks')
    expect([count(), button('Add task').disabled]).toEqual(['', true])
    release()
    await until(() => rows().length === 4)
    expect(document.querySelectorAll('.my-tasks-card-placeholder')).toHaveLength(0)
    expect(document.querySelector('.my-tasks-summary').hasAttribute('aria-busy')).toBe(false)
    expect(counters().map(([, value]) => value)).toEqual(['4', '1', '1', '7'])
    expect([count(), button('Add task').disabled]).toEqual(['4 tasks', false])
  })

  it('narrows the list with the cards, search, filters and sort, in the page, without asking the server again', async () => {
    const calls = server()
    await page()
    await until(() => rows().length === 4)
    await click(counter('Overdue'))
    expect([titles(), count()]).toEqual([['Pump check'], '1 of 4 shown'])
    expect(counters().map(([, , pressed]) => pressed)).toEqual(['false', 'false', 'true', 'false'])
    await click(counter('Overdue'))
    expect([titles().length, counter('Active').getAttribute('aria-pressed')]).toEqual([4, 'true'])
    await click(counter('Due today'))
    expect(titles()).toEqual(['Email request: corridor light'])
    // Search on top of Due today matches nothing: the page says so and offers to clear.
    await setValue(await openSearch(), 'leak')
    expect([rows().length, count()]).toEqual([0, '0 of 4 shown'])
    expect(document.querySelector('.my-tasks-empty').textContent).toContain('No tasks match')
    await click(button('Clear filters'))
    expect([titles().length, searchBox().value, counter('Active').getAttribute('aria-pressed')]).toEqual([4, '', 'true'])
    await setValue(searchBox(), 'test-w1')
    expect(titles()).toEqual(['Write leak report'])
    await setValue(searchBox(), '')
    await openFilters()
    await setValue(control('Source'), 'assigned')
    expect(titles()).toEqual(['Pump check', 'Booked visit'])
    await setValue(control('Source'), '')
    await setValue(control('Priority'), 'none')
    expect(titles()).toEqual(['Email request: corridor light', 'Booked visit'])
    await setValue(control('Priority'), '')
    await setValue(control('Scheduling'), 'appointment')
    expect(titles()).toEqual(['Booked visit'])
    await setValue(control('Scheduling'), '')
    await setValue(control('Case'), 'case-1')
    expect(titles()).toEqual(['Write leak report'])
    await setValue(control('Case'), '')
    await chooseSort('Title')
    expect(titles()).toEqual(['Booked visit', 'Email request: corridor light', 'Pump check', 'Write leak report'])
    // Most effort left first; equal effort by deadline.
    await chooseSort('Most effort left')
    expect(titles()).toEqual(['Pump check', 'Booked visit', 'Email request: corridor light', 'Write leak report'])
    expect(count()).toBe('4 tasks')
    expect(tasksCalls(calls)).toHaveLength(1)
  })

  it('counts the filters in use on the Filters button, and clears them from the popover', async () => {
    server()
    await page()
    await until(() => rows().length === 4)
    expect([filtersButton().getAttribute('aria-label'), filtersButton().querySelector('.my-tasks-filters-count')]).toEqual(['Filters', null])
    await openFilters()
    expect(filtersSurface().getAttribute('aria-label')).toBe('Filters')
    expect([control('Show').value, button('Clear filters', filtersSurface()).disabled]).toEqual(['active', true])
    await setValue(control('Source'), 'added')
    await setValue(control('Priority'), 'High')
    expect([titles(), count()]).toEqual([['Write leak report'], '1 of 4 shown'])
    expect(filtersButton().getAttribute('aria-label')).toBe('Filters, 2 applied')
    expect(filtersButton().querySelector('.my-tasks-filters-count').textContent).toBe('2')
    // Search narrows the list too, but it is not behind the button, so the button does not count it.
    await setValue(await openSearch(), 'leak')
    expect([titles(), filtersButton().getAttribute('aria-label')]).toEqual([['Write leak report'], 'Filters, 2 applied'])
    await openFilters()
    await click(button('Clear filters', filtersSurface()))
    expect(searchBox().value).toBe('')
    expect([titles().length, control('Source').value, control('Priority').value]).toEqual([4, '', ''])
    expect([filtersButton().getAttribute('aria-label'), filtersButton().querySelector('.my-tasks-filters-count')]).toEqual(['Filters', null])
    expect(button('Clear filters', filtersSurface()).disabled).toBe(true)
  })

  it('sorts from the Sort menu, which names the order in use', async () => {
    server()
    await page()
    await until(() => rows().length === 4)
    expect(sortButton().getAttribute('aria-label')).toBe('Sort by Deadline')
    await click(sortButton())
    await until(() => sortItems().length === 4)
    expect(sortItems().map((item) => [item.textContent.trim(), item.getAttribute('aria-checked')]))
      .toEqual([['Deadline', 'true'], ['Priority', 'false'], ['Most effort left', 'false'], ['Title', 'false']])
    await click(sortItems().find((item) => item.textContent.trim() === 'Priority'))
    // Critical, then High, then no priority by deadline.
    expect(titles()).toEqual(['Pump check', 'Write leak report', 'Email request: corridor light', 'Booked visit'])
    expect(sortButton().getAttribute('aria-label')).toBe('Sort by Priority')
  })

  it('opens search from its button; Escape clears and closes it and returns to the button', async () => {
    server()
    await page()
    await until(() => rows().length === 4)
    expect([searchBox(), searchButton().getAttribute('aria-expanded')]).toEqual([null, 'false'])
    await click(searchButton())
    expect(document.activeElement).toBe(searchBox())
    expect([searchButton().getAttribute('aria-expanded'), searchButton().getAttribute('aria-controls')]).toEqual(['true', searchBox().id])
    expect(searchBox().placeholder).toBe('Title or case number')
    await setValue(searchBox(), 'pump')
    expect(titles()).toEqual(['Pump check'])
    // Its clear button empties it and leaves it open.
    await click(document.querySelector('button[aria-label="Clear search"]'))
    expect([searchBox().value, titles().length, document.activeElement === searchBox()]).toEqual(['', 4, true])
    expect(document.querySelector('button[aria-label="Clear search"]')).toBeNull()
    await setValue(searchBox(), 'pump')
    await press(searchBox(), 'Escape')
    expect([searchBox(), titles().length, document.activeElement === searchButton()]).toEqual([null, 4, true])
    expect(searchButton().getAttribute('aria-expanded')).toBe('false')
  })

  it('reads completed and cancelled tasks from the server, a page at a time, with the filters it applies', async () => {
    const pages = {
      '/planning/tasks?view=completed&limit=25': { tasks: [done('c1', 'Pump room report', '2100-04-04T08:00:00.000Z'), done('c2', 'Resident call', '2100-04-03T08:00:00.000Z')], nextCursor: 'next_1' },
      '/planning/tasks?view=completed&limit=25&cursor=next_1': { tasks: [done('c3', 'Notice drafted', '2100-04-02T08:00:00.000Z')], nextCursor: null },
      // Cancelled with effort left and its deadline passed: a finished task is not shown as overdue.
      '/planning/tasks?view=cancelled&limit=25': { tasks: [{ ...base, id: 'x1', title: 'Withdrawn inspection', deadline: '2100-04-01T01:00:00.000Z',
        cancelledAt: '2100-04-02T03:00:00.000Z', durationMinutes: 30, progress: progress(30, 30) }], nextCursor: null },
      '/planning/tasks?view=cancelled&limit=25&q=pump': { tasks: [], nextCursor: null },
    }
    const calls = server(({ path }) => pages[path] && json({ view: 'x', completedCount: 7, cancelledCount: 2, ...pages[path] }))
    await page()
    await until(() => rows().length === 4)
    await click(counter('Completed'))
    await until(() => rows().length === 2)
    expect([heading(), count()]).toEqual(['Completed tasks', '7 tasks'])
    await openFilters()
    expect([counter('Completed').getAttribute('aria-pressed'), counter('Active').getAttribute('aria-pressed'), control('Show').value])
      .toEqual(['true', 'false', 'completed'])
    expect(titles()).toEqual(['Pump room report', 'Resident call'])
    expect(rows().map((item) => item.dataset.tone)).toEqual(['completed', 'completed'])
    expect(row('Pump room report').querySelector('.my-task-finished').textContent).toMatch(/^Completed · .*16:00$/)
    expect(row('Pump room report').querySelector('.my-task-progress')).toBeNull()
    // History is newest first, so scheduling and sort do not apply to it.
    expect([control('Scheduling'), sortButton()]).toEqual([null, null])
    await click(button('Load more'))
    await until(() => rows().length === 3)
    expect(titles()).toEqual(['Pump room report', 'Resident call', 'Notice drafted'])
    expect(button('Load more')).toBeUndefined()
    await openFilters()
    await setValue(control('Show'), 'cancelled')
    await until(() => titles().join() === 'Withdrawn inspection')
    expect([heading(), count()]).toEqual(['Cancelled tasks', '2 tasks'])
    expect(row('Withdrawn inspection').querySelector('.my-task-due').textContent).toMatch(/^Due \S/)
    expect(row('Withdrawn inspection').querySelector('.my-task-due').dataset.state).toBe('later')
    expect(row('Withdrawn inspection').querySelector('.my-task-finished').textContent).toMatch(/^Cancelled · .*11:00$/)
    expect(row('Withdrawn inspection').textContent).not.toContain('min left')
    await setValue(await openSearch(), 'pump')
    await until(() => tasksCalls(calls).some(({ path }) => path === '/planning/tasks?view=cancelled&limit=25&q=pump'))
    await until(() => document.querySelector('.my-tasks-empty')?.textContent.includes('No tasks match'))
    // A filtered history list is paged, so its size is not known and no count is shown.
    expect(count()).toBe('')
    expect(tasksCalls(calls).map(({ path }) => path)).toEqual(['/planning/tasks', '/planning/tasks?view=completed&limit=25',
      '/planning/tasks?view=completed&limit=25&cursor=next_1', '/planning/tasks?view=cancelled&limit=25', '/planning/tasks?view=cancelled&limit=25&q=pump'])
    // The cards still describe the active tasks.
    expect(counter('Active').querySelector('.my-tasks-counter-value').textContent).toBe('4')
  })

  it('drops a Load more page that arrives after the filters changed', async () => {
    let release
    const late = new Promise((resolve) => { release = resolve })
    const pages = {
      '/planning/tasks?view=completed&limit=25': { tasks: [done('c1', 'Pump room report', '2100-04-04T08:00:00.000Z')], nextCursor: 'next_1' },
      '/planning/tasks?view=completed&limit=25&source=email': { tasks: [{ ...done('e1', 'Email request: lift button', '2100-04-04T09:00:00.000Z'), fromEmailImport: true }], nextCursor: null },
    }
    server(({ path }) => path === '/planning/tasks?view=completed&limit=25&cursor=next_1'
      ? late.then(() => json({ view: 'completed', tasks: [done('c2', 'Stale page task', '2100-04-03T08:00:00.000Z')], nextCursor: null, completedCount: 7, cancelledCount: 2 }))
      : pages[path] && json({ view: 'completed', completedCount: 7, cancelledCount: 2, ...pages[path] }))
    await page()
    await until(() => rows().length === 4)
    await click(counter('Completed'))
    await until(() => titles().join() === 'Pump room report')
    await click(button('Load more'))
    await openFilters()
    await setValue(control('Source'), 'email')
    await until(() => titles().join() === 'Email request: lift button')
    release()
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
    expect(titles()).toEqual(['Email request: lift button'])
  })

  it('shows an empty list, a load error with Try again, a refusal without it, and the safety cap', async () => {
    server(({ path }) => path === '/planning/tasks' && json(activePage({ tasks: [], completedCount: 0 })))
    await page()
    await until(() => document.querySelector('.my-tasks-empty'))
    expect(document.querySelector('.my-tasks-empty').textContent).toBe('No active tasks. Add one, or your manager will assign duties.')
    expect(counters().map(([, value]) => value)).toEqual(['0', '0', '0', '0'])
    expect(count()).toBe('0 tasks')
    act(() => root.unmount())

    let failures = 1
    const calls = server(({ path, method }) => path === '/planning/tasks' && method === 'GET' && failures-- > 0 && json({ message: 'Database unavailable' }, 500))
    await page()
    await until(() => document.querySelector('.fui-MessageBar'))
    expect(document.querySelector('.fui-MessageBar').textContent).toContain('Your tasks couldn’t be loaded.')
    expect(document.querySelector('.fui-MessageBar').textContent).not.toContain('Database unavailable')
    // No cards beside the error, not even their placeholders: zeros there would say there is nothing to do.
    expect([document.querySelector('.my-tasks-summary'), count()]).toEqual([null, ''])
    await click(button('Try again'))
    await until(() => rows().length === 4)
    expect(counters().map(([, value]) => value)).toEqual(['4', '1', '1', '7'])
    expect(tasksCalls(calls)).toHaveLength(2)
    act(() => root.unmount())

    server(({ path }) => path === '/planning/tasks' && json({ message: 'You do not have access to this.' }, 403))
    await page()
    await until(() => document.querySelector('.fui-MessageBar'))
    expect(document.querySelector('.fui-MessageBar').textContent).toContain('You don’t have access to this task list.')
    expect(button('Try again')).toBeUndefined()
    act(() => root.unmount())

    server(({ path }) => path === '/planning/tasks' && json(activePage({ truncated: true })))
    await page()
    await until(() => rows().length === 4)
    expect(document.querySelector('.fui-MessageBar').textContent).toBe('Only the first 4 active tasks, by deadline, are shown.')
    act(() => root.unmount())

    // One task is counted in the singular.
    server(({ path }) => path === '/planning/tasks' && json(activePage({ tasks: [TASKS[0]] })))
    await page()
    await until(() => rows().length === 1)
    expect(count()).toBe('1 task')
  })

  it('adds tasks with My Plan’s dialog and request, then reloads the list; a refusal stays in the dialog', async () => {
    let refuse = true
    let created = 0
    const calls = server(({ path, method }) => path === '/planning/tasks' && method === 'POST' && (refuse
      ? json({ message: 'You need an active team membership to add tasks to your plan.', code: 'task_team_required' }, 403)
      : created > 0 && json({ tasks: Array.from({ length: created }, (_, n) => ({ id: 'created-' + n })) }, 201)))
    await page()
    await until(() => rows().length === 4)
    await click(button('Add task', document.querySelector('.my-tasks-header')))
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog.querySelector('h2').textContent).toBe('Add task')
    await setValue(dialog.querySelector('[name="title"]'), 'Photograph ceiling stain')
    await setValue(dialog.querySelector('[name="category"]'), 'Inspection')
    await setValue(dialog.querySelector('[name="durationMinutes"]'), '30')
    await click(button('Add task', dialog))
    await until(() => document.querySelector('.assign-duty-error'))
    expect(document.querySelector('.assign-duty-error').textContent).toBe('You need an active team membership to add tasks to your plan.')
    expect(tasksCalls(calls).filter(({ method }) => method === 'GET')).toHaveLength(1)

    refuse = false
    await click(button('Add task', document.querySelector('[role="dialog"]')))
    await until(() => !document.querySelector('[role="dialog"]'))
    const posts = tasksCalls(calls).filter(({ method }) => method === 'POST')
    expect(posts).toHaveLength(2)
    expect([posts[1].path, posts[1].body.caseId, posts[1].body.tasks.map(({ title, category, durationMinutes }) => [title, category, durationMinutes])])
      .toEqual(['/planning/tasks', null, [['Photograph ceiling stain', 'Inspection', 30]]])
    await until(() => tasksCalls(calls).filter(({ method }) => method === 'GET').length === 2)
    expect(document.querySelector('.my-tasks-notice').textContent).toContain('Task added to your Unscheduled Tasks. Plan it in My Plan.')
    await click(document.querySelector('.my-tasks-notice button[aria-label="Dismiss"]'))
    expect(document.querySelector('.my-tasks-notice')).toBeNull()

    // A case breakdown creates several tasks at once; the notice counts what the server created.
    created = 3
    await click(button('Add task', document.querySelector('.my-tasks-header')))
    const again = document.querySelector('[role="dialog"]')
    await setValue(again.querySelector('[name="title"]'), 'Inspect affected area')
    await setValue(again.querySelector('[name="category"]'), 'Inspection')
    await setValue(again.querySelector('[name="durationMinutes"]'), '45')
    await click(button('Add task', again))
    await until(() => document.querySelector('.my-tasks-notice'))
    expect(document.querySelector('.my-tasks-notice').textContent).toContain('3 tasks added to your Unscheduled Tasks. Plan them in My Plan.')
  })

  it('speaks the portal’s four languages', async () => {
    server()
    await page({}, 'zh')
    await until(() => rows().length === 4)
    expect(document.querySelector('h1').textContent.trim()).toBe('我的任务')
    expect([heading(), count()]).toEqual(['进行中的任务', '4 项任务'])
    expect(counters().map(([label]) => label)).toEqual(['进行中', '今天到期', '已逾期', '已完成'])
    expect(row('Write leak report').textContent).toContain('由您添加')
    expect(row('Email request: corridor light').querySelector('.my-task-due').textContent).toBe('SLA 今天 17:00 到期')
    for (const [language, title, active, list, tasks] of [['ms', 'Tugasan saya', 'Aktif', 'Tugasan aktif', '4 tugasan'],
      ['ta', 'என் பணிகள்', 'செயலில்', 'செயலில் உள்ள பணிகள்', '4 பணிகள்']]) {
      act(() => root.unmount())
      await page({}, language)
      await until(() => rows().length === 4)
      expect([document.querySelector('h1').textContent.trim(), counters()[0][0], heading(), count()]).toEqual([title, active, list, tasks])
    }
  })
})

describe('My tasks in the portal', () => {
  const portal = (person) => show(<MemberPortal me={person} photo={null} chat={[[], () => {}]} tenantId="tenant-1" getToken={getToken}
    onSignOut={() => {}} onSwitchAccount={() => {}} />)
  const openTasks = () => click([...document.querySelectorAll('.portal-nav-item')].find((item) => item.textContent.includes('My tasks')))

  it('gives officers My Tasks, with the To Do panel in its own section', async () => {
    const calls = server()
    await portal(me)
    await openTasks()
    await until(() => rows().length === 4)
    expect(document.querySelector('[data-testid="todo-panel"]')).toBeNull()
    await click(document.querySelector('.my-tasks-page .my-tasks-todo button'))
    expect(document.querySelector('.my-tasks-page [data-testid="todo-panel"]')).not.toBeNull()
    expect(document.querySelector('.coming-soon')).toBeNull()
    expect(tasksCalls(calls).filter(({ method }) => method === 'GET').map(({ path }) => path)).toContain('/planning/tasks')
  })

  it('keeps the managers’ page exactly as it was, and never asks for an officer task list', async () => {
    const calls = server()
    await portal(manager)
    await openTasks()
    await until(() => document.querySelector('[data-testid="todo-panel"]'))
    expect(document.querySelector('.my-tasks-page')).toBeNull()
    expect(document.querySelector('h1').textContent).toContain('My tasks')
    expect(document.querySelector('.hero-badge').textContent).toBe('Coming soon')
    expect(document.querySelector('.coming-soon').textContent).toContain('Each task will be ranked by safety')
    expect(Object.keys(todo.calls.at(-1)).sort()).toEqual(['getToken', 'me', 'onOpenPlan'])
    expect(tasksCalls(calls)).toEqual([])
  })
})
