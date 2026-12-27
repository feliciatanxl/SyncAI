// Case stage, closure, archive and dependency rules, enforced on the server.
// Mirrors client/src/features/cases/caseLogic.js so UI explanations and server decisions agree;
// the server's answer is authoritative. Approval-gated workflows (closure requests by members,
// manager approval decisions, cross-workflow reassignment requests and reopening closed cases)
// continue to answer 501 until the Approvals & Audit backend is integrated.

export const STAGES = ['open', 'in_progress', 'pending_external', 'ready_for_closure', 'closed']
export const URGENCIES = ['critical', 'high', 'medium', 'low']

export const activeBlockers = (c) => (c.blockers ?? []).filter((b) => !b.resolved && !b.withdrawnAt)
export const activeCheckpoints = (c) => (c.checkpoints ?? []).filter((cp) => !cp.withdrawnAt)
export const activeEvidence = (c) => (c.evidence ?? []).filter((e) => !e.withdrawnAt)

// Exactly one Kanban column per case: an active blocker wins over "in progress".
export function caseStage(c) {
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
  return items
}

// May `role` ('manager' | 'member') move this case (already known to be in their scope) to `target`?
// Returns { status, message, needsReason } where status is 200 (allowed), 409 (rule), 400 or 501 (not built yet).
export function checkTransition(c, target, role) {
  if (c.archivedAt) return { status: 409, message: 'Restore this archived case before changing its workflow stage.' }
  if (!STAGES.includes(target)) return { status: 400, message: `target must be one of ${STAGES.join(', ')}.` }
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

// May `role` archive this case? Archiving is manager-only, post-closure, and never bypasses unresolved safety
// concerns, mandatory checkpoints, required evidence, or pending approval requests.
export function checkArchive(c, role) {
  if (role !== 'manager') return { status: 403, message: 'Only a manager can archive cases.' }
  if (c.archivedAt) return { status: 409, message: 'This case is already archived.' }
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
