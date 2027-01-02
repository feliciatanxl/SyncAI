// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webDarkTheme, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../lib/i18n.js'
import MyTeam from '../components/MyTeam.jsx'
import { graphRequest, resetGraphConnectionState } from '../lib/graph.js'
import CaseActionCentre from '../features/cases/CaseActionCentre.jsx'
import { CASE_STRINGS } from '../features/cases/caseStrings.js'
import MemberPortal from './MemberPortal.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
const en = CASE_STRINGS.en

const future = (h) => new Date(Date.now() + h * 3_600_000).toISOString()
const past = (h) => new Date(Date.now() - h * 3_600_000).toISOString()

const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager One', email: 'mgr@em.sg', teams: [{ id: 'tm1', name: 'Zone A', kind: 'manager' }] }
const member = { id: 'u1', status: 'active', role: 'member', displayName: 'Officer One', email: 'off@em.sg', teams: [{ id: 'tm1', name: 'Zone A', kind: 'member' }] }
const officers = [
  { id: 'u1', name: 'Officer One' },
  { id: 'u2', name: 'Officer Two' },
  { id: 'm1', name: 'Manager One' },
]
const teams = [{ id: 'tm1', name: 'Zone A', officers }]

function seedDashboardCases() {
  return [
    {
      id: 'c1', number: 'CAS-2026-301', title: 'Live wire in lift lobby', category: 'Safety Hazard',
      description: 'Exposed wiring reported by resident.', estate: 'Zone A', block: 'Blk 12', unit: '#01-01',
      urgency: 'critical', stage: 'in_progress', ownerId: 'u1', teamId: 'tm1', version: 1,
      deadline: future(6), followUpDue: null, archivedAt: null, cancelledAt: null,
      blockers: [], checkpoints: [], evidence: [], timeline: [], communications: [], history: [],
    },
    {
      id: 'c2', number: 'CAS-2026-302', title: 'Overdue corridor light', category: 'Maintenance',
      description: 'Corridor tube flickers.', estate: 'Zone A', block: 'Blk 14', unit: '#02-04',
      urgency: 'high', stage: 'pending_external', ownerId: 'u1', teamId: 'tm1', version: 1,
      deadline: past(3), followUpDue: null, archivedAt: null, cancelledAt: null,
      blockers: [{ id: 'b1', title: 'Awaiting spares', partyType: 'contractor', responsibleParty: 'Bright Co', resolved: false }],
      checkpoints: [], evidence: [], timeline: [], communications: [], history: [],
    },
    {
      id: 'c3', number: 'CAS-2026-303', title: 'Audit cleanup complete', category: 'Cleaning',
      description: 'Ready for sign-off.', estate: 'Zone A', block: 'Blk 18', unit: '#04-02',
      urgency: 'low', stage: 'ready_for_closure', ownerId: 'u2', teamId: 'tm1', version: 1,
      deadline: future(48), followUpDue: null, archivedAt: null, cancelledAt: null,
      blockers: [], checkpoints: [{ id: 'cp1', kind: 'inspection', title: 'Final audit', completed: true, requiredForClosure: true }],
      evidence: [], timeline: [], communications: [], history: [],
    },
  ]
}

let el
let root
const originalFetch = globalThis.fetch

async function renderNode(node, theme = webLightTheme) {
  unmount()
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ language: 'en' }}>
          <FluentProvider theme={theme}>{node}</FluentProvider>
        </PreferencesContext.Provider>
      </MemoryRouter>,
    )
  })
}

function unmount() {
  if (root) {
    act(() => root.unmount())
    root = null
  }
  el?.remove()
  el = null
  document.body.innerHTML = ''
}

afterEach(() => {
  unmount()
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

const byText = (selector, textOrRegex, scope = document) => [...scope.querySelectorAll(selector)].find((n) => (
  typeof textOrRegex === 'string' ? n.textContent.includes(textOrRegex) : textOrRegex.test(n.textContent)
))

const setInput = async (node, value) => {
  const proto = node.tagName === 'TEXTAREA'
    ? HTMLTextAreaElement.prototype
    : node.tagName === 'SELECT'
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  await act(async () => {
    if (setter) setter.call(node, value)
    else node.value = value
    node.dispatchEvent(new Event('input', { bubbles: true }))
    node.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('Enterprise UI refinements (Unmatched Banner, Workload KPI Grid, Overlay Modal)', () => {
  it('renders responsive KPI grid, replaces Today’s Plan Coming Soon placeholder with live My Plan items, and navigates to filtered cases', async () => {
    const cases = seedDashboardCases()
    const todayStart = new Date()
    const sgHourStart = new Date(todayStart.getTime() + 1_800_000).toISOString()
    const sgHourEnd = new Date(todayStart.getTime() + 5_400_000).toISOString()

    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url)
      if (target.startsWith('/api/notifications')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/cases')) {
        return new Response(JSON.stringify({
          cases,
          archivedCount: 0,
          cancelledCount: 0,
          unmatchedWhatsappCount: 0,
          officers,
          managedOfficerIds: ['u1', 'u2', 'm1'],
          teams,
          categories: ['Safety Hazard', 'Maintenance', 'Cleaning'],
          integrations: { tasksApi: false, approvalsApi: false },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/planning/calendar')) {
        return new Response(JSON.stringify({
          assignments: [
            { id: 'd1', officerId: 'm1', title: 'Inspect Blk 12 pump room', status: 'protected', startAt: sgHourStart, endAt: sgHourEnd },
          ],
          fixedHistory: [],
          accepted: [],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
    })

    await renderNode(
      <MemberPortal
        me={manager}
        photo={null}
        chat={[[], () => {}]}
        tenantId="tenant-1"
        getToken={async () => 'tok'}
        onSignOut={() => {}}
        onSwitchAccount={() => {}}
      />,
    )

    // KPI grid shows all 5 real metrics from backend
    const kpis = [...document.querySelectorAll('.member-kpi-card')]
    expect(kpis).toHaveLength(5)
    expect(kpis.map((k) => k.querySelector('.member-kpi-value')?.textContent)).toEqual(['3', '1', '1', '1', '1'])

    // Today's plan has no "Coming soon" badge or fake placeholder bars, and displays live My Plan block
    const planPanel = document.querySelector('.member-plan-panel')
    expect(planPanel.textContent).not.toContain('Coming soon')
    expect(document.querySelector('.plan-preview')).toBeNull()
    expect(planPanel.textContent).toContain('Inspect Blk 12 pump room')

    // Clicking Critical safety KPI card opens Case Action Centre pre-filtered to critical case CAS-2026-301
    await act(async () => kpis[1].click())
    const criticalStat = byText('.case-stat', en['cases.card.critical'])
    expect(criticalStat.getAttribute('aria-pressed')).toBe('true')
    const tableBody = document.querySelector('tbody').textContent
    expect(tableBody).toContain('CAS-2026-301')
    expect(tableBody).not.toContain('CAS-2026-302')
  })

  it('works cleanly for Team Member role with empty Today’s Plan state and dark theme tokens', async () => {
    const memberCases = seedDashboardCases().filter((c) => c.ownerId === member.id)
    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url)
      if (target.startsWith('/api/notifications')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/cases')) {
        return new Response(JSON.stringify({
          cases: memberCases,
          archivedCount: 0,
          cancelledCount: 0,
          unmatchedWhatsappCount: 0,
          officers,
          managedOfficerIds: [],
          teams,
          categories: ['Safety Hazard', 'Maintenance'],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/planning/calendar')) {
        return new Response(JSON.stringify({ assignments: [], fixedHistory: [], accepted: [] }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
    })

    await renderNode(
      <MemberPortal
        me={member}
        photo={null}
        chat={[[], () => {}]}
        tenantId="tenant-1"
        getToken={async () => 'tok'}
        onSignOut={() => {}}
        onSwitchAccount={() => {}}
      />,
      webDarkTheme,
    )

    const kpis = [...document.querySelectorAll('.member-kpi-card')]
    expect(kpis).toHaveLength(5)
    expect(kpis.map((k) => k.querySelector('.member-kpi-value')?.textContent)).toEqual(['2', '1', '1', '1', '0'])
    const planPanel = document.querySelector('.member-plan-panel')
    expect(planPanel.textContent).toContain('No duties scheduled for today')
    expect(planPanel.textContent).not.toContain('Coming soon')
  })

  it('displays conversation-level unmatched WhatsApp notification banner, assigns grouped messages in one operation, and hides at zero', async () => {
    const cases = seedDashboardCases()
    let unmatched = [
      { id: 'um-1a', conversationId: 'conv-11', maskedPhone: '+65••••••11', createdAt: past(2), body: 'Which block is this for?', candidates: cases.map((c) => ({ id: c.id, number: c.number, title: c.title, editable: true })) },
      { id: 'um-1b', conversationId: 'conv-11', maskedPhone: '+65••••••11', createdAt: past(1), body: 'Can send plumber today?', candidates: cases.map((c) => ({ id: c.id, number: c.number, title: c.title, editable: true })) },
      { id: 'um-2', conversationId: 'conv-22', maskedPhone: '+65••••••22', createdAt: past(1), body: 'Second incoming inquiry', candidates: cases.map((c) => ({ id: c.id, number: c.number, title: c.title, editable: true })) },
    ]
    const buildConvs = () => {
      const byConv = new Map()
      for (const m of unmatched) {
        if (!byConv.has(m.conversationId)) {
          byConv.set(m.conversationId, {
            conversationId: m.conversationId,
            maskedPhone: m.maskedPhone,
            businessPhoneNumberId: 'pn-1',
            maskedBusinessPhone: '+65 •••• 9999',
            messageCount: 0,
            latestAt: m.createdAt,
            messages: [],
            candidates: m.candidates,
          })
        }
        const entry = byConv.get(m.conversationId)
        entry.messages.push({ id: m.id, body: m.body, createdAt: m.createdAt })
        entry.messageCount = entry.messages.length
      }
      return [...byConv.values()]
    }
    const service = {
      mode: 'api',
      list: vi.fn(async () => ({
        cases: structuredClone(cases),
        archivedCount: 0,
        cancelledCount: 0,
        unmatchedWhatsappCount: unmatched.length,
        unmatchedConversationCount: buildConvs().length,
        officers,
        managedOfficerIds: ['u1', 'u2', 'm1'],
        teams,
        categories: ['Safety Hazard', 'Maintenance', 'Cleaning'],
      })),
      get: vi.fn(async (id) => structuredClone(cases.find((c) => c.id === id))),
      listUnmatchedMessages: vi.fn(async () => ({ messages: structuredClone(unmatched), conversations: buildConvs() })),
      assignUnmatchedConversation: vi.fn(async ({ messageIds }) => {
        const drop = new Set(messageIds)
        unmatched = unmatched.filter((m) => !drop.has(m.id))
        return { attachedCount: drop.size, routePersisted: true }
      }),
    }

    await renderNode(<CaseActionCentre me={manager} service={service} />)

    // 2 grouped conversations (3 total messages) shown cleanly with conversation-level banner copy
    let banner = document.querySelector('.case-unmatched-banner')
    expect(banner).toBeTruthy()
    expect(banner.querySelector('.case-unmatched-title').textContent).toBe('2 unmatched WhatsApp conversations awaiting assignment (3 messages)')
    expect(banner.querySelector('.case-unmatched-desc').textContent).toBe(en['cases.wa.unmatchedConvLead'])

    // Open Review Messages -> 2 conversation cards (NOT 3 repetitive message cards!), first card shows both pending messages
    await act(async () => byText('.case-unmatched-banner button', 'Review Messages').click())
    expect(document.querySelectorAll('.case-unmatched-item')).toHaveLength(2)
    expect(document.querySelectorAll('.case-unmatched-item')[0].textContent).toContain('Which block is this for?')
    expect(document.querySelectorAll('.case-unmatched-item')[0].textContent).toContain('Can send plumber today?')

    const select = document.querySelector(`.case-unmatched-assign select[aria-label="${en['cases.wa.unmatchedSelect']}"]`)
    await setInput(select, 'c1')
    await act(async () => byText('.case-unmatched-assign button', en['cases.wa.unmatchedAssignConv']).click())
    expect(service.assignUnmatchedConversation).toHaveBeenCalledWith(expect.objectContaining({
      conversationId: 'conv-11',
      messageIds: ['um-1a', 'um-1b'],
      caseId: 'c1',
      rememberRoute: true,
    }))

    // 1 conversation remains (1 message -> standard singular message/conversation banner)
    banner = document.querySelector('.case-unmatched-banner')
    expect(banner.querySelector('.case-unmatched-title').textContent).toBe('1 unmatched WhatsApp message awaiting assignment')

    // Assign remaining conversation -> banner disappears at zero
    const select2 = document.querySelector(`.case-unmatched-assign select[aria-label="${en['cases.wa.unmatchedSelect']}"]`)
    await setInput(select2, 'c2')
    await act(async () => byText('.case-unmatched-assign button', en['cases.wa.unmatchedAssignConv']).click())
    expect(document.querySelector('.case-unmatched-banner')).toBeNull()
  })

  it('restores Case Details as overlay modal preserving list filters/state, protects unsaved work, and guards nested dialogs', async () => {
    const cases = seedDashboardCases()
    const service = {
      mode: 'api',
      list: vi.fn(async () => ({
        cases: structuredClone(cases),
        archivedCount: 0,
        cancelledCount: 0,
        unmatchedWhatsappCount: 0,
        officers,
        managedOfficerIds: ['u1', 'u2', 'm1'],
        teams,
        categories: ['Safety Hazard', 'Maintenance', 'Cleaning'],
      })),
      get: vi.fn(async (id) => structuredClone(cases.find((c) => c.id === id))),
      update: vi.fn(async (id, fields) => {
        const target = cases.find((c) => c.id === id)
        Object.assign(target, fields)
        return structuredClone(target)
      }),
      addNote: vi.fn(async (id) => structuredClone(cases.find((c) => c.id === id))),
    }

    await renderNode(<CaseActionCentre me={manager} service={service} />)

    // Filter the table before opening overlay (search = "corridor") -> only CAS-2026-302 stays visible
    const searchInput = document.querySelector(`input[aria-label="${en['cases.search']}"]`)
    await setInput(searchInput, 'corridor')
    expect(document.querySelector('tbody').textContent).toContain('CAS-2026-302')
    expect(document.querySelector('tbody').textContent).not.toContain('CAS-2026-301')

    // Click View More button -> opens overlay modal while listing stays mounted underneath!
    const viewBtn = byText('tbody button', 'View More')
    expect(viewBtn).toBeTruthy()
    await act(async () => viewBtn.click())

    const overlay = document.querySelector('[role="dialog"].case-details-dialog')
    expect(overlay).toBeTruthy()
    expect(document.querySelector('tbody').textContent).toContain('CAS-2026-302')
    expect(overlay.textContent).toContain(en['cases.overview.closureTitle'])
    expect(overlay.textContent).toContain(en['cases.overview.summaryTitle'])

    // Open nested EditCaseDialog and cancel it -> underlying Case Details overlay MUST stay open
    await act(async () => byText('.case-ws-topbar button', en['cases.ws.edit']).click())
    expect(document.querySelectorAll('[role="dialog"]').length).toBeGreaterThan(1)
    const editCancelBtn = [...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.textContent.trim() === en['cases.cancel']).at(-1)
    await act(async () => editCancelBtn.click())
    expect(document.querySelector('[role="dialog"].case-details-dialog')).toBeTruthy()

    // Switch to Timeline & type an unsubmitted note -> Close prompts Discard unsaved changes
    await act(async () => byText('.case-ws-nav [role="tab"]', new RegExp(en['cases.d.timeline'])).click())
    const noteTa = document.querySelector('.case-ws-content textarea')
    await setInput(noteTa, 'Draft note not submitted yet')
    await act(async () => document.querySelector(`button[aria-label="${en['cases.closeDetails']}"]`).click())
    expect(document.body.textContent).toContain(en['cases.ws.unsavedTitle'])

    // Keep editing preserves CaseDetails and note text; Discard & close closes overlay and keeps search filter
    await act(async () => byText('[role="dialog"] button', en['cases.ws.keepEditing']).click())
    expect(document.querySelector('.case-ws-content textarea').value).toBe('Draft note not submitted yet')
    await act(async () => document.querySelector(`button[aria-label="${en['cases.closeDetails']}"]`).click())
    await act(async () => byText('[role="dialog"] button', en['cases.ws.discardClose']).click())

    expect(document.querySelector('[role="dialog"].case-details-dialog')).toBeNull()
    expect(document.querySelector(`input[aria-label="${en['cases.search']}"]`).value).toBe('corridor')
    expect(document.querySelector('tbody').textContent).toContain('CAS-2026-302')
  })

  it('QA-13: shows live Microsoft To Do and Outlook connection states without Coming soon labels', async () => {
    resetGraphConnectionState()
    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url)
      if (target.startsWith('https://graph.microsoft.com/v1.0/me/todo/')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/notifications')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/cases')) {
        return new Response(JSON.stringify({
          cases: [], archivedCount: 0, cancelledCount: 0, unmatchedWhatsappCount: 0,
          officers, managedOfficerIds: ['u1', 'm1'], teams, categories: [],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/planning/calendar')) {
        return new Response(JSON.stringify({ assignments: [], fixedHistory: [], accepted: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
    })

    await renderNode(
      <MemberPortal
        me={member}
        photo={null}
        chat={[[], () => {}]}
        tenantId="tenant-1"
        getToken={async () => 'tok'}
        onSignOut={() => {}}
        onSwitchAccount={() => {}}
      />,
    )

    const setupText = () => document.querySelector('.setup-card')?.textContent || ''
    expect(setupText()).not.toContain('Coming soon')
    expect(setupText()).toContain('Microsoft To Do')
    expect(setupText()).toContain('Outlook Calendar')
    expect(setupText()).toContain('Not connected')

    // Connecting To Do via Microsoft Graph updates SetupCard state live without reloading
    await act(async () => {
      await graphRequest('/me/todo/lists', { getToken: async () => 'graph-tok' })
    })
    expect(setupText()).toContain('Connected')

    // Opening My tasks shows MicrosoftToDo directly without any Coming soon badge or placeholder section
    await act(async () => byText('nav button', 'My tasks').click())
    expect(document.body.textContent).not.toContain('Coming soon')
    expect(document.querySelector('.coming-soon')).toBeNull()
    expect(document.querySelector('.todo-panel')).toBeTruthy()
    resetGraphConnectionState()
  })

  it('QA-20 & QA-21: wraps Tamil MyTeam badges cleanly and ensures light-theme muted text contrast >= 4.5:1', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url)
      if (target === '/api/my-teams') {
        return new Response(JSON.stringify([{
          id: 'tm1',
          name: 'Zone A',
          members: [{ id: 'u1', displayName: 'Officer One', email: 'off@em.sg', role: 'member', status: 'active', lastActiveAt: null }],
        }]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (target.startsWith('/api/cases')) {
        return new Response(JSON.stringify({
          cases: [1, 2, 3, 4].map((i) => ({
            id: `c-${i}`,
            number: `CAS-2026-90${i}`,
            title: `Overdue item ${i}`,
            stage: 'in_progress',
            urgency: 'high',
            ownerId: 'u1',
            teamId: 'tm1',
            deadline: past(i),
            archivedAt: null,
            cancelledAt: null,
          })),
          managedOfficerIds: ['u1', 'm1'],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    })

    unmount()
    el = document.createElement('div')
    document.body.append(el)
    root = createRoot(el)
    await act(async () => {
      root.render(
        <PreferencesContext.Provider value={{ language: 'ta' }}>
          <FluentProvider theme={webLightTheme}>
            <MyTeam me={manager} getToken={async () => 'tok'} />
          </FluentProvider>
        </PreferencesContext.Provider>,
      )
    })

    expect(document.body.textContent).toContain('4 செயல்பாட்டில் · 4 காலாவதியானது')
    const siteCss = readFileSync(resolve(process.cwd(), 'src/styles/site.css'), 'utf8')
    expect(siteCss).toMatch(/\.managed-team-person-meta \.fui-Badge[\s\S]*white-space:\s*normal/)

    const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
    const mutedMatch = tokensCss.match(/--sync-text-muted:\s*(#[0-9A-Fa-f]{6})/)
    expect(mutedMatch).toBeTruthy()
    const mutedHex = mutedMatch[1]
    const lum = (hex) => {
      const [r, g, b] = hex.slice(1).match(/../g).map((h) => parseInt(h, 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    for (const lightSurface of ['#FFFFFF', '#F8FAFC', '#F5F7FA', '#F1F5F9', '#EFF6FC']) {
      expect(contrast(mutedHex, lightSurface), `${mutedHex} on ${lightSurface}`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
