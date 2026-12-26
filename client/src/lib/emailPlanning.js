export function emailReviewPrefill(extracted, advice, officerId) {
  const facts = Object.fromEntries(Object.entries(extracted.fields).map(([key, field]) => [key, field.value]))
  const fieldVisit = /\b(handrails?|staircase railings?|routine common-area inspection|water leakage|water is dripping)\b/i.test([facts.suggestedTitle, facts.issue].join(' '))
  const description = [facts.issue && 'Reported issue: ' + facts.issue, facts.requestedAction && 'Requested action: ' + facts.requestedAction,
    facts.concern && 'Reported concern: ' + facts.concern, 'Estimated effort scope: ' + (advice?.effortScope || (fieldVisit ? 'initial inspection' : 'initial assessment or administrative follow-up')) + '. Total resolution requires separate assessment.',
    advice?.steps?.length && 'Suggested steps for review: ' + advice.steps.join('; '),
    advice?.operationalConcerns?.length && 'AI concerns for review: ' + advice.operationalConcerns.join('; ')].filter(Boolean).join('\n')
  return {
    facts,
    prefill: { officerId, title: advice?.title || facts.suggestedTitle || '', description, category: advice?.category || '',
      priority: advice?.priority === 'unchanged' ? '' : advice?.priority || '', durationMinutes: advice?.effortMinutes ?? '',
      type: advice?.dutyType || 'flexible', requiresFocus: advice?.requiresFocus ?? false,
      location: facts.location || '', fieldVisit, travelMinutes: '', splittable: false },
  }
}

export const REJECTION_REASON_LIMIT = 500

// Mirrors the server's check, so the rejection can only be confirmed with a reason the server accepts.
export function rejectionReasonProblem(text) {
  const reason = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (!reason) return 'Enter a reason for the officer.'
  if (reason.length > REJECTION_REASON_LIMIT) return `Keep the reason within ${REJECTION_REASON_LIMIT} characters.`
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(reason)) return 'Remove unsupported characters from the reason.'
  return ''
}

// What the submitting officer sees for an email duty request. A response without a rejection type
// comes from before general rejection existed, when every rejection was a duplicate rejection.
export function emailImportState(status) {
  if (!status) return null
  if (status.imported || status.assignmentId) return { kind: 'imported', label: 'Imported to My Plan', color: 'success' }
  if (status.rejected) {
    const general = status.rejectionType === 'general'
    return { kind: 'rejected', label: general ? 'Rejected by manager' : 'Rejected as duplicate', color: general ? 'danger' : 'warning', reason: status.rejectionReason || '' }
  }
  return { kind: 'pending', label: 'Pending manager review', color: 'informative' }
}

// How a failed manager decision affects the queue. "closed": the request was already decided, or is no
// longer available to this manager, so it leaves the queue. "stale": the duplicate review changed and
// the request is still pending. "retry": nothing was decided; the manager can try again.
export function importDecisionOutcome(cause) {
  const code = cause?.body?.code
  if (code === 'duplicate_review_required') return 'stale'
  if (cause?.status === 404 || ['import_decided', 'import_approved', 'import_rejected'].includes(code)) return 'closed'
  return 'retry'
}
