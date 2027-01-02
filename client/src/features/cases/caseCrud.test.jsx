// @vitest-environment jsdom
// End-to-end Category C UI/UX integration tests against a faithful API adapter mock.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { ApiError } from '../../lib/api.js'
import { PreferencesContext } from '../../lib/i18n.js'
import NotificationBell from '../../components/NotificationBell.jsx'
import CaseActionCentre from './CaseActionCentre.jsx'
import { CASE_STRINGS } from './caseStrings.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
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

function makeStatefulService(initialCases, { me = manager, approvalsApi = false } = {}) {
  let cases = structuredClone(initialCases)
  let seq = 100
  const id = (p) => `${p}-${++seq}`
  const byId = (caseId) => {
    const found = cases.find((x) => x.id === caseId)
    if (!found) throw new ApiError(404, { message: 'Case not found.' })
    return found
  }
  const actorName = me.displayName

  const svc = {
    mode: 'api',
    list: vi.fn(async (params = {}) => ({
      cases: structuredClone(cases.filter((c) => (params.archived === 'archived' ? Boolean(c.archivedAt) : !c.archivedAt))),
      archivedCount: cases.filter((c) => Boolean(c.archivedAt)).length,
      officers,
      managedOfficerIds: me.role === 'manager' ? ['u1', 'u2', 'm1'] : [],
      teams,
      categories: ['Maintenance', 'Safety Hazard', 'Inspection', 'Resident Feedback', 'Contractor'],
      integrations: { tasksApi: false, approvalsApi, rippleApi: false },
    })),
    update: vi.fn(async (caseId, fields) => {
      const c = byId(caseId)
      if (fields.expectedVersion != null && fields.expectedVersion !== c.version) {
        throw new ApiError(409, { code: 'concurrent_modification', message: 'Another user modified this case. Reload before saving.' })
      }
      if (fields.title && fields.title !== c.title) {
        c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Title', before: c.title, after: fields.title, reason: fields.reason || 'Updated' })
        c.title = fields.title
      }
      if (fields.deadline) {
        c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Response deadline', before: c.deadline || '—', after: fields.deadline, reason: fields.reason })
        c.deadline = fields.deadline
      }
      c.version += 1
      return structuredClone(c)
    }),
    changeAssignee: vi.fn(async (caseId, toOfficerId, reason) => {
      const c = byId(caseId)
      const prev = officers.find((o) => o.id === c.ownerId)?.name || 'Unassigned'
      const next = officers.find((o) => o.id === toOfficerId)?.name || toOfficerId
      c.ownerId = toOfficerId
      c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Assigned officer', before: prev, after: next, reason })
      c.version += 1
      return structuredClone(c)
    }),
    archive: vi.fn(async (caseId, reason) => {
      const c = byId(caseId)
      c.archivedAt = new Date().toISOString()
      c.archiveReason = reason
      c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Archive status', before: 'Active', after: 'Archived', reason })
      c.version += 1
      return structuredClone(c)
    }),
    restore: vi.fn(async (caseId, reason) => {
      const c = byId(caseId)
      c.archivedAt = null
      c.archiveReason = null
      c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Archive status', before: 'Archived', after: 'Active', reason })
      c.version += 1
      return structuredClone(c)
    }),
    addNote: vi.fn(async (caseId, text) => {
      const c = byId(caseId)
      c.timeline.push({ id: id('tl'), at: new Date().toISOString(), type: 'update', title: 'Progress note', summary: text, source: 'Manual note', actor: actorName })
      return structuredClone(c)
    }),
    logCommunication: vi.fn(async (caseId, entry) => {
      const c = byId(caseId)
      c.communications.push({ id: id('cm'), at: new Date().toISOString(), ...entry })
      return structuredClone(c)
    }),
    moveStage: vi.fn(async (caseId, target, reason) => {
      const c = byId(caseId)
      c.stage = target
      c.history.push({ id: id('h'), at: new Date().toISOString(), actor: actorName, field: 'Stage', before: c.stage, after: target, reason })
      c.version += 1
      return structuredClone(c)
    }),
    addBlocker: vi.fn(async (caseId, fields) => {
      const c = byId(caseId)
      c.blockers.push({ id: id('blk'), ...fields, resolved: false, recordedAt: new Date().toISOString() })
      return structuredClone(c)
    }),
    resolveBlocker: vi.fn(async (caseId, blockerId, resolutionNote) => {
      const c = byId(caseId)
      const b = c.blockers.find((x) => x.id === blockerId)
      b.resolved = true
      b.resolutionNote = resolutionNote
      b.resolvedAt = new Date().toISOString()
      return structuredClone(c)
    }),
    withdrawBlocker: vi.fn(async (caseId, blockerId, reason) => {
      const c = byId(caseId)
      const b = c.blockers.find((x) => x.id === blockerId)
      b.withdrawnAt = new Date().toISOString()
      b.withdrawReason = reason
      return structuredClone(c)
    }),
    addCheckpoint: vi.fn(async (caseId, fields) => {
      const c = byId(caseId)
      c.checkpoints.push({ id: id('cp'), ...fields, completed: false })
      return structuredClone(c)
    }),
    completeCheckpoint: vi.fn(async (caseId, checkpointId, { completed, notes }) => {
      const c = byId(caseId)
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      cp.completed = completed
      cp.completionNotes = notes || ''
      cp.completedAt = completed ? new Date().toISOString() : null
      return structuredClone(c)
    }),
    withdrawCheckpoint: vi.fn(async (caseId, checkpointId, reason) => {
      const c = byId(caseId)
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      cp.withdrawnAt = new Date().toISOString()
      cp.withdrawReason = reason
      return structuredClone(c)
    }),
    addEvidence: vi.fn(async (caseId, payload) => {
      const c = byId(caseId)
      if (payload instanceof FormData) {
        const file = payload.get('file')
        c.evidence.push({
          id: id('ev'), title: payload.get('title'), type: payload.get('type'),
          description: payload.get('description'), status: 'pending_review',
          requiredForClosure: payload.get('requiredForClosure') === 'true',
          hasFile: true, fileName: file.name, size: '12 B', uploadedBy: actorName, uploadedAt: new Date().toISOString(),
        })
      } else {
        c.evidence.push({ id: id('ev'), ...payload, status: 'missing', hasFile: false, uploadedBy: actorName, uploadedAt: new Date().toISOString() })
      }
      return structuredClone(c)
    }),
    verifyEvidence: vi.fn(async (caseId, evId, decision, reason) => {
      const c = byId(caseId)
      const e = c.evidence.find((x) => x.id === evId)
      e.status = decision === 'verify' ? 'verified' : 'rejected'
      e.verifiedBy = decision === 'verify' ? actorName : null
      e.rejectionReason = reason || null
      return structuredClone(c)
    }),
    downloadEvidenceFile: vi.fn(async () => ({ blob: new Blob(['evidence data']), fileName: 'proof.txt' })),
    withdrawEvidence: vi.fn(async (caseId, evId, reason) => {
      const c = byId(caseId)
      const e = c.evidence.find((x) => x.id === evId)
      e.withdrawnAt = new Date().toISOString()
      e.withdrawReason = reason
      return structuredClone(c)
    }),
    generateBrief: vi.fn(async (caseId) => ({
      aiSource: 'deterministic',
      aiSummary: null,
      fallbackReason: 'Groq disabled in test.',
      recordedFacts: [`Case ${caseId} facts verified from PostgreSQL.`],
    })),
  }
  return svc
}

const seedCases = () => [
  {
    id: 'c1', number: 'CAS-2026-101', title: 'Corridor lighting fault', category: 'Maintenance',
    description: 'Flickering corridor lights on level 3.', estate: 'Zone A', block: 'Blk 12', unit: '#03-11',
    urgency: 'high', stage: 'pending_external', ownerId: 'u1', teamId: 'tm1', version: 1,
    deadline: future(12), followUpDue: future(24), archivedAt: null,
    blockers: [{ id: 'blk-1', title: 'Waiting for contractor lamp stock', partyType: 'contractor', responsibleParty: 'Bright Co', due: past(2), resolved: false, recordedAt: past(12) }],
    checkpoints: [
      { id: 'cp-1', kind: 'inspection', title: 'Circuit test', completed: false, requiredForClosure: true, requiresManager: false, due: future(8), dependsOnId: null },
    ],
    evidence: [],
    timeline: [{ id: 'tl-1', at: past(24), type: 'update', title: 'Case opened', summary: 'Logged at desk', source: 'SyncAI', actor: 'Officer One' }],
    history: [],
    communications: [{ id: 'cm-1', at: past(3), channel: 'Phone (simulated)', direction: 'outbound', party: 'Resident', summary: 'Callback promised for contractor quote follow-up' }],
    taskRefs: [],
    pendingRequest: null,
  },
  {
    id: 'c2', number: 'CAS-2026-102', title: 'Closed staircase audit', category: 'Inspection',
    description: 'Completed repaint audit.', estate: 'Zone B', block: 'Blk 99', unit: 'Stairwell A',
    urgency: 'low', stage: 'closed', ownerId: 'u1', teamId: 'tm1', version: 1,
    deadline: future(48), followUpDue: null, archivedAt: null,
    blockers: [],
    checkpoints: [{ id: 'cp-2', kind: 'inspection', title: 'Final audit signed', completed: true, requiredForClosure: true }],
    evidence: [{ id: 'ev-2', title: 'Completion photo', type: 'Photo', status: 'verified', requiredForClosure: true, hasFile: true, fileName: 'done.jpg', uploadedBy: 'Officer One', uploadedAt: past(1) }],
    timeline: [], history: [], communications: [], taskRefs: [], pendingRequest: null,
  },
]

let root, el
afterEach(() => {
  act(() => root?.unmount())
  el?.remove()
  vi.restoreAllMocks()
})

async function render(node) {
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => root.render(
    <PreferencesContext.Provider value={{ language: 'en' }}>
      <FluentProvider theme={webLightTheme}>{node}</FluentProvider>
    </PreferencesContext.Provider>,
  ))
}

const byText = (selector, pattern) => [...document.querySelectorAll(selector)].find((n) => {
  const txt = (n.textContent || '').trim()
  return typeof pattern === 'string' ? txt.includes(pattern) : pattern.test(txt)
})
const setInput = async (node, value) => {
  const proto = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  await act(async () => {
    setter.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
    node.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('Category C full-stack CRUD UI workflows', () => {
  it('supports block filter, edit case with 409 concurrency reload, and archive/restore lifecycle', async () => {
    const svc = makeStatefulService(seedCases())
    await render(<CaseActionCentre me={manager} service={svc} />)

    // Filter by Block "Blk 99"
    const blockSelect = document.querySelector(`select[aria-label="${en['cases.create.f.block']}"]`)
    await setInput(blockSelect, 'Blk 99')
    expect(el.querySelector('tbody').textContent).toContain('CAS-2026-102')
    expect(el.querySelector('tbody').textContent).not.toContain('CAS-2026-101')
    await act(async () => byText('button', new RegExp(en['cases.clear'])).click())

    // Open CAS-2026-101 and test Edit + 409 Reload
    await act(async () => byText('tr', /CAS-2026-101/).click())
    await act(async () => byText('button', new RegExp(en['cases.ws.edit'])).click())
    svc.update.mockRejectedValueOnce(new ApiError(409, { code: 'concurrent_modification', message: 'Conflict detected.' }))
    const titleInput = [...document.querySelectorAll('dialog input, [role="dialog"] input')].find((i) => i.value === 'Corridor lighting fault')
    await setInput(titleInput, 'Updated lighting fault')
    await act(async () => byText('button', new RegExp(en['cases.edit.save'])).click())
    expect(document.body.textContent).toContain('Conflict detected.')
    const reloadBtn = byText('button', new RegExp(en['cases.edit.reload']))
    expect(reloadBtn).toBeTruthy()
    await act(async () => reloadBtn.click())

    // Save real edit now
    await act(async () => byText('button', new RegExp(en['cases.ws.edit'])).click())
    const titleInput2 = [...document.querySelectorAll('[role="dialog"] input')].find((i) => i.value === 'Corridor lighting fault')
    await setInput(titleInput2, 'Updated corridor fault')
    await act(async () => byText('button', new RegExp(en['cases.edit.save'])).click())
    expect(svc.update).toHaveBeenCalledWith('c1', expect.objectContaining({ title: 'Updated corridor fault', expectedVersion: 1 }))

    // Close workspace, open closed CAS-2026-102 and archive it via More actions menu
    await act(async () => document.querySelector(`button[aria-label="${en['cases.closeDetails']}"]`).click())
    await act(async () => byText('tr', /CAS-2026-102/).click())
    await act(async () => byText('.case-ws-topbar button', new RegExp(en['cases.ws.more'])).click())
    await act(async () => byText('[role="menuitem"]', new RegExp(`^${en['cases.ws.archive']}$`)).click())
    const reasonArea = [...document.querySelectorAll('[role="dialog"] textarea')].at(-1)
    await setInput(reasonArea, 'Filed for Q4 audit')
    await act(async () => byText('[role="dialog"] button', en['cases.archive.confirm']).click())
    expect(svc.archive).toHaveBeenCalledWith('c2', 'Filed for Q4 audit', 1)
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    // Archived case automatically returns to listing view; switch to Archived view and restore CAS-2026-102
    await act(async () => byText('[role="tab"]', /Archived \(1\)/).click())
    expect(el.textContent).toContain('CAS-2026-102')
    await act(async () => byText('tr', /CAS-2026-102/).click())
    await act(async () => byText('.case-ws-topbar button', new RegExp(`^${en['cases.ws.restore']}$`)).click())
    const restoreReason = [...document.querySelectorAll('[role="dialog"] textarea')].at(-1)
    await setInput(restoreReason, 'Re-verify paint')
    await act(async () => byText('[role="dialog"] button', en['cases.restore.confirm']).click())
    expect(svc.restore).toHaveBeenCalledWith('c2', 'Re-verify paint', 2)
  }, 25_000)

  it('wires Follow-Up Radar -> Blocker resolution, Dependent Checkpoints, Evidence upload/verify, Reassignment, Comms draft, and Brief', async () => {
    const svc = makeStatefulService(seedCases())
    await render(<CaseActionCentre me={manager} service={svc} />)

    // Expand Follow-Up Radar and use "Take action" -> opens Blockers tab with Resolve Blocker form active!
    await act(async () => document.querySelector('#radar > summary').click())
    await act(async () => byText('.radar-item button', new RegExp(en['cases.act'])).click())
    const resolveBox = [...document.querySelectorAll('.case-details-workspace textarea')].at(-1)
    await setInput(resolveBox, 'Lamp stock arrived and installed')
    await act(async () => byText('.case-details-workspace button[type="submit"]', new RegExp(en['cases.tab.blockerResolve'])).click())
    expect(svc.resolveBlocker).toHaveBeenCalledWith('c1', 'blk-1', 'Lamp stock arrived and installed')

    // Progress checkpoints (#028 + #026 dependencies): add dependent checkpoint, see blocked button until prerequisite is completed
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.closure'])).click())
    await act(async () => byText('button', new RegExp(en['cases.tab.cpAdd'])).click())
    const cpTitle = [...document.querySelectorAll('.case-details-workspace input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.cpDesc']))
    await setInput(cpTitle, 'Resident sign-off after circuit test')
    const cpDepSelect = [...document.querySelectorAll('.case-details-workspace select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.tab.cpDependsOn']))
    await setInput(cpDepSelect, 'cp-1')
    await act(async () => byText('.case-details-workspace button[type="submit"]', new RegExp(en['cases.tab.cpAdd'])).click())
    expect(svc.addCheckpoint).toHaveBeenCalledWith('c1', expect.objectContaining({ dependsOnId: 'cp-1' }))

    // Evidence upload & verify (#027)
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.evidence'])).click())
    const evTitle = [...document.querySelectorAll('.case-details-workspace input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.evTitleField']))
    await setInput(evTitle, 'Fixed corridor light photo')
    const evFile = document.querySelector('.case-details-workspace input[type="file"]')
    const file = new File(['hello'], 'fixed.png', { type: 'image/png' })
    await act(async () => {
      Object.defineProperty(evFile, 'files', { value: [file], configurable: true })
      evFile.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => byText('.case-details-workspace button[type="submit"]', new RegExp(en['cases.tab.evAdd'])).click())
    expect(svc.addEvidence).toHaveBeenCalledTimes(1)
    await act(async () => byText('.case-details-workspace button', new RegExp(`^${en['cases.tab.evVerify']}$`)).click())
    expect(svc.verifyEvidence).toHaveBeenCalled()

    // Assignee history direct reassignment (#024) — must exclude signed-in manager (self) from dropdown
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.history'])).click())
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.reassign'])).click())
    const toSelect = [...document.querySelectorAll('.case-details-workspace select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.reassignTo']))
    expect([...toSelect.options].map((o) => o.value)).not.toContain(manager.id)
    await setInput(toSelect, 'u2')
    const reassignReason = [...document.querySelectorAll('.case-details-workspace input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.common.reason']))
    await setInput(reassignReason, 'Zone rotation')
    await act(async () => byText('.case-details-workspace button[type="submit"]', new RegExp(en['cases.reassign'])).click())
    expect(svc.changeAssignee).toHaveBeenCalledWith('c1', 'u2', 'Zone rotation', expect.any(Number))
    expect(document.body.textContent).toContain('Officer One')
    expect(document.body.textContent).toContain('Officer Two')

    // Communications Hub (Activity log) -> Extract -> save as Checkpoint
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.comms'])).click())
    await act(async () => byText('.comm-subnav [role="tab"]', en['cases.comm.navActivity']).click())
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.tab.commsExtract'])).click())
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.tab.commsSaveCheckpoint'])).click())
    expect(svc.addCheckpoint).toHaveBeenLastCalledWith('c1', expect.objectContaining({ kind: 'other' }))

    // Case Brief auto-loads structured explainable Groq recommendations without manual click
    svc.generateBrief.mockResolvedValueOnce({
      aiSource: 'groq',
      model: 'openai/gpt-oss-120b',
      aiSummary: 'AI evaluated operational gaps across timeline and checkpoints.',
      aiPriority: { level: 'high', rationale: 'Open mandatory checkpoint keeps case out of Closure Ready.' },
      aiRisks: ['Delayed inspection sign-off can push SLA toward overdue.'],
      aiRecommendations: [{
        action: 'Finalise electrical safety sign-off step',
        why: 'Mandatory safety verification must finish before closure.',
        basedOn: '1 open mandatory inspection checkpoint',
        impact: 'Unlocks Closure Ready review',
        priority: 'high',
        tab: 'closure',
        source: 'groq',
      }],
      recordedFacts: ['Case CAS-2026-101 is in stage In Progress.'],
      calculatedFindings: [],
      missingInfo: [],
    })
    await act(async () => byText('[role="tab"]', en['cases.d.brief']).click())
    expect(svc.generateBrief).toHaveBeenCalledWith('c1', 'en')
    expect(document.body.textContent).toContain('AI evaluated operational gaps across timeline and checkpoints.')
    expect(document.body.textContent).toContain('Finalise electrical safety sign-off step')
    expect(document.body.textContent).toContain('1 open mandatory inspection checkpoint')
    expect(document.body.textContent).toContain('Unlocks Closure Ready review')
    expect(document.body.textContent).toContain(en['cases.tab.briefSourceAi'])

    // Refresh triggers another call cleanly, and if the API fails, a case-specific deterministic fallback is shown
    svc.generateBrief.mockRejectedValueOnce(new ApiError(502, { message: 'Groq offline' }))
    await act(async () => byText('.case-details-workspace button', en['cases.tab.briefRefresh']).click())
    expect(svc.generateBrief).toHaveBeenCalledTimes(2)
    expect(document.body.textContent).toContain(en['cases.tab.briefApiFallback'])
    expect(document.body.textContent).toContain('Circuit test')
  }, 15_000)

  it('shows Kanban Move button, moving indicator, and rollback error banner when stage transition fails', async () => {
    const svc = makeStatefulService([
      ...seedCases(),
      {
        id: 'c3', number: 'CAS-2026-103', title: 'Signage check', category: 'Inspection',
        description: 'Check block signage.', estate: 'Zone A', block: 'Blk 12', unit: 'Lobby',
        urgency: 'medium', stage: 'open', ownerId: 'u1', teamId: 'tm1', version: 1,
        deadline: future(24), followUpDue: null, archivedAt: null,
        blockers: [], checkpoints: [], evidence: [], timeline: [], history: [], communications: [], taskRefs: [], pendingRequest: null,
      },
      {
        id: 'c4', number: 'CAS-2026-104', title: 'Ready for member closure request', category: 'Inspection',
        description: 'All checks done.', estate: 'Zone A', block: 'Blk 12', unit: 'Roof',
        urgency: 'low', stage: 'ready_for_closure', ownerId: 'u1', teamId: 'tm1', version: 1,
        deadline: future(24), followUpDue: null, archivedAt: null,
        blockers: [],
        checkpoints: [{ id: 'cp-4', kind: 'inspection', title: 'Done', completed: true, requiredForClosure: true }],
        evidence: [{ id: 'ev-4', title: 'Photo', type: 'Photo', status: 'verified', requiredForClosure: true, hasFile: true }],
        timeline: [], history: [], communications: [], taskRefs: [], pendingRequest: null,
      },
    ])
    await render(<CaseActionCentre me={member} service={svc} />)

    await act(async () => byText('[role="tab"]', new RegExp(en['cases.viewBoard'])).click())
    expect(el.textContent).toContain(en['cases.ws.view'])
    expect(el.textContent).toContain(en['cases.ws.move'])

    // Open Move dialog on a closure-ready case for a member -> selecting Closed shows approvalsUnavailable and disables Confirm
    await act(async () => document.querySelector(`button[aria-label="${en['cases.moveNamed'].replace('{case}', 'CAS-2026-104')}"]`).click())
    const closeRadio = document.querySelector('[role="radiogroup"] input[value="closed"]')
    await act(async () => closeRadio.click())
    expect(document.body.textContent).toContain(en['cases.approvalsUnavailable'])
    expect(document.querySelector('[role="dialog"] button[type="submit"]').disabled).toBe(true)
    await act(async () => byText('[role="dialog"] button', en['cases.cancel']).click())

    // Simulate drag-and-drop rejection -> rollback keeps CAS-2026-103 in original Open column and displays rollback error banner
    svc.moveStage.mockRejectedValueOnce(new ApiError(409, { message: 'Rollback test: concurrent stage edit' }))
    const dragCard = [...document.querySelectorAll('.case-card')].find((c) => c.textContent.includes('CAS-2026-103'))
    const inProgressCol = document.querySelector('.case-column-in_progress')
    const dataTransfer = { effectAllowed: 'move', setData: vi.fn() }
    await act(async () => {
      dragCard.dispatchEvent(Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }))
    })
    await act(async () => {
      inProgressCol.dispatchEvent(new Event('drop', { bubbles: true }))
    })
    expect(svc.moveStage).toHaveBeenCalledWith('c3', 'in_progress', '', 1)
    expect(el.textContent).toContain('Rollback test: concurrent stage edit')
    expect(document.querySelector('.case-column-open').textContent).toContain('CAS-2026-103')
    expect(inProgressCol.textContent).not.toContain('CAS-2026-103')
  })

  it('persists NotificationBell read state via onMarkRead and forwards notification deep-link target', async () => {
    const onOpen = vi.fn()
    const onMarkRead = vi.fn()
    const items = [
      { id: 'blocker:blk-1:1', title: 'CAS-2026-101 blocked', detail: 'Corridor lighting', section: 'cases', caseId: 'c1', tab: 'blockers', tone: 'warn', tag: 'Blocked', action: 'View case', read: false },
    ]
    await render(<NotificationBell userId="m1" items={items} onOpen={onOpen} onMarkRead={onMarkRead} />)
    expect(el.querySelector('.notif-count').textContent).toBe('1')
    await act(async () => el.querySelector('.notif-trigger').click())
    await act(async () => byText('button', /View case/).click())
    expect(onMarkRead).toHaveBeenCalledWith(['blocker:blk-1:1'])
    expect(onOpen).toHaveBeenCalledWith('cases', items[0])
  })

  it('shows an empty disabled Reassign dropdown when no other active managers or members exist on the team', async () => {
    const svc = makeStatefulService(seedCases())
    const baseList = svc.list
    svc.list = vi.fn(async (params) => {
      const res = await baseList(params)
      return { ...res, reassignableOfficers: [] }
    })
    await render(<CaseActionCentre me={manager} service={svc} />)
    await act(async () => byText('tr', /CAS-2026-101/).click())
    await act(async () => byText('[role="tab"]', en['cases.d.history']).click())
    await act(async () => byText('.case-details-workspace button', en['cases.reassign']).click())
    const select = [...document.querySelectorAll('.case-details-workspace select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.reassignTo']))
    expect(select.disabled).toBe(true)
    expect([...select.options].map((o) => o.textContent)).toEqual([en['cases.reassignEmpty']])
    expect(document.querySelector('.case-details-workspace button[type="submit"]').disabled).toBe(true)
  })

  it('supports quick filters, open Requires Attention queues, Case Overview landing, WhatsApp AI Composer confirmation gate & stale-response guard', async () => {
    const svc = makeStatefulService(seedCases())
    const contacts = [{
      id: 'ct-1',
      caseId: 'c1',
      name: 'Mdm Lim Resident',
      contactType: 'resident',
      hasPhone: true,
      maskedPhone: '+65••••••67',
      whatsappEligible: true,
      consentStatus: 'granted',
      windowOpen: true,
      unreadCount: 1,
    }]
    const messages = [
      {
        id: 'wa-1',
        caseId: 'c1',
        contactId: 'ct-1',
        direction: 'inbound',
        messageMode: 'inbound',
        body: 'Please arrange technician check tomorrow morning.',
        status: 'received',
        matchStatus: 'matched',
        createdAt: new Date(Date.now() - 3600_000).toISOString(),
      },
      {
        id: 'wa-fail',
        caseId: 'c1',
        contactId: 'ct-1',
        direction: 'outbound',
        messageMode: 'freeform',
        body: 'Failed outbound draft text for retry check.',
        status: 'failed',
        errorMessage: 'Meta delivery blocked.',
        matchStatus: 'matched',
        createdAt: new Date(Date.now() - 1800_000).toISOString(),
      },
    ]
    svc.listContacts = vi.fn(async () => ({ contacts }))
    svc.listWhatsAppTemplates = vi.fn(async () => ({ configured: false, templates: [] }))
    svc.listWhatsAppMessages = vi.fn(async () => ({
      messages,
      hasMore: false,
      contacts,
      whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: false },
    }))
    svc.draftWhatsAppReply = vi.fn(async () => ({
      draft: 'Hello, we are confirming the technician schedule for CAS-2026-101.',
      cautions: ['Confirm slot time manually before committing.'],
      aiSource: 'groq',
      model: 'openai/gpt-oss-120b',
      preview: {
        fieldsIncluded: ['Case CAS-2026-101 · stage: in_progress'],
        exclusionsEnforced: ['Resident / contact names excluded'],
      },
    }))
    svc.sendWhatsAppMessage = vi.fn(async (_id, payload) => ({
      deduplicated: false,
      outcome: 'accepted',
      message: { id: 'wa-2', direction: 'outbound', body: payload.body, status: 'accepted', createdAt: new Date().toISOString() },
    }))
    svc.analyzeCommunications = vi.fn(async () => ({
      actions: [{ kind: 'appointment', title: 'Confirm morning technician check', commitment: 'Morning check requested', proposedDue: null, responsibleParty: 'Officer', uncertainty: 'Slot unconfirmed', sourceRefs: ['wa:wa-1'] }],
      aiSource: 'groq',
      model: 'openai/gpt-oss-120b',
    }))
    svc.createCommunicationAction = vi.fn(async (id, body) => svc.addCheckpoint(id, { ...body, requiredForClosure: false }))

    await render(<CaseActionCentre me={manager} service={svc} />)

    // Both Next Up & Follow-Up Radar start closed and open when toggled by the user
    expect(document.querySelector('#next-up')?.hasAttribute('open')).toBe(false)
    expect(document.querySelector('#radar')?.hasAttribute('open')).toBe(false)
    await act(async () => document.querySelector('#next-up > summary').click())
    await act(async () => document.querySelector('#radar > summary').click())
    expect(document.querySelector('#next-up')?.hasAttribute('open')).toBe(true)
    expect(document.querySelector('#radar')?.hasAttribute('open')).toBe(true)

    // Quick views dropdown: "My assigned" narrows to manager's own (0 -> empty match), back to "all" shows CAS-2026-101
    const quickSelect = document.querySelector(`select[aria-label="${en['cases.quick.label']}"]`)
    await setInput(quickSelect, 'mine')
    expect(el.textContent).toContain(en['cases.noMatch'])
    await setInput(quickSelect, 'all')
    expect(el.querySelector('tbody').textContent).toContain('CAS-2026-101')

    // Opening a case lands on Case Overview by default
    await act(async () => byText('tr', /CAS-2026-101/).click())
    expect(document.body.textContent).toContain(en['cases.overview.summaryTitle'])
    expect(document.body.textContent).toContain(en['cases.overview.nextActionLabel'])

    // Open Communications -> verifies plain-language status, Settings diagnostics, retry failed draft, Suggest reply, privacy context, Review & Send, and follow-up extraction
    await act(async () => byText('[role="tab"]', en['cases.d.comms']).click())
    expect(document.body.textContent).toContain('Mdm Lim Resident')
    expect(document.body.textContent).toContain('+65••••••67')
    expect(document.body.textContent).toContain(en['cases.comm.availCanReply'])

    // Technical webhook status lives inside Connection Settings modal, not the main conversation thread
    expect(document.body.textContent).not.toContain(en['cases.wa.webhookConfiguredOnly'])
    await act(async () => document.querySelector(`[aria-label="${en['cases.comm.settingsTitle']}"]`).click())
    await act(async () => byText('[role="menuitem"]', en['cases.comm.settingsTitle']).click())
    expect(document.body.textContent).toContain(en['cases.wa.webhookConfiguredOnly'])
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.create.close']}$`)).click())

    // Clicking "Load to retry" on a failed outbound bubble populates the editable composer safely without auto-sending
    await act(async () => byText('.case-details-workspace button', new RegExp(`^${en['cases.wa.retryDraft']}$`)).click())
    const composerBox = document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`)
    expect(composerBox.value).toBe('Failed outbound draft text for retry check.')
    expect(svc.sendWhatsAppMessage).not.toHaveBeenCalled()

    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.comm.suggestReply'])).click())
    expect(svc.draftWhatsAppReply).toHaveBeenCalledWith('c1', expect.objectContaining({ contactId: 'ct-1' }))
    expect(composerBox.value).toBe('Failed outbound draft text for retry check.')
    await act(async () => byText('.comm-suggestion-preview button', new RegExp(`^${en['cases.comm.replaceDraft']}$`)).click())
    expect(document.body.textContent).toContain('Confirm slot time manually before committing.')
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.wa.showPreview'])).click())
    expect(document.body.textContent).toContain('Case CAS-2026-101')
    const previewClose = [...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.textContent.trim() === en['cases.create.close']).at(-1)
    await act(async () => previewClose.click())

    // Open Review & Send gate
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.wa.reviewSend'])).click())
    const confirmCheckbox = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((cb) =>
      cb.closest('label')?.textContent?.includes(en['cases.wa.confirmCheck']))
    expect(confirmCheckbox.checked).toBe(false)
    await act(async () => confirmCheckbox.click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.wa.confirmSendNow']}$`)).click())
    expect(svc.sendWhatsAppMessage).toHaveBeenCalledWith('c1', expect.objectContaining({
      contactId: 'ct-1',
      confirmed: true,
      mode: 'freeform',
    }))

    // Extract follow-up actions from conversation and save as reviewed checkpoint
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.comm.actionFindFollowUps'])).click())
    expect(svc.analyzeCommunications).toHaveBeenCalledWith('c1', expect.objectContaining({ contactId: 'ct-1' }))
    await act(async () => byText('.case-details-workspace button', new RegExp(en['cases.tab.commsSaveCheckpoint'])).click())
    expect(svc.createCommunicationAction).toHaveBeenCalledWith('c1', expect.objectContaining({ kind: 'appointment', title: 'Confirm morning technician check' }))
  }, 15_000)

  it('protects against stale list responses when switching accounts/services', async () => {
    let resolveSlow
    const slowService = {
      mode: 'api',
      list: () => new Promise((r) => { resolveSlow = r }),
    }
    const fastService = {
      mode: 'api',
      list: async () => ({
        cases: [{ id: 'fast-1', number: 'FAST-001', teamId: 't2', ownerId: 'u2', title: 'Fresh Officer Case', category: 'Admin', urgency: 'low', stage: 'open', deadline: '2030-01-01T00:00:00Z', blockers: [], checkpoints: [], evidence: [], timeline: [], communications: [], history: [] }],
        officers: [{ id: 'u2', name: 'Officer Two' }],
        managedOfficerIds: [],
        teams: [],
        categories: ['Admin'],
        integrations: {},
      }),
    }
    await render(<CaseActionCentre me={member} service={slowService} />)
    await render(<CaseActionCentre me={{ ...member, id: 'u2' }} service={fastService} />)
    expect(el.textContent).toContain('FAST-001')

    // Late resolution from previous account's service MUST be ignored!
    await act(async () => resolveSlow?.({
      cases: [{ id: 'stale-1', number: 'STALE-999', teamId: 't1', ownerId: 'u1', title: 'Leaked Prior User Case', category: 'Admin', urgency: 'critical', stage: 'open', deadline: '2030-01-01T00:00:00Z', blockers: [], checkpoints: [], evidence: [], timeline: [], communications: [], history: [] }],
      officers: [{ id: 'u1', name: 'Prior Officer' }],
      managedOfficerIds: [],
      teams: [],
      categories: ['Admin'],
      integrations: {},
    }))
    expect(el.textContent).toContain('FAST-001')
    expect(el.textContent).not.toContain('STALE-999')
  })

  it('live-syncs table and Kanban automatically without a manual Refresh button and keeps current rows on transient poll error', async () => {
    const initial = seedCases()
    const svc = makeStatefulService(initial)
    const onCasesChanged = vi.fn()
    vi.useFakeTimers()
    try {
      await render(<CaseActionCentre me={manager} service={svc} onCasesChanged={onCasesChanged} />)

      expect(byText('button', en['cases.refresh'])).toBeUndefined()
      expect(el.textContent).toContain('CAS-2026-101')
      expect(onCasesChanged).not.toHaveBeenCalled()

      await act(async () => byText('[role="tab"]', en['cases.viewBoard']).click())
      expect(el.textContent).toContain('Corridor lighting fault')

      svc.list.mockResolvedValueOnce({
        cases: [
          { ...initial[0], title: 'Live updated lighting fault', updatedAt: '2030-01-01T00:05:00Z' },
          initial[1],
        ],
        archivedCount: 0,
        officers,
        managedOfficerIds: ['u1', 'u2', 'm1'],
        teams,
        categories: ['Maintenance'],
        integrations: { tasksApi: false, approvalsApi: false, rippleApi: false },
      })

      await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
      expect(el.textContent).toContain('Live updated lighting fault')
      expect(onCasesChanged).toHaveBeenCalledTimes(1)

      svc.list.mockRejectedValueOnce(new ApiError(503, { message: 'Temporary database wake-up' }))
      await act(async () => { window.dispatchEvent(new Event('focus')) })
      expect(el.textContent).toContain('Live updated lighting fault')
    } finally {
      vi.useRealTimers()
    }
  })

  it('isolates drafts per contact, simplifies +65 contact creation with consent, handles empty state & closed 24h window', async () => {
    const svc = makeStatefulService(seedCases())
    let contactList = []
    svc.listContacts = vi.fn(async () => ({
      contacts: contactList,
      whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true },
    }))
    svc.createContact = vi.fn(async (_cid, body) => {
      const added = {
        id: 'ct-new',
        caseId: 'c1',
        name: body.name,
        contactType: body.contactType,
        hasPhone: true,
        maskedPhone: '+65 •••• 4567',
        whatsappEligible: body.whatsappEligible,
        consentStatus: body.consentStatus,
        windowOpen: true,
        unreadCount: 0,
      }
      contactList = [added, {
        id: 'ct-lim',
        caseId: 'c1',
        name: 'Mr Lim',
        contactType: 'contractor',
        hasPhone: true,
        maskedPhone: '+65 •••• 8888',
        whatsappEligible: true,
        consentStatus: 'granted',
        windowOpen: false,
        unreadCount: 0,
      }]
      return { contact: added, contacts: contactList, sharedCaseCount: 0 }
    })
    svc.listWhatsAppTemplates = vi.fn(async () => ({ configured: false, templates: [] }))
    svc.listWhatsAppMessages = vi.fn(async () => ({ messages: [], hasMore: false, contacts: contactList }))
    svc.sendWhatsAppMessage = vi.fn()

    await render(<CaseActionCentre me={manager} service={svc} />)
    await act(async () => byText('tr', /CAS-2026-101/).click())
    await act(async () => byText('[role="tab"]', en['cases.d.comms']).click())

    // Empty conversation state renders guidance & primary Add contact CTA
    expect(document.body.textContent).toContain(en['cases.comm.emptySidebar'])

    // Add contact using +65 local number & plain-language permission checkbox
    await act(async () => byText('.comm-sidebar button', en['cases.wa.addContact']).click())
    await setInput(document.querySelector('[role="dialog"] input[placeholder="Mrs Tan"]'), 'Mrs Tan')
    await setInput(document.querySelector('[role="dialog"] input[placeholder="9123 4567"]'), '9123 4567')
    const permCb = [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')].find((cb) =>
      cb.closest('label')?.textContent?.includes(en['cases.comm.permissionConfirm']))
    await act(async () => permCb.click())
    await act(async () => byText('[role="dialog"] button', en['cases.comm.saveContact']).click())

    expect(svc.createContact).toHaveBeenCalledWith('c1', expect.objectContaining({
      name: 'Mrs Tan',
      countryCode: '+65',
      phone: '9123 4567',
      consentStatus: 'granted',
      whatsappEligible: true,
    }))

    // Type draft for Mrs Tan, switch to Mr Lim -> composer MUST NOT leak Mrs Tan's draft & shows closed-window message
    const composer = () => document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`)
    await setInput(composer(), 'Draft exclusively for Mrs Tan')
    expect(composer().value).toBe('Draft exclusively for Mrs Tan')

    await act(async () => byText('.comm-conv-item', 'Mr Lim').click())
    expect(composer().value).toBe('')
    expect(document.body.textContent).toContain(en['cases.comm.availWaitingInbound'])
    expect(composer().disabled).toBe(false)
    expect(byText('button', en['cases.wa.reviewSend']).disabled).toBe(true)

    // Switch back to Mrs Tan -> her unsaved draft is preserved cleanly
    await act(async () => byText('.comm-conv-item', 'Mrs Tan').click())
    expect(composer().value).toBe('Draft exclusively for Mrs Tan')
  }, 15_000)

  it('refreshes new incoming messages & delivery status without wiping unsaved draft, and supports AI summarise, translate & Activity log', async () => {
    const svc = makeStatefulService(seedCases())
    const contacts = [{
      id: 'ct-1',
      caseId: 'c1',
      name: 'Mrs Tan',
      contactType: 'resident',
      hasPhone: true,
      maskedPhone: '+65 •••• 4821',
      whatsappEligible: true,
      consentStatus: 'granted',
      windowOpen: true,
      unreadCount: 1,
      conversationStatus: 'needs_reply',
    }]
    let waMsgs = [{
      id: 'wa-in-1',
      caseId: 'c1',
      contactId: 'ct-1',
      direction: 'inbound',
      messageMode: 'inbound',
      body: '请问什么时候来看水喉？',
      status: 'received',
      matchStatus: 'matched',
      createdAt: new Date(Date.now() - 120_000).toISOString(),
    }, {
      id: 'wa-out-1',
      caseId: 'c1',
      contactId: 'ct-1',
      direction: 'outbound',
      messageMode: 'freeform',
      body: 'Acknowledged, checking schedule.',
      status: 'sent',
      matchStatus: 'matched',
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    }]
    svc.listContacts = vi.fn(async () => ({ contacts, whatsappStatus: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true } }))
    svc.listWhatsAppTemplates = vi.fn(async () => ({ configured: false, templates: [] }))
    svc.listWhatsAppMessages = vi.fn(async () => ({ messages: waMsgs, hasMore: false, contacts }))
    svc.summarizeConversation = vi.fn(async () => ({
      summary: { asking: 'Asks when plumbing check is scheduled.', commitments: 'Checking schedule.', awaiting: 'Contractor time slot.', suggestedNextActions: ['Suggest reply'] },
      aiSource: 'groq',
    }))
    svc.translateMessage = vi.fn(async () => ({ translation: 'When will someone come check the pipe?', targetLanguage: 'en', aiSource: 'groq' }))
    svc.draftWhatsAppReply = vi.fn(async () => { throw new ApiError(502, { message: 'AI drafting temporarily unavailable.' }) })

    vi.useFakeTimers()
    try {
      await render(<CaseActionCentre me={manager} service={svc} />)
      await act(async () => byText('tr', /CAS-2026-101/).click())
      await act(async () => byText('[role="tab"]', en['cases.d.comms']).click())

      const composer = document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`)
      await setInput(composer, 'Officer unsaved draft text')

      // Background poll delivers new inbound message & updates outbound status to 'delivered' WITHOUT resetting draft
      waMsgs = [
        ...waMsgs.map((m) => (m.id === 'wa-out-1' ? { ...m, status: 'delivered' } : m)),
        { id: 'wa-in-2', caseId: 'c1', contactId: 'ct-1', direction: 'inbound', messageMode: 'inbound', body: 'Incoming kitchen leak update', status: 'received', matchStatus: 'matched', createdAt: new Date().toISOString() },
      ]
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(document.body.textContent).toContain('Incoming kitchen leak update')
      expect(document.body.textContent).toContain(en['cases.wa.status.delivered'])
      expect(document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`).value).toBe('Officer unsaved draft text')

      // Translate single message renders translation inline without wiping draft
      await act(async () => byText('.comm-bubble-actions button', en['cases.comm.actionTranslate']).click())
      expect(svc.translateMessage).toHaveBeenCalledWith('c1', expect.objectContaining({ messageId: 'wa-in-1' }))
      expect(document.body.textContent).toContain('When will someone come check the pipe?')

      // Insights starts closed by default; clicking Insights opens the drawer without wiping unsaved draft
      expect(document.querySelector('.comm-insights')).toBeNull()
      await act(async () => byText('.comm-top-actions button', en['cases.comm.insights']).click())
      await act(async () => byText('.comm-insights button', en['cases.comm.summariseChat']).click())
      expect(document.body.textContent).toContain('Asks when plumbing check is scheduled.')
      expect(document.querySelector(`[aria-label="${en['cases.wa.draftLabel']}"]`).value).toBe('Officer unsaved draft text')

      // AI failure surfaces clear error message cleanly
      await act(async () => byText('.comm-ai-bar button', en['cases.comm.suggestReply']).click())
      expect(document.body.textContent).toContain('AI drafting temporarily unavailable.')

      // Activity log & Contacts sub-tabs work cleanly
      await act(async () => byText('.comm-subnav [role="tab"]', en['cases.comm.navActivity']).click())
      expect(document.body.textContent).toContain('Callback promised for contractor quote follow-up')
      await act(async () => byText('.comm-subnav [role="tab"]', en['cases.comm.navContacts']).click())
      expect(document.body.textContent).toContain('Mrs Tan')
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)

  it('QA-04, QA-10, QA-18, QA-19 & Phase 4: shows linked My Plan duties, accurate open/closed readiness, AI brief notice, member RBAC hiding & dialog focus restore', async () => {
    const clearInProgressCase = {
      id: 'c-clear',
      number: 'CAS-2026-201',
      title: 'Inspect stairwell light',
      category: 'Inspection',
      description: 'All checks done, awaiting manager stage move.',
      estate: 'Zone A',
      block: 'Blk 22',
      unit: '#02-01',
      urgency: 'low',
      stage: 'in_progress',
      ownerId: 'u1',
      teamId: 'tm1',
      version: 1,
      deadline: future(10),
      followUpDue: future(6),
      archivedAt: null,
      blockers: [],
      checkpoints: [{ id: 'cp-ok', kind: 'inspection', title: 'Light check', completed: true, requiredForClosure: true }],
      evidence: [{ id: 'ev-ok', title: 'Proof', type: 'Photo', status: 'verified', requiredForClosure: true, hasFile: true }],
      timeline: [],
      history: [],
      communications: [],
      linkedDuties: [{
        assignmentId: 'asg-1',
        dutyId: 'duty-1',
        title: 'Site electrical check Blk 22',
        category: 'Inspection',
        type: 'fixed',
        status: 'scheduled',
        officerId: 'u1',
        officerName: 'Officer One',
        durationMinutes: 45,
        location: 'Blk 22',
        progress: { completedMinutes: 0, remainingMinutes: 45 },
      }],
      taskRefs: [],
      pendingRequest: null,
    }
    const closedCase = {
      id: 'c-closed',
      number: 'CAS-2026-202',
      title: 'Closed lift inspection',
      category: 'Maintenance',
      description: 'Completed and audited.',
      estate: 'Zone A',
      block: 'Blk 23',
      unit: 'Lift B',
      urgency: 'low',
      stage: 'closed',
      ownerId: 'u1',
      teamId: 'tm1',
      version: 2,
      deadline: future(24),
      followUpDue: null,
      archivedAt: null,
      blockers: [],
      checkpoints: [{ id: 'cp-c', kind: 'inspection', title: 'Final audit', completed: true, requiredForClosure: true }],
      evidence: [{ id: 'ev-c', title: 'Audit PDF', type: 'Report', status: 'verified', requiredForClosure: true, hasFile: true }],
      timeline: [],
      history: [],
      communications: [],
      linkedDuties: [],
      taskRefs: [],
      pendingRequest: null,
    }

    const svc = makeStatefulService([clearInProgressCase, closedCase], { me: member, approvalsApi: false })
    svc.create = vi.fn(async (payload) => structuredClone({ ...clearInProgressCase, id: 'c-new', ...payload }))
    svc.list = vi.fn(async () => ({
      cases: structuredClone([clearInProgressCase, closedCase]),
      archivedCount: 0,
      officers,
      managedOfficerIds: [],
      teams,
      categories: ['Inspection', 'Maintenance'],
      integrations: { tasksApi: true, approvalsApi: false, rippleApi: false },
    }))
    svc.generateBrief = vi.fn(async () => ({
      aiSource: 'groq',
      aiSummary: 'Concise AI operational brief.',
      fallbackReason: null,
      recordedFacts: ['All required checks completed.'],
    }))

    const openPlanSpy = vi.fn()
    window.addEventListener('syncai:open-plan', openPlanSpy)
    try {
      await render(<CaseActionCentre me={member} service={svc} />)

      // 1. Dialog focus restoration on Create Case dialog Cancel (Phase 4)
      const createBtn = document.querySelector('.case-create-btn')
      expect(createBtn).toBeTruthy()
      await act(async () => {
        createBtn.focus()
        createBtn.click()
      })
      expect(document.querySelector('[role="dialog"]')).toBeTruthy()
      await act(async () => byText('[role="dialog"] button', /cancel/i).click())
      await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
      expect(document.activeElement).toBe(createBtn)

      // 2. Open in-progress case with cleared checks -> QA-10 shows "No closure items pending" (NOT premature "Ready for closure")
      await act(async () => byText('tr', /CAS-2026-201/).click())
      expect(document.querySelector('.case-ws-header')?.textContent).toContain(en['cases.ws.checksClear'])
      expect(document.querySelector('.case-ws-header')?.textContent).not.toContain(en['cases.ws.ready'])

      // 3. Team Member More menu hides Reassign Case when approvalsApi is false (Phase 4)
      await act(async () => byText('.case-ws-topbar button', new RegExp(en['cases.ws.more'])).click())
      expect(byText('[role="menuitem"]', en['cases.ws.reassign'])).toBeUndefined()

      // 4. History tab shows non-API approvals guidance without dead Request reassignment button
      await act(async () => byText('[role="tab"]', en['cases.d.history']).click())
      expect(document.body.textContent).toContain(en['cases.approvalsUnavailable'])
      expect(document.body.textContent).not.toContain('/api/approvals')
      expect(byText('.case-tab-panel button', en['cases.requestReassign'])).toBeUndefined()

      // 5. Timeline tab shows linked My Plan duty & dispatches syncai:open-plan without raw /api paths (QA-04)
      await act(async () => byText('[role="tab"]', en['cases.d.timeline']).click())
      expect(document.body.textContent).toContain('Site electrical check Blk 22')
      expect(document.body.textContent).toContain(en['cases.tab.dutyStatus.scheduled'])
      expect(document.body.textContent).not.toContain('/api/tasks')
      expect(document.body.textContent).not.toContain('/api/ripple')
      await act(async () => byText('.case-tab-panel button', en['cases.tab.openInPlan']).click())
      expect(openPlanSpy).toHaveBeenCalledTimes(1)
      expect(openPlanSpy.mock.calls[0][0].detail).toEqual({ assignmentId: 'asg-1', startAt: null })

      // 6. Brief tab auto-loads Groq brief and distinguishes it from deterministic fallback (QA-19)
      await act(async () => byText('[role="tab"]', en['cases.d.brief']).click())
      await act(async () => { await Promise.resolve() })
      expect(document.body.textContent).toContain(en['cases.brief.noticeAi'])

      // 7. Closed case hides countdown timer and readiness badge (QA-18)
      await act(async () => document.querySelector(`button[aria-label="${en['cases.closeDetails']}"]`).click())
      await act(async () => byText('tr', /CAS-2026-202/).click())
      expect(document.querySelector('.case-ws-header [role="timer"]')).toBeNull()
      expect(document.querySelector('.case-ws-header')?.textContent).not.toContain(en['cases.ws.checksClear'])
      expect(document.querySelector('.case-ws-header')?.textContent).not.toContain(en['cases.ws.ready'])
    } finally {
      window.removeEventListener('syncai:open-plan', openPlanSpy)
    }
  }, 15_000)

  it('QA-12: automatically recovers via bounded backoff after transient initial API error', async () => {
    const svc = makeStatefulService(seedCases())
    const originalList = svc.list
    svc.list = vi.fn()
      .mockRejectedValueOnce(new ApiError(503, { message: 'Temporary database warm-up' }))
      .mockImplementation((...args) => originalList(...args))

    vi.useFakeTimers()
    try {
      await render(<CaseActionCentre me={manager} service={svc} />)
      await act(async () => { await Promise.resolve() })
      expect(document.body.textContent).toContain('Temporary database warm-up')

      // Advance past transient recovery timer (base ~2s) so automatic retry restores full workspace
      await act(async () => { await vi.advanceTimersByTimeAsync(3_500) })
      expect(svc.list).toHaveBeenCalledTimes(2)
      expect(document.body.textContent).toContain('CAS-2026-101')
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)

  it('QA-06, QA-03 & Phase 4: stylesheet defines responsive wrapping for toolbar, card tables, tab labels, and AI suggestions', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const casesCss = readFileSync(resolve(here, 'cases.css'), 'utf8')
    const caseTabsCss = readFileSync(resolve(here, 'caseTabs.css'), 'utf8')
    expect(casesCss).toMatch(/@media\s*\(max-width:\s*1120px\)/)
    expect(casesCss).toMatch(/\.case-view-controls\s*\{[^}]*flex-wrap:\s*wrap/)
    expect(casesCss).toMatch(/@media\s*\(max-width:\s*960px\)[^]*\.case-table\s+tbody\s+tr/)
    expect(casesCss).toMatch(/\.case-ws-tab-label\s*\{[^}]*white-space:\s*normal/)
    expect(caseTabsCss).toMatch(/\.comm-suggestion-preview-text\s*\{[^}]*white-space:\s*pre-wrap/)
  })
})
