// The one place the Case Action Centre reads and writes cases. Components only use the methods below, so the
// demo adapter can be swapped for the Express/PostgreSQL one without touching them.
//
// There is no fallback between adapters: if the API fails, the page shows the error, never demo cases.
import { apiDownload, apiRequest, subscribeSseStream } from '../../lib/api.js'
import { caseStage, checkTransition } from './caseLogic.js'
import { demoCases, demoOfficers } from './demoCases.js'

// Always the API, in development and production alike. Fictional cases only with an explicit VITE_CASE_DATA=demo.
export function caseDataMode(env = import.meta.env ?? {}) {
  return env.VITE_CASE_DATA === 'demo' ? 'demo' : 'api'
}

export function createCaseService({ mode, me, getToken }) {
  return mode === 'demo' ? createDemoCaseService(me) : createApiCaseService(getToken)
}

function queryString(params = {}) {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  }
  const q = sp.toString()
  return q ? `?${q}` : ''
}

// The Express/PostgreSQL case API (server/src/cases.js). The server scopes every call to the signed-in person's
// teams and re-checks workflow rules; teammate-owned approvals, Smart Planning and Ripple APIs report 501 / unavailable until integrated.
export function createApiCaseService(getToken) {
  const call = (path, method, body, opts) => apiRequest(path, { method, body, getToken, ...opts })
  return {
    mode: 'api',
    list: (params, opts) => call(`/cases${queryString(params)}`, 'GET', undefined, opts),
    get: (id, opts) => call(`/cases/${encodeURIComponent(id)}`, 'GET', undefined, opts),
    create: (fields) => call('/cases', 'POST', fields),
    update: (id, fields) => call(`/cases/${encodeURIComponent(id)}`, 'PATCH', fields),
    changeAssignee: (id, toOfficerId, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/assignee`, 'POST', { toOfficerId, reason, expectedVersion }),
    archive: (id, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/archive`, 'POST', { reason, expectedVersion }),
    restore: (id, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/restore`, 'POST', { reason, expectedVersion }),
    cancel: (id, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/cancel`, 'POST', { reason, expectedVersion }),
    reinstate: (id, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/reinstate`, 'POST', { reason, expectedVersion }),
    addNote: (id, textOrBody) => call(
      `/cases/${encodeURIComponent(id)}/notes`,
      'POST',
      typeof textOrBody === 'string' ? { text: textOrBody } : textOrBody,
    ),
    updateNote: (id, eventId, fields) => call(`/cases/${encodeURIComponent(id)}/notes/${encodeURIComponent(eventId)}`, 'PATCH', fields),
    withdrawNote: (id, eventId, reason) => call(`/cases/${encodeURIComponent(id)}/notes/${encodeURIComponent(eventId)}/withdraw`, 'POST', { reason }),
    logCommunication: (id, entry) => call(`/cases/${encodeURIComponent(id)}/communications`, 'POST', entry),
    updateCommunication: (id, eventId, fields) => call(`/cases/${encodeURIComponent(id)}/communications/${encodeURIComponent(eventId)}`, 'PATCH', fields),
    voidCommunication: (id, eventId, reason) => call(`/cases/${encodeURIComponent(id)}/communications/${encodeURIComponent(eventId)}/void`, 'POST', { reason }),
    moveStage: (id, target, reason, expectedVersion) => call(`/cases/${encodeURIComponent(id)}/stage`, 'POST', { target, reason, expectedVersion }),
    addBlocker: (id, fields) => call(`/cases/${encodeURIComponent(id)}/blockers`, 'POST', fields),
    updateBlocker: (id, blockerId, fields) => call(`/cases/${encodeURIComponent(id)}/blockers/${encodeURIComponent(blockerId)}`, 'PATCH', fields),
    resolveBlocker: (id, blockerId, resolutionNote) => call(`/cases/${encodeURIComponent(id)}/blockers/${encodeURIComponent(blockerId)}/resolve`, 'POST', { resolutionNote }),
    reopenBlocker: (id, blockerId, reason) => call(`/cases/${encodeURIComponent(id)}/blockers/${encodeURIComponent(blockerId)}/reopen`, 'POST', { reason }),
    withdrawBlocker: (id, blockerId, reason) => call(`/cases/${encodeURIComponent(id)}/blockers/${encodeURIComponent(blockerId)}/withdraw`, 'POST', { reason }),
    reinstateBlocker: (id, blockerId, reason) => call(`/cases/${encodeURIComponent(id)}/blockers/${encodeURIComponent(blockerId)}/reinstate`, 'POST', { reason }),
    addCheckpoint: (id, fields) => call(`/cases/${encodeURIComponent(id)}/checkpoints`, 'POST', fields),
    updateCheckpoint: (id, checkpointId, fields) => call(`/cases/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(checkpointId)}`, 'PATCH', fields),
    completeCheckpoint: (id, checkpointId, body) => call(`/cases/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(checkpointId)}/complete`, 'POST', body),
    withdrawCheckpoint: (id, checkpointId, reason) => call(`/cases/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(checkpointId)}/withdraw`, 'POST', { reason }),
    reinstateCheckpoint: (id, checkpointId, reason) => call(`/cases/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(checkpointId)}/reinstate`, 'POST', { reason }),
    addEvidence: (id, fieldsOrFormData) => call(`/cases/${encodeURIComponent(id)}/evidence`, 'POST', fieldsOrFormData),
    uploadEvidenceFile: (id, evidenceId, formData) => call(`/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}/file`, 'POST', formData),
    downloadEvidenceFile: (id, evidenceId, { revision, disposition } = {}) => apiDownload(
      `/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}/file${queryString({ revision, disposition })}`,
      { getToken },
    ),
    updateEvidence: (id, evidenceId, fields) => call(`/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}`, 'PATCH', fields),
    verifyEvidence: (id, evidenceId, decision, reason) => call(`/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}/verify`, 'POST', { decision, reason }),
    withdrawEvidence: (id, evidenceId, reason) => call(`/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}/withdraw`, 'POST', { reason }),
    reinstateEvidence: (id, evidenceId, reason) => call(`/cases/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}/reinstate`, 'POST', { reason }),
    generateBrief: (id, language, opts) => call(`/cases/${encodeURIComponent(id)}/brief`, 'POST', { language }, opts),
    listNotifications: () => call('/notifications', 'GET'),
    markNotificationsRead: (ids) => call('/notifications/read', 'POST', { ids }),
    getWhatsAppStatus: () => call('/whatsapp/status', 'GET'),
    subscribeWhatsAppSync: ({ onEvent, onStatusChange, signal } = {}) => subscribeSseStream('/whatsapp/stream', { getToken, onEvent, onStatusChange, signal }),
    listUnmatchedMessages: () => call('/whatsapp/unmatched', 'GET'),
    assignUnmatchedConversation: (body) => call('/whatsapp/unmatched/assign', 'POST', body),
    assignUnmatchedMessage: (messageId, body) => call(`/whatsapp/unmatched/${encodeURIComponent(messageId)}/assign`, 'POST', body),
    listContacts: (caseId, opts) => call(`/cases/${encodeURIComponent(caseId)}/contacts`, 'GET', undefined, opts),
    createContact: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/contacts`, 'POST', body),
    updateContact: (caseId, contactId, body) => call(`/cases/${encodeURIComponent(caseId)}/contacts/${encodeURIComponent(contactId)}`, 'PATCH', body),
    setConversationRoute: (caseId, contactId, body) => call(`/cases/${encodeURIComponent(caseId)}/contacts/${encodeURIComponent(contactId)}/route`, 'POST', body),
    deactivateContact: (caseId, contactId, reason) => call(`/cases/${encodeURIComponent(caseId)}/contacts/${encodeURIComponent(contactId)}/deactivate`, 'POST', { reason }),
    reactivateContact: (caseId, contactId, reason) => call(`/cases/${encodeURIComponent(caseId)}/contacts/${encodeURIComponent(contactId)}/reactivate`, 'POST', { reason }),
    revealContactPhone: (caseId, contactId) => call(`/cases/${encodeURIComponent(caseId)}/contacts/${encodeURIComponent(contactId)}/phone`, 'POST', {}),
    listWhatsAppMessages: (caseId, params = {}, opts) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/messages${queryString(params)}`, 'GET', undefined, opts),
    listWhatsAppDrafts: (caseId, opts) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/drafts`, 'GET', undefined, opts),
    saveWhatsAppDraft: (caseId, contactId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/drafts/${encodeURIComponent(contactId)}`, 'PUT', body),
    discardWhatsAppDraft: (caseId, contactId) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/drafts/${encodeURIComponent(contactId)}`, 'DELETE'),
    listWhatsAppTemplates: (caseId, force = false, opts) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/templates${force ? '?refresh=1' : ''}`, 'GET', undefined, opts),
    getWhatsAppDraftContext: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/draft-context`, 'POST', body),
    draftWhatsAppReply: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/draft`, 'POST', body),
    summarizeConversation: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/summarize`, 'POST', body),
    translateMessage: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/translate`, 'POST', body),
    sendWhatsAppMessage: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/send`, 'POST', body),
    retryWhatsAppMessage: (caseId, messageId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/messages/${encodeURIComponent(messageId)}/retry`, 'POST', body),
    reconcileWhatsAppMessage: (caseId, messageId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/messages/${encodeURIComponent(messageId)}/reconcile`, 'POST', body),
    acknowledgeWhatsAppMessage: (caseId, messageId, body) => call(`/cases/${encodeURIComponent(caseId)}/whatsapp/messages/${encodeURIComponent(messageId)}/acknowledge`, 'POST', body),
    analyzeCommunications: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/communications/analyze`, 'POST', body),
    createCommunicationAction: (caseId, body) => call(`/cases/${encodeURIComponent(caseId)}/communications/action`, 'POST', body),
    decideRequest: (id, approve, note) => call(`/cases/${encodeURIComponent(id)}/request/decision`, 'POST', { approve, note }),
    requestReassignment: (id, toOfficerId, reason) => call(`/cases/${encodeURIComponent(id)}/reassignment`, 'POST', { toOfficerId, reason }),
  }
}

const STAGE_LABEL = { open: 'Open', in_progress: 'In progress', pending_external: 'Blocked', ready_for_closure: 'Closure ready', closed: 'Closed & audited', cancelled: 'Cancelled' }

// In-memory demo store, one per service instance (one per page visit). Nothing is saved anywhere.
export function createDemoCaseService(me, now = () => new Date()) {
  const officers = demoOfficers(me)
  const managedOfficerIds = me.role === 'manager' ? officers.map((o) => o.id) : []
  let cases = demoCases(me, now()).map((c) => ({ ...c, version: 1, archivedAt: null, block: c.block ?? '' }))
  let seq = 0
  const nextId = (p) => `${p}-${++seq}`
  const name = me.displayName || me.email || 'You'
  const officerName = (id) => officers.find((o) => o.id === id)?.name ?? id

  async function update(id, fn) {
    const c = cases.find((x) => x.id === id)
    if (!c) throw new Error('Case not found.')
    const manager = me.role === 'manager'
    if (c.ownerId !== me.id && !(manager && managedOfficerIds.includes(c.ownerId))) throw new Error('You cannot change this case.')
    const next = fn(structuredClone(c))
    next.version = (next.version ?? 1) + 1
    cases = cases.map((x) => (x.id === id ? next : x))
    return structuredClone(next)
  }
  const log = (c, title, summary, source) => c.timeline.push({ id: nextId('tl'), at: now().toISOString(), type: 'update', title, summary, source, actor: name })
  const history = (c, field, before, after, reason) => c.history.push({ id: nextId('h'), at: now().toISOString(), actor: name, field, before, after, reason })
  const requireText = (text, what) => {
    if (!text?.trim()) throw new Error(`${what} is required.`)
    return text.trim()
  }

  return {
    mode: 'demo',
    list: (params = {}) => {
      const mode = params.archived || 'active'
      const list = cases.filter((c) => (
        mode === 'archived'
          ? Boolean(c.archivedAt)
          : mode === 'cancelled'
            ? !c.archivedAt && (Boolean(c.cancelledAt) || c.stage === 'cancelled')
            : mode === 'all'
              ? true
              : !c.archivedAt && !c.cancelledAt && c.stage !== 'cancelled'
      ))
      return Promise.resolve(structuredClone({
        cases: list,
        archivedCount: cases.filter((c) => Boolean(c.archivedAt)).length,
        cancelledCount: cases.filter((c) => !c.archivedAt && (Boolean(c.cancelledAt) || c.stage === 'cancelled')).length,
        unmatchedWhatsappCount: 0,
        whatsappStatus: { enabled: false, outboundConfigured: false, templatesConfigured: false, webhookConfigured: false, webhookReceiving: false, allowlistActive: false, allowlistCount: 0, apiVersion: 'v22.0', retentionDays: 180 },
        officers,
        managedOfficerIds,
        integrations: { tasksApi: false, approvalsApi: true, rippleApi: false },
      }))
    },
    get: (id) => {
      const found = cases.find((x) => x.id === id)
      return found ? Promise.resolve(structuredClone(found)) : Promise.reject(new Error('Case not found.'))
    },
    addNote: (id, textOrBody) => update(id, (c) => {
      const raw = typeof textOrBody === 'string' ? textOrBody : textOrBody?.text
      log(c, (typeof textOrBody === 'object' && textOrBody?.title) || 'Progress note', requireText(raw, 'A note'), 'Manual note')
      return c
    }),
    updateNote: (id, eventId, fields) => update(id, (c) => {
      const ev = c.timeline.find((x) => x.id === eventId)
      if (ev) { ev.summary = requireText(fields.text, 'A note'); ev.updatedAt = now().toISOString(); ev.editReason = fields.reason || 'Edited'; ev.revisionCount = (ev.revisionCount || 1) + 1 }
      return c
    }),
    withdrawNote: (id, eventId, reason) => update(id, (c) => {
      const ev = c.timeline.find((x) => x.id === eventId)
      if (ev) { ev.withdrawnAt = now().toISOString(); ev.withdrawReason = requireText(reason, 'Reason') }
      return c
    }),
    logCommunication: (id, entry) => update(id, (c) => {
      c.communications.push({
        id: nextId('cm'), at: now().toISOString(), channel: `${entry.channel}`, direction: entry.direction,
        party: entry.party, summary: requireText(entry.summary, 'A summary'), outcome: entry.outcome || null,
        followUpCommitment: entry.followUpCommitment || null, followUpDue: entry.followUpDue || null, revisionCount: 1,
      })
      return c
    }),
    updateCommunication: (id, eventId, fields) => update(id, (c) => {
      const cm = c.communications.find((x) => x.id === eventId)
      if (cm) { Object.assign(cm, fields, { updatedAt: now().toISOString(), editReason: requireText(fields.reason, 'Reason'), revisionCount: (cm.revisionCount || 1) + 1 }) }
      return c
    }),
    voidCommunication: (id, eventId, reason) => update(id, (c) => {
      const cm = c.communications.find((x) => x.id === eventId)
      if (cm) { cm.withdrawnAt = now().toISOString(); cm.withdrawReason = requireText(reason, 'Reason') }
      return c
    }),
    moveStage: (id, target, reason = '') => update(id, (c) => {
      const check = checkTransition(c, target, me, managedOfficerIds)
      if (!check.allowed) throw new Error(check.message)
      if (check.needsReason) requireText(reason, 'A reason')
      if (check.needsApproval) {
        c.pendingRequest = { type: 'closure', targetStage: target, by: name, at: now().toISOString(), reason: reason.trim() }
        log(c, 'Closure requested', reason.trim(), 'Approval request')
        return c
      }
      history(c, 'Stage', STAGE_LABEL[caseStage(c)], STAGE_LABEL[target], reason.trim() || 'Stage moved')
      c.stage = target
      return c
    }),
    decideRequest: (id, approve, note = '') => update(id, (c) => {
      if (me.role !== 'manager') throw new Error('Only a manager can decide requests.')
      const req = c.pendingRequest
      if (!req) throw new Error('There is no request to decide.')
      c.pendingRequest = null
      log(c, `${req.type === 'closure' ? 'Closure' : 'Reassignment'} request ${approve ? 'approved' : 'rejected'}`, note.trim() || req.reason, 'Manager decision')
      if (approve && req.type === 'closure') {
        history(c, 'Stage', STAGE_LABEL[caseStage(c)], STAGE_LABEL.closed, note.trim() || 'Closure approved')
        c.stage = 'closed'
      }
      if (approve && req.type === 'reassignment') {
        history(c, 'Assigned officer', officerName(c.ownerId), officerName(req.toOfficerId), req.reason)
        c.ownerId = req.toOfficerId
      }
      return c
    }),
    requestReassignment: (id, toOfficerId, reason) => update(id, (c) => {
      if (c.pendingRequest) throw new Error('A request on this case is already waiting for a decision.')
      if (!officers.some((o) => o.id === toOfficerId) || toOfficerId === c.ownerId) throw new Error('Choose a different officer.')
      if (me.role === 'manager') {
        history(c, 'Assigned officer', officerName(c.ownerId), officerName(toOfficerId), requireText(reason, 'A reason'))
        c.ownerId = toOfficerId
        return c
      }
      c.pendingRequest = { type: 'reassignment', toOfficerId, by: name, at: now().toISOString(), reason: requireText(reason, 'A reason') }
      log(c, 'Reassignment requested', `To ${officerName(toOfficerId)}: ${reason.trim()}`, 'Approval request')
      return c
    }),
    changeAssignee: (id, toOfficerId, reason) => update(id, (c) => {
      if (me.role !== 'manager') throw new Error('Only a manager can reassign directly.')
      history(c, 'Assigned officer', officerName(c.ownerId), officerName(toOfficerId), requireText(reason, 'A reason'))
      c.ownerId = toOfficerId
      return c
    }),
    update: (id, fields) => update(id, (c) => {
      Object.assign(c, fields)
      history(c, 'Title', c.title, fields.title ?? c.title, fields.reason || 'Updated')
      return c
    }),
    archive: (id, reason) => update(id, (c) => {
      c.archivedAt = now().toISOString()
      c.archiveReason = requireText(reason, 'Reason')
      history(c, 'Archive status', 'Active', 'Archived', reason)
      return c
    }),
    restore: (id, reason) => update(id, (c) => {
      c.archivedAt = null
      c.archiveReason = null
      history(c, 'Archive status', 'Archived', 'Active', requireText(reason, 'Reason'))
      return c
    }),
    cancel: (id, reason) => update(id, (c) => {
      c.preCancelStage = caseStage(c)
      c.stage = 'cancelled'
      c.cancelledAt = now().toISOString()
      c.cancelReason = requireText(reason, 'Reason')
      history(c, 'Stage', STAGE_LABEL[c.preCancelStage], STAGE_LABEL.cancelled, reason)
      return c
    }),
    reinstate: (id, reason) => update(id, (c) => {
      const target = c.preCancelStage || 'in_progress'
      c.stage = target
      c.cancelledAt = null
      c.cancelReason = null
      c.preCancelStage = null
      history(c, 'Stage', STAGE_LABEL.cancelled, STAGE_LABEL[target], requireText(reason, 'Reason'))
      return c
    }),
    addBlocker: (id, fields) => update(id, (c) => {
      c.blockers.push({ id: nextId('blk'), ...fields, resolved: false, recordedAt: now().toISOString() })
      return c
    }),
    updateBlocker: (id, blockerId, fields) => update(id, (c) => {
      const b = c.blockers.find((x) => x.id === blockerId)
      if (b) Object.assign(b, fields)
      return c
    }),
    resolveBlocker: (id, blockerId, resolutionNote) => update(id, (c) => {
      const b = c.blockers.find((x) => x.id === blockerId)
      if (b) { b.resolved = true; b.resolutionNote = resolutionNote; b.resolvedAt = now().toISOString() }
      return c
    }),
    reopenBlocker: (id, blockerId) => update(id, (c) => {
      const b = c.blockers.find((x) => x.id === blockerId)
      if (b) { b.resolved = false; b.resolvedAt = null; b.resolutionNote = '' }
      return c
    }),
    withdrawBlocker: (id, blockerId, reason) => update(id, (c) => {
      const b = c.blockers.find((x) => x.id === blockerId)
      if (b) { b.withdrawnAt = now().toISOString(); b.withdrawReason = reason }
      return c
    }),
    reinstateBlocker: (id, blockerId) => update(id, (c) => {
      const b = c.blockers.find((x) => x.id === blockerId)
      if (b) { b.withdrawnAt = null; b.withdrawReason = null }
      return c
    }),
    addCheckpoint: (id, fields) => update(id, (c) => {
      c.checkpoints.push({ id: nextId('cp'), ...fields, completed: false })
      return c
    }),
    updateCheckpoint: (id, checkpointId, fields) => update(id, (c) => {
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      if (cp) Object.assign(cp, fields)
      return c
    }),
    completeCheckpoint: (id, checkpointId, { completed = true, notes = '' }) => update(id, (c) => {
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      if (cp) { cp.completed = completed; cp.completionNotes = notes; cp.completedAt = completed ? now().toISOString() : null }
      return c
    }),
    withdrawCheckpoint: (id, checkpointId, reason) => update(id, (c) => {
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      if (cp) { cp.withdrawnAt = now().toISOString(); cp.withdrawReason = reason }
      return c
    }),
    reinstateCheckpoint: (id, checkpointId) => update(id, (c) => {
      const cp = c.checkpoints.find((x) => x.id === checkpointId)
      if (cp) { cp.withdrawnAt = null; cp.withdrawReason = null }
      return c
    }),
    listWhatsAppDrafts: () => Promise.resolve({ drafts: [] }),
    saveWhatsAppDraft: () => Promise.resolve({ draft: null }),
    discardWhatsAppDraft: () => Promise.resolve({ ok: true, deleted: false }),
    getWhatsAppStatus: () => Promise.resolve({ enabled: false, outboundConfigured: false, templatesConfigured: false, webhookConfigured: false, webhookReceiving: false, allowlistActive: false, allowlistCount: 0, apiVersion: 'v22.0', retentionDays: 180 }),
    listUnmatchedMessages: () => Promise.resolve({ messages: [] }),
    listContacts: (id) => {
      const c = cases.find((x) => x.id === id)
      return Promise.resolve({ contacts: c?.resident ? [{ id: `ct-${id}`, caseId: id, name: c.resident.name, contactType: 'resident', hasPhone: false, maskedPhone: '', whatsappEligible: false, consentStatus: 'unknown', windowOpen: false, unreadCount: 0 }] : [] })
    },
    listWhatsAppMessages: () => Promise.resolve({ messages: [], hasMore: false, nextBefore: null, contacts: [], whatsappStatus: { enabled: false, outboundConfigured: false, webhookReceiving: false } }),
    listWhatsAppTemplates: () => Promise.resolve({ configured: false, templates: [] }),
    createCommunicationAction: (id, fields) => update(id, (c) => {
      c.checkpoints.push({ id: nextId('cp'), kind: fields.kind || 'other', title: fields.title, due: fields.due || null, requiredForClosure: false, requiresManager: false, completed: false })
      return c
    }),
  }
}
