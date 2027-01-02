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

describe('Communications workspace layout & direct in-app MVP WhatsApp workflow', () => {
  it('streamlines header, supports direct in-app AI suggest/edit/improve/freeform send, hides templates, and allows closed-window drafting', async () => {
    const kase = seedCase()
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 1, lastMessagePreview: 'Lights replaced!', lastMessageAt: pastMin(10), failedCount: 0 },
      { id: 'ct-2', caseId: 'c1', name: 'Sparkle Electrical Pte Ltd', contactType: 'contractor', hasPhone: true, maskedPhone: '+65 •••• 3344', whatsappEligible: true, consentStatus: 'granted', windowOpen: false, active: true, unreadCount: 0, lastMessagePreview: 'Dispatch failed', lastMessageAt: pastMin(5), failedCount: 1, conversationStatus: 'sending_failed' },
    ]
    const msgs = seedTenMessages()
    const sentReplies = []

    const svc = {
      mode: 'api',
      list: async () => ({ cases: [kase], archivedCount: 0, cancelledCount: 0, officers, managedOfficerIds: ['u1', 'm1'], teams, categories: ['Maintenance'] }),
      get: async () => structuredClone(kase),
      listContacts: vi.fn(async () => ({ contacts: structuredClone(contacts), whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppTemplates: vi.fn(async () => ({ configured: true, templates: [{ name: 'hidden_tpl', language: 'en', variableCount: 0, bodyText: 'Hidden' }] })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async (_id, params) => {
        const list = params.contactId === 'ct-1' ? [...msgs, ...sentReplies] : []
        return { messages: list, hasMore: params.contactId === 'ct-1' && !params.before, nextBefore: 'wa-1', contacts: structuredClone(contacts) }
      }),
      draftWhatsAppReply: vi.fn(async (_id, payload) => ({
        draft: payload.mode === 'improve'
          ? 'Improved: Our technician has scheduled a follow-up check for CAS-2026-401.'
          : 'Hello, we are checking the corridor lighting status for CAS-2026-401.',
        cautions: ['Confirm time slot before sending.'],
        aiSource: 'groq',
      })),
      sendWhatsAppMessage: vi.fn(async (_id, payload) => {
        const msg = { id: 'wa-out-new', caseId: 'c1', contactId: payload.contactId, direction: 'outbound', messageMode: 'freeform', body: payload.body, status: 'accepted', senderLabel: 'Manager One', createdAt: new Date().toISOString() }
        sentReplies.push(msg)
        return { deduplicated: false, outcome: 'accepted', message: msg }
      }),
    }

    await renderNode(<CaseActionCentre me={manager} service={svc} />)
    await act(async () => byText('tr', /CAS-2026-401/).click())
    await act(async () => byText('.case-ws-nav [role="tab"]', en['cases.d.comms']).click())

    // 1. Header simplified, Insights closed by default, template UI hidden
    const commTop = document.querySelector('.comm-top')
    expect(commTop.textContent).toContain(en['cases.d.comms'])
    expect(commTop.textContent).not.toContain('CAS-2026-401')
    expect(document.querySelector('.comm-insights')).toBeNull()
    expect(svc.listWhatsAppTemplates).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Choose Template')

    // 2. Collapsible case navigation sidebar & single filter dropdown in conversation list
    await act(async () => document.querySelector(`button[aria-label="${en['cases.ws.collapseNav']}"]`).click())
    expect(document.querySelector('.case-ws-main.is-nav-collapsed')).toBeTruthy()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.ws.expandNav']}"]`).click())
    expect(document.querySelector('.case-ws-main.is-nav-collapsed')).toBeNull()

    expect(document.querySelector(`select[aria-label="${en['cases.comm.filterLabel']}"]`)).toBeTruthy()
    expect(document.querySelector('.comm-sidebar-filters')).toBeNull()
    expect(document.querySelector('.comm-status-chip.is-sending_failed').textContent).toContain(en['cases.comm.status.sending_failed'])

    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.collapseSidebar']}"]`).click())
    expect(document.querySelector('.comm-grid.is-sidebar-collapsed')).toBeTruthy()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.expandSidebar']}"]`).click())
    expect(document.querySelector('.comm-grid.is-sidebar-collapsed')).toBeNull()

    // 3. 10-message thread + toggleable Search toolbar
    expect(document.querySelectorAll('.comm-bubble').length).toBe(10)
    expect(document.querySelector('.comm-thread-toolbar')).toBeNull()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.searchMessagesBtn']}"]`).click())
    const threadSearch = document.querySelector(`input[aria-label="${en['cases.comm.searchThreadPlaceholder']}"]`)
    await setInput(threadSearch, 'stairwell')
    expect(document.querySelectorAll('.comm-bubble').length).toBe(2)
    await act(async () => document.querySelector(`.comm-thread-toolbar button[aria-label="${en['cases.create.dismiss']}"]`).click())
    expect(document.querySelectorAll('.comm-bubble').length).toBe(10)

    // 4. Direct in-app Suggest reply -> Edit -> Improve -> Review & Send -> Sent directly in SyncAI without templates or Copy!
    await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    expect(composer().value).toContain('Hello, we are checking the corridor lighting status for CAS-2026-401.')
    await setInput(composer(), `${composer().value} Team arriving at 3pm.`)
    await act(async () => byText('.comm-ai-banner button', en['cases.comm.improveDraftShort']).click())
    expect(composer().value).toBe('Improved: Our technician has scheduled a follow-up check for CAS-2026-401.')
    await setInput(composer(), `${composer().value} Confirmed inside SyncAI.`)

    await act(async () => byText('.comm-composer button', en['cases.wa.reviewSend']).click())
    const confirmCheckbox = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((cb) => (
      cb.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck'])
    ))
    await act(async () => confirmCheckbox.click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`)).click())

    expect(svc.sendWhatsAppMessage).toHaveBeenCalledWith('c1', expect.objectContaining({
      contactId: 'ct-1',
      confirmed: true,
      mode: 'freeform',
      body: 'Improved: Our technician has scheduled a follow-up check for CAS-2026-401. Confirmed inside SyncAI.',
    }))
    expect(document.body.textContent).toContain('Confirmed inside SyncAI.')
    expect(document.body.textContent).toContain(en['cases.wa.status.accepted'])

    // 5. Draft survives Insights open/close & Escape closes only Insights drawer
    await setInput(composer(), 'Draft kept across insights')
    await act(async () => byText('.comm-top-actions button', en['cases.comm.insights']).click())
    expect(document.querySelector('.comm-insights.comm-insights-drawer')).toBeTruthy()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('.comm-insights')).toBeNull()
    expect(document.querySelector('.case-details-dialog')).toBeTruthy()
    expect(composer().value).toBe('Draft kept across insights')

    // 6. Closed messaging window: hides templates, allows manual & AI drafting, blocks free-form sending until contact replies!
    await act(async () => byText('.comm-conv-item', 'Sparkle Electrical Pte Ltd').click())
    expect(document.querySelector('.comm-window-banner').textContent).toContain(en['cases.comm.windowClosedDraftOnly'])
    expect(document.querySelector('.comm-window-banner').textContent).not.toContain('Choose Template')
    expect(composer().disabled).toBe(false)
    await setInput(composer(), 'Manual closed-window draft')
    expect(composer().value).toBe('Manual closed-window draft')
    await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())
    expect(composer().value).toBe('Manual closed-window draft')
    await act(async () => byText('.comm-suggestion-preview button', en['cases.comm.replaceDraft']).click())
    expect(composer().value).toBe('Hello, we are checking the corridor lighting status for CAS-2026-401.')
    expect(byText('.comm-composer button', en['cases.wa.reviewSend']).disabled).toBe(true)
  }, 15_000)

  it('surfaces real Meta payment/eligibility failures, preserves scroll during polling, and handles dark theme & 390x844 mobile navigation', async () => {
    const kase = seedCase()
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0, lastMessageAt: pastMin(10) },
    ]
    let threadMsgs = seedTenMessages()
    const actions = {
      listContacts: vi.fn(async () => ({ contacts, whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async (_id, params) => (
        params.before
          ? { messages: [{ id: 'wa-0', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '0. Older report yesterday.', status: 'received', createdAt: pastHour(48) }], hasMore: false, contacts }
          : { messages: structuredClone(threadMsgs), hasMore: true, nextBefore: 'wa-1', contacts }
      )),
      sendWhatsAppMessage: vi.fn(async (_id, payload) => {
        const failedRow = {
          id: 'wa-fail-pay',
          caseId: 'c1',
          contactId: 'ct-1',
          direction: 'outbound',
          messageMode: 'freeform',
          body: payload.body,
          status: 'failed',
          errorCode: 'whatsapp_payment_required',
          errorMessage: 'Meta WhatsApp Business payment or billing setup is required before messages can be delivered (Meta 131042).',
          createdAt: new Date().toISOString(),
        }
        threadMsgs = [...threadMsgs, failedRow]
        return { deduplicated: false, outcome: 'failed', message: failedRow }
      }),
    }

    vi.useFakeTimers()
    try {
      await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />, webDarkTheme)
      await act(async () => { await vi.advanceTimersByTimeAsync(25) })

      // Failed Meta billing/eligibility response never simulates success and shows real error banner + preserves draft
      const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
      await setInput(composer(), 'Attempting real send')
      await act(async () => byText('.comm-composer button', en['cases.wa.reviewSend']).click())
      const cb = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((c) => c.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck']))
      await act(async () => cb.click())
      await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`)).click())
      expect(document.body.textContent).toContain('Meta 131042')
      expect(composer().value).toBe('Attempting real send')

      const thread = document.querySelector('.comm-thread')
      Object.defineProperty(thread, 'scrollHeight', { value: 1200, configurable: true })
      Object.defineProperty(thread, 'clientHeight', { value: 420, configurable: true })
      thread.scrollTop = 100
      await act(async () => {
        thread.dispatchEvent(new Event('scroll'))
      })
      expect(byText('button', en['cases.comm.jumpLatest'])).toBeTruthy()

      // Background poll delivers new inbound contact reply without scrolling user away
      threadMsgs = [
        ...threadMsgs,
        { id: 'wa-11', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: '11. Received your update, thank you!', status: 'received', createdAt: new Date().toISOString() },
      ]
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(document.body.textContent).toContain('11. Received your update, thank you!')
      expect(thread.scrollTop).toBe(100)

      await act(async () => byText('button', en['cases.comm.jumpLatest']).click())
      expect(thread.scrollTop).toBe(1200)

      await act(async () => byText('.comm-thread button', en['cases.wa.loadOlder']).click())
      expect(document.body.textContent).toContain('0. Older report yesterday.')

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

  it('updates live via SSE stream without refresh, shows immediate Sending state, and supports changing designated case route', async () => {
    const kase = seedCase()
    const contacts = [
      {
        id: 'ct-1',
        caseId: 'c1',
        name: 'Shared Contractor',
        contactType: 'contractor',
        hasPhone: true,
        maskedPhone: '+65 •••• 2222',
        whatsappEligible: true,
        consentStatus: 'granted',
        windowOpen: true,
        active: true,
        unreadCount: 0,
        inboundRouting: {
          routingMode: 'unassigned_ambiguous',
          sharedActiveCaseCount: 2,
          authorisedCases: [
            { caseId: 'c1', number: 'CAS-2026-401', title: 'Corridor downlight fault', isCurrentCase: true },
            { caseId: 'c2', number: 'CAS-2026-402', title: 'Lift lobby water seepage', isCurrentCase: false },
          ],
          designatedCaseId: null,
          canChangeRoute: true,
        },
      },
    ]
    let threadMsgs = [
      { id: 'wa-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Arriving soon.', status: 'received', createdAt: pastMin(5) },
    ]
    let sseEmit = null
    let sseStatus = null
    let resolveSend = null

    const actions = {
      listContacts: vi.fn(async () => ({ contacts, whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async () => ({ messages: structuredClone(threadMsgs), hasMore: false, contacts: structuredClone(contacts) })),
      subscribeWhatsAppSync: vi.fn(({ onEvent, onStatusChange }) => {
        sseEmit = onEvent
        sseStatus = onStatusChange
        onStatusChange?.('connected')
        return () => {}
      }),
      sendWhatsAppMessage: vi.fn(() => new Promise((r) => { resolveSend = r })),
      setConversationRoute: vi.fn(async (_cid, _ctId, body) => {
        contacts[0].inboundRouting = {
          ...contacts[0].inboundRouting,
          routingMode: body.targetCaseId === 'c1' ? 'designated_here' : 'designated_elsewhere',
          designatedCaseId: body.targetCaseId,
          designatedCaseNumber: body.targetCaseId === 'c1' ? 'CAS-2026-401' : 'CAS-2026-402',
        }
        return { contacts: structuredClone(contacts) }
      }),
    }

    await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)

    // Live sync indicator active & routing bar rendered
    expect(document.querySelector('.comm-sync-dot.is-live')).toBeTruthy()
    expect(document.body.textContent).toContain('Shared across 2 cases')

    // Preserve draft while SSE delivers new inbound message instantaneously (zero refresh)
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer(), 'Draft preserved across SSE')
    threadMsgs = [
      ...threadMsgs,
      { id: 'wa-2', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Real-time SSE inbound reply!', status: 'received', createdAt: new Date().toISOString() },
    ]
    await act(async () => {
      sseStatus?.('connected')
      sseEmit?.({ type: 'message', caseId: 'c1' })
    })
    expect(document.body.textContent).toContain('Real-time SSE inbound reply!')
    expect(composer().value).toBe('Draft preserved across SSE')

    // Clicking Send immediately shows Sending… state until provider response resolves -> then updates via status SSE to Delivered
    await act(async () => byText('.comm-composer button', en['cases.wa.reviewSend']).click())
    const cb = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((c) => c.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck']))
    await act(async () => cb.click())
    const sendBtn = byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`))
    await act(async () => {
      sendBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(document.querySelector('.comm-thread').textContent).toContain(en['cases.wa.status.sending'])

    const outRow = { id: 'wa-3', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: 'Draft preserved across SSE', status: 'accepted', createdAt: new Date().toISOString() }
    threadMsgs = [...threadMsgs, outRow]
    await act(async () => {
      resolveSend?.({ deduplicated: false, outcome: 'accepted', message: outRow })
      await Promise.resolve()
    })
    expect(document.querySelector('.comm-thread').textContent).toContain(en['cases.wa.status.accepted'])

    threadMsgs = threadMsgs.map((m) => (m.id === 'wa-3' ? { ...m, status: 'delivered' } : m))
    await act(async () => { sseEmit?.({ type: 'message', caseId: 'c1', status: 'delivered' }) })
    expect(document.querySelector('.comm-thread').textContent).toContain(en['cases.wa.status.delivered'])

    // Designate / Change inbound route dialog persists target case cleanly
    await act(async () => byText('.comm-route-bar button', en['cases.wa.routeSetBtn']).click())
    const routeSelect = document.querySelector(`[role="dialog"] select[aria-label="${en['cases.wa.routeTargetCase']}"]`)
    await setInput(routeSelect, 'c1')
    const reasonInput = document.querySelector('[role="dialog"] input')
    await setInput(reasonInput, 'Contractor discussing CAS-2026-401 lighting')
    await act(async () => byText('[role="dialog"] button', en['cases.wa.routeSaveBtn']).click())
    expect(actions.setConversationRoute).toHaveBeenCalledWith('c1', 'ct-1', expect.objectContaining({
      targetCaseId: 'c1',
      reason: 'Contractor discussing CAS-2026-401 lighting',
    }))
    expect(document.body.textContent).toContain(en['cases.wa.routeBadgeHere'])
  })

  it('shows employee role/method attribution, moves ack to overflow menu, clears sticky failure & warns on concurrent colleague reply', async () => {
    const kase = seedCase()
    const officer = { id: 'u1', status: 'active', role: 'member', displayName: 'Officer One', email: 'off@em.sg' }
    const contacts = [
      {
        id: 'ct-1',
        caseId: 'c1',
        name: 'Mrs Tan',
        contactType: 'resident',
        hasPhone: true,
        maskedPhone: '+65 •••• 1122',
        whatsappEligible: true,
        consentStatus: 'granted',
        windowOpen: true,
        active: true,
        unreadCount: 1,
        failedCount: 0,
        historicalFailedCount: 1,
        repliedStatus: 'replied',
        lastReplyByUserId: 'm1',
        lastReplyByLabel: 'Manager One',
        lastReplyByRole: 'manager',
        lastSuccessfulReplyAt: pastMin(2),
        conversationStatus: 'awaiting_response',
      },
    ]
    let threadMsgs = [
      { id: 'wa-in-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Need help with corridor light.', status: 'received', matchStatus: 'matched', createdAt: pastMin(10) },
      { id: 'wa-out-old-fail', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', senderUserId: 'u1', senderLabel: 'Officer One', senderRole: 'member', sendMethod: 'manual', body: 'Old failed send', status: 'failed', matchStatus: 'matched', createdAt: pastMin(8) },
      { id: 'wa-out-ok', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', senderUserId: 'm1', senderLabel: 'Manager One', senderRole: 'manager', sendMethod: 'ai_assisted', body: 'Manager replied just now.', status: 'delivered', matchStatus: 'matched', createdAt: pastMin(2) },
    ]
    let sseEmit = null
    const actions = {
      listContacts: vi.fn(async () => ({
        contacts: structuredClone(contacts),
        whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true, displayPhoneNumber: '+6565550199', aiDraftingEnabled: true },
      })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async () => ({ messages: structuredClone(threadMsgs), hasMore: false, contacts: structuredClone(contacts) })),
      subscribeWhatsAppSync: vi.fn(({ onEvent, onStatusChange }) => {
        sseEmit = onEvent
        onStatusChange?.('connected')
        return () => {}
      }),
      draftWhatsAppReply: vi.fn(async (_cid, body) => ({
        draft: body.mode === 'shorten' ? 'Short reply.' : 'Formal Town Council reply.',
        aiSource: 'groq',
      })),
      acknowledgeWhatsAppMessage: vi.fn(async () => ({ message: { id: 'wa-in-1', acknowledgedAt: new Date().toISOString() } })),
      sendWhatsAppMessage: vi.fn(async () => ({ deduplicated: false, outcome: 'accepted', message: { id: 'wa-sent-1', status: 'accepted' } })),
    }

    await renderNode(<CaseCommsWorkspace kase={kase} me={officer} teams={teams} actions={actions} />)

    // Sidebar displays shared "Replied by Manager One" instead of old resolved Sending failed, while Officer unread=1 remains visible
    expect(document.querySelector('.comm-status-chip.is-sending_failed')).toBeNull()
    expect(document.querySelector('.comm-conv-item').textContent).toContain('Replied by Manager One')
    expect(document.querySelector('.comm-unread-badge').textContent).toBe('1')

    // Outgoing bubble shows employee name + role chip + AI-assisted sendMethod chip
    expect(document.body.textContent).toContain(en['cases.comm.roleManager'])
    expect(document.body.textContent).toContain(en['cases.comm.sendMethodAi'])

    // No large inline Acknowledge button on every inbound message; optional Operational acknowledgement is inside overflow menu
    expect(byText('.comm-bubble-status-ops button', en['cases.wa.ackBtn'])).toBeUndefined()
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.messageActions']}"]`).click())
    await act(async () => byText('[role="menuitem"]', en['cases.comm.ackMenuAction']).click())
    await setInput(document.querySelector(`input[placeholder="${en['cases.wa.ackPlaceholder']}"]`), 'Logged contractor commitment')
    await act(async () => byText('.comm-bubble-status-ops button', en['cases.wa.ackConfirm']).click())
    expect(actions.acknowledgeWhatsAppMessage).toHaveBeenCalledWith('c1', 'wa-in-1', { note: 'Logged contractor commitment' })

    // Type draft as Officer, then Manager replies concurrently via SSE -> discreet warning banner appears WITHOUT wiping draft
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer(), 'Officer ongoing draft text')
    threadMsgs = [
      ...threadMsgs,
      { id: 'wa-out-concurrent', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', senderUserId: 'm1', senderLabel: 'Manager One', senderRole: 'manager', sendMethod: 'manual', body: 'Concurrent colleague reply', status: 'accepted', matchStatus: 'matched', createdAt: new Date(Date.now() + 2000).toISOString() },
    ]
    await act(async () => {
      sseEmit?.({ type: 'message', caseId: 'c1', senderUserId: 'm1', direction: 'outbound', status: 'accepted' })
    })
    expect(document.querySelector('.comm-conflict-bar')).toBeTruthy()
    expect(document.querySelector('.comm-conflict-bar').textContent).toContain('Manager One')
    expect(composer().value).toBe('Officer ongoing draft text')

    // AI composer overflow actions ("Make more professional", "Make shorter") work inside SyncAI
    await act(async () => document.querySelector(`button[aria-label="${en['cases.comm.moreActions']}"]`).click())
    await act(async () => byText('[role="menuitem"]', en['cases.comm.makeShorter']).click())
    expect(actions.draftWhatsAppReply).toHaveBeenCalledWith('c1', expect.objectContaining({ mode: 'shorten' }))
    expect(composer().value).toBe('Short reply.')
  }, 15000)

  it('queues forced SSE refreshes arriving mid-poll and catches up on reconnect without wiping drafts', async () => {
    const kase = seedCase()
    const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager One' }
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Contractor 0822', contactType: 'contractor', hasPhone: true, maskedPhone: '+65 •••• 0822', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0 },
    ]
    let threadMsgs = [
      { id: 'wa-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Initial message 1', status: 'received', createdAt: pastMin(5) },
    ]
    let sseEmit = null
    let sseStatus = null
    let holdDeferred = null
    let callCount = 0
    const actions = {
      listContacts: vi.fn(async () => ({ contacts: structuredClone(contacts), whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async () => {
        callCount++
        if (callCount === 2) {
          await new Promise((r) => { holdDeferred = r })
        }
        return { messages: structuredClone(threadMsgs), hasMore: false, contacts: structuredClone(contacts) }
      }),
      subscribeWhatsAppSync: vi.fn(({ onEvent, onStatusChange }) => {
        sseEmit = onEvent
        sseStatus = onStatusChange
        onStatusChange?.('connected')
        return () => {}
      }),
    }

    await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer(), 'Draft kept across reconnect')

    // Call #2 simulates an in-flight silent poll; while it is pending, SSE pushes message #2 -> must queue follow-up fetch
    await act(async () => {
      sseStatus?.('reconnecting')
      await Promise.resolve()
    })
    await act(async () => {
      sseStatus?.('connected')
      await Promise.resolve()
    })
    threadMsgs = [
      ...threadMsgs,
      { id: 'wa-2', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Queued SSE message #2', status: 'received', createdAt: pastMin(1) },
    ]
    await act(async () => {
      sseEmit?.({ type: 'message', caseId: 'c1' })
      await Promise.resolve()
    })
    await act(async () => {
      holdDeferred?.()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.body.textContent).toContain('Queued SSE message #2')
    expect(composer().value).toBe('Draft kept across reconnect')
  }, 15000)

  it('preserves existing draft on Suggest reply, previews suggestion with Replace/Insert/Keep, and supports Undo', async () => {
    const kase = seedCase()
    const contacts = [
      {
        id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122',
        whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0,
        repliedStatus: 'awaiting_response',
      },
    ]
    const actions = {
      listContacts: vi.fn(async () => ({
        contacts,
        whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true, displayPhoneNumber: '+6565550199', aiDraftingEnabled: true },
      })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async () => ({
        messages: [{ id: 'wa-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'When is the technician arriving?', status: 'received', createdAt: pastMin(5) }],
        hasMore: false,
        contacts,
      })),
      draftWhatsAppReply: vi.fn(async () => ({ draft: 'Technician will arrive at 2pm today.', aiSource: 'groq' })),
    }

    await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)

    await setInput(composer(), 'My custom notes: ')
    await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())

    // Existing draft is preserved and preview appears
    expect(composer().value).toBe('My custom notes: ')
    expect(document.body.textContent).toContain(en['cases.comm.suggestionPreviewTitle'])
    expect(document.body.textContent).toContain('Technician will arrive at 2pm today.')

    // Keep current draft dismisses preview without changing composer
    await act(async () => byText('.comm-suggestion-preview button', en['cases.comm.keepCurrentDraft']).click())
    expect(composer().value).toBe('My custom notes: ')
    expect(document.querySelector('.comm-suggestion-preview')).toBeNull()

    // Suggest again and Replace draft -> replaces and offers Undo
    await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())
    await act(async () => byText('.comm-suggestion-preview button', en['cases.comm.replaceDraft']).click())
    expect(composer().value).toBe('Technician will arrive at 2pm today.')
    await act(async () => byText('button', en['cases.comm.undoDraftChange']).click())
    expect(composer().value).toBe('My custom notes: ')
  }, 15000)

  it('QA-01, QA-03, QA-14 & QA-22: resolves safe local placeholders, blocks unresolved ones, shows empty follow-up notice, and manages Insights focus', async () => {
    const kase = seedCase()
    const contacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mrs Tan', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 1122', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0, lastMessageAt: pastMin(5) },
    ]
    const actions = {
      listContacts: vi.fn(async () => ({ contacts, whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async () => ({
        messages: [{ id: 'wa-1', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'When can the inspector visit?', status: 'received', createdAt: pastMin(4) }],
        hasMore: false,
        contacts,
      })),
      draftWhatsAppReply: vi.fn(async () => ({
        draft: 'Dear [Recipient], regarding [Case Number], we will inspect at [Time]. Regards, [Your Name].',
        aiSource: 'groq',
        cautions: [],
      })),
      analyzeCommunications: vi.fn(async () => ({ actions: [] })),
      sendWhatsAppMessage: vi.fn(async (_id, payload) => ({
        deduplicated: false,
        outcome: 'sent',
        message: { id: 'wa-sent', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: payload.body, status: 'accepted', createdAt: new Date().toISOString() },
      })),
    }

    await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })

    // 1. QA-01 & QA-03: With an existing draft, AI reply locally resolves [Recipient], [Case Number], [Your Name], previews suggestion, & leaves [Time] flagged
    const composer = () => document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer(), 'Manual note kept until replaced')
    await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())
    const previewText = document.querySelector('.comm-suggestion-preview-text')?.textContent || ''
    expect(previewText).toContain('Dear Mrs Tan, regarding CAS-2026-401, we will inspect at [Time]. Regards, Manager One.')
    expect(previewText).not.toContain('[Recipient]')
    expect(previewText).not.toContain('[Your Name]')

    await act(async () => byText('.comm-suggestion-preview button', en['cases.comm.replaceDraft']).click())
    expect(composer().value).toContain('[Time]')
    expect(document.body.textContent).toContain(en['cases.wa.unresolvedPlaceholders'].replace('{tokens}', '[Time]'))
    expect(byText('.comm-composer button', en['cases.wa.reviewSend']).disabled).toBe(true)

    // Filling [Time] + keeping legitimate bracketed operational markers enables Review & Send and sends
    await setInput(composer(), '[URGENT] Dear Mrs Tan, regarding CAS-2026-401, [Blk 12] [#03-11] inspection is at [2pm update].')
    expect(byText('.comm-composer button', en['cases.wa.reviewSend']).disabled).toBe(false)
    await act(async () => byText('.comm-composer button', en['cases.wa.reviewSend']).click())
    const cb = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((c) => c.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck']))
    await act(async () => cb.click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`)).click())
    expect(actions.sendWhatsAppMessage).toHaveBeenCalledWith('c1', expect.objectContaining({
      body: '[URGENT] Dear Mrs Tan, regarding CAS-2026-401, [Blk 12] [#03-11] inspection is at [2pm update].',
    }))

    // 2. QA-22: Opening Insights moves focus into panel; Escape/Close restores focus to Insights trigger button
    const insightsBtn = byText('.comm-top-actions button', en['cases.comm.insights'])
    await act(async () => insightsBtn.click())
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(document.querySelector('.comm-insights')?.contains(document.activeElement)).toBe(true)

    // 3. QA-14: Identify follow-ups returning empty list displays explicit feedback notice
    await act(async () => byText('.comm-insights button', en['cases.comm.actionFindFollowUps']).click())
    expect(document.body.textContent).toContain(en['cases.wa.noFollowUpsFound'])

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(document.querySelector('.comm-insights')).toBeNull()
    expect(document.activeElement).toBe(insightsBtn)
  }, 15_000)

  it('Phase 4: prefers unread conversation by default and never switches away while officer is actively drafting', async () => {
    const kase = seedCase()
    let pollStep = 0
    const ctReadNewer = { id: 'ct-read', caseId: 'c1', name: 'Read Newer Contact', contactType: 'contractor', hasPhone: true, maskedPhone: '+65 •••• 1111', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0, lastMessageAt: pastMin(1) }
    const ctUnreadOlder = { id: 'ct-unread', caseId: 'c1', name: 'Unread Priority Contact', contactType: 'resident', hasPhone: true, maskedPhone: '+65 •••• 2222', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 2, lastMessageAt: pastMin(20) }

    const actions = {
      listContacts: vi.fn(async () => ({ contacts: [ctReadNewer, ctUnreadOlder], whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(async (_id, params) => ({
        messages: [{ id: `m-${params.contactId}`, caseId: 'c1', contactId: params.contactId, direction: 'inbound', messageMode: 'inbound', body: `Thread for ${params.contactId}`, status: 'received', createdAt: pastMin(2) }],
        hasMore: false,
        contacts: pollStep === 0 ? [ctReadNewer, ctUnreadOlder] : [{ ...ctReadNewer, unreadCount: 3 }, ctUnreadOlder],
      })),
    }

    vi.useFakeTimers()
    try {
      await renderNode(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)
      await act(async () => { await vi.advanceTimersByTimeAsync(25) })

      // Default selection chose Unread Priority Contact even though Read Newer Contact had a more recent timestamp
      expect(document.body.textContent).toContain('Thread for ct-unread')
      const composer = document.querySelector(`textarea[aria-label="${en['cases.wa.draftLabel']}"]`)
      await setInput(composer, 'Work-in-progress reply to ct-unread')

      // Background poll bumps unreadCount on ct-read, but active selection stays on ct-unread & draft is untouched
      pollStep = 1
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(document.body.textContent).toContain('Thread for ct-unread')
      expect(composer.value).toBe('Work-in-progress reply to ct-unread')
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)
})
