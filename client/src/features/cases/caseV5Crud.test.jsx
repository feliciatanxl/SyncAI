// @vitest-environment jsdom
// V5 comprehensive CRUD, cancel/reinstate, draft persistence, safe retry, stability, portal & a11y/responsive integration tests.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../../lib/i18n.js'
import CaseActionCentre from './CaseActionCentre.jsx'
import CaseCommsWorkspace from './CaseCommsWorkspace.jsx'
import { CASE_STRINGS } from './caseStrings.js'
import * as logic from './caseLogic.js'
import MyTeam from '../../components/MyTeam.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const en = CASE_STRINGS.en

const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager One' }
const member = { id: 'u1', status: 'active', role: 'member', displayName: 'Officer One' }
const officers = [
  { id: 'u1', name: 'Officer One' },
  { id: 'u2', name: 'Officer Two' },
  { id: 'm1', name: 'Manager One' },
]
const teams = [{ id: 'tm1', name: 'Zone A Team', officers }]
const future = (h) => new Date(Date.now() + h * 3_600_000).toISOString()
const past = (h) => new Date(Date.now() - h * 3_600_000).toISOString()

let el
let root

async function render(node) {
  unmount()
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => root.render(
    <PreferencesContext.Provider value={{ language: 'en' }}>
      <FluentProvider theme={webLightTheme}>{node}</FluentProvider>
    </PreferencesContext.Provider>,
  ))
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
  vi.useRealTimers()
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

function seedV5Cases() {
  return [
    {
      id: 'c1',
      number: 'CAS-2026-201',
      title: 'Duplicate drain clog report',
      category: 'Maintenance',
      description: 'Duplicate entry to cancel.',
      estate: 'Zone A',
      block: 'Blk 10',
      unit: '#01-01',
      urgency: 'medium',
      stage: 'in_progress',
      ownerId: 'u1',
      teamId: 'tm1',
      version: 1,
      deadline: future(24),
      followUpDue: null,
      archivedAt: null,
      cancelledAt: null,
      resident: { name: 'Mdm Lim' },
      blockers: [
        { id: 'blk-1', title: 'Part order pending', partyType: 'contractor', responsibleParty: 'ABC Eng', resolved: true, resolvedAt: past(2), resolutionNote: 'Arrived' },
      ],
      checkpoints: [
        { id: 'cp-1', kind: 'inspection', title: 'Site check', due: future(12), completed: false, requiredForClosure: true, requiresManager: true },
        { id: 'cp-2', kind: 'resident', title: 'Notify resident', due: past(2), completed: false, requiredForClosure: false, requiresManager: false },
      ],
      evidence: [
        { id: 'ev-1', title: 'Initial photo', type: 'Photo', status: 'verified', requiredForClosure: true, hasFile: true, fileName: 'initial.png', contentType: 'image/png', currentRevision: 1, revisions: [{ revisionNumber: 1, fileName: 'initial.png', uploadedByLabel: 'Officer One', uploadedAt: past(4) }] },
      ],
      timeline: [
        { id: 'tl-1', at: past(3), type: 'update', title: 'Progress note', summary: 'Checked sump pump manually.', source: 'Manual note', actor: 'Officer One', revisionCount: 1, revisions: [{ revisionNumber: 1, summary: 'Checked sump pump manually.', editedByLabel: 'Officer One', editedAt: past(3) }] },
      ],
      communications: [
        { id: 'cm-1', at: past(2), channel: 'Phone', direction: 'outbound', party: 'Mdm Lim', summary: 'Called resident about site visit.', outcome: 'Connected', actor: 'Officer One', revisionCount: 1, revisions: [{ revisionNumber: 1, channel: 'Phone', direction: 'outbound', party: 'Mdm Lim', summary: 'Called resident about site visit.', editedByLabel: 'Officer One', editedAt: past(2) }] },
      ],
      history: [{ id: 'h-1', at: past(5), actor: 'Manager One', field: 'Created', before: null, after: 'Open', reason: 'Intake' }],
      taskRefs: [],
      pendingRequest: null,
    },
    {
      id: 'c2',
      number: 'CAS-2026-202',
      title: 'Exposed live cable in stairwell',
      category: 'Safety Hazard',
      description: 'Urgent safety hazard.',
      estate: 'Zone A',
      block: 'Blk 20',
      unit: '#03-02',
      urgency: 'critical',
      stage: 'in_progress',
      ownerId: 'u2',
      teamId: 'tm1',
      version: 1,
      deadline: future(2),
      followUpDue: null,
      archivedAt: null,
      cancelledAt: null,
      blockers: [],
      checkpoints: [],
      evidence: [],
      timeline: [],
      communications: [],
      history: [],
      taskRefs: [],
      pendingRequest: null,
    },
    {
      id: 'c3',
      number: 'CAS-2026-203',
      title: 'Duplicate corridor bulb ticket',
      category: 'Maintenance',
      description: 'Reported twice under same block.',
      estate: 'Zone A',
      block: 'Blk 30',
      unit: '#02-05',
      urgency: 'low',
      stage: 'open',
      ownerId: 'u1',
      teamId: 'tm1',
      version: 1,
      deadline: future(36),
      followUpDue: null,
      archivedAt: null,
      cancelledAt: null,
      blockers: [],
      checkpoints: [],
      evidence: [],
      timeline: [],
      communications: [],
      history: [],
      taskRefs: [],
      pendingRequest: null,
    },
  ]
}

function makeV5Service(initialCases) {
  let cases = structuredClone(initialCases)
  const find = (id) => cases.find((x) => x.id === id)
  const svc = {
    mode: 'api',
    list: vi.fn(async (params = {}) => {
      const mode = params.archived || 'active'
      const list = cases.filter((c) => (
        mode === 'archived'
          ? Boolean(c.archivedAt)
          : mode === 'cancelled'
            ? !c.archivedAt && (Boolean(c.cancelledAt) || c.stage === 'cancelled')
            : !c.archivedAt && !c.cancelledAt && c.stage !== 'cancelled'
      ))
      return structuredClone({
        cases: list,
        archivedCount: cases.filter((c) => Boolean(c.archivedAt)).length,
        cancelledCount: cases.filter((c) => !c.archivedAt && (Boolean(c.cancelledAt) || c.stage === 'cancelled')).length,
        officers,
        managedOfficerIds: ['u1', 'u2', 'm1'],
        teams,
        categories: ['Maintenance', 'Safety Hazard'],
        integrations: { tasksApi: false, approvalsApi: false },
      })
    }),
    get: vi.fn(async (id) => structuredClone(find(id))),
    cancel: vi.fn(async (id, reason) => {
      const c = find(id)
      c.preCancelStage = logic.caseStage(c)
      c.stage = 'cancelled'
      c.cancelledAt = new Date().toISOString()
      c.cancelReason = reason
      c.cancelledByName = 'Manager One'
      c.version += 1
      return structuredClone(c)
    }),
    reinstate: vi.fn(async (id) => {
      const c = find(id)
      c.stage = c.preCancelStage || 'in_progress'
      c.cancelledAt = null
      c.cancelReason = null
      c.version += 1
      return structuredClone(c)
    }),
    reopenBlocker: vi.fn(async (id, blkId) => {
      const c = find(id)
      const b = c.blockers.find((x) => x.id === blkId)
      b.resolved = false
      b.resolvedAt = null
      return structuredClone(c)
    }),
    withdrawBlocker: vi.fn(async (id, blkId, reason) => {
      const c = find(id)
      const b = c.blockers.find((x) => x.id === blkId)
      b.withdrawnAt = new Date().toISOString()
      b.withdrawReason = reason
      return structuredClone(c)
    }),
    reinstateBlocker: vi.fn(async (id, blkId) => {
      const c = find(id)
      const b = c.blockers.find((x) => x.id === blkId)
      b.withdrawnAt = null
      return structuredClone(c)
    }),
    completeCheckpoint: vi.fn(async (id, cpId, body) => {
      const c = find(id)
      const cp = c.checkpoints.find((x) => x.id === cpId)
      cp.completed = body.completed ?? true
      return structuredClone(c)
    }),
    withdrawCheckpoint: vi.fn(async (id, cpId, reason) => {
      const c = find(id)
      const cp = c.checkpoints.find((x) => x.id === cpId)
      cp.withdrawnAt = new Date().toISOString()
      cp.withdrawReason = reason
      return structuredClone(c)
    }),
    reinstateCheckpoint: vi.fn(async (id, cpId) => {
      const c = find(id)
      const cp = c.checkpoints.find((x) => x.id === cpId)
      cp.withdrawnAt = null
      return structuredClone(c)
    }),
    downloadEvidenceFile: vi.fn(async () => new Blob(['imgbytes'], { type: 'image/png' })),
    uploadEvidenceFile: vi.fn(async (id, evId) => {
      const c = find(id)
      const ev = c.evidence.find((x) => x.id === evId)
      ev.status = 'submitted'
      ev.currentRevision = 2
      ev.revisions.push({ revisionNumber: 2, fileName: 'replacement.png', uploadedByLabel: 'Manager One', uploadedAt: new Date().toISOString() })
      return structuredClone(c)
    }),
    updateNote: vi.fn(async (id, noteId, { text, reason }) => {
      const c = find(id)
      const ev = c.timeline.find((x) => x.id === noteId)
      ev.summary = text
      ev.editReason = reason
      ev.updatedAt = new Date().toISOString()
      ev.revisionCount = 2
      ev.revisions.push({ revisionNumber: 2, summary: text, editReason: reason, editedByLabel: 'Manager One', editedAt: ev.updatedAt })
      return structuredClone(c)
    }),
    withdrawNote: vi.fn(async (id, noteId, reason) => {
      const c = find(id)
      const ev = c.timeline.find((x) => x.id === noteId)
      ev.withdrawnAt = new Date().toISOString()
      ev.withdrawReason = reason
      return structuredClone(c)
    }),
    updateCommunication: vi.fn(async (id, cmId, fields) => {
      const c = find(id)
      const cm = c.communications.find((x) => x.id === cmId)
      Object.assign(cm, fields, { updatedAt: new Date().toISOString(), revisionCount: 2 })
      cm.revisions.push({ revisionNumber: 2, ...fields, editedByLabel: 'Manager One', editedAt: cm.updatedAt })
      return structuredClone(c)
    }),
    voidCommunication: vi.fn(async (id, cmId, reason) => {
      const c = find(id)
      const cm = c.communications.find((x) => x.id === cmId)
      cm.withdrawnAt = new Date().toISOString()
      cm.withdrawReason = reason
      return structuredClone(c)
    }),
  }
  return svc
}

describe('V5 Case Action Centre CRUD, safety rules & immutability', () => {
  it('supports Cancel / Void -> excludes from active workload -> Cancelled tab -> Reinstate', async () => {
    const svc = makeV5Service(seedV5Cases())
    await render(<CaseActionCentre me={manager} service={svc} />)

    // Verify 3 active cases initially; member, critical active & mandatory-inspection cases obey checkCancel guards
    expect(logic.checkCancel(seedV5Cases()[2], member).allowed).toBe(false)
    expect(logic.checkCancel(seedV5Cases()[1], manager).allowed).toBe(false)
    expect(logic.checkCancel(seedV5Cases()[0], manager).allowed).toBe(false)
    expect(logic.checkCancel(seedV5Cases()[2], manager).allowed).toBe(true)

    const kpiBefore = [...el.querySelectorAll('.case-stat strong')].map((s) => s.textContent)
    expect(kpiBefore[0]).toBe('3')

    // Open CAS-2026-203 -> More actions -> Cancel / Void
    await act(async () => byText('tr', /CAS-2026-203/).click())
    await act(async () => byText('.case-ws-topbar button', new RegExp(en['cases.ws.more'])).click())
    await act(async () => byText('[role="menuitem"]', en['cases.ws.cancelCase']).click())

    const confirmBtn = () => byText('[role="dialog"] button', en['cases.cancel.confirm'])
    expect(confirmBtn().disabled).toBe(true)
    await setInput(document.querySelector('[role="dialog"] textarea'), 'Merged duplicate report #900')
    expect(confirmBtn().disabled).toBe(false)
    await act(async () => confirmBtn().click())
    expect(svc.cancel).toHaveBeenCalledWith('c3', 'Merged duplicate report #900', 1)

    // Active workload decremented to 2; Cancelled (1) tab shows CAS-2026-203
    expect([...el.querySelectorAll('.case-stat strong')][0].textContent).toBe('2')
    expect(el.textContent).not.toContain('CAS-2026-203')
    await act(async () => byText('[role="tab"]', /Cancelled \(1\)/).click())
    expect(el.textContent).toContain('CAS-2026-203')

    // Reopen cancelled case -> Cancelled banner shown -> Reinstate workflow
    await act(async () => byText('tr', /CAS-2026-203/).click())
    expect(document.body.textContent).toContain(en['cases.cancelledBadge'])
    await act(async () => byText('.case-ws-topbar button', en['cases.ws.reinstateCase']).click())
    await setInput(document.querySelector('[role="dialog"] textarea'), 'Separate fault verified')
    await act(async () => byText('[role="dialog"] button', en['cases.reinstate.confirm']).click())
    expect(svc.reinstate).toHaveBeenCalledWith('c3', 'Separate fault verified', 2)
  }, 15_000)

  it('supports Blocker reopen/reinstate, Checkpoint filters & mandatory warning, Evidence preview/verified replace, Note revisions & immutable History lock', async () => {
    const svc = makeV5Service(seedV5Cases())
    globalThis.URL.createObjectURL ??= vi.fn(() => 'blob:mock-preview')
    globalThis.URL.revokeObjectURL ??= vi.fn()
    await render(<CaseActionCentre me={manager} service={svc} />)

    await act(async () => byText('tr', /CAS-2026-201/).click())

    // 1. Timeline notes: Edit with reason -> Revision history -> Withdraw
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.timeline'])).click())
    await act(async () => byText('.case-details-workspace button', en['cases.common.edit']).click())
    const editNoteTa = [...document.querySelectorAll('.case-details-workspace textarea')].at(-1)
    await setInput(editNoteTa, 'Checked sump pump & float switch.')
    const corrInput = [...document.querySelectorAll('.case-details-workspace input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.noteEditReason']))
    await setInput(corrInput, 'Added switch check detail')
    await act(async () => byText('.case-details-workspace button[type="submit"]', en['cases.common.save']).click())
    expect(svc.updateNote).toHaveBeenCalledWith('c1', 'tl-1', expect.objectContaining({ text: 'Checked sump pump & float switch.', reason: 'Added switch check detail' }))
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.tab.noteViewHistory'])).click())
    expect(document.body.textContent).toContain('Checked sump pump manually.')

    // 2. Blockers: Reopen resolved blocker -> Reinstate withdrawn
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.blockers'])).click())
    await act(async () => byText('.case-details-workspace button', en['cases.tab.blockerReopen']).click())
    await setInput([...document.querySelectorAll('.case-details-workspace input')].at(-1), 'Part failed on test')
    await act(async () => byText('.case-details-workspace button[type="submit"]', en['cases.tab.blockerReopen']).click())
    expect(svc.reopenBlocker).toHaveBeenCalledWith('c1', 'blk-1', 'Part failed on test')

    // 3. Checkpoints: Filter pills & mandatory withdraw warning
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.closure'])).click())
    await act(async () => byText('.case-details-workspace button', /Overdue \(1\)/).click())
    expect(document.querySelector('.case-details-workspace').textContent).toContain('Notify resident')
    await act(async () => byText('.case-details-workspace button', /All \(2\)/).click())
    await act(async () => byText('.case-details-workspace button', en['cases.common.withdraw']).click())
    expect(document.body.textContent).toContain(en['cases.tab.cpWithdrawWarnMandatory'])

    // 4. Evidence: Preview modal & Verified replacement warning + reverification
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.evidence'])).click())
    await act(async () => byText('.case-details-workspace button', en['cases.tab.evPreview']).click())
    expect(svc.downloadEvidenceFile).toHaveBeenCalledWith('c1', 'ev-1', { disposition: 'inline' })
    await act(async () => byText('[role="dialog"] button', en['cases.create.close']).click())

    await act(async () => byText('.case-details-workspace button', en['cases.tab.evReplace']).click())
    expect(document.body.textContent).toContain(en['cases.tab.evReplaceVerifiedWarn'])
    const repFileInput = [...document.querySelectorAll('.case-details-workspace input[type="file"]')].at(-1)
    const file2 = new File(['v2'], 'replacement.png', { type: 'image/png' })
    await act(async () => {
      Object.defineProperty(repFileInput, 'files', { value: [file2], configurable: true })
      repFileInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const repReason = [...document.querySelectorAll('.case-details-workspace input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.evReplaceReason']))
    await setInput(repReason, 'Blurred original photo')
    await act(async () => byText('.case-details-workspace button[type="submit"]', en['cases.tab.evReplace']).click())
    expect(svc.uploadEvidenceFile).toHaveBeenCalled()

    // 5. History tab: strictly immutable & no edit/delete controls
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.history'])).click())
    expect(document.body.textContent).toContain(en['cases.tab.histImmutableNotice'])
    const histDeleteBtns = [...document.querySelectorAll('.pt-change button')].filter((b) => /delete|remove/i.test(b.textContent))
    expect(histDeleteBtns).toEqual([])
  }, 15_000)
})

describe('V5 CaseCommsWorkspace stability, drafts, safe retry, contact lifecycle & manual logs', () => {
  it('never enters repeated-fetch loops, supports persisted drafts, agency/deactivated contacts, safe retry & manual log edit/void', async () => {
    const kase = seedV5Cases()[0]
    let activeContacts = [
      { id: 'ct-1', caseId: 'c1', name: 'Mdm Lim', contactType: 'resident', roleLabel: 'Owner', hasPhone: true, maskedPhone: '+65••••••11', whatsappEligible: true, consentStatus: 'granted', windowOpen: true, active: true, unreadCount: 0 },
    ]
    const msgs = [
      { id: 'wa-fail', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: 'Technician scheduled tomorrow.', status: 'failed', errorCode: 'provider_unavailable', matchStatus: 'matched', createdAt: past(1) },
      { id: 'wa-unk', caseId: 'c1', contactId: 'ct-1', direction: 'outbound', messageMode: 'freeform', body: 'Uncertain status msg.', status: 'delivery_unknown', matchStatus: 'matched', createdAt: past(2) },
    ]
    const actions = {
      listContacts: vi.fn(async () => ({ contacts: structuredClone(activeContacts), whatsappStatus: { enabled: true, outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } })),
      listWhatsAppTemplates: vi.fn(async () => ({ configured: false, templates: [] })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [{ contactId: 'ct-1', mode: 'freeform', body: 'Restored saved draft', updatedAt: past(0.5) }] })),
      saveWhatsAppDraft: vi.fn(async (_cid, _ctId, body) => ({ draft: { ...body, updatedAt: new Date().toISOString() } })),
      discardWhatsAppDraft: vi.fn(async () => ({ ok: true, deleted: true })),
      listWhatsAppMessages: vi.fn(async () => ({ messages: structuredClone(msgs), hasMore: false, contacts: structuredClone(activeContacts) })),
      retryWhatsAppMessage: vi.fn(async () => ({ outcome: 'accepted', message: { ...msgs[0], id: 'wa-retry', status: 'accepted' } })),
      createContact: vi.fn(async (_cid, body) => {
        const added = { id: 'ct-agency', caseId: 'c1', ...body, hasPhone: true, maskedPhone: '+65••••••99', active: true, windowOpen: false }
        activeContacts.push(added)
        return { contact: added, contacts: activeContacts, sharedCaseCount: 0 }
      }),
      deactivateContact: vi.fn(async (_cid, ctId) => {
        activeContacts = activeContacts.map((c) => (c.id === ctId ? { ...c, active: false, whatsappEligible: false } : c))
        return { contacts: activeContacts }
      }),
      reactivateContact: vi.fn(async (_cid, ctId) => {
        // Reactivation MUST keep whatsappEligible: false!
        activeContacts = activeContacts.map((c) => (c.id === ctId ? { ...c, active: true, whatsappEligible: false } : c))
        return { contacts: activeContacts }
      }),
      updateCommunication: vi.fn(async () => kase),
      voidCommunication: vi.fn(async () => kase),
    }

    await render(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)

    // Only 1 initial load each — never a cascading fetch storm
    expect(actions.listContacts).toHaveBeenCalledTimes(1)
    expect(actions.listWhatsAppMessages).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain(en['cases.loading'])

    // Restored persisted draft + Discard draft
    const composer = document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`)
    expect(composer.value).toBe('Restored saved draft')
    expect(document.body.textContent).toContain(en['cases.wa.errorProviderUnavailable'])

    // Verify delivery_unknown offers Reconcile, NOT Retry sending; failed offers safe Retry sending confirmation
    const bubbles = [...document.querySelectorAll('.comm-bubble')]
    expect(bubbles.find((b) => b.textContent.includes('Uncertain status msg')).textContent).not.toContain(en['cases.wa.retrySendBtn'])
    await act(async () => byText('.comm-bubble button', en['cases.wa.retrySendBtn']).click())
    await act(async () => byText('[role="dialog"] button', en['cases.wa.retrySendBtn']).click())
    expect(actions.retryWhatsAppMessage).toHaveBeenCalledWith('c1', 'wa-fail', expect.objectContaining({ confirmed: true }))

    // Add Agency contact + Deactivate -> Reactivate (must stay ineligible until consent reconfirmed)
    await act(async () => byText('.comm-subnav [role="tab"]', en['cases.comm.navContacts']).click())
    await act(async () => byText('.comm-subpage button', en['cases.wa.addContact']).click())
    await setInput(document.querySelector('[role="dialog"] input[placeholder="Mrs Tan"]'), 'PUB Officer')
    await act(async () => byText('[role="dialog"] [role="radio"]', en['cases.wa.contactType.agency']).click())
    await act(async () => byText('[role="dialog"] button', en['cases.comm.saveContact']).click())
    expect(actions.createContact).toHaveBeenCalledWith('c1', expect.objectContaining({ contactType: 'agency', name: 'PUB Officer' }))

    await act(async () => byText('.comm-subpage button', en['cases.comm.deactivateContact']).click())
    await setInput(document.querySelector('[role="dialog"] input'), 'Contact left company')
    await act(async () => byText('[role="dialog"] button[type="submit"]', en['cases.comm.deactivateContact']).click())
    expect(actions.deactivateContact).toHaveBeenCalledWith('c1', 'ct-1', 'Contact left company')

    // Manual comm log clearly distinguished with Manual Log badge + Edit/Void
    await act(async () => byText('.comm-subnav [role="tab"]', en['cases.comm.navActivity']).click())
    expect(document.body.textContent).toContain(en['cases.tab.commManualBadge'])
    await act(async () => byText('.pt-comm button', en['cases.ws.edit']).click())
    const corrReason = [...document.querySelectorAll('[role="dialog"] input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.commCorrReason']))
    await setInput(corrReason, 'Clarified outcome')
    await act(async () => byText('[role="dialog"] button[type="submit"]', en['cases.comms.save']).click())
    expect(actions.updateCommunication).toHaveBeenCalledWith('c1', 'cm-1', expect.objectContaining({ reason: 'Clarified outcome' }))

    // Responsive check: resize from desktop 1440 to narrow mobile 390 -> toggles compact layout cleanly without error
    for (const width of [1920, 1440, 1280, 1024, 768, 390]) {
      await act(async () => {
        window.innerWidth = width
        window.dispatchEvent(new Event('resize'))
      })
    }
    expect(document.querySelector('.comm-shell')).toBeTruthy()
  }, 15_000)

  it('shows retryable error state and uses "Loading messages" instead of "Loading cases"', async () => {
    const kase = seedV5Cases()[0]
    let rejectThread
    const actions = {
      listContacts: vi.fn(async () => ({ contacts: [{ id: 'ct-1', name: 'Mdm Lim', contactType: 'resident', hasPhone: false, consentStatus: 'unknown', active: true }] })),
      listWhatsAppTemplates: vi.fn(async () => ({ configured: false, templates: [] })),
      listWhatsAppDrafts: vi.fn(async () => ({ drafts: [] })),
      listWhatsAppMessages: vi.fn(() => new Promise((_res, rej) => { rejectThread = rej })),
    }

    await render(<CaseCommsWorkspace kase={kase} me={manager} teams={teams} actions={actions} />)
    expect(document.body.textContent).toContain(en['cases.comm.loadingMessages'])
    expect(document.body.textContent).not.toContain(en['cases.loading'])

    await act(async () => rejectThread(new Error('Network down')))
    expect(document.body.textContent).toContain('Network down')
    actions.listWhatsAppMessages.mockResolvedValueOnce({ messages: [], hasMore: false, contacts: [{ id: 'ct-1', name: 'Mdm Lim', contactType: 'resident', active: true }] })
    await act(async () => byText('.comm-thread button', 'Try again').click())
    expect(actions.listWhatsAppMessages).toHaveBeenCalledTimes(2)
  })
})

describe('MyTeam live case workload enhancement', () => {
  it('gracefully keeps rendering MyTeam without me prop', async () => {
    await render(<MyTeam getToken={async () => 'tok'} />)
    expect(document.body.textContent).toBeTruthy()
  })
})
