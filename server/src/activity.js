// Governance events plus explicit authentication and workspace lifecycle events.
export const ACTIONS = [
  'signed_up', 'signed_in', 'opened', 'signed_out', 'account_switched', 'approved', 'declined', 'role_changed', 'access_off', 'access_on', 'status_changed',
  'team_created', 'team_renamed', 'team_deleted', 'team_member_added', 'team_member_removed',
  'case_created', 'case_note_added', 'case_communication_logged', 'case_stage_changed',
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
