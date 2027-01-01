// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { ApiError } from '../../lib/api.js'
import AddTaskDialog from './AddTaskDialog.jsx'
import AssignDutyDialog from './AssignDutyDialog.jsx'
import DutyCasePicker from './DutyCasePicker.jsx'
import { linkableCase } from './planning.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// PR review of 30d2a82, 1 Jan 2027: both case pickers offer only the cases the server would accept for a new or changed link,
// keep an existing link to a case that became inactive, and show the server's refusal when a case changes after loading.
// Synthetic cases only: no real EMS data.
const at = '2099-12-01T02:00:00.000Z'
const kase = (id, title, values) => ({ id, number: `TEST-P${id.slice(-1)}`, title, ownerId: 'officer-1', deadline: null, ...values })
const cases = [
  kase('case-1', 'Open case', { stage: 'open' }),
  kase('case-2', 'Case in progress', { stage: 'in_progress' }),
  kase('case-3', 'Closed case', { stage: 'closed' }),
  kase('case-4', 'Cancelled case', { stage: 'cancelled', cancelledAt: at }),
  kase('case-5', 'Cancelled, time only', { stage: 'in_progress', cancelledAt: at }),
  kase('case-6', 'Cancelled, stage only', { stage: 'cancelled', cancelledAt: null }),
  kase('case-7', 'Archived case', { stage: 'open', archivedAt: at }),
]
// A linked case as a task or duty carries it: no cancellation or archive time.
const cancelledLink = { id: 'case-4', number: 'TEST-P4', title: 'Cancelled case', deadline: null, stage: 'cancelled' }
const cancelledRefusal = (noun) => new ApiError(409, { code: 'duty_case_cancelled', message: `This case was cancelled. Choose an open case to link to this ${noun}.` })
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let root
let node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
  root = null
  vi.unstubAllGlobals()
})
function stubCases() {
  const fetch = vi.fn(async () => json({ cases }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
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
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
// Fluent's Combobox opens on a key press, as when someone types, so send one before the text.
const type = async (input, text) => {
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: text.at(-1) ?? 'Backspace', bubbles: true })))
  await setValue(input, text)
}
const field = (name) => document.querySelector(`[name="${name}"]`)
const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
const click = (element) => act(async () => element.click())
const error = () => document.querySelector('.assign-duty-error')?.textContent ?? ''
const requested = (fetch) => fetch.mock.calls.map(([url]) => {
  const { pathname, search } = new URL(url, 'http://localhost')
  return pathname + search
})
// The case numbers a picker offers: the officer's search options, or the manager's select options.
const taskChoices = () => [...document.querySelectorAll('[role="option"]')].map((item) => item.textContent.split(' · ')[0])
const dutySelect = () => document.querySelector('.assign-duty-case select')
const dutyChoices = () => [...dutySelect().options].map((item) => item.value)

describe('Case pickers offer only cases a link may use', () => {
  it('applies the server’s rule: archived, cancelled (time or stage) and closed cases are left out', () => {
    expect(cases.filter(linkableCase).map(({ id }) => id)).toEqual(['case-1', 'case-2'])
    for (const stage of ['open', 'in_progress', 'pending_external', 'ready_for_closure']) expect(linkableCase({ stage })).toBe(true)
  })

  it('lists only active cases for an officer’s new task, from the same case list', async () => {
    const fetch = stubCases()
    await show(<AddTaskDialog categories={['Inspection']} getToken={async () => 'token'} onClose={() => {}} onSave={() => {}} />)
    await click(document.querySelector('input[type="radio"][value="case"]'))
    await until(() => document.querySelector('.add-task-case-search input'))
    // The same Case Action Centre list as before, with no extra filter, so its access rules still decide what comes back.
    expect(requested(fetch)).toEqual(['/api/cases'])
    await type(document.querySelector('.add-task-case-search input'), 'TEST')
    await until(() => taskChoices().length > 0)
    expect(taskChoices()).toEqual(['TEST-P1', 'TEST-P2'])
  })

  it('shows the server’s refusal when an officer’s chosen case was cancelled after the list loaded', async () => {
    stubCases()
    const onSave = vi.fn(async () => { throw cancelledRefusal('task') })
    await show(<AddTaskDialog categories={['Inspection']} prefill={{ caseId: 'case-1' }} getToken={async () => 'token'}
      onClose={() => {}} onSave={onSave} />)
    await until(() => document.querySelector('.add-task-case-details'))
    await setValue(field('title'), 'Inspect affected area')
    await setValue(field('category'), 'Inspection')
    await click(button('Add task'))
    expect(onSave.mock.calls.map(([body]) => body.caseId)).toEqual(['case-1'])
    expect(error()).toBe('This case was cancelled. Choose an open case to link to this task.')
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  const ownTask = { id: 'a-1', title: 'Inspect affected area', category: 'Inspection', durationMinutes: 30, priority: 'High', taskRevision: 2,
    linkedCase: cancelledLink }

  it('keeps an officer’s existing link to a case cancelled later, so other changes save without replacing it', async () => {
    stubCases()
    const onSave = vi.fn(async () => {})
    await show(<AddTaskDialog task={ownTask} categories={['Inspection']} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await until(() => document.querySelector('.add-task-case-details'))
    expect(document.querySelector('.add-task-case-search input').value).toBe('TEST-P4 · Cancelled case')
    expect(document.querySelector('.add-task-case-details').textContent).toMatch(/^TEST-P4Cancelled case/)
    await setValue(field('title'), 'Inspect void deck')
    await click(button('Save task'))
    expect(error()).toBe('')
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('caseId')
    expect(onSave.mock.calls[0][0]).toMatchObject({ title: 'Inspect void deck', priority: 'High', durationMinutes: 30 })
  })

  it('does not offer the cancelled case again, and moves the task to an active case when one is chosen', async () => {
    stubCases()
    const onSave = vi.fn(async () => {})
    await show(<AddTaskDialog task={ownTask} categories={['Inspection']} getToken={async () => 'token'} onClose={() => {}} onSave={onSave} />)
    await until(() => document.querySelector('.add-task-case-search input'))
    await type(document.querySelector('.add-task-case-search input'), 'TEST')
    await until(() => taskChoices().length > 0)
    expect(taskChoices()).toEqual(['TEST-P1', 'TEST-P2'])
    await click(document.querySelectorAll('[role="option"]')[1])
    await click(button('Save task'))
    expect(onSave.mock.calls.map(([body]) => body.caseId)).toEqual(['case-2'])
  })

  it('lists only active cases in the manager’s duty case picker', async () => {
    const fetch = stubCases()
    const onSelect = vi.fn()
    await show(<DutyCasePicker caseId={null} getToken={async () => 'token'} onSelect={onSelect} />)
    await until(() => dutySelect())
    expect(requested(fetch)).toEqual(['/api/cases'])
    expect(dutyChoices()).toEqual(['', 'case-1', 'case-2'])
    await setValue(dutySelect(), 'case-2')
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'case-2', number: 'TEST-P2' }), 'case-2')
  })

  it('keeps a duty’s existing link to a cancelled case on other edits, and shows the refusal for a newly chosen case', async () => {
    stubCases()
    const onSave = vi.fn(async () => {})
    // 12:30–13:00 SGT on a Monday, as in AssignDutyDialog.test.jsx.
    const duty = {
      id: 'duty-1', officerId: 'officer-1', title: 'Inspect damaged handrail', category: 'Inspection', type: 'fixed', durationMinutes: 30,
      startAt: '2099-12-21T04:30:00.000Z', endAt: '2099-12-21T05:00:00.000Z', fieldVisit: true, travelMinutes: 20, location: 'Block 120',
      linkedCase: cancelledLink,
    }
    await show(<AssignDutyDialog options={{ duty }} officers={[{ id: 'officer-1', name: 'Officer One' }]} categories={['Inspection']}
      priorityFactors={[]} getToken={async () => 'test-token'} onClose={() => {}} onSave={onSave} />)
    await until(() => dutySelect())
    // The current link stays selected; the other inactive cases are not offered.
    expect(dutySelect().value).toBe('case-4')
    expect(dutyChoices()).toEqual(['', 'case-4', 'case-1', 'case-2'])
    await setValue(field('title'), 'Inspect handrail again')
    await click(button('Save duty'))
    expect(error()).toBe('')
    expect(onSave).toHaveBeenCalledTimes(1)
    const [[saved, edit]] = onSave.mock.calls
    expect(saved).toBe(duty)
    expect(edit).toMatchObject({ title: 'Inspect handrail again' })
    expect(edit).not.toHaveProperty('caseId')
    expect(edit).not.toHaveProperty('previousCaseId')
    // Choosing an active case sends it, and a refusal from the server (the case cancelled meanwhile) is shown as it came.
    onSave.mockRejectedValueOnce(cancelledRefusal('duty'))
    await setValue(dutySelect(), 'case-1')
    await click(button('Save duty'))
    expect(onSave.mock.calls[1][1]).toMatchObject({ caseId: 'case-1', previousCaseId: 'case-4' })
    expect(error()).toBe('This case was cancelled. Choose an open case to link to this duty.')
  })
})
