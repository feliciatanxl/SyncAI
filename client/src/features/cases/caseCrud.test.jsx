// @vitest-environment jsdom
// End-to-end Category C UI/UX integration tests against a faithful API adapter mock.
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

    // Close dialog, open closed CAS-2026-102 and archive it
    await act(async () => document.querySelector(`button[aria-label="${en['cases.closeDetails']}"]`).click())
    await act(async () => byText('tr', /CAS-2026-102/).click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.ws.archive']}$`)).click())
    const reasonArea = [...document.querySelectorAll('[role="dialog"] textarea')].at(-1)
    await setInput(reasonArea, 'Filed for Q4 audit')
    await act(async () => byText('[role="dialog"] button', en['cases.archive.confirm']).click())
    expect(svc.archive).toHaveBeenCalledWith('c2', 'Filed for Q4 audit', 1)
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    // Switch to Archived view, restore CAS-2026-102
    await act(async () => byText('[role="tab"]', /Archived \(1\)/).click())
    expect(el.textContent).toContain('CAS-2026-102')
    await act(async () => byText('tr', /CAS-2026-102/).click())
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.ws.restore']}$`)).click())
    const restoreReason = [...document.querySelectorAll('[role="dialog"] textarea')].at(-1)
    await setInput(restoreReason, 'Re-verify paint')
    await act(async () => byText('[role="dialog"] button', en['cases.restore.confirm']).click())
    expect(svc.restore).toHaveBeenCalledWith('c2', 'Re-verify paint', 2)
  }, 15_000)

  it('wires Follow-Up Radar -> Blocker resolution, Dependent Checkpoints, Evidence upload/verify, Reassignment, Comms draft, and Brief', async () => {
    const svc = makeStatefulService(seedCases())
    await render(<CaseActionCentre me={manager} service={svc} />)

    // Radar "Take action" opens Blockers tab with Resolve Blocker form active!
    await act(async () => byText('.radar-item button', new RegExp(en['cases.act'])).click())
    const resolveBox = [...document.querySelectorAll('[role="dialog"] textarea')].at(-1)
    await setInput(resolveBox, 'Lamp stock arrived and installed')
    await act(async () => byText('[role="dialog"] button[type="submit"]', new RegExp(en['cases.tab.blockerResolve'])).click())
    expect(svc.resolveBlocker).toHaveBeenCalledWith('c1', 'blk-1', 'Lamp stock arrived and installed')

    // Progress checkpoints (#028 + #026 dependencies): add dependent checkpoint, see blocked button until prerequisite is completed
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.closure'])).click())
    await act(async () => byText('button', new RegExp(en['cases.tab.cpAdd'])).click())
    const cpTitle = [...document.querySelectorAll('[role="dialog"] input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.cpDesc']))
    await setInput(cpTitle, 'Resident sign-off after circuit test')
    const cpDepSelect = [...document.querySelectorAll('[role="dialog"] select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.tab.cpDependsOn']))
    await setInput(cpDepSelect, 'cp-1')
    await act(async () => byText('[role="dialog"] button[type="submit"]', new RegExp(en['cases.tab.cpAdd'])).click())
    expect(svc.addCheckpoint).toHaveBeenCalledWith('c1', expect.objectContaining({ dependsOnId: 'cp-1' }))

    // Evidence upload & verify (#027)
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.evidence'])).click())
    const evTitle = [...document.querySelectorAll('[role="dialog"] input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.tab.evTitleField']))
    await setInput(evTitle, 'Fixed corridor light photo')
    const evFile = document.querySelector('[role="dialog"] input[type="file"]')
    const file = new File(['hello'], 'fixed.png', { type: 'image/png' })
    await act(async () => {
      Object.defineProperty(evFile, 'files', { value: [file], configurable: true })
      evFile.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => byText('[role="dialog"] button[type="submit"]', new RegExp(en['cases.tab.evAdd'])).click())
    expect(svc.addEvidence).toHaveBeenCalledTimes(1)
    await act(async () => byText('[role="dialog"] button', new RegExp(`^${en['cases.tab.evVerify']}$`)).click())
    expect(svc.verifyEvidence).toHaveBeenCalled()

    // Assignee history direct reassignment (#024) — must exclude signed-in manager (self) from dropdown
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.history'])).click())
    await act(async () => byText('[role="dialog"] button', new RegExp(en['cases.reassign'])).click())
    const toSelect = [...document.querySelectorAll('[role="dialog"] select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.reassignTo']))
    expect([...toSelect.options].map((o) => o.value)).not.toContain(manager.id)
    await setInput(toSelect, 'u2')
    const reassignReason = [...document.querySelectorAll('[role="dialog"] input')].find((i) => i.closest('label')?.textContent?.includes(en['cases.common.reason']))
    await setInput(reassignReason, 'Zone rotation')
    await act(async () => byText('[role="dialog"] button[type="submit"]', new RegExp(en['cases.reassign'])).click())
    expect(svc.changeAssignee).toHaveBeenCalledWith('c1', 'u2', 'Zone rotation', expect.any(Number))
    expect(document.body.textContent).toContain('Officer One')
    expect(document.body.textContent).toContain('Officer Two')

    // Communications Hub + Message-to-Task Draft -> save as Checkpoint
    await act(async () => byText('[role="tab"]', new RegExp(en['cases.d.comms'])).click())
    await act(async () => byText('[role="dialog"] button', new RegExp(en['cases.tab.commsExtract'])).click())
    await act(async () => byText('[role="dialog"] button', new RegExp(en['cases.tab.commsSaveCheckpoint'])).click())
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
    await act(async () => byText('[role="dialog"] button', en['cases.tab.briefRefresh']).click())
    expect(svc.generateBrief).toHaveBeenCalledTimes(2)
    expect(document.body.textContent).toContain(en['cases.tab.briefApiFallback'])
    expect(document.body.textContent).toContain('Circuit test')
  })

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
    await act(async () => byText('[role="dialog"] button', en['cases.reassign']).click())
    const select = [...document.querySelectorAll('[role="dialog"] select')].find((s) => s.closest('label')?.textContent?.includes(en['cases.reassignTo']))
    expect(select.disabled).toBe(true)
    expect([...select.options].map((o) => o.textContent)).toEqual([en['cases.reassignEmpty']])
    expect(document.querySelector('[role="dialog"] button[type="submit"]').disabled).toBe(true)
  })
})
