// Governance events plus explicit authentication and workspace lifecycle events.
export const ACTIONS = [
  'signed_up', 'signed_in', 'opened', 'signed_out', 'account_switched', 'approved', 'declined', 'role_changed', 'access_off', 'access_on', 'status_changed',
  'team_created', 'team_renamed', 'team_deleted', 'team_member_added', 'team_member_removed',
  'case_created', 'case_updated', 'case_assignee_changed', 'case_archived', 'case_restored',
  'case_cancelled', 'case_reinstated',
  'case_note_added', 'case_note_updated', 'case_note_withdrawn',
  'case_communication_logged', 'case_communication_updated', 'case_communication_voided',
  'case_stage_changed',
  'case_blocker_added', 'case_blocker_updated', 'case_blocker_resolved', 'case_blocker_withdrawn', 'case_blocker_reopened', 'case_blocker_reinstated',
  'case_checkpoint_added', 'case_checkpoint_updated', 'case_checkpoint_completed', 'case_checkpoint_reopened', 'case_checkpoint_withdrawn', 'case_checkpoint_reinstated',
  'case_evidence_added', 'case_evidence_updated', 'case_evidence_verified', 'case_evidence_rejected', 'case_evidence_withdrawn', 'case_evidence_replaced', 'case_evidence_reinstated',
  'case_contact_saved', 'case_contact_deactivated', 'case_contact_reactivated', 'case_contact_phone_revealed',
  'case_whatsapp_submitted', 'case_whatsapp_retried', 'case_whatsapp_failed', 'case_whatsapp_uncertain',
  'case_whatsapp_reconciled', 'case_whatsapp_acknowledged', 'case_whatsapp_unmatched_assigned', 'case_whatsapp_unmatched_dismissed',
  'case_whatsapp_draft_saved', 'case_whatsapp_draft_discarded',
  'case_whatsapp_route_set', 'case_whatsapp_route_changed', 'case_whatsapp_route_cleared',
  'case_communication_action_created',
  'whatsapp_settings_updated', 'whatsapp_connection_checked',
  'assistant_helpful', 'assistant_not_helpful', 'assistant_blocked', 'assistant_masked',
]

// The events an admin's change to a person produces, from that person's state before and after.
export function eventsForChange(before, after) {
  const events = []
  const status = `${before.status}>${after.status}`
  if (status === 'pending>active') events.push({ action: 'approved', details: { role: after.role } })
  else if (status === 'pending>disabled') events.push({ action: 'declined', details: {} })
  else if (status === 'active>disabled') events.push({ action: 'access_off', details: {} })
  else if (status === 'disabled>active') events.push({ action: 'access_on', details: {} })
  else if (before.status !== after.status) events.push({ action: 'status_changed', details: { from: before.status, to: after.status } })
  // Approving already records the role it was granted with.
  if (before.role !== after.role && events[0]?.action !== 'approved') {
    events.push({ action: 'role_changed', details: { from: before.role, to: after.role } })
  }
  return events
}
