// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../lib/i18n.js'
import { ApiError, apiRequest } from '../lib/api.js'
import { singaporeDayKey } from '../lib/time.js'
import ActivityLog from './ActivityLog.jsx'
import MyTeam from './MyTeam.jsx'
import RoleOverviewCard from './RoleOverviewCard.jsx'
import TeamsAdmin from './TeamsAdmin.jsx'

vi.mock('../lib/api.js', { spy: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

const team = { id: 'team-a', name: 'A very long authorised team name for property maintenance across the northern residential estates' }
const person = (id, displayName, role = 'member', status = 'active') => ({ id, displayName, email: `${id}@example.test`, role, status })
const lead = person('lead', 'Manager One', 'manager')
const secondLead = person('lead2', 'Manager Two', 'manager')
const first = person('first', 'First Officer')
const second = person('second', 'Second Officer')
const pending = person('pending', 'Pending Officer', 'member', 'pending')
const getToken = async () => 'test-token'
const nameOf = (p) => p.displayName

let root, node
beforeEach(() => { apiRequest.mockReset() })
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
})
async function render(element) {
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root.render(
    <PreferencesContext.Provider value={{ language: 'en' }}>
      <FluentProvider theme={webLightTheme}>{element}</FluentProvider>
    </PreferencesContext.Provider>,
  ))
}
const button = (label, scope = document) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const click = async (target) => {
  expect(target).toBeTruthy()
  await act(async () => target.click())
}

describe('Role overview', () => {
  it.each([1, 2])('shows the assigned team and %i manager rows for a Property Officer', async (count) => {
    await render(<RoleOverviewCard me={{ ...first, teams: [{ ...team, kind: 'member', managers: [lead, secondLead].slice(0, count) }] }} />)
    expect(node.textContent).toContain('Property Officer')
    expect(node.textContent).toContain(team.name)
    expect([...node.querySelectorAll('li')].map((li) => li.lastElementChild.textContent)).toEqual([team.name, ...[lead, secondLead].slice(0, count).map(nameOf)])
  })

  it('explains an unassigned Property Officer account without showing any team or person', async () => {
    await render(<RoleOverviewCard me={first} />)
    expect(node.textContent).toContain('An admin will add you to one.')
    expect(node.querySelectorAll('li')).toHaveLength(0)
  })

  it.each([0, 1, 2])('shows %i managed teams for a Supervisor', async (count) => {
    const open = vi.fn()
    const teams = [{ ...team, kind: 'manager' }, { id: 'team-b', name: 'West team', kind: 'manager' }].slice(0, count)
    await render(<RoleOverviewCard me={{ ...lead, teams }} onViewTeam={open} />)
    expect(node.textContent).toContain('Supervisor')
    expect(node.textContent).toContain(`Managed teams (${count})`)
    expect([...node.querySelectorAll('li')].map((li) => li.lastElementChild.textContent)).toEqual(teams.map((t) => t.name))
    if (count) {
      await click(button('My team'))
      expect(open).toHaveBeenCalledOnce()
    } else {
      expect(button('My team')).toBeUndefined()
      expect(node.textContent).toContain('An admin will add you to one.')
    }
  })
})

describe('Admin team assignment', () => {
  it('handles individual success and failure in a selection and lets a failed account be retried', async () => {
    const notify = vi.fn()
    const onPeopleChanged = vi.fn(async () => true)
    const saved = []
    const attempts = []
    apiRequest.mockImplementation(async (_path, options) => {
      if (options.method !== 'POST') return [{ ...team, people: saved.map((p) => ({ ...p, kind: 'member' })) }]
      const { userId } = options.body
      attempts.push(userId)
      if (userId === second.id && attempts.filter((id) => id === second.id).length === 1) {
        throw new ApiError(0)
      }
      saved.push(userId === first.id ? first : second)
    })
    await render(<TeamsAdmin getToken={getToken} nameOf={nameOf} people={[first, second, pending]} notify={notify} onPeopleChanged={onPeopleChanged} />)
    expect(node.querySelector('.team-card-toggle button')).toBeNull()
    await click(node.querySelector('.team-card-toggle'))
    await click(button('Add members'))
    const dialog = document.querySelector('[role=dialog]')
    expect(dialog.textContent).not.toContain(pending.displayName)
    expect(dialog.textContent).toContain(team.name)
    for (const checkbox of dialog.querySelectorAll('input[type=checkbox]')) await click(checkbox)
    expect(dialog.textContent).toContain('Selected: 2')
    await click(button('Add selected members', dialog))
    expect(saved.map(nameOf)).toEqual([first.displayName])
    expect(dialog.textContent).toContain('Some accounts could not be added')
    expect(dialog.textContent).toContain(second.displayName)
    expect(dialog.textContent).toContain('Selected: 1')
    expect(onPeopleChanged).toHaveBeenCalledOnce()
    expect(notify).toHaveBeenCalledWith(expect.stringContaining(team.name))
    await click(button('Add selected members', dialog))
    expect(attempts).toEqual([first.id, second.id, second.id])
    expect(saved.map(nameOf)).toEqual([first.displayName, second.displayName])
    expect(onPeopleChanged).toHaveBeenCalledTimes(2)
  })

  it('leaves both actions visible and links to People when there are no eligible accounts', async () => {
    const onOpenPeople = vi.fn()
    apiRequest.mockResolvedValue([{ ...team, people: [] }])
    await render(<TeamsAdmin getToken={getToken} people={[pending]} nameOf={nameOf} onOpenPeople={onOpenPeople} />)
    await click(node.querySelector('.team-card-toggle'))
    expect(button('Add managers')).toBeTruthy()
    await click(button('Add members'))
    const dialog = document.querySelector('[role=dialog]')
    expect(dialog.textContent).toContain('There are no approved Team Member accounts.')
    expect(button('Add selected members', dialog).disabled).toBe(true)
    await click(button('People', dialog))
    expect(onOpenPeople).toHaveBeenCalledOnce()
  })
})

describe('Manager My Team', () => {
  it('loads, expands by native button, and lists real status, activity and empty teams', async () => {
    let resolve
    apiRequest.mockReturnValue(new Promise((done) => { resolve = done }))
    await render(<MyTeam getToken={getToken} />)
    expect(node.textContent).toContain('Loading')
    const lastActiveAt = new Date().toISOString()
    await act(async () => resolve([
      { ...team, members: [{ ...first, lastActiveAt }, { ...pending, lastActiveAt: null }] },
      { id: 'team-b', name: 'Empty team', members: [] },
    ]))
    const [toggle, emptyToggle] = node.querySelectorAll('button[aria-expanded]')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const contents = document.getElementById(toggle.getAttribute('aria-controls'))
    expect(contents.textContent).toContain('Active')
    expect(contents.textContent).toContain('Never')
    expect(contents.querySelector('time').dateTime).toBe(lastActiveAt)
    expect(toggle.textContent).toContain('1 active today')
    expect(document.getElementById(emptyToggle.getAttribute('aria-controls')).textContent).toContain('No team members')
    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(contents.hidden).toBe(true)
    await click(toggle)
    expect(contents.hidden).toBe(false)
  })

  it('retries a failed fetch', async () => {
    apiRequest.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce([])
    await render(<MyTeam getToken={getToken} />)
    expect(node.textContent).toContain('Teams could not be loaded.')
    await click(button('Try again'))
    expect(node.textContent).toContain('No teams assigned yet')
  })

  it('uses Singapore midnight for recorded activity', () => {
    expect(singaporeDayKey('2026-12-06T15:59:59Z')).toBe('2026-12-06')
    expect(singaporeDayKey('2026-12-06T16:00:00Z')).toBe('2026-12-07')
  })
})

it('shows server totals independent of paging, and clears old rows when refresh fails', async () => {
  const at = '2026-12-06T16:00:03Z'
  const event = { id: '10', at, action: 'signed_in', actorName: 'First Officer' }
  apiRequest.mockResolvedValueOnce({ summary: { total: 72, signIns: 19, signedInUsers: 3 }, items: [event], nextBefore: '10' })
    .mockResolvedValueOnce({ summary: { total: 72, signIns: 19, signedInUsers: 3 }, items: [{ ...event, id: '9' }], nextBefore: null })
    .mockRejectedValueOnce(new Error('Offline'))
  await render(<ActivityLog getToken={getToken} people={[]} nameOf={nameOf} />)
  expect([...node.querySelectorAll('.hero-stat strong')].map((n) => n.textContent)).toEqual(['72', '19', '3'])
  expect(node.querySelector('time').textContent).toMatch(/:00:03/)
  await click(button('Show older activity'))
  expect(node.querySelectorAll('.activity-item')).toHaveLength(2)
  await click(button('Refresh'))
  expect(node.querySelectorAll('.activity-item')).toHaveLength(0)
  expect(node.textContent).toContain('Activity could not be loaded.')
})
