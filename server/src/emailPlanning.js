import { createHash } from 'node:crypto'
import { RuleError } from './teams.js'
import { eligibleEmailFixture } from './emailTaskAi.js'
import { dutyInput } from './duties.js'

export const EMAIL_PLANNING_SCHEMA = `
CREATE TABLE IF NOT EXISTS planning_email_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_user_id UUID NOT NULL REFERENCES users(id),
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  list_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  source_version TEXT NOT NULL,
  reviewed JSONB NOT NULL,
  source_facts JSONB NOT NULL,
  assignment_id UUID UNIQUE REFERENCES duty_assignments(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  UNIQUE(source_user_id, list_id, task_id),
  UNIQUE(source_user_id, message_hash),
  UNIQUE(id, source_user_id)
);
CREATE INDEX IF NOT EXISTS planning_email_imports_team_pending ON planning_email_imports(team_id) WHERE assignment_id IS NULL;

CREATE TABLE IF NOT EXISTS planning_email_import_sources (
  source_user_id UUID NOT NULL,
  list_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  source_version TEXT NOT NULL,
  import_id UUID NOT NULL,
  PRIMARY KEY(source_user_id, list_id, task_id),
  FOREIGN KEY(import_id, source_user_id) REFERENCES planning_email_imports(id, source_user_id)
);
`

const fail = (status, code, message) => { throw new RuleError(status, code, message) }
const hash = (value) => createHash('sha256').update(value).digest('hex')
const normalize = (value) => value.replace(/\s+/g, ' ').trim()

// Read-only pilot: accept only exact, server-owned synthetic email content. HTML
// from Graph is limited to ordinary formatting tags and known escaped characters.
function plainBody(body) {
  if (typeof body?.content !== 'string' || body.content.length > 30000) return ''
  if (String(body.contentType).toLowerCase() === 'text') return body.content
  if (String(body.contentType).toLowerCase() !== 'html') return ''
  const text = body.content
  if (/<(?:script|style|iframe|object|embed|svg|math|img|a)\b|\bon\w+\s*=/i.test(text)) return ''
  const stripped = text.replace(/<\/?(?:html|body|div|p|span|br|b|strong|i|em)\b[^>]*>/gi, '\n')
  if (/<[^>]*>/.test(stripped)) return ''
  return stripped.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/gi, (entity) => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ', '&#39;': "'",
  })[entity.toLowerCase()])
}

export function verifiedFixture(task) {
  const raw = plainBody(task.body).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
  const boundary = /^\s*Email Body\s*:\s*/im.exec(raw)
  if (!boundary) return null
  const metadata = {}
  for (const line of raw.slice(0, boundary.index).split('\n').filter((value) => value.trim())) {
    const match = /^\s*(Message ID|Subject|Sender|Received)\s*:\s*(.*?)\s*$/i.exec(line)
    if (!match || Object.hasOwn(metadata, match[1].toLowerCase())) return null
    metadata[match[1].toLowerCase()] = match[2]
  }
  if (!/^[\x21-\x7e]{1,1024}$/.test(metadata['message id'] ?? '') ||
      !metadata.subject || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(metadata.sender ?? '') ||
      !Number.isFinite(Date.parse(metadata.received))) return null
  const report = raw.slice(boundary.index + boundary[0].length)
    .replace(/^\s*you (?:don['’]t|do not) often get email from\s+\S+?\.\s*learn why this is important(?:\s*\[https?:\/\/[^\]]+\])?\.?\s*/i, '')
    .replace(/^\s*(?:(?:caution|warning)\s*:\s*)?this (?:email|message) originated from outside (?:of )?(?:NYP Staff Email System|Nanyang Polytechnic|NYP)\.\s*/i, '')
    .replace(/^\s*do not click links or open attachments if you are unsure they are safe\.\s*/i, '')
  const subject = normalize(metadata.subject).replace(/^\[SyncAI-Test\]\s*/i, '')
  const fixture = eligibleEmailFixture({ digest: hash(JSON.stringify([subject, normalize(report)])) })
  if (!fixture) return null
  return { facts: fixture.facts, messageHash: hash(metadata['message id']), fieldVisit: ['handrail', 'handrail-followup', 'routine', 'leak'].includes(fixture.id) }
}

// Personal accounts expose a 16-hex-digit CID through Graph while Entra represents
// the same identifier as a zero-prefixed GUID. Limit conversion to the consumer
// tenant and exact formats. Every other account must match its verified object ID.
function matchesGraphAccount(identity, graphId) {
  if (typeof graphId !== 'string' || typeof identity.objectId !== 'string') return false
  if (graphId.toLowerCase() === identity.objectId.toLowerCase()) return true
  const personal = identity.tenantId === '9188040d-6c67-4c5b-b112-36a304b66dad'
  const cid = /^00000000-0000-0000-([a-f0-9]{4})-([a-f0-9]{12})$/i.exec(identity.objectId)
  return personal && Boolean(cid) && /^[a-f0-9]{16}$/i.test(graphId) &&
    (cid[1] + cid[2]).toLowerCase() === graphId.toLowerCase()
}
export function createEmailSourceReader({ fetchImpl = fetch } = {}) {
  return async (identity, source) => {
    const { graphToken, listId, taskId, version } = source ?? {}
    if (typeof graphToken !== 'string' || graphToken.length > 20000 ||
      ![listId, taskId].every((id) => typeof id === 'string' && id.length > 0 && id.length <= 1024) ||
      typeof version !== 'string' || !Number.isFinite(Date.parse(version))) fail(400, 'invalid_source', 'A current Microsoft task reference is required.')
    const get = async (path) => {
      let response
      try {
        response = await fetchImpl('https://graph.microsoft.com/v1.0' + path, {
          headers: { Authorization: 'Bearer ' + graphToken }, redirect: 'error', signal: AbortSignal.timeout(12000),
        })
      } catch { fail(503, 'source_unavailable', 'Microsoft task verification is temporarily unavailable.') }
      if (!response.ok) fail(response.status === 401 ? 401 : response.status === 404 ? 404 : 403, 'source_unavailable', 'Microsoft task access could not be verified. Reconnect and retry.')
      return response.json()
    }
    const me = await get('/me?$select=id')
    if (!matchesGraphAccount(identity, me?.id)) fail(403, 'source_account_mismatch', 'The Microsoft task account must match your SyncAI sign-in.')
    const list = await get('/me/todo/lists/' + encodeURIComponent(listId))
    if (list.id !== listId || list.isOwner !== true) fail(403, 'source_not_owned', 'Use a Microsoft To Do list owned by your account.')
    const task = await get('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId))
    if (task.id !== taskId || +new Date(task.lastModifiedDateTime) !== +new Date(version)) fail(409, 'source_changed', 'The Microsoft task changed. Reopen it before importing.')
    const fixture = verifiedFixture(task)
    if (!fixture) fail(403, 'source_restricted', 'Only approved synthetic email tasks can be imported in this pilot.')
    return { listId, taskId, version: new Date(version).toISOString(), ...fixture }
  }
}

export function reviewedEmailDuty(body, officerId, fieldVisit) {
  if (body?.officerId && body.officerId !== officerId) fail(403, 'import_officer_mismatch', 'The import must remain assigned to the submitting officer.')
  if (body?.caseId || body?.aiFixture || body?.slaDue) fail(400, 'invalid_import', 'Email imports are standalone duties with manually reviewed scheduling details.')
  const input = dutyInput({ ...body, officerId, caseId: null, aiFixture: null })
  if (fieldVisit && (!input.fieldVisit || !input.location)) fail(400, 'invalid_import', 'This inspection requires a field visit, location and confirmed travel buffer.')
  return input
}

export const REJECTION_REASON_LIMIT = 500

// A manager's reason for rejecting an email duty request. It is shown to the submitting officer as
// plain text, so it is trimmed, limited and free of control characters other than newline and tab.
export function rejectionReason(value) {
  const reason = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
  // eslint-disable-next-line no-control-regex
  if (!reason || reason.length > REJECTION_REASON_LIMIT || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(reason)) {
    fail(400, 'invalid_rejection_reason', `Enter a rejection reason of up to ${REJECTION_REASON_LIMIT} characters.`)
  }
  return reason
}

// Distinguishes the three reject payloads. Without a `rejection` property the request is the
// original duplicate rejection (reviewed duty plus duplicateReview) and returns null. A present
// `rejection` must be exactly { type: 'general', reason }; anything else is refused, never
// treated as a duplicate rejection.
export function managerRejection(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(body, 'rejection')) return null
  const { rejection } = body
  if (!rejection || typeof rejection !== 'object' || Array.isArray(rejection) || rejection.type !== 'general' ||
      Object.keys(rejection).some((key) => key !== 'type' && key !== 'reason')) {
    fail(400, 'invalid_rejection', 'Choose a valid rejection type.')
  }
  return { type: 'general', reason: rejectionReason(rejection.reason) }
}
