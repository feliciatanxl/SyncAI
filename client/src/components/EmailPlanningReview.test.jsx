// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { ApiError, apiRequest } from '../lib/api.js'
import { getTaskDetails } from '../lib/graph.js'
import { PreferencesContext } from '../lib/i18n.js'
import { EmailImportQueue, EmailImportReview } from './EmailPlanningReview.jsx'
import MicrosoftTaskDetails from './MicrosoftTaskDetails.jsx'

vi.mock('../lib/api.js', { spy: true })
vi.mock('../lib/graph.js', { spy: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Synthetic request only: no real EMS or Microsoft data.
const request = {
  id: 'request-1', officerName: 'Officer One', submittedAt: '2099-12-01T01:00:00.000Z', facts: { issue: 'Loose staircase handrail.' },
  duplicateReview: { officer: { decision: 'no_matches', justification: '', candidates: [] } },
  reviewed: { officerId: 'officer-1', title: 'Inspect damaged handrail', description: 'Initial inspection', category: 'Inspection', durationMinutes: 45,
    type: 'flexible', fieldVisit: true, travelMinutes: 20, location: 'Block 120, Level 3', priority: 'Medium', factors: {} },
}
const relatedDuty = { id: 'duty-1', kind: 'duty', title: 'Existing handrail inspection', status: 'unscheduled', location: 'Block 120, Level 3', reasons: ['Related asset or issue: handrail'] }
const getToken = async () => 'test-token'

let root, node, matches, rejectResponses, calls
beforeEach(() => {
  matches = []
  rejectResponses = []
  calls = []
  apiRequest.mockReset()
  apiRequest.mockImplementation(async (path, options = {}) => {
    calls.push({ path, method: options.method ?? 'GET', body: options.body })
    if (path === '/planning/email-imports') return { imports: [request] }
    if (path.endsWith('/duplicates')) return { matches, reviewToken: 'token-1', ai: [] }
    if (path.endsWith('/reject')) {
      const next = rejectResponses.shift()
      if (typeof next === 'function') return next()
      if (next instanceof Error) throw next
      return next ?? { id: request.id, rejected: true }
    }
    throw new Error('Unexpected request ' + path)
  })
})
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
})

async function render(element) {
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root.render(<PreferencesContext.Provider value={{ language: 'en' }}><FluentProvider theme={webLightTheme}>{element}</FluentProvider></PreferencesContext.Provider>))
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label)
const click = async (target) => {
  expect(target).toBeTruthy()
  await act(async () => target.click())
  await settle()
}
const setValue = async (element, value) => {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const rejectDialog = () => [...document.querySelectorAll('.todo-reject-dialog')].at(-1)
const reasonBox = () => rejectDialog().querySelector('textarea')
const rejectCalls = () => calls.filter(({ path }) => path.endsWith('/reject'))

async function openReview() {
  await render(<EmailImportQueue getToken={getToken} />)
  await settle()
  await click(button('Review'))
  await settle()
}

describe('Manager rejection of email duty requests', () => {
  it('rejects for an operational reason without needing valid duty details', async () => {
    await openReview()
    await setValue(document.querySelector('input[name="durationMinutes"]'), '')
    expect(button('Reject duplicate')).toBeUndefined()
    await click(button('Reject…'))
    expect(rejectDialog().textContent).toContain('Reject email duty request')
    expect(rejectDialog().querySelector('[role="radiogroup"]')).toBeNull()
    expect(button('Reject request').disabled).toBe(true)
    await setValue(reasonBox(), '   \n  ')
    expect(button('Reject request').disabled).toBe(true)
    expect(rejectDialog().textContent).toContain('Enter a reason for the officer.')
    const reason = "Not within this team's maintenance scope."
    await setValue(reasonBox(), reason)
    expect(rejectDialog().textContent).toContain(`${reason.length}/500 characters`)
    expect(reasonBox().maxLength).toBe(500)
    await click(button('Reject request'))
    expect(rejectCalls()).toEqual([{ path: '/planning/email-imports/request-1/reject', method: 'POST', body: { rejection: { type: 'general', reason } } }])
    expect(rejectDialog()).toBeUndefined()
    expect(document.querySelector('input[name="title"]')).toBeNull()
    expect(node.textContent).toContain('No pending email duty requests.')
    expect(node.textContent).toContain('Request rejected. The officer can see your reason.')
    expect(document.activeElement.textContent).toBe('Email duty requests')
  })

  it('keeps the form values and the typed reason when the rejection dialog closes, and returns focus', async () => {
    await openReview()
    await setValue(document.querySelector('input[name="title"]'), 'Edited by manager')
    const trigger = button('Reject…')
    await click(trigger)
    await setValue(reasonBox(), 'Outside the agreed scope.')
    await click(button('Back'))
    expect(rejectDialog()).toBeUndefined()
    expect(rejectCalls()).toHaveLength(0)
    expect(document.activeElement).toBe(trigger)
    expect(document.querySelector('input[name="title"]').value).toBe('Edited by manager')
    await click(button('Reject…'))
    expect(reasonBox().value).toBe('Outside the agreed scope.')
  })

  it('prevents double submission and keeps the typed reason when a request fails', async () => {
    let fail
    rejectResponses.push(() => new Promise((_resolve, reject) => { fail = reject }))
    await openReview()
    await click(button('Reject…'))
    await setValue(reasonBox(), 'Outside the agreed scope.')
    const confirm = button('Reject request')
    await act(async () => { confirm.click(); confirm.click() })
    expect(rejectCalls()).toHaveLength(1)
    expect(button('Rejecting…').disabled).toBe(true)
    expect(button('Back').disabled).toBe(true)
    await act(async () => fail(new ApiError(503, { message: 'Email duty import is temporarily unavailable. Retry shortly.' })))
    await settle()
    expect(rejectDialog().textContent).toContain('Email duty import is temporarily unavailable. Retry shortly.')
    expect(reasonBox().value).toBe('Outside the agreed scope.')
    expect(document.querySelector('input[name="title"]')).toBeTruthy()
    await click(button('Reject request'))
    expect(rejectCalls()).toHaveLength(2)
    expect(node.textContent).toContain('No pending email duty requests.')
  })

  it('offers duplicate rejection only while the review is current, and refreshes a stale review without losing the rationale', async () => {
    matches = [relatedDuty]
    await openReview()
    await click(button('Reject…'))
    const options = rejectDialog().querySelectorAll('[role="radiogroup"] input[type="radio"]')
    expect([...options].map((option) => option.closest('.fui-Radio').textContent)).toEqual(['Operational reason', 'Duplicate of a related duty'])
    expect(options[0].checked).toBe(true)
    await click(options[1])
    expect(rejectDialog().textContent).toContain('Duplicate rationale')
    await setValue(reasonBox(), 'Already covered by the existing inspection.')
    rejectResponses.push(new ApiError(409, { code: 'duplicate_review_required', message: 'Review the potential related duties.',
      matches: [relatedDuty, { ...relatedDuty, id: 'duty-2' }], reviewToken: 'token-2' }))
    await click(button('Reject request'))
    expect(rejectDialog().textContent).toContain('Related duties changed.')
    expect(reasonBox().value).toBe('Already covered by the existing inspection.')
    expect(document.querySelector('input[name="title"]')).toBeTruthy()
    expect(node.textContent).not.toContain('No pending email duty requests.')
    await click(button('Reject request'))
    const [, retry] = rejectCalls()
    expect(retry.body.duplicateReview).toEqual({ reviewToken: 'token-2', justification: 'Already covered by the existing inspection.' })
    expect(retry.body).toMatchObject({ title: request.reviewed.title, location: request.reviewed.location, category: 'Inspection' })
    expect(retry.body.rejection).toBeUndefined()
    expect(node.textContent).toContain('Request rejected as a duplicate. The officer can see your rationale.')
  })

  it('hides the duplicate option when the review is out of date or the duty details are incomplete', async () => {
    matches = [relatedDuty]
    await openReview()
    await setValue(document.querySelector('input[name="durationMinutes"]'), '')
    await click(button('Reject…'))
    expect(rejectDialog().querySelector('[role="radiogroup"]')).toBeNull()
    expect(rejectDialog().textContent).toContain('To reject as a duplicate, complete the required duty details first.')
    await click(button('Back'))
    await setValue(document.querySelector('input[name="durationMinutes"]'), '45')
    await setValue(document.querySelector('input[name="title"]'), 'A different handrail issue')
    await click(button('Reject…'))
    expect(rejectDialog().querySelector('[role="radiogroup"]')).toBeNull()
    expect(rejectDialog().textContent).toContain('Check for related duties again to reject as a duplicate.')
  })

  it.each([
    [new ApiError(409, { code: 'import_decided', message: 'This request has already been decided.' }), 'A decision was already recorded for this request'],
    [new ApiError(409, { code: 'import_approved', message: 'This request has already been approved.' }), 'A decision was already recorded for this request'],
    [new ApiError(404, { code: 'assignment_not_found', message: 'Duty assignment not found.' }), 'This request is no longer available to you'],
  ])('removes a request that was already decided or is no longer available (%#)', async (failure, message) => {
    rejectResponses.push(failure)
    await openReview()
    await click(button('Reject…'))
    await setValue(reasonBox(), 'Outside the agreed scope.')
    await click(button('Reject request'))
    expect(rejectDialog()).toBeUndefined()
    expect(node.textContent).toContain('No pending email duty requests.')
    expect(node.textContent).toContain(message)
  })

  it('keeps the officer submission dialog free of manager actions', async () => {
    await render(<EmailImportReview data={{ listId: 'list', id: 'task' }} extracted={{ fields: {} }} me={{ id: 'officer-1', displayName: 'Officer One' }}
      getToken={getToken} tokenFor={() => async () => 'graph'} onClose={() => {}} onSubmitted={() => {}} />)
    expect(button('Submit for manager approval')).toBeTruthy()
    expect(button('Reject…')).toBeUndefined()
  })
})

describe('Officer view of an email duty request', () => {
  const content = 'Message ID: synthetic-message-001\nSubject: [SyncAI-Test] Damaged handrail at Block 120\nSender: synthetic@example.test\nReceived: 2026-12-14T04:00:00Z\n\nEmail Body:\nIssue: Loose and damaged staircase handrail.\nLocation: Block 120, Level 3.'
  const reason = '<img src=x onerror="alert(1)"> Not within scope.\nRaise it with the estate office.'
  async function openTask(status) {
    vi.mocked(getTaskDetails).mockResolvedValue({ id: 'task-1', listId: 'list-1', title: 'Damaged handrail at Block 120', body: { content, contentType: 'text' }, modifiedAt: new Date('2026-12-14T04:02:00Z') })
    apiRequest.mockImplementation(async (path) => {
      if (path.startsWith('/planning/email-imports/status?')) return { import: status }
      if (path === '/task-intelligence/ai-fixtures') return { fixtures: [] }
      throw new Error('Unexpected request ' + path)
    })
    await render(<MicrosoftTaskDetails task={{ id: 'task-1', title: 'Damaged handrail at Block 120' }} listId="list-1" listName="Tasks" me={{ id: 'officer-1', role: 'member' }}
      tokenFor={() => async () => 'graph-token'} getToken={getToken} onOpenPlan={() => {}} onClose={() => {}} />)
    await settle()
    await settle()
    return document.querySelector('.todo-detail-actions')
  }
  const base = { id: 'request-1', imported: false, duplicateDecision: 'no_matches', rejected: false, rejectionType: null, rejectionReason: null, rejectedAt: null, assignmentId: null, startAt: null }

  it.each([
    [{ ...base, rejected: true, rejectionType: 'general', rejectionReason: reason, rejectedAt: '2099-12-01T02:00:00.000Z' }, 'Rejected by manager'],
    [{ ...base, duplicateDecision: 'continue_as_new', rejected: true, rejectionType: 'duplicate', rejectionReason: reason, rejectedAt: '2099-12-01T02:00:00.000Z' }, 'Rejected as duplicate'],
  ])('shows the decision and the reason as plain text, again after the task is reopened (%#)', async (status, label) => {
    for (const attempt of [1, 2]) {
      const actions = await openTask(status)
      expect(actions.querySelector('.fui-Badge').textContent).toBe(label)
      const caption = actions.querySelector('.todo-rejection-reason')
      expect(caption.textContent).toBe('Manager reason: ' + reason)
      expect(actions.querySelector('img')).toBeNull()
      expect(button('Add to My Plan')).toBeUndefined()
      expect(actions.textContent).not.toContain('No potential related duties found')
      expect(apiRequest.mock.calls.filter(([path]) => path.startsWith('/planning/email-imports/status?'))).toHaveLength(attempt)
      act(() => root.unmount())
      node.remove()
      root = null
    }
  })

  it('distinguishes a pending request from an imported one', async () => {
    let actions = await openTask(base)
    expect(actions.querySelector('.fui-Badge').textContent).toBe('Pending manager review')
    expect(actions.querySelector('.todo-rejection-reason')).toBeNull()
    act(() => root.unmount())
    node.remove()
    actions = await openTask({ ...base, imported: true, assignmentId: 'assignment-1', startAt: null })
    expect(actions.querySelector('.fui-Badge').textContent).toBe('Imported to My Plan')
    expect(button('Open duty in My Plan')).toBeTruthy()
  })
})
