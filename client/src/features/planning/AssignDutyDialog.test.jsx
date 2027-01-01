// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { ApiError } from '../../lib/api.js'
import AssignDutyDialog from './AssignDutyDialog.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// Synthetic duty only: no real EMS data. 12:30–13:00 SGT on a Monday.
const duty = {
  id: 'duty-1', officerId: 'officer-1', title: 'Inspect damaged handrail', category: 'Inspection', type: 'fixed', durationMinutes: 30,
  startAt: '2099-12-21T04:30:00.000Z', endAt: '2099-12-21T05:00:00.000Z', fieldVisit: true, travelMinutes: 20, location: 'Block 120',
}
const lunch = { code: 'lunch', message: 'This time overlaps the officer’s lunch break (12:00–13:00).' }
const travel = { code: 'travel_gap', message: 'There isn’t 20 minutes of free working time immediately before this field visit for travel.' }

let root, node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
})

async function render(onSave) {
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root.render(<FluentProvider theme={webLightTheme}>
    <AssignDutyDialog options={{ duty }} officers={[{ id: 'officer-1', name: 'Officer One' }]} categories={['Inspection']}
      priorityFactors={[]} getToken={async () => 'test-token'} onClose={() => {}} onSave={onSave} />
  </FluentProvider>))
}
const save = () => act(async () => {
  [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === 'Save duty').click()
})
const section = (title) => [...document.querySelectorAll('details.assign-duty-section')]
  .find((item) => item.querySelector('.assign-duty-section-title').textContent === title)
const value = (name) => document.querySelector(`[name="${name}"]`).value
const error = () => document.querySelector('.assign-duty-error')

describe('Assign Duty booking refusals (Phase 3D.2 Batch 4A)', () => {
  it('lists every conflict, opens the sections they concern and keeps the entered values', async () => {
    const onSave = vi.fn(async () => {
      throw new ApiError(409, { code: 'lunch', message: `${lunch.message} ${travel.message}`, conflicts: [lunch, travel] })
    })
    await render(onSave)
    expect(section('Work location and travel').open).toBe(false)
    expect(document.querySelector('.assign-duty-note').textContent).toMatch(/Outlook calendar can’t be checked from your account/)
    await save()
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(error().textContent).toMatch(/doesn’t fit the officer’s availability/)
    expect([...error().querySelectorAll('.assign-duty-conflicts li')].map((item) => item.textContent)).toEqual([lunch.message, travel.message])
    expect(section('Scheduling constraints').open).toBe(true)
    expect(section('Work location and travel').open).toBe(true)
    expect([value('title'), value('startAt'), value('endAt'), value('travelMinutes'), value('location')])
      .toEqual(['Inspect damaged handrail', '2099-12-21T12:30', '2099-12-21T13:00', '20', 'Block 120'])
  })

  it('shows a single refusal as plain text and leaves unrelated sections closed', async () => {
    await render(async () => { throw new ApiError(409, { code: 'daily_limit', message: 'Over the daily limit.', conflicts: [{ code: 'daily_limit', message: 'Over the daily limit.' }] }) })
    await save()
    expect(error().textContent).toBe('Over the daily limit.')
    expect(error().querySelector('.assign-duty-conflicts')).toBeNull()
    expect(section('Scheduling constraints').open).toBe(true)
    expect(section('Work location and travel').open).toBe(false)
  })
})

// Phase 3D.2 Sub-batch 4B (F-51): a manager's account can't read the officer's Outlook, so the form no longer offers an
// Outlook requirement that could never be met. The time can become an appointment window the officer schedules against
// their own verified Outlook instead.
describe('Assign Duty Outlook verification (Phase 3D.2 Sub-batch 4B, F-51)', () => {
  const renderWith = async (options, onSave = vi.fn(async () => {})) => {
    node = document.createElement('div')
    document.body.append(node)
    root = createRoot(node)
    await act(async () => root.render(<FluentProvider theme={webLightTheme}>
      <AssignDutyDialog options={options} officers={[{ id: 'officer-1', name: 'Officer One' }]} categories={['Inspection']}
        priorityFactors={[]} getToken={async () => 'test-token'} onClose={() => {}} onSave={onSave} />
    </FluentProvider>))
    return onSave
  }
  const click = (label) => act(async () => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label).click())

  it('has no option that can never succeed, and turns the booked time into a window the officer schedules against Outlook', async () => {
    const onSave = await renderWith({ duty: { ...duty, fieldVisit: false, travelMinutes: 0, location: '' } })
    expect(document.body.textContent).not.toMatch(/Booking requires verified Outlook availability/)
    await click('Let the officer schedule it')
    expect(document.querySelector('[name="type"]').value).toBe('flexible')
    expect(section('Scheduling constraints').open).toBe(true)
    expect([value('windowStart'), value('windowEnd')]).toEqual(['2099-12-21T12:30', '2099-12-21T13:00'])
    expect(document.body.textContent).toMatch(/only where their Outlook calendar is verified\s+free/)
    await save()
    const [, payload] = onSave.mock.calls[0]
    expect([payload.type, payload.startAt, payload.endAt, payload.windowStart, payload.windowEnd, payload.requiresOutlook])
      .toEqual(['flexible', null, null, duty.startAt, duty.endAt, false])
  })

  it('explains a stored Outlook requirement and lets the manager remove it', async () => {
    const onSave = await renderWith({ duty: { ...duty, fieldVisit: false, travelMinutes: 0, location: '', requiresOutlook: true } })
    expect(document.body.textContent).toMatch(/can’t be saved as a fixed time/)
    await click('remove the Outlook requirement')
    expect(document.body.textContent).not.toMatch(/can’t be saved as a fixed time/)
    await save()
    expect(onSave.mock.calls[0][1]).toMatchObject({ type: 'fixed', requiresOutlook: false, startAt: duty.startAt })
  })

  it('clears a stored Outlook requirement when the time becomes a window, so returning to a fixed time does not revive it', async () => {
    const onSave = await renderWith({ duty: { ...duty, fieldVisit: false, travelMinutes: 0, location: '', requiresOutlook: true } })
    await click('Let the officer schedule it')
    const type = document.querySelector('[name="type"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(type, 'fixed')
      type.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(type.value).toBe('fixed')
    expect(document.body.textContent).not.toMatch(/can’t be saved as a fixed time/)
    await save()
    expect(onSave.mock.calls[0][1]).toMatchObject({ type: 'fixed', requiresOutlook: false })
  })
})
