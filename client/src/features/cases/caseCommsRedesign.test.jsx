// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webDarkTheme, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../../lib/i18n.js'
import CaseActionCentre from './CaseActionCentre.jsx'
import CaseCommsWorkspace from './CaseCommsWorkspace.jsx'
import { CASE_STRINGS } from './caseStrings.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
const en = CASE_STRINGS.en

const pastMin = (m) => new Date(Date.now() - m * 60_000).toISOString()
const pastHour = (h) => new Date(Date.now() - h * 3_600_000).toISOString()
const futureHour = (h) => new Date(Date.now() + h * 3_600_000).toISOString()

const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager One', email: 'mgr@em.sg', teams: [{ id: 'tm1', name: 'Zone A', kind: 'manager' }] }
const officers = [{ id: 'u1', name: 'Officer One' }, { id: 'm1', name: 'Manager One' }]
const teams = [{ id: 'tm1', name: 'Zone A', officers }]

function seedTenMessages() {
  return [
    { id: 'wa-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '1. Lift lobby bulb out near #02-11.', status: 'received', matchStatus: 'matched', createdAt: pastHour(26) },
    { id: 'wa-2', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: '2. Thank you Mrs Tan, we have logged your report.', status: 'read', senderLabel: 'Manager One', matchStatus: 'matched', createdAt: pastHour(25) },
    { id: 'wa-3', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '3. Will someone check tonight?', status: 'received', matchStatus: 'matched', createdAt: pastMin(180) },
    { id: 'wa-4', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: '4. Electrical contractor has been assigned.', status: 'delivered', senderLabel: 'Manager One', matchStatus: 'matched', createdAt: pastMin(160) },
    { id: 'wa-5', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '5. Also the stairwell sign is dim.', status: 'received', matchStatus: 'matched', createdAt: pastMin(140) },
    { id: 'wa-6', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: '6. Noted, added stairwell check to work order.', status: 'delivered', senderLabel: 'Manager One', matchStatus: 'matched', createdAt: pastMin(120) },
    { id: 'wa-7', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '7. Technician arrived at Blk 12.', status: 'received', matchStatus: 'matched', createdAt: pastMin(90) },
    { id: 'wa-8', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: '8. Great, inspection is underway.', status: 'sent', senderLabel: 'Manager One', matchStatus: 'matched', createdAt: pastMin(60) },
    { id: 'wa-9', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '9. Lights replaced, looks much brighter!', status: 'received', matchStatus: 'matched', createdAt: pastMin(30) },
    { id: 'wa-10', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: '10. Please let us know if any issue recurs.', status: 'read', senderLabel: 'Manager One', matchStatus: 'matched', createdAt: pastMin(10) },
  ]
}

function seedCase() {
  return {
    id: 'c1',
    number: 'CAS-2026-401',
    title: 'Blk 12 Lift Lobby Lighting Outage',
    category: 'Maintenance',
    description: 'Resident reported dark corridor near Lift A.',
    estate: 'Zone A',
    block: 'Blk 12',
    unit: '#02-11',
    urgency: 'high',
    stage: 'in_progress',
    ownerId: 'u1',
    teamId: 'tm1',
    version: 1,
    deadline: futureHour(12),
    followUpDue: futureHour(6),
    archivedAt: null,
    cancelledAt: null,
    blockers: [],
    checkpoints: [{ id: 'cp1', kind: 'inspection', title: 'Site lighting verification', completed: false, requiredForClosure: true }],
    evidence: [],
    timeline: [],
    communications: [],
    history: [],
  }
}

let el
let root

async function renderNode(node, theme = webLightTheme) {
  unmount()
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => {
    root.render(
      <PreferencesContext.Provider value={{ language: 'en' }}>
        <FluentProvider theme={theme}>{node}</FluentProvider>
      </PreferencesContext.Provider>,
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

describe('Communications workspace layout & workflow revamp', () => {
  it('streamlines header, collapses case nav & conversation sidebar, renders 10-message thread with toggleable search & closed-by-default Insights preserving draft', async () => {
    const kase = seedCase()
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 1, lastMessagePreview: 'Lights replaced!', lastMessageAt: pastMin(10), failedCount: 0 },
      { id: 'ct-2', caseId: 'c1', name: 'Sparkle Electrical Pte Ltd', contactType: 'contractor', hasPhone: true, maskedPhone: '+65 •••• 3344', whatsappEligible: true, consentStatus: 'granted', windowOpen: false, active: true, unreadCount: 0, lastMessagePreview: 'Dispatch failed', lastMessageAt: pastMin(5), failedCount: 1, conversationStatus: 'sending_failed' },
    ]
    const msgs = seedTenMessages()
    const templates = [
      { name: 'appointment_followup', language: 'en', variableCount: 2, bodyText: 'Hello {{1}}, our officer will inspect {{2}} tomorrow.' },
      { name: 'case_closure_notice', language: 'en', variableCount: 1, bodyText: 'Your case {{1}} is ready for review.' },
    ]

    const svc = {
      mode: 'api',
      list: async () => ({ cases: [kase], archivedCount: 0, cancelledCount: 0, officers, managedOfficerIds: ['u1', 'm1'], teams, categories: ['Maintenance'] }),
      get: async () => structuredClone(kase),
      listContacts: vi.fn(async () => ({ contacts: structuredClone(contacts), whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppTemplates: vi.fn(async () => ({ configured: true, templates })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async (_id, params) => {
        const list = params.contactId === 'ct-1' ? msgs : []
        return { messages: list, hasMore: params.contactId === 'ct-1' && !params.before, nextBefore: 'wa-1', contacts: structuredClone(contacts) }
      }),
      sendWhatsAppMessage: vi.fn(async (_id, payload) => ({
        deduplicated: false,
        outcome: 'accepted',
        message: { id: 'wa-tpl-sent', direction: 'outbound', body: payload.body, templateName: payload.templateName, status: 'accepted', createdAt: new Date().toISOString() },
      })),
    }

    await renderNode(<CaseActionCentre me={manager} service={svc} />)
    await act(async () => byText('tr', /CAS-2026-401/).click())
    await act(async () => byText('.case-ws-nav [role="tab"]', en['cases.d.comms']).click())

    // 1. Communications header no longer duplicates case number/title; Insights starts closed!
    const commTop = document.querySelector('.comm-top')
    expect(commTop.textContent).toContain(en['cases.d.comms'])
    expect(commTop.textContent).not.toContain('CAS-2026-401')
    expect(commTop.textContent).not.toContain('Blk 12 Lift Lobby Lighting Outage')
    expect(document.querySelector('.comm-insights')).toBeNull()

    // 2. Collapsible case navigation sidebar & single filter dropdown in conversation list
    await act(async () => document.querySelector(`button[aria-label="${en['cases.ws.collapseNav']}"]`).click())
    expect(document.querySelector('.case-ws-main.is-nav-collapsed')).toBeTruthy()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.ws.expandNav']}"]`).click())
    expect(document.querySelector('.case-ws-main.is-nav-collapsed')).toBeNull()

    const filterSelect = document.querySelector(`select[aria-label="${en['cases.comm.filterLabel']}"]`)
    expect(filterSelect).toBeTruthy()
    expect(document.querySelector('.comm-sidebar-filters')).toBeNull()
    expect(document.querySelector('.comm-status-chip.is-sending_failed').textContent).toContain(en['cases.comm.status.sending_failed'])

    // Collapsing conversation sidebar frees center width & expand button brings it back
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.collapseSidebar']}"]`).click())
    expect(document.querySelector('.comm-grid.is-sidebar-collapsed')).toBeTruthy()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.expandSidebar']}"]`).click())
    expect(document.querySelector('.comm-grid.is-sidebar-collapsed')).toBeNull()

    // 3. All 10 fictional messages rendered, Load older messages present, Search hidden by default until toggled
    expect(document.querySelectorAll('.comm-bubble').length).toBe(10)
    expect(document.querySelector('.comm-thread-toolbar')).toBeNull()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.searchMessagesBtn']}"]`).click())
    const threadSearch = document.querySelector(`input[aria-label="${en['cases.comm.searchThreadPlaceholder']}"]`)
    expect(threadSearch).toBeTruthy()
    await setInput(threadSearch, 'stairwell')
    expect(document.querySelectorAll('.comm-bubble').length).toBe(2)
    await act(async () => document.querySelector(`.comm-thread-toolbar button[aria-label="${en['cases.create.dismiss']}"]`).click())
    expect(document.querySelector('.comm-thread-toolbar')).toBeNull()
    expect(document.querySelectorAll('.comm-bubble').length).toBe(10)

    // 4. Draft survives opening and closing Insights drawer & Escape closes only Insights, not CaseDetails
    const composer = document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer, 'Checking pump room next')
    await act(async () => byText('.comm-top-actions button', en['cases.comm.insights']).click())
    expect(document.querySelector('.comm-insights.comm-insights-drawer')).toBeTruthy()
    expect(composer.value).toBe('Checking pump room next')
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('.comm-insights')).toBeNull()
    expect(document.querySelector('.case-details-dialog')).toBeTruthy()
    expect(document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`).value).toBe('Checking pump room next')

    // 5. Switch to closed-window contractor: inline template form NOT expanded, amber banner shown, no auto-selected template!
    await act(async () => byText('.comm-conv-item', 'Sparkle Electrical Pte Ltd').click())
    expect(document.querySelector('.comm-template-box')).toBeNull()
    expect(document.querySelector('.comm-window-banner').textContent).toContain('Messaging window closed. Choose an approved template to continue.')

    // Open dedicated Template Selection Dialog -> verify nothing auto-selected -> search -> select -> fill vars -> Review & Send -> Confirm!
    await act(async () => byText('.comm-window-banner button', 'Choose Template').click())
    expect(document.querySelector('.comm-template-dialog')).toBeTruthy()
    expect(document.querySelector('.comm-template-dialog').textContent).toContain(en['cases.comm.templateNoSelection'])

    const tplSearch = document.querySelector(`input[aria-label="${en['cases.comm.templateSearchPlaceholder']}"]`)
    await setInput(tplSearch, 'appointment')
    expect(document.querySelectorAll('.comm-tpl-item').length).toBe(1)
    await act(async () => document.querySelector('.comm-tpl-item').click())

    const tplReviewBtn = () => byText('.comm-template-dialog button', en['cases.wa.reviewSend'])
    expect(tplReviewBtn().disabled).toBe(true) // required variables blank

    const varInputs = [...document.querySelectorAll('.comm-tpl-detail-col input')]
    await setInput(varInputs[0], 'Mr Lee')
    await setInput(varInputs[1], 'Blk 12 Lobby')
    expect(document.querySelector('.comm-tpl-detail-col').textContent).toContain('Hello Mr Lee, our officer will inspect Blk 12 Lobby tomorrow.')
    expect(tplReviewBtn().disabled).toBe(false)

    await act(async () => tplReviewBtn().click())
    expect(document.querySelector('.comm-template-dialog')).toBeNull()
    const confirmCheckbox = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((cb) => (
      cb.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck'])
    ))
    await act(async () => confirmCheckbox.click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`)).click())
    expect(svc.sendWhatsAppMessage).toHaveBeenCalledWith('c1', expect.objectContaining({
      contactId: 'ct-2',
      confirmed: true,
      mode: 'template',
      templateName: 'appointment_followup',
      templateVariables: ['Mr Lee', 'Blk 12 Lobby'],
    }))
  }, 15_000)

  it('preserves scroll position during background polling, supports Load older & Jump to latest, and handles dark theme + responsive viewports including 390x844 mobile navigation', async () => {
    const kase = seedCase()
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0, lastMessageAt: pastMin(10) },
    ]
    let threadMsgs = seedTenMessages()
    const actions = {
      listContacts: vi.fn(async () => ({ contacts })),
      listWhatsAppTemplates: vi.fn(async () => ({ configured: false, templates: [] })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async (_id, params) => (
        params.before
          ? { messages: [{ id: 'wa-0', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '0. Older report yesterday.', status: 'received', createdAt: pastHour(48) }], hasMore: false, contacts }
          : { messages: structuredClone(threadMsgs), hasMore: true, nextBefore: 'wa-1', contacts }
      )),
    }

    vi.useFakeTimers()
    try {
      await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />, webDarkTheme)
      await act(async () => { await vi.advanceTimersByTimeAsync(25) })

      const thread = document.querySelector('.comm-thread')
      Object.defineProperty(thread, 'scrollHeight', { value: 1200, configurable: true })
      Object.defineProperty(thread, 'clientHeight', { value: 420, configurable: true })
      thread.scrollTop = 100
      await act(async () => {
        thread.dispatchEvent(new Event('scroll'))
      })

      // Jump to latest button appears when user is reading older messages
      expect(byText('button', en['cases.comm.jumpLatest'])).toBeTruthy()

      // Background poll delivers a new message while user is scrolled up -> MUST NOT yank scrollTop to bottom!
      threadMsgs = [
        ...threadMsgs,
        { id: 'wa-11', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '11. One more follow-up note.', status: 'received', createdAt: new Date().toISOString() },
      ]
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(document.body.textContent).toContain('11. One more follow-up note.')
      expect(thread.scrollTop).toBe(100)

      // Clicking Jump to latest scrolls cleanly to bottom and dismisses pill
      await act(async () => byText('button', en['cases.comm.jumpLatest']).click())
      expect(thread.scrollTop).toBe(1200)
      expect(byText('button', en['cases.comm.jumpLatest'])).toBeUndefined()

      // Load older messages prepends historical records cleanly
      await act(async () => byText('.comm-thread button', en['cases.wa.loadOlder']).click())
      expect(document.body.textContent).toContain('0. Older report yesterday.')

      // Test responsive breakpoints (1920x1080, 1440x900, 1366x768, 768x1024, 390x844) + mobile list -> thread -> back
      for (const [w, h] of [[1920, 1080], [1440, 900], [1366, 768], [768, 1024], [390, 844]]) {
        await act(async () => {
          window.innerWidth = w
          window.innerHeight = h
          window.dispatchEvent(new Event('resize'))
        })
      }
      await act(async () => byText('.comm-conv-item', 'Mrs Tan').click())
      expect(document.querySelector('.comm-grid.is-mobile-thread')).toBeTruthy()
      await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.backToList']}"]`).click())
      expect(document.querySelector('.comm-grid.is-mobile-thread')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
