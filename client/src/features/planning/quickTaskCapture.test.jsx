// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { ApiError } from '../../lib/api.js'
import { PreferencesProvider } from '../../lib/preferences.jsx'
import AddTaskDialog from './AddTaskDialog.jsx'
import DutyDetails from './DutyDetails.jsx'
import { effortLabel, initialTask, OWN_TASK_FIELDS, ownTaskPayload, ownTaskState } from './ownTasks.js'
import TeamCalendar from './TeamCalendar.jsx'
import UnscheduledTasks from './UnscheduledTasks.jsx'

vi.hoisted(() => {
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
vi.mock('./useOutlookEvents.js', () => ({ default: () => ({ phase: 'hidden' }) }))

// Phase 5A (A001 Quick Task Capture): an officer's own tasks and case breakdowns. Synthetic data only.
const categories = ['Inspection', 'Contractor', 'Admin']
const cases = [
  { id: 'case-1', number: 'TEST-W1', title: 'Water leakage at Block 118', stage: 'open', deadline: null, ownerId: 'officer-1' },
  { id: 'case-2', number: 'TEST-W2', title: 'Corridor lighting fault', stage: 'in_progress', deadline: '2100-04-09T09:00:00.000Z', ownerId: 'officer-1' },
  { id: 'case-3', number: 'TEST-X1', title: 'Closed case', stage: 'closed', deadline: null, ownerId: 'officer-1' },
]
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let root
let node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
  root = null
  vi.unstubAllGlobals()
})
async function show(element) {
  node = document.body.appendChild(document.createElement('div'))
  root = createRoot(node)
  await act(async () => root.render(<FluentProvider theme={webLightTheme}>{element}</FluentProvider>))
}
const until = async (condition) => {
  for (let tries = 0; tries < 100 && !condition(); tries++) await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(Boolean(condition())).toBe(true)
}
const setValue = (element, value) => act(async () => {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
// Fluent's Combobox opens on a key press, as when someone types, so send one before the text.
const type = async (input, text) => {
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: text.at(-1) ?? 'Backspace', bubbles: true })))
  await setValue(input, text)
}
const field = (name, scope = document) => scope.querySelector(`[name="${name}"]`)
const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
const click = (element) => act(async () => element.click())
const options = (scope = document) => scope.querySelector('details.assign-duty-section')
const error = () => document.querySelector('.assign-duty-error')?.textContent ?? ''
const fill = async (scope, { title, category, minutes }) => {
  await setValue(field('title', scope), title)
  await setValue(field('category', scope), category)
  if (minutes) await setValue(field('durationMinutes', scope), String(minutes))
}

describe('A001 task values', () => {
  it('sends only the fields an officer may set, invents nothing and reuses the duty checks', () => {
    const payload = ownTaskPayload({ ...initialTask(), title: 'Inspect affected area', category: 'Inspection', durationMinutes: '45' })
    expect(Object.keys(payload)).toEqual(OWN_TASK_FIELDS)
    expect(payload).toMatchObject({ title: 'Inspect affected area', durationMinutes: 45, priority: null, deadline: null, windowStart: null,
      windowEnd: null, splittable: false, minSegmentMinutes: null, fieldVisit: false, travelMinutes: 0 })
    for (const key of ['officerId', 'type', 'startAt', 'endAt', 'slaDue', 'factors', 'requiresOutlook', 'shareLocation', 'aiFixture']) {
      expect(payload).not.toHaveProperty(key)
    }
    const visit = ownTaskPayload({ ...initialTask(), title: 'Site check', category: 'Inspection', fieldVisit: true, travelMinutes: '20', splittable: true,
      deadline: '2100-04-05T17:00' })
    expect([visit.fieldVisit, visit.travelMinutes, visit.splittable, visit.deadline]).toEqual([true, 20, false, '2100-04-05T09:00:00.000Z'])
    expect(() => ownTaskPayload({ ...initialTask(), durationMinutes: 60, windowStart: '2100-04-05T10:00', windowEnd: '2100-04-05T10:30' }))
      .toThrow(/window must fit/)
    expect(() => ownTaskPayload({ ...initialTask(), splittable: true, minSegmentMinutes: '90' })).toThrow(/minimum segment/)
    expect([effortLabel(45), effortLabel(60), effortLabel(135), effortLabel(0)]).toEqual(['45 min', '1 h', '2 h 15 min', '0 min'])
  })

  it('lets the officer change only their own unscheduled task with no recorded progress, and says why not', () => {
    const own = { ownTask: 'own', taskRevision: 2, status: 'unscheduled', progress: { recorded: 0 } }
    expect(ownTaskState(own)).toEqual({ editable: true })
    expect(ownTaskState({ ...own, status: 'scheduled' }).reason).toMatch(/Return it to Unscheduled Tasks/)
    expect(ownTaskState({ ...own, progress: { recorded: 1 } }).reason).toMatch(/Work has been recorded/)
    expect(ownTaskState({ ...own, ownTask: null, taskRevision: null })).toBeNull()
    expect(ownTaskState({ ...own, ownTask: 'changed', taskRevision: null }))
      .toEqual({ editable: false, reason: 'Your manager has changed this task, so only they can edit or delete it now.' })
    expect(ownTaskState({ ...own, ownTask: 'other_team', taskRevision: null }).reason).toMatch(/while on another team, so it can no longer be edited/)
    expect(ownTaskState({ ...own, status: 'cancelled' })).toBeNull()
  })
})

describe('A001 Add task dialog', () => {
  it('adds one standalone task with the advanced options collapsed', async () => {
    const onSave = vi.fn(async () => {})
    await show(<AddTaskDialog categories={categories} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    expect(document.querySelector('[role="dialog"] h2').textContent).toBe('Add task')
    expect(document.querySelector('input[type="radio"][value="standalone"]').checked).toBe(true)
    expect(options().open).toBe(false)
    expect(options().querySelector('summary').textContent).toBe('More options')
    expect(button('Add another task for this case')).toBeUndefined()
    for (const name of ['title', 'category', 'durationMinutes']) expect(field(name).required).toBe(true)
    for (const name of ['priority', 'deadline', 'description']) expect(field(name).required).toBe(false)
    await fill(document, { title: 'Prepare inspection report', category: 'Admin', minutes: 45 })
    await setValue(field('priority'), 'High')
    await click(button('Add task'))
    expect(onSave).toHaveBeenCalledTimes(1)
    const [{ caseId, tasks }] = onSave.mock.calls[0]
    expect([caseId, tasks.length, tasks[0].title, tasks[0].durationMinutes, tasks[0].priority, tasks[0].deadline]).toEqual([null, 1, 'Prepare inspection report', 45, 'High', null])
  })

  it('opens More options for a window that does not fit, and saves nothing', async () => {
    const onSave = vi.fn()
    await show(<AddTaskDialog categories={categories} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await fill(document, { title: 'Meet contractor', category: 'Contractor', minutes: 60 })
    await setValue(field('windowStart'), '2100-04-05T10:00')
    await setValue(field('windowEnd'), '2100-04-05T10:30')
    await click(button('Add task'))
    expect(onSave).not.toHaveBeenCalled()
    expect(error()).toMatch(/window must fit/)
    expect(options().open).toBe(true)
    expect(field('title').value).toBe('Meet contractor')
  })

  it('links a task only to one of the officer’s own open cases, chosen by search', async () => {
    const fetch = vi.fn(async () => json({ cases }))
    vi.stubGlobal('fetch', fetch)
    const onSave = vi.fn(async () => {})
    await show(<AddTaskDialog categories={categories} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await click(document.querySelector('input[type="radio"][value="case"]'))
    await until(() => document.querySelector('.add-task-case-search input'))
    expect(new URL(fetch.mock.calls[0][0], 'http://localhost').pathname).toBe('/api/cases')
    // Saving before a case is chosen is refused: an empty search by the browser's required check, typed text by the dialog.
    await fill(document, { title: 'Inspect affected area', category: 'Inspection', minutes: 30 })
    const search = document.querySelector('.add-task-case-search input')
    expect(search.required).toBe(true)
    await click(button('Add task'))
    expect(onSave).not.toHaveBeenCalled()
    await type(search, 'leak')
    await click(button('Add task'))
    expect(error()).toMatch(/Choose one of your cases/)
    expect(onSave).not.toHaveBeenCalled()
    // The search lists the officer's open cases only, and filters them.
    await type(search, 'leak')
    await until(() => document.querySelectorAll('[role="option"]').length > 0)
    const listed = [...document.querySelectorAll('[role="option"]')].map((item) => item.textContent)
    expect(listed).toEqual(['TEST-W1 · Water leakage at Block 118Open'])
    await type(search, '')
    await until(() => document.querySelectorAll('[role="option"]').length === 2)
    expect([...document.querySelectorAll('[role="option"]')].some((item) => item.textContent.includes('Closed case'))).toBe(false)
    await click(document.querySelectorAll('[role="option"]')[0])
    await until(() => document.querySelector('.add-task-case-details'))
    expect(document.querySelector('.add-task-case-details').textContent).toMatch(/TEST-W1Water leakage at Block 118Open/)
    await click(button('Add task'))
    expect(onSave.mock.calls.map(([body]) => [body.caseId, body.tasks.length])).toEqual([['case-1', 1]])
  })

  it('breaks one of the officer’s own cases into several tasks, with the total effort, and saves them together', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ cases })))
    const onSave = vi.fn(async () => {})
    await show(<AddTaskDialog categories={categories} prefill={{ caseId: 'case-1' }} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await until(() => document.querySelector('.add-task-case-details'))
    await fill(document, { title: 'Inspect affected area', category: 'Inspection', minutes: 30 })
    // Two more tasks for the same case: each is its own card, and the total effort is shown.
    await click(button('Add another task for this case'))
    await click(button('Add another task for this case'))
    const cards = () => [...document.querySelectorAll('.add-task-card')]
    expect(cards().length).toBe(3)
    await fill(cards()[1], { title: 'Contact repair contractor', category: 'Contractor', minutes: 15 })
    await fill(cards()[2], { title: 'Conduct follow-up inspection', category: 'Inspection', minutes: 60 })
    expect(document.querySelector('.add-task-total').textContent).toBe('3 tasks · 1 h 45 min estimated in total')
    expect(cards().every((card) => !options(card).open)).toBe(true)
    // A server refusal naming one task opens that task's options; the drafts stay as they are.
    onSave.mockRejectedValueOnce(new ApiError(400, { code: 'invalid_duty', message: 'Task 3: The appointment window must fit.', taskIndex: 2 }))
    await click(button('Add 3 tasks'))
    expect(error()).toBe('Task 3: The appointment window must fit.')
    expect(options(cards()[2]).open).toBe(true)
    expect(options(cards()[0]).open).toBe(false)
    await click(button('Add 3 tasks'))
    const [{ caseId, tasks }] = onSave.mock.calls.at(-1)
    expect([caseId, tasks.map(({ title }) => title)]).toEqual(['case-1', ['Inspect affected area', 'Contact repair contractor', 'Conduct follow-up inspection']])
    // A draft can be removed again.
    await click(document.querySelector('button[aria-label="Remove task 2"]'))
    expect(cards().length).toBe(2)
    expect(button('Add 2 tasks')).toBeDefined()
  })

  it('opens editable drafts from a prefill, and takes only the fields an officer may set', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ cases })))
    const onSave = vi.fn(async () => {})
    const prefill = { caseId: 'case-1', drafts: [
      { title: 'Inspect affected area', category: 'Inspection', durationMinutes: 30, slaDue: '2100-04-05T09:00:00.000Z', officerId: 'someone' },
      { title: 'Identify source of leakage', category: 'Inspection', durationMinutes: 45 },
    ] }
    await show(<AddTaskDialog categories={categories} prefill={prefill} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await until(() => document.querySelector('.add-task-case-details'))
    const cards = [...document.querySelectorAll('.add-task-card')]
    expect(cards.map((card) => field('title', card).value)).toEqual(['Inspect affected area', 'Identify source of leakage'])
    await setValue(field('title', cards[1]), 'Find the leak source')
    await click(button('Add 2 tasks'))
    const [{ caseId, tasks }] = onSave.mock.calls[0]
    expect([caseId, tasks[1].title]).toEqual(['case-1', 'Find the leak source'])
    expect(tasks.every((item) => !('slaDue' in item) && !('officerId' in item))).toBe(true)
  })

  it('edits a task, sending a case only when the link changes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ cases })))
    const onSave = vi.fn(async () => {})
    const task = { id: 'a-1', title: 'Inspect affected area', category: 'Inspection', durationMinutes: 30, priority: 'High', taskRevision: 2,
      linkedCase: { id: 'case-1', number: 'TEST-W1', title: 'Water leakage at Block 118', stage: 'open' } }
    await show(<AddTaskDialog task={task} categories={categories} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    expect(document.querySelector('[role="dialog"] h2').textContent).toBe('Edit task')
    expect(document.querySelector('input[type="radio"][value="case"]').checked).toBe(true)
    await until(() => document.querySelector('.add-task-case-details'))
    expect(button('Add another task for this case')).toBeUndefined()
    await setValue(field('title'), 'Inspect void deck')
    await click(button('Save task'))
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('caseId')
    expect(onSave.mock.calls[0][0]).toMatchObject({ title: 'Inspect void deck', priority: 'High', durationMinutes: 30 })
    await click(document.querySelector('input[type="radio"][value="standalone"]'))
    await click(button('Save task'))
    expect(onSave.mock.calls[1][0].caseId).toBeNull()
  })
})

describe('A001 task details and backlog', () => {
  const formatTime = (value) => value
  const own = { id: 'a-1', title: 'Prepare inspection report', category: 'Admin', officerName: 'Officer One', status: 'unscheduled',
    type: 'flexible', durationMinutes: 45, addedByOfficer: true, ownTask: 'own', taskRevision: 1, canManage: false, progress: { recorded: 0, unscheduledMinutes: 45 },
    linkedCase: { id: 'case-1', number: 'TEST-W1', title: 'Water leakage at Block 118', stage: 'open' } }
  const details = (duty, handlers = {}) => show(<DutyDetails duty={duty} priorityFactors={[]} formatTime={formatTime} onClose={() => {}}
    onEdit={vi.fn()} onCancel={vi.fn()} onEditTask={handlers.edit ?? vi.fn()} onDeleteTask={handlers.remove ?? vi.fn(async () => {})} />)

  it('offers Edit task and Delete task on the officer’s own unscheduled task', async () => {
    const edit = vi.fn()
    const remove = vi.fn(async () => {})
    await details(own, { edit, remove })
    expect(document.querySelector('.planning-added-by').textContent).toBe('Added by you')
    expect(document.querySelector('.planning-details').textContent).toMatch(/Linked caseTEST-W1 · Water leakage at Block 118/)
    expect([button('Edit duty'), button('Cancel duty')]).toEqual([undefined, undefined])
    await click(button('Edit task'))
    expect(edit).toHaveBeenCalledWith(own)
    await click(button('Delete task'))
    expect(document.querySelector('[role="dialog"]').textContent).toMatch(/Its record is kept, and a linked case is not changed/)
    await click([...document.querySelectorAll('button')].filter((item) => item.textContent === 'Delete task').at(-1))
    expect(remove).toHaveBeenCalledWith(own)
  })

  it('explains why a scheduled or recorded task cannot be changed, and never offers it for a manager’s duty', async () => {
    await details({ ...own, status: 'scheduled' })
    expect(button('Edit task')).toBeUndefined()
    expect(document.querySelector('.assign-duty-note').textContent).toMatch(/Return it to Unscheduled Tasks/)
    act(() => root.unmount())
    node.remove()
    await details({ ...own, ownTask: null, taskRevision: null, addedByOfficer: false })
    expect([button('Edit task'), button('Delete task'), document.querySelector('.planning-added-by')]).toEqual([undefined, undefined, null])
  })

  it('tells the officer why a task they added is no longer theirs to change once their manager has changed it', async () => {
    await details({ ...own, ownTask: 'changed', taskRevision: null })
    expect([button('Edit task'), button('Delete task'), button('Edit duty')]).toEqual([undefined, undefined, undefined])
    expect(document.querySelector('.planning-added-by').textContent).toBe('Added by you')
    expect(document.querySelector('.assign-duty-note').textContent).toBe('Your manager has changed this task, so only they can edit or delete it now.')
  })

  it('shows a manager the officer’s task as added by the officer, with their usual actions', async () => {
    await details({ ...own, ownTask: null, taskRevision: null, canManage: true, revision: 1 })
    expect(document.querySelector('.planning-added-by').textContent).toBe('Added by officer')
    expect([Boolean(button('Edit duty')), Boolean(button('Cancel duty')), button('Edit task')]).toEqual([true, true, undefined])
  })

  it('shows the linked case on backlog items and filters them by case', async () => {
    const tasks = [own, { ...own, id: 'a-2', title: 'Contact repair contractor' },
      { ...own, id: 'a-3', title: 'Standalone task', linkedCase: null, addedByOfficer: false, ownTask: null, taskRevision: null }]
    await show(<UnscheduledTasks wide open onClose={() => {}} tasks={tasks} loading={false} error={null} filtered={false} viewDuty={() => {}}
      mine priorityFactors={[]} deadlineLabel={(value) => value} now={new Date('2100-04-01T00:00:00Z')} canDrag={false} />)
    const titles = () => [...document.querySelectorAll('.planning-task strong')].map((item) => item.textContent)
    expect(titles()).toEqual(['Prepare inspection report', 'Contact repair contractor', 'Standalone task'])
    expect([...document.querySelectorAll('.planning-task-case')].map((item) => item.textContent)).toEqual(['Case TEST-W1', 'Case TEST-W1'])
    expect(document.querySelectorAll('.planning-task-added').length).toBe(2)
    const filter = document.querySelector('.planning-backlog-filter select')
    expect([...filter.options].map((option) => option.textContent)).toEqual(['All tasks', 'TEST-W1 · Water leakage at Block 118'])
    await setValue(filter, 'case-1')
    expect(titles()).toEqual(['Prepare inspection report', 'Contact repair contractor'])
    await setValue(filter, '')
    expect(titles().length).toBe(3)
  })
})

describe('A001 in My Plan', () => {
  const officer = { id: 'officer-1', role: 'member', status: 'active', name: 'Officer One', teams: [{ kind: 'member' }] }
  const manager = { id: 'manager-1', role: 'manager', status: 'active', name: 'Manager One', teams: [{ kind: 'manager' }] }
  const preferences = { days: [1, 2, 3, 4, 5], workStart: '08:30', workEnd: '17:30', lunchStart: '12:30', lunchEnd: '13:30', lunchByDay: {}, focus: [], maxMinutes: 480 }
  let calendar
  let posted
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2100-04-05T00:00:00.000Z'))
    posted = []
    calendar = { officers: [officer], fixedHistory: [], conflicts: [], recordedTravel: [], bookingTravel: [], exceptions: [], accepted: [],
      priorityFactors: [], categories, assignments: [] }
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      const { pathname } = new URL(url, 'http://localhost')
      if (pathname.endsWith('/planning/tasks') && init.method === 'POST') {
        const body = JSON.parse(init.body)
        posted.push(body)
        calendar.assignments.push(...body.tasks.map((item, index) => ({ ...item, id: 'new-' + index, officerId: officer.id, officerName: 'Officer One',
          type: 'flexible', status: 'unscheduled', addedByOfficer: true, ownTask: 'own', taskRevision: 1, canManage: false, linkedCase: null })))
        return json({ tasks: body.tasks.map((_, index) => ({ id: 'new-' + index, revision: 1 })) }, 201)
      }
      if (pathname.endsWith('/planning/preferences')) return json(preferences)
      if (pathname.endsWith('/planning/drafts')) return json({ draft: null })
      if (pathname.endsWith('/planning/calendar')) return json(calendar)
      if (pathname.endsWith('/planning/availability')) return json({ workload: { days: [], period: {}, outlookStatus: 'unknown', proposal: null } })
      throw new Error('Unexpected request ' + pathname)
    }))
  })
  afterEach(() => vi.useRealTimers())
  const page = (me) => show(<PreferencesProvider><TeamCalendar me={me} getToken={async () => 'test-token'} /></PreferencesProvider>)

  it('gives officers Add task in the header, adds the task and shows it in Unscheduled Tasks', async () => {
    await page(officer)
    await until(() => button('Add task'))
    expect(button('Assign duty')).toBeUndefined()
    await click(button('Add task'))
    await until(() => document.querySelector('[role="dialog"]'))
    await fill(document, { title: 'Prepare inspection report', category: 'Admin', minutes: 45 })
    await click([...document.querySelectorAll('[role="dialog"] button')].find((item) => item.textContent === 'Add task'))
    await until(() => document.querySelector('.planning-messages')?.textContent.includes('Task added to your Unscheduled Tasks.'))
    expect(posted).toEqual([{ caseId: null, tasks: [expect.objectContaining({ title: 'Prepare inspection report', category: 'Admin', durationMinutes: 45 })] }])
    await until(() => [...document.querySelectorAll('.planning-task strong')].some((item) => item.textContent === 'Prepare inspection report'))
    expect(document.querySelector('.planning-task-added').textContent).toBe('Added by you')
  })

  it('keeps Assign duty for managers and gives them no Add task', async () => {
    calendar.officers = [manager, officer]
    await page(manager)
    await until(() => button('Assign duty'))
    expect(button('Add task')).toBeUndefined()
  })
})
