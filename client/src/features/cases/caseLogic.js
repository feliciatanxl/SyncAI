// Case Action Centre domain rules: pure functions, no React, no storage, no network.
// Ported from the prototype (prototype/js/cases.js, state.js) but driven only by fields on the case record,
// so every explanation points at a real record instead of hard-coded example facts.

export const WORKFLOW_STAGES = ['open', 'in_progress', 'pending_external', 'ready_for_closure', 'closed']
export const STAGES = [...WORKFLOW_STAGES, 'cancelled']
export const URGENCIES = ['critical', 'high', 'medium', 'low']

const HOUR = 3_600_000
const STALE_HOURS = 48
const SOON_HOURS = 24

// Who may open the Case Action Centre at all. Admins manage accounts, not casework.
// Client-side only: the API must enforce the same rule (see client/README.md).
export const canUseCaseCentre = (me) => me?.status === 'active' && (me.role === 'member' || me.role === 'manager')

// Cases this person may see: members their own, managers their team's (and their own).
export function visibleCases(cases, me, managedOfficerIds = []) {
  if (!canUseCaseCentre(me)) return []
  if (me.role === 'member') return cases.filter((c) => c.ownerId === me.id)
  const scope = new Set([me.id, ...managedOfficerIds])
  return cases.filter((c) => scope.has(c.ownerId))
}

export const activeBlockers = (c) => (c.blockers ?? []).filter((b) => !b.resolved && !b.withdrawnAt)
export const activeCheckpoints = (c) => (c.checkpoints ?? []).filter((cp) => !cp.withdrawnAt)
export const activeEvidence = (c) => (c.evidence ?? []).filter((e) => !e.withdrawnAt)

// Exactly one Kanban column per case. An active blocker wins over "in progress" so a case never shows twice.
export function caseStage(c) {
  if (c.cancelledAt || c.stage === 'cancelled') return 'cancelled'
  if (c.stage === 'closed') return 'closed'
  if (c.stage === 'ready_for_closure') return 'ready_for_closure'
  if (c.stage === 'pending_external' || activeBlockers(c).length) return 'pending_external'
  if (c.stage === 'in_progress') return 'in_progress'
  return 'open'
}

export const isActiveWorkflowCase = (c) => !c.archivedAt && !['closed', 'cancelled'].includes(caseStage(c))

// Time left to a deadline. tone: overdue | soon (under 24 h) | ok | none.
export function deadlineCountdown(due, now = new Date()) {
  if (!due) return { tone: 'none', minutes: null }
  const minutes = Math.round((new Date(due) - now) / 60_000)
  return { tone: minutes < 0 ? 'overdue' : minutes < SOON_HOURS * 60 ? 'soon' : 'ok', minutes }
}

// "3 h 20 min", "2 d 4 h"; always positive (the caller says whether it is left or overdue).
export function formatDuration(minutes) {
  const m = Math.abs(minutes)
  if (m >= 48 * 60) return `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`
  if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
  return `${m} min`
}

const pendingCheckpoints = (c, kind) => activeCheckpoints(c).filter((cp) => !cp.completed && (!kind || cp.kind === kind))
const cpRecord = (cp) => ({ type: 'checkpoint', id: cp.id, label: cp.title })

// Follow-Up Radar: outstanding commitments found by fixed rules. Each finding names the rule, the record it
// came from and what is missing. Rule-based, not a model: every finding needs a person to review it.
export function detectFollowUps(c, now = new Date()) {
  if (!isActiveWorkflowCase(c)) return []
  const out = []
  const add = (f) => out.push({ ...f, id: `${c.id}:${f.ruleId}:${f.record.id}`, caseId: c.id, caseNumber: c.number, caseTitle: c.title })

  for (const cp of pendingCheckpoints(c, 'resident')) {
    add({
      ruleId: 'resident_callback', severity: 'warning', title: 'Resident callback outstanding', due: cp.due, record: cpRecord(cp),
      reason: `A resident update was promised ("${cp.title}") and no completed callback is recorded.`,
      threshold: 'Resident updates are due by the recorded follow-up date.',
      nextStep: 'Call the resident and log the outcome as a communication.',
    })
  }
  for (const b of activeBlockers(c).filter((b) => b.partyType === 'contractor')) {
    add({
      ruleId: 'contractor_pending', severity: 'warning', title: 'Contractor confirmation pending', due: b.due, record: { type: 'blocker', id: b.id, label: b.title },
      reason: `Blocker "${b.title}" is unresolved${b.responsibleParty ? ` and waiting on ${b.responsibleParty}` : ''}.`,
      threshold: 'External dependencies stay flagged until a person marks them resolved.',
      nextStep: 'Chase the contractor and record their confirmation.',
    })
  }
  for (const cp of pendingCheckpoints(c, 'contractor').filter((cp) => !cp.due || new Date(cp.due) - now < SOON_HOURS * HOUR)) {
    add({
      ruleId: 'contractor_pending', severity: 'warning', title: 'Contractor confirmation pending', due: cp.due, record: cpRecord(cp),
      reason: `Contractor step "${cp.title}" is not marked complete.`,
      threshold: 'External dependencies stay flagged until a person marks them complete.',
      nextStep: 'Confirm the contractor appointment and record it.',
    })
  }
  for (const cp of pendingCheckpoints(c, 'inspection').filter((cp) => cp.due && new Date(cp.due) < now)) {
    add({
      ruleId: 'inspection_outcome', severity: 'critical', title: 'Inspection outcome not recorded', due: cp.due, record: cpRecord(cp),
      reason: `Inspection "${cp.title}" was due and no outcome is recorded.`,
      threshold: 'Inspection findings are recorded once the scheduled inspection time has passed.',
      nextStep: 'Record the inspection findings and attach the service log.',
    })
  }
  for (const cp of pendingCheckpoints(c, 'appointment').filter((cp) => cp.due && new Date(cp.due) - now < SOON_HOURS * HOUR)) {
    add({
      ruleId: 'appointment_unconfirmed', severity: 'warning', title: 'Appointment not confirmed', due: cp.due, record: cpRecord(cp),
      reason: `Appointment "${cp.title}" is within 24 hours and has no recorded confirmation.`,
      threshold: 'Appointments are confirmed at least 24 hours ahead.',
      nextStep: 'Confirm access with the resident or contractor.',
    })
  }
  for (const e of activeEvidence(c).filter((e) => e.status === 'missing' && e.requiredForClosure)) {
    add({
      ruleId: 'missing_evidence', severity: 'warning', title: 'Required evidence missing', due: c.deadline, record: { type: 'evidence', id: e.id, label: e.title },
      reason: `"${e.title}" is required for closure and has not been uploaded.`,
      threshold: 'Every evidence item marked required must be uploaded and verified before closure.',
      nextStep: 'Upload the document, then ask a manager to verify it.',
    })
  }
  const last = [...(c.timeline ?? [])].filter((t) => !t.withdrawnAt).sort((a, b) => new Date(b.at) - new Date(a.at))[0]
  if (last && ['open', 'in_progress'].includes(caseStage(c)) && now - new Date(last.at) > STALE_HOURS * HOUR) {
    add({
      ruleId: 'stale_case', severity: 'warning', title: 'No update in 48 hours', due: c.deadline, record: { type: 'timeline', id: last.id, label: last.title },
      reason: `The latest timeline entry ("${last.title}") is more than 48 hours old.`,
      threshold: 'Active cases record progress at least every 48 hours.',
      nextStep: 'Add a progress note with the current status.',
    })
  }
  return out
}

// What still stands between this case and closure. `items` are plain-language gaps.
export function closureReadiness(c) {
  const items = []
  const cps = activeCheckpoints(c)
  const evs = activeEvidence(c)
  for (const b of activeBlockers(c)) items.push(`Resolve blocker: ${b.title}`)
  for (const e of evs) {
    if (!e.requiredForClosure) continue
    if (e.status === 'missing') items.push(`Upload required evidence: ${e.title}`)
    else if (e.status !== 'verified') items.push(`Verify evidence: ${e.title}`)
  }
  for (const cp of cps) {
    if (cp.requiredForClosure && !cp.completed) items.push(`Complete: ${cp.title}${cp.requiresManager ? ' (manager sign-off)' : ''}`)
  }
  const awaitingReplies = c.whatsappAwaitingReplyCount ?? (c.whatsappContacts ?? []).filter((ct) => ct.repliedStatus === 'awaiting_reply').length
  if (awaitingReplies > 0) {
    items.push('Reply to awaiting resident WhatsApp message')
  }
  const checks = [
    ...cps.filter((cp) => cp.requiredForClosure).map((cp) => ({ label: cp.title, done: cp.completed })),
    ...evs.filter((e) => e.requiredForClosure).map((e) => ({ label: e.title, done: e.status === 'verified' })),
    { label: 'No active blockers', done: activeBlockers(c).length === 0 },
    ...(awaitingReplies > 0 ? [{ label: 'Resident WhatsApp reply sent', done: false }] : []),
  ]
  return { ready: items.length === 0, items, checks }
}

// Whether `me` may move a case to `target`. Returns { allowed, needsReason, needsApproval, message }.
// Mirrors the prototype's canTransitionCase; the server must re-check the same rules.
export function checkTransition(c, target, me, managedOfficerIds = []) {
  if (!canUseCaseCentre(me)) return { allowed: false, message: 'Your account cannot change cases.' }
  if (c.archivedAt) return { allowed: false, message: 'Restore this archived case before changing its workflow stage.' }
  if (caseStage(c) === 'cancelled') return { allowed: false, message: 'Reinstate this cancelled case before changing its workflow stage.' }
  const manager = me.role === 'manager'
  const inScope = manager ? c.ownerId === me.id || managedOfficerIds.includes(c.ownerId) : c.ownerId === me.id
  if (!inScope) return { allowed: false, message: manager ? 'This case is outside the teams you manage.' : 'You can only change cases assigned to you.' }
  if (!WORKFLOW_STAGES.includes(target)) return { allowed: false, message: 'Unknown stage.' }
  const current = caseStage(c)
  if (current === target) return { allowed: false, message: 'The case is already in this stage.' }
  if (c.pendingRequest) return { allowed: false, message: 'A request on this case is waiting for a manager decision.' }

  if (current === 'closed') {
    return manager
      ? { allowed: true, needsReason: true, message: 'Reopening a closed case needs a recorded reason.' }
      : { allowed: false, message: 'Only a manager can reopen a closed case.' }
  }
  if (target === 'pending_external') return { allowed: true, needsReason: true, message: 'Say what the case is waiting on.' }
  if (current === 'pending_external' && activeBlockers(c).length) {
    return { allowed: false, message: `Resolve the active blocker first: ${activeBlockers(c)[0].title}.` }
  }
  const readiness = closureReadiness(c)
  if (target === 'ready_for_closure' && !readiness.ready) return { allowed: false, message: `Not ready to close: ${readiness.items[0]}.` }
  if (target === 'closed') {
    if (!manager) return { allowed: true, needsApproval: true, needsReason: true, message: 'Closing needs a manager’s approval. Your request goes to them.' }
    if (!readiness.ready) return { allowed: false, message: `Closure checklist incomplete: ${readiness.items[0]}.` }
    if (current !== 'ready_for_closure') return { allowed: false, message: 'Move the case to Closure Ready before closing it.' }
    return { allowed: true, message: 'You can sign off this closure.' }
  }
  return { allowed: true, message: '' }
}

export function checkCancel(c, me) {
  if (!canUseCaseCentre(me) || me.role !== 'manager') return { allowed: false, message: 'Only a manager can cancel or void cases.' }
  if (c.archivedAt) return { allowed: false, message: 'Restore this archived case before cancelling it.' }
  const stage = caseStage(c)
  if (stage === 'cancelled') return { allowed: false, message: 'This case is already cancelled.' }
  if (stage === 'closed') return { allowed: false, message: 'Closed cases cannot be cancelled. Archive the closed case instead.' }
  if (c.pendingRequest) return { allowed: false, message: 'Decide or clear the pending approval request before cancelling.' }
  const hasMandatoryInspection = activeCheckpoints(c).some(
    (cp) => cp.requiredForClosure && (cp.kind === 'inspection' || cp.requiresManager) && !cp.completed,
  )
  if (hasMandatoryInspection) {
    return { allowed: false, message: 'Cannot cancel a case with incomplete mandatory inspection or manager sign-off obligations.' }
  }
  const hasCriticalSafetyWork = c.urgency === 'critical' && (
    stage !== 'open' ||
    activeBlockers(c).length > 0 ||
    activeCheckpoints(c).some((cp) => cp.requiredForClosure) ||
    activeEvidence(c).some((e) => e.requiredForClosure || e.hasFile)
  )
  if (hasCriticalSafetyWork) {
    return {
      allowed: false,
      message: 'Critical safety cases with active work or mandatory requirements cannot be cancelled; complete inspection and closure review instead.',
    }
  }
  return { allowed: true, message: '' }
}

export function checkReinstate(c, me) {
  if (!canUseCaseCentre(me) || me.role !== 'manager') return { allowed: false, message: 'Only a manager can reinstate cancelled cases.' }
  if (c.archivedAt) return { allowed: false, message: 'Restore this archived case first.' }
  if (caseStage(c) !== 'cancelled') return { allowed: false, message: 'Only cancelled cases can be reinstated.' }
  return { allowed: true, message: '' }
}

// Whether `me` may archive this case (manager-only, post-closure, no unresolved safety/checklist/approvals).
export function checkArchive(c, me) {
  if (!canUseCaseCentre(me) || me.role !== 'manager') return { allowed: false, message: 'Only a manager can archive cases.' }
  if (c.archivedAt) return { allowed: false, message: 'This case is already archived.' }
  if (caseStage(c) === 'cancelled') return { allowed: false, message: 'Cancelled cases remain in the Cancelled view and cannot be archived as closed.' }
  if (c.pendingRequest) return { allowed: false, message: 'Decide or clear pending approval requests before archiving.' }
  const readiness = closureReadiness(c)
  if (!readiness.ready) return { allowed: false, message: `Resolve closure prerequisites first: ${readiness.items[0]}.` }
  if (caseStage(c) !== 'closed') {
    return { allowed: false, message: 'Complete the Closed & Audited workflow before archiving. Archiving does not replace closure.' }
  }
  return { allowed: true, message: '' }
}

export function wouldCreateCheckpointCycle(checkpoints, targetId, dependsOnId) {
  if (!dependsOnId) return false
  if (targetId && targetId === dependsOnId) return true
  const byId = new Map((checkpoints ?? []).filter((cp) => !cp.withdrawnAt).map((cp) => [cp.id, cp]))
  const seen = new Set(targetId ? [targetId] : [])
  let cursor = dependsOnId
  while (cursor) {
    if (seen.has(cursor)) return true
    seen.add(cursor)
    cursor = byId.get(cursor)?.dependsOnId ?? null
  }
  return false
}

export function wouldCreateTaskCycle(tasks, taskId, depId) {
  if (!depId) return false
  if (taskId && taskId === depId) return true
  const byId = new Map((tasks ?? []).map((t) => [t.id, t]))
  const stack = [depId]
  const seen = new Set()
  while (stack.length) {
    const cur = stack.pop()
    if (cur === taskId) return true
    if (seen.has(cur)) continue
    seen.add(cur)
    const node = byId.get(cur)
    for (const next of node?.dependsOn ?? []) stack.push(next)
  }
  return false
}

// Deterministic Message-to-Task draft parser (requires user review & confirmation; never auto-creates tasks).
export function extractTaskDraft(rawText, kase, teams = [], now = new Date()) {
  const lower = String(rawText || '').toLowerCase()
  const due = new Date(now.getTime() + 24 * 3_600_000)
  let title = `Follow up on ${kase?.number || 'case'}`
  let category = kase?.category || 'Resident Feedback'
  let urgency = kase?.urgency || 'medium'
  if (lower.includes('quote') || lower.includes('quotation') || lower.includes('contractor')) {
    title = `Follow up with contractor on scope & quotation (${kase?.number || 'case'})`
    category = 'Contractor'
    urgency = 'high'
  } else if (lower.includes('inspect') || lower.includes('seepage') || lower.includes('leak') || lower.includes('access')) {
    title = `Schedule site inspection / unit access (${kase?.number || 'case'})`
    category = 'Inspection'
    urgency = 'high'
  } else if (lower.includes('lift') || lower.includes('hazard') || lower.includes('safety')) {
    title = `Urgent safety inspection & service verification (${kase?.number || 'case'})`
    category = 'Maintenance'
    urgency = 'critical'
  } else if (lower.includes('call') || lower.includes('callback') || lower.includes('update')) {
    title = `Complete resident callback & confirm outcome (${kase?.number || 'case'})`
    category = 'Resident Feedback'
  }
  const team = teams.find((t) => t.id === kase?.teamId) ?? teams[0] ?? null
  const officer = team?.officers?.find((o) => o.id === kase?.ownerId) ?? team?.officers?.[0] ?? null
  return {
    title,
    category,
    urgency,
    teamId: team?.id ?? kase?.teamId ?? '',
    ownerId: officer?.id ?? kase?.ownerId ?? '',
    deadlineLocal: new Date(due.getTime() - due.getTimezoneOffset() * 60_000).toISOString().slice(0, 16),
    caseNumber: kase?.number ?? '',
    caseId: kase?.id ?? '',
    dependsOnTaskId: '',
  }
}

// Case-specific fallback narrative & prioritised explainable recommendations from this case's real records.
export function caseRecommendations(c, now = new Date()) {
  if (!c) return []
  const recs = []
  const seen = new Set()
  const add = ({ action, why, basedOn, impact, priority = 'normal', tab = null }) => {
    const key = `${tab || ''}:${action.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    recs.push({ action, reason: why, why, basedOn, impact, priority, tab, source: 'rule' })
  }

  const stage = caseStage(c)
  const { tone, minutes } = deadlineCountdown(c.deadline, now)
  if (stage !== 'closed') {
    if (tone === 'overdue') {
      add({
        action: `Escalate overdue response for ${c.number}`,
        why: `Response deadline passed ${formatDuration(minutes)} ago while case remains in ${stage.replace(/_/g, ' ')}.`,
        basedOn: `Urgency: ${c.urgency || 'normal'} · Response SLA overdue by ${formatDuration(minutes)}`,
        impact: 'Restores SLA accountability and documents supervisor response.',
        priority: 'critical',
        tab: 'timeline',
      })
    } else if (tone === 'soon') {
      add({
        action: `Prioritise SLA response (${formatDuration(minutes)} remaining)`,
        why: `Case urgency is ${c.urgency || 'normal'} and the response deadline expires within 24 hours.`,
        basedOn: `Response due in ${formatDuration(minutes)}`,
        impact: 'Prevents an SLA breach and overdue radar escalation.',
        priority: 'high',
        tab: 'timeline',
      })
    }
  }

  for (const f of detectFollowUps(c, now)) {
    const tab = f.ruleId === 'resident_callback'
      ? 'comms'
      : f.record?.type === 'blocker'
        ? 'blockers'
        : f.record?.type === 'evidence'
          ? 'evidence'
          : f.record?.type === 'checkpoint'
            ? 'closure'
            : 'timeline'
    add({
      action: f.nextStep,
      why: f.reason,
      basedOn: `Follow-Up rule (${f.ruleId}) · ${f.record?.label || c.number}`,
      impact: 'Clears this Follow-Up Radar alert and updates case health.',
      priority: tone === 'overdue' || f.ruleId === 'missing_evidence' ? 'high' : 'normal',
      tab,
    })
  }

  for (const b of activeBlockers(c)) {
    const bOverdue = b.due && new Date(b.due) < now
    add({
      action: b.suggestedAction || `Follow up on blocker: ${b.title}`,
      why: bOverdue
        ? `Blocker resolution target passed; held on ${b.responsibleParty || b.partyType || 'external party'}.`
        : `Case progression is held by ${b.responsibleParty || b.partyType || 'external party'}.`,
      basedOn: `Active blocker (${b.partyType || 'internal'}): ${b.title}`,
      impact: 'Moves the case out of Blocked so work can proceed toward closure.',
      priority: bOverdue ? 'critical' : 'high',
      tab: 'blockers',
    })
  }

  for (const e of activeEvidence(c)) {
    if (e.status === 'pending_review') {
      add({
        action: `Verify pending evidence: ${e.title}`,
        why: `${e.fileName || e.type || 'Uploaded file'} is waiting for manager verification review.`,
        basedOn: `Evidence item: ${e.title} · Status: pending review`,
        impact: e.requiredForClosure ? 'Satisfies a mandatory Closure Ready evidence gate.' : 'Finalises verification audit trail.',
        priority: e.requiredForClosure ? 'high' : 'normal',
        tab: 'evidence',
      })
    } else if (e.status === 'rejected') {
      add({
        action: `Replace rejected evidence: ${e.title}`,
        why: e.rejectionReason || 'Previous upload was rejected during verification and must be replaced.',
        basedOn: `Evidence item: ${e.title} · Status: rejected`,
        impact: e.requiredForClosure ? 'Unblocks mandatory closure evidence check.' : 'Completes supporting documentation.',
        priority: 'high',
        tab: 'evidence',
      })
    } else if (e.status === 'missing') {
      add({
        action: `Upload missing evidence: ${e.title}`,
        why: e.requiredForClosure ? 'This evidence item is marked mandatory before the case can close.' : 'A placeholder slot awaits supporting site documentation.',
        basedOn: `Evidence slot: ${e.title} (${e.type || 'Document'})`,
        impact: e.requiredForClosure ? 'Clears mandatory closure documentation gap.' : 'Completes case evidence vault.',
        priority: e.requiredForClosure ? 'high' : 'normal',
        tab: 'evidence',
      })
    }
  }

  for (const cp of activeCheckpoints(c)) {
    if (!cp.completed) {
      const cpOverdue = cp.due && new Date(cp.due) < now
      add({
        action: `Complete checkpoint: ${cp.title}`,
        why: cpOverdue
          ? `Checkpoint deadline passed without completion notes${cp.requiresManager ? ' (manager sign-off required)' : ''}.`
          : `${cp.requiredForClosure ? 'Mandatory checkpoint for closure' : 'Open progress checkpoint'}${cp.requiresManager ? ' · Manager sign-off required' : ''}.`,
        basedOn: `Checkpoint (${cp.kind || 'other'}): ${cp.title}`,
        impact: cp.requiredForClosure ? 'Advances closure readiness toward 100%.' : 'Documents verified task progress.',
        priority: cp.requiredForClosure || cpOverdue ? 'high' : 'normal',
        tab: 'closure',
      })
    }
  }

  const readiness = closureReadiness(c)
  if (stage !== 'closed') {
    if (readiness.ready && stage !== 'ready_for_closure') {
      add({
        action: 'Move stage to Closure Ready',
        why: 'All blockers, checkpoints, and evidence prerequisites are now satisfied.',
        basedOn: '0 blockers · All mandatory checkpoints & evidence complete',
        impact: 'Queues the case cleanly for Closure & Audited sign-off.',
        priority: 'high',
        tab: 'closure',
      })
    } else if (readiness.ready && stage === 'ready_for_closure') {
      add({
        action: 'Complete Closure & Audited sign-off',
        why: 'All operational closure prerequisites are verified and ready for final approval.',
        basedOn: 'Stage: Closure Ready · Readiness checks passed',
        impact: 'Archives audit trail cleanly as Closed & Audited.',
        priority: 'high',
        tab: 'closure',
      })
    }
  }

  if (!recs.length && stage !== 'closed') {
    add({
      action: `Record latest operational update for ${c.number}`,
      why: 'No open blockers or overdue gates detected; keep inspection or follow-up log current.',
      basedOn: `Stage: ${stage.replace(/_/g, ' ')} · ${(c.timeline ?? []).length} timeline event(s)`,
      impact: 'Keeps SLA audit timeline complete for shift handover.',
      priority: 'normal',
      tab: 'timeline',
    })
  }
  return recs
}

export function casePriorityAssessment(c, now = new Date()) {
  if (!c) return { level: 'moderate', rationale: '' }
  const stage = caseStage(c)
  const blockers = activeBlockers(c)
  const overdueBlockers = blockers.filter((b) => b.due && new Date(b.due) < now)
  const { tone, minutes } = deadlineCountdown(c.deadline, now)
  const gaps = closureReadiness(c).items.length
  if (stage === 'closed') {
    return { level: 'low', rationale: 'Case is Closed & Audited; records are preserved for audit traceability.' }
  }
  if (tone === 'overdue' || c.urgency === 'critical' || overdueBlockers.length > 0) {
    return {
      level: 'immediate',
      rationale: `${tone === 'overdue' ? `Response SLA overdue by ${formatDuration(minutes)}` : `Critical urgency case`}${overdueBlockers.length ? ' with an overdue blocker' : ''}.`,
    }
  }
  if (tone === 'soon' || c.urgency === 'high' || blockers.length > 0) {
    return {
      level: 'high',
      rationale: `${blockers.length ? `${blockers.length} active blocker(s)` : 'Elevated urgency/SLA window'} with ${gaps} closure gap(s) remaining.`,
    }
  }
  return {
    level: 'moderate',
    rationale: `On track with ${gaps} open operational item(s) remaining before closure.`,
  }
}

export function caseRiskSignals(c, now = new Date()) {
  if (!c || caseStage(c) === 'closed') return []
  const risks = []
  const { tone, minutes } = deadlineCountdown(c.deadline, now)
  const blockers = activeBlockers(c)
  const evGaps = activeEvidence(c).filter((e) => e.requiredForClosure && e.status !== 'verified')
  const cpOverdue = activeCheckpoints(c).filter((cp) => !cp.completed && cp.due && new Date(cp.due) < now)
  if (tone === 'overdue') risks.push(`Response SLA passed ${formatDuration(minutes)} ago — escalation risk without documented follow-up.`)
  else if (tone === 'soon') risks.push(`Response SLA due within ${formatDuration(minutes)} — prioritise before cutoff.`)
  if (blockers.length) risks.push(`${blockers.length} unresolved blocker(s) hold this case from progressing toward closure.`)
  if (evGaps.length) risks.push(`${evGaps.length} mandatory evidence item(s) remain unverified, missing, or rejected.`)
  if (cpOverdue.length) risks.push(`${cpOverdue.length} open checkpoint(s) exceeded their scheduled due time.`)
  return risks
}

export function caseDeterministicSummary(c, now = new Date()) {
  if (!c) return ''
  const stageLabel = {
    open: 'Open / Intake',
    in_progress: 'In Progress',
    pending_external: 'Blocked',
    ready_for_closure: 'Closure Ready',
    closed: 'Closed & Audited',
  }[caseStage(c)] ?? caseStage(c)
  const { tone, minutes } = deadlineCountdown(c.deadline, now)
  const slaText = tone === 'overdue'
    ? `and is overdue by ${formatDuration(minutes)}`
    : tone === 'soon'
      ? `with deadline in ${formatDuration(minutes)}`
      : ''
  const parts = [`${c.number} (${c.category || 'General'}) is ${stageLabel} at ${c.urgency || 'medium'} urgency ${slaText}.`.replace(/\s+\./, '.')]
  const blockers = activeBlockers(c)
  const evs = activeEvidence(c)
  const pendingEv = evs.filter((e) => e.status === 'pending_review')
  const missingEv = evs.filter((e) => e.status === 'missing' || e.status === 'rejected')
  const openCp = activeCheckpoints(c).filter((cp) => !cp.completed)
  if (blockers.length) parts.push(`Active blockers (${blockers.length}): ${blockers.map((b) => b.title).join('; ')}.`)
  if (pendingEv.length) parts.push(`Awaiting verification: ${pendingEv.map((e) => e.title).join(', ')}.`)
  if (missingEv.length) parts.push(`Missing/rejected evidence: ${missingEv.map((e) => e.title).join(', ')}.`)
  if (openCp.length) parts.push(`Open checkpoints (${openCp.length}): ${openCp.map((cp) => cp.title).join(', ')}.`)
  if (!blockers.length && !pendingEv.length && !missingEv.length && !openCp.length && caseStage(c) !== 'closed') {
    parts.push('All operational prerequisites are currently complete and ready for closure review.')
  }
  return parts.join(' ')
}

// Plain-English case brief, assembled by fixed templates from the case's own records.
export function caseBrief(c, now = new Date()) {
  const followUps = detectFollowUps(c, now)
  const readiness = closureReadiness(c)
  const done = activeCheckpoints(c).filter((cp) => cp.completed)
  const evs = activeEvidence(c)
  return {
    summary: `${c.title} (${c.number}) at ${[c.block, c.unit].filter(Boolean).join(' ')}. ${c.description ?? ''}`.trim(),
    completed: done.map((cp) => cp.title),
    outstanding: readiness.items,
    nextSteps: [...new Set(followUps.map((f) => f.nextStep))],
    sources: [
      ...done.map((cp) => `Checkpoint: ${cp.title}`),
      ...evs.filter((e) => e.status !== 'missing').map((e) => `Evidence: ${e.title}`),
      ...(c.timeline ?? []).map((e) => `Timeline: ${e.title}`),
    ],
    missing: evs.filter((e) => e.status === 'missing').map((e) => e.title),
  }
}

// Summary counts from the same rules the lists use (excludes archived & cancelled cases).
export function caseSummary(cases, now = new Date()) {
  const open = cases.filter((c) => isActiveWorkflowCase(c))
  return {
    open: open.length,
    critical: open.filter((c) => c.urgency === 'critical').length,
    overdue: open.filter((c) => deadlineCountdown(c.deadline, now).tone === 'overdue').length,
    followUps: open.reduce((n, c) => n + detectFollowUps(c, now).length, 0),
    blocked: open.filter((c) => caseStage(c) === 'pending_external').length,
    ready: open.filter((c) => caseStage(c) === 'ready_for_closure').length,
  }
}

const URGENCY_RANK = { critical: 0, high: 1, medium: 2, low: 3 }

// Work order for a shift: overdue first, then due within 24 h, then by urgency, then soonest deadline. Closed/cancelled last.
export function byPriority(cases, now = new Date()) {
  const key = (c) => {
    const { tone } = deadlineCountdown(c.deadline, now)
    const inactive = ['closed', 'cancelled'].includes(caseStage(c)) ? 1 : 0
    return [inactive, { overdue: 0, soon: 1 }[tone] ?? 2, URGENCY_RANK[c.urgency] ?? 4, c.deadline ? new Date(c.deadline).getTime() : Infinity]
  }
  return [...cases].sort((a, b) => {
    const ka = key(a), kb = key(b)
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]
    return 0
  })
}

// Counts for the shift banner: active open cases that are overdue, and due within the next 24 hours.
export function shiftCounts(cases, now = new Date()) {
  const open = cases.filter((c) => isActiveWorkflowCase(c))
  const tone = (c) => deadlineCountdown(c.deadline, now).tone
  return { overdue: open.filter((c) => tone(c) === 'overdue').length, dueSoon: open.filter((c) => tone(c) === 'soon').length }
}

// Counts for Ask SyncAI's insights: numbers only (no titles, names, residents or notes), from the cases this person
// can already see. The server rebuilds this from a fixed schema, so anything else added here is dropped there.
export function caseInsights(cases, me, now = new Date()) {
  const active = cases.filter((c) => !c.archivedAt && caseStage(c) !== 'cancelled')
  const open = active.filter((c) => caseStage(c) !== 'closed')
  const tally = (list, key) => list.reduce((acc, item) => ({ ...acc, [key(item)]: (acc[key(item)] ?? 0) + 1 }), {})
  const tone = (c) => deadlineCountdown(c.deadline, now).tone
  const findings = open.flatMap((c) => detectFollowUps(c, now))
  const ctx = {
    cases: {
      open: open.length,
      overdue: open.filter((c) => tone(c) === 'overdue').length,
      dueSoon: open.filter((c) => tone(c) === 'soon').length,
      followUps: findings.length,
      blocked: open.filter((c) => caseStage(c) === 'pending_external').length,
      readyForClosure: open.filter((c) => caseStage(c) === 'ready_for_closure').length,
      closureItemsPending: open.reduce((n, c) => n + closureReadiness(c).items.length, 0),
      pendingRequests: open.filter((c) => c.pendingRequest).length,
      closed: active.length - open.length,
    },
    byUrgency: tally(open, (c) => c.urgency),
    byStage: tally(active, caseStage),
    followUpsByRule: tally(findings, (f) => f.ruleId),
  }
  if (me.role === 'manager') {
    const owners = [...new Set(open.map((c) => c.ownerId))]
    ctx.officers = owners.map((id) => {
      const mine = open.filter((c) => c.ownerId === id)
      return { open: mine.length, overdue: mine.filter((c) => tone(c) === 'overdue').length }
    }).sort((a, b) => b.open - a.open)
  }
  return ctx
}

const PLACEHOLDER_EXACT_RE = /^(?:recipient(?:'s)?(?:\s+name)?|resident(?:'s)?(?:\s+name)?|contractor(?:'s)?(?:\s+name)?|contact(?:'s)?(?:\s+name)?|customer(?:'s)?(?:\s+name)?|client(?:'s)?(?:\s+name)?|(?:your|my|officer|staff|sender|manager|company|organisation|organization|team|estate|agency)(?:'s)?(?:\s+name)?|name|phone(?:\s+number)?|mobile(?:\s+number)?|email(?:\s+address)?|address|location|block(?:\s+number)?|unit(?:\s+number)?|floor|level|date|time(?:\s+slot)?|date\s*[/&-]\s*time|slot|case(?:\s+(?:number|id|ref|reference|title))?|issue|status|details|reason|signature|title|link|url|amount|fee|placeholder|tbd|xxx+|\.{3,})$/i
const PLACEHOLDER_DIRECTIVE_RE = /^(?:(?:insert|enter|fill(?:\s+in)?|specify|provide|add|include|replace|type|write|state|select|update)\s+[^\n]{1,50}|your\s+[^\n]{1,35})$/i

// Detects unresolved AI template tokens (e.g. [Recipient], [Your Name], [Insert time], {{name}}) while preserving
// ordinary square-bracket text such as [Urgent], [Block 12], [#02-11], or [2pm update].
export function findUnresolvedAiPlaceholders(rawText) {
  const input = String(rawText ?? '')
  if (!input) return []
  const found = []
  const seen = new Set()
  const add = (token, inner) => {
    const trimmed = String(inner ?? '').trim()
    if (!trimmed) return
    const normalized = trimmed.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!PLACEHOLDER_EXACT_RE.test(normalized) && !PLACEHOLDER_DIRECTIVE_RE.test(normalized)) return
    const key = token.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    found.push(token)
  }
  for (const m of input.matchAll(/\{\{([^{}\n]{1,64})\}\}|\[\[([^[\]\n]{1,64})\]\]|\[([^[\]\n]{1,64})\]|<([^<>\n]{1,64})>/g)) {
    add(m[0], m[1] ?? m[2] ?? m[3] ?? m[4])
  }
  return found
}

// Substitutes known non-secret local context placeholders after AI returns a suggestion without ever sending
// contact names to external AI providers. Unknown placeholders remain intact so humans review and fill them in.
export function resolveLocalWhatsAppPlaceholders(rawText, { contactName = '', caseNumber = '', senderName = '' } = {}) {
  const text = String(rawText ?? '')
  if (!text) return ''
  const clean = (val) => {
    const s = String(val ?? '').trim()
    return s && !findUnresolvedAiPlaceholders(s).length ? s : ''
  }
  const resolvedContact = clean(contactName)
  const resolvedCase = clean(caseNumber)
  const resolvedSender = clean(senderName)
  return text.replace(/\{\{([^{}\n]{1,64})\}\}|\[\[([^[\]\n]{1,64})\]\]|\[([^[\]\n]{1,64})\]|<([^<>\n]{1,64})>/g, (full, a, b, c, d) => {
    const inner = String(a ?? b ?? c ?? d ?? '').trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase()
    if (resolvedContact && /^(?:recipient|resident|contractor|contact)(?:'s)?(?:\s+name)?$/.test(inner)) {
      return resolvedContact
    }
    if (resolvedCase && /^case(?:\s+(?:number|id|ref|reference))?$/.test(inner)) {
      return resolvedCase
    }
    if (resolvedSender && /^(?:your|my|officer|staff|sender)(?:'s)?\s+name$/.test(inner)) {
      return resolvedSender
    }
    return full
  })
}
