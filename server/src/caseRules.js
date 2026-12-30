// Case stage, closure, cancel, archive and dependency rules, enforced on the server.
// Mirrors client/src/features/cases/caseLogic.js so UI explanations and server decisions agree;
// the server's answer is authoritative. Approval-gated workflows (closure requests by members,
// manager approval decisions, cross-workflow reassignment requests and reopening closed cases)
// continue to answer 501 until the Approvals & Audit backend is integrated.

export const WORKFLOW_STAGES = ['open', 'in_progress', 'pending_external', 'ready_for_closure', 'closed']
export const STAGES = [...WORKFLOW_STAGES, 'cancelled']
export const URGENCIES = ['critical', 'high', 'medium', 'low']

export const activeBlockers = (c) => (c.blockers ?? []).filter((b) => !b.resolved && !b.withdrawnAt)
export const activeCheckpoints = (c) => (c.checkpoints ?? []).filter((cp) => !cp.withdrawnAt)
export const activeEvidence = (c) => (c.evidence ?? []).filter((e) => !e.withdrawnAt)

// Exactly one stage per case: cancelled / closed / ready_for_closure take precedence, then active blocker -> pending_external.
export function caseStage(c) {
  if (c.cancelledAt || c.stage === 'cancelled') return 'cancelled'
  if (c.stage === 'closed' || c.stage === 'ready_for_closure') return c.stage
  if (c.stage === 'pending_external' || activeBlockers(c).length) return 'pending_external'
  return c.stage === 'in_progress' ? 'in_progress' : 'open'
}

// Plain-language gaps between this case and closure.
export function closureGaps(c) {
  const items = activeBlockers(c).map((b) => `Resolve blocker: ${b.title}`)
  for (const e of activeEvidence(c)) {
    if (!e.requiredForClosure) continue
    if (e.status === 'missing') items.push(`Upload required evidence: ${e.title}`)
    else if (e.status !== 'verified') items.push(`Verify evidence: ${e.title}`)
  }
  for (const cp of activeCheckpoints(c)) {
    if (cp.requiredForClosure && !cp.completed) items.push(`Complete: ${cp.title}${cp.requiresManager ? ' (manager sign-off)' : ''}`)
  }
  if ((c.whatsappAwaitingReplyCount ?? 0) > 0) {
    items.push('Reply to awaiting resident WhatsApp message')
  }
  return items
}

// May `role` ('manager' | 'member') move this case (already known to be in their scope) to `target`?
// Returns { status, message, needsReason } where status is 200 (allowed), 409 (rule), 400 or 501 (not built yet).
export function checkTransition(c, target, role) {
  if (c.archivedAt) return { status: 409, message: 'Restore this archived case before changing its workflow stage.' }
  if (caseStage(c) === 'cancelled') return { status: 409, message: 'Reinstate this cancelled case before changing its workflow stage.' }
  if (!WORKFLOW_STAGES.includes(target)) return { status: 400, message: `target must be one of ${WORKFLOW_STAGES.join(', ')}.` }
  const current = caseStage(c)
  if (current === target) return { status: 409, message: 'The case is already in this stage.' }
  if (current === 'closed') return { status: 501, message: 'Reopening a closed case is not available yet.' }
  if (target === 'pending_external') return { status: 200, needsReason: true, message: 'Say what the case is waiting on.' }
  if (current === 'pending_external' && activeBlockers(c).length) {
    return { status: 409, message: `Resolve the active blocker first: ${activeBlockers(c)[0].title}.` }
  }
  const gaps = closureGaps(c)
  if (target === 'ready_for_closure' && gaps.length) return { status: 409, message: `Not ready to close: ${gaps[0]}.` }
  if (target === 'closed') {
    if (role !== 'manager') return { status: 501, message: 'Closure requests to a manager are not available yet.' }
    if (gaps.length) return { status: 409, message: `Closure checklist incomplete: ${gaps[0]}.` }
    if (current !== 'ready_for_closure') return { status: 409, message: 'Move the case to Closure Ready before closing it.' }
  }
  return { status: 200, message: '' }
}

// May `role` cancel/void this case? Manager-only, cannot cancel closed/archived/already-cancelled,
// and cannot bypass critical safety or statutory inspection obligations.
export function checkCancel(c, role) {
  if (role !== 'manager') return { status: 403, code: 'manager_only', message: 'Only a manager can cancel or void cases.' }
  if (c.archivedAt) return { status: 409, code: 'case_archived', message: 'Restore this archived case before cancelling it.' }
  const stage = caseStage(c)
  if (stage === 'cancelled') return { status: 409, code: 'already_cancelled', message: 'This case is already cancelled.' }
  if (stage === 'closed') return { status: 409, code: 'case_closed', message: 'Closed cases cannot be cancelled. Archive the closed case instead.' }
  if (c.pendingRequest) return { status: 409, code: 'pending_request', message: 'Decide or clear the pending approval request before cancelling.' }

  const hasMandatoryInspection = activeCheckpoints(c).some(
    (cp) => cp.requiredForClosure && (cp.kind === 'inspection' || cp.requiresManager) && !cp.completed,
  )
  if (hasMandatoryInspection) {
    return {
      status: 409,
      code: 'statutory_obligation',
      message: 'Cannot cancel a case with incomplete mandatory inspection or manager sign-off obligations.',
    }
  }
  const hasCriticalSafetyWork = c.urgency === 'critical' && (
    stage !== 'open' ||
    activeBlockers(c).length > 0 ||
    activeCheckpoints(c).some((cp) => cp.requiredForClosure) ||
    activeEvidence(c).some((e) => e.requiredForClosure || e.hasFile)
  )
  if (hasCriticalSafetyWork) {
    return {
      status: 409,
      code: 'critical_safety_obligation',
      message: 'Critical safety cases with active work or mandatory requirements cannot be cancelled; complete inspection and closure review instead.',
    }
  }
  return { status: 200, code: null, message: '' }
}

export function checkReinstate(c, role) {
  if (role !== 'manager') return { status: 403, code: 'manager_only', message: 'Only a manager can reinstate cancelled cases.' }
  if (c.archivedAt) return { status: 409, code: 'case_archived', message: 'Restore this archived case first.' }
  if (caseStage(c) !== 'cancelled') return { status: 409, code: 'not_cancelled', message: 'Only cancelled cases can be reinstated.' }
  return { status: 200, code: null, message: '' }
}

// May `role` archive this case? Archiving is manager-only, post-closure, and never bypasses unresolved safety
// concerns, mandatory checkpoints, required evidence, or pending approval requests.
export function checkArchive(c, role) {
  if (role !== 'manager') return { status: 403, message: 'Only a manager can archive cases.' }
  if (c.archivedAt) return { status: 409, message: 'This case is already archived.' }
  if (caseStage(c) === 'cancelled') return { status: 409, message: 'Cancelled cases remain in the Cancelled view and cannot be archived as closed.' }
  if (c.pendingRequest) return { status: 409, message: 'Decide or clear the pending approval request before archiving.' }
  const gaps = closureGaps(c)
  if (gaps.length) return { status: 409, message: `Cannot archive with unresolved prerequisites: ${gaps[0]}.` }
  if (c.urgency === 'critical' && caseStage(c) !== 'closed') {
    return { status: 409, message: 'Critical safety cases must complete the Closed & Audited workflow before archiving.' }
  }
  if (caseStage(c) !== 'closed') {
    return { status: 409, message: 'Complete the Closed & Audited workflow before archiving. Archiving does not replace case closure.' }
  }
  return { status: 200, message: '' }
}

// Detects whether linking `targetId` -> depends on `dependsOnId` creates a cycle in the active checkpoint graph.
export function wouldCreateCheckpointCycle(checkpoints, targetId, dependsOnId) {
  if (!dependsOnId) return false
  if (targetId && targetId === dependsOnId) return true
  const byId = new Map(checkpoints.filter((cp) => !cp.withdrawnAt).map((cp) => [cp.id, cp]))
  const seen = new Set(targetId ? [targetId] : [])
  let cursor = dependsOnId
  while (cursor) {
    if (seen.has(cursor)) return true
    seen.add(cursor)
    cursor = byId.get(cursor)?.dependsOnId ?? null
  }
  return false
}
