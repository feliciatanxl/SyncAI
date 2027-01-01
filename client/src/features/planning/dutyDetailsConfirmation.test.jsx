// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import DutyDetails from './DutyDetails.jsx'

// PR review (1 Jan 2027): the Cancel duty and Delete task buttons are replaced by a question, so focus moves to the
// question instead of being lost, and Escape still closes the dialog from there. Synthetic data only.
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const formatTime = (value) => value
const own = { id: 'a-1', title: 'Prepare inspection report', category: 'Admin', officerName: 'Officer One', status: 'unscheduled',
  type: 'flexible', durationMinutes: 45, addedByOfficer: true, ownTask: 'own', taskRevision: 1, canManage: false,
  progress: { recorded: 0, unscheduledMinutes: 45 } }
const assigned = { ...own, id: 'a-2', title: 'Inspect void deck', addedByOfficer: false, ownTask: null, taskRevision: null, canManage: true, revision: 1 }

let root
let node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
  root = null
})
async function details(duty, handlers) {
  node = document.body.appendChild(document.createElement('div'))
  root = createRoot(node)
  await act(async () => root.render(<FluentProvider theme={webLightTheme}><DutyDetails duty={duty} priorityFactors={[]} formatTime={formatTime}
    onClose={handlers.close ?? (() => {})} onEdit={vi.fn()} onCancel={handlers.cancel} onEditTask={vi.fn()} onDeleteTask={handlers.remove} /></FluentProvider>))
}
const buttons = (label) => [...document.querySelectorAll('button')].filter((item) => item.textContent === label)
const click = (element) => act(async () => element.click())
const question = () => document.querySelector('.planning-duty-confirm')

describe('PR review: confirmation focus in the duty details', () => {
  it('moves focus to the question when an officer asks to delete their task, and keeps it working', async () => {
    const remove = vi.fn(async () => {})
    await details(own, { cancel: vi.fn(), remove })
    await click(buttons('Delete task')[0])
    expect(question().textContent).toMatch(/^Delete this task\?/)
    expect(document.activeElement).toBe(question())
    // Keep task takes the question away and brings back the button.
    await click(buttons('Keep task')[0])
    expect([question(), buttons('Delete task').length]).toEqual([null, 1])
    await click(buttons('Delete task')[0])
    expect(document.activeElement).toBe(question())
    await click(buttons('Delete task').at(-1))
    expect(remove).toHaveBeenCalledWith(own)
  })

  it('moves focus to the question when a manager asks to cancel a duty', async () => {
    const cancel = vi.fn(async () => {})
    await details(assigned, { cancel, remove: vi.fn() })
    await click(buttons('Cancel duty')[0])
    expect(question().textContent).toMatch(/^Cancel this assignment\?/)
    expect(document.activeElement).toBe(question())
    await click(buttons('Confirm cancellation')[0])
    expect(cancel).toHaveBeenCalledWith(assigned)
  })

  it('closes the dialog with Escape from the question, without cancelling or deleting anything', async () => {
    const close = vi.fn()
    const remove = vi.fn(async () => {})
    await details(own, { cancel: vi.fn(), remove, close })
    await click(buttons('Delete task')[0])
    expect(document.activeElement).toBe(question())
    await act(async () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(close).toHaveBeenCalledTimes(1)
    expect(remove).not.toHaveBeenCalled()
  })
})
