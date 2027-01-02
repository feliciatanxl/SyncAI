// Case-scoped WhatsApp contacts, messaging, persistent conversation routing, 24h customer-service window rules,
// privacy-minimized AI context, conversation-level unmatched quarantine, and webhook delivery tracking.
import { createHash } from 'node:crypto'
import { isInjection, redact } from './guardrails.js'
import { activeBlockers, activeCheckpoints, activeEvidence, caseStage, closureGaps } from './caseRules.js'
import { maskPhone, normalizeE164, normalizeWebhookPhone } from './whatsapp.js'
import { RuleError } from './teams.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CONTACT_TYPES = ['resident', 'contractor', 'agency', 'operational']
const CONSENT_STATUSES = ['unknown', 'granted', 'declined', 'opted_out']
const PREFERRED_CHANNELS = ['whatsapp', 'phone', 'email', 'in_person']
const PREFERRED_LANGUAGES = ['en', 'zh', 'ms', 'ta']
const SEND_MODES = ['freeform', 'template']
const MESSAGE_STATUSES = ['sending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'delivery_unknown', 'received']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const STATUS_RANK = { sending: 0, accepted: 1, sent: 2, delivered: 3, read: 4, failed: 3, received: 5, delivery_unknown: 1 }
const MAX_AI_MESSAGES = 5
const MS_HINT_WORDS = /\b(salam|terima kasih|boleh|tolong|paip|bocor|esok|pagi|petang|malam|selamat|tukang|kemas kini|pemeriksaan|rumah|pintu|lampu|air|sila|hubungi|sudah|belum)\b/i

const PLACEHOLDER_EXACT_RE = /^(?:recipient(?:'s)?(?:\s+name)?|resident(?:'s)?(?:\s+name)?|contractor(?:'s)?(?:\s+name)?|contact(?:'s)?(?:\s+name)?|customer(?:'s)?(?:\s+name)?|client(?:'s)?(?:\s+name)?|(?:your|my|officer|staff|sender|manager|company|organisation|organization|team|estate|agency)(?:'s)?(?:\s+name)?|name|phone(?:\s+number)?|mobile(?:\s+number)?|email(?:\s+address)?|address|location|block(?:\s+number)?|unit(?:\s+number)?|floor|level|date|time(?:\s+slot)?|date\s*[/&-]\s*time|slot|case(?:\s+(?:number|id|ref|reference|title))?|issue|status|details|reason|signature|title|link|url|amount|fee|placeholder|tbd|xxx+|\.{3,})$/i
const PLACEHOLDER_DIRECTIVE_RE = /^(?:(?:insert|enter|fill(?:\s+in)?|specify|provide|add|include|replace|type|write|state|select|update)\s+[^\n]{1,50}|your\s+[^\n]{1,35})$/i

// Detects unresolved AI template tokens (e.g. [Recipient], [Your Name], [Insert time], {{name}}) while preserving
// ordinary bracketed message text such as [Urgent], [Block 12], [#02-11], or [2pm update].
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

export function detectMessageLanguage(snippets = []) {
  const list = Array.isArray(snippets) ? snippets : []
  const inbound = list.filter((s) => s?.direction === 'inbound')
  const sample = [...inbound, ...list].reverse().map((s) => String(s?.excerpt || s?.body || '')).find((t) => t.trim()) || ''
  if (!sample) return 'en'
  if (/[\u4e00-\u9fff]/.test(sample)) return 'zh'
  if (/[\u0b80-\u0bff]/.test(sample)) return 'ta'
  if (MS_HINT_WORDS.test(sample)) return 'ms'
  return 'en'
}

// Strips Singapore residential/PII patterns from untrusted external message text before any AI drafting/extraction.
export function sanitizeExternalText(raw) {
  let s = String(raw || '').trim()
  if (!s) return { text: '', masked: false, injectionBlocked: false }
  const injection = isInjection(s)
  if (injection) {
    return {
      text: '[External message omitted from AI context due to prompt-like phrasing; respond from verified case status only.]',
      masked: true,
      injectionBlocked: true,
    }
  }
  const before = s
  s = redact(s)
  s = s.replace(/\+\d[\d\s-]{6,18}\d\b/g, '[phone removed]')
  s = s.replace(/(?:\+?65[\s-]?)?[3689]\d{3}[\s-]?\d{4}\b/g, '[phone removed]')
  s = s.replace(/\b(?:blk|block)\s*\d+[a-z]?\b/gi, '[block removed]')
  s = s.replace(/#\s*\d{1,3}\s*-\s*\d{1,5}\b/g, '[unit removed]')
  s = s.replace(/\b(?:singapore|s)\s*\d{6}\b/gi, '[postal removed]')
  s = s.replace(/(?:\b|\D)\d{6}(?:\b|\D)/g, (m) => m.replace(/\d{6}/, '[postal removed]'))
  return { text: s.slice(0, 600), masked: s !== before, injectionBlocked: false }
}

function deriveConversationStatus({ failedCount = 0, repliedStatus = null, unreadCount = 0, lastMessageDirection = null }) {
  if (failedCount > 0) return 'sending_failed'
  if (repliedStatus === 'awaiting_reply') return 'needs_reply'
  if (repliedStatus === 'replied') return 'awaiting_response'
  if (unreadCount > 0 || lastMessageDirection === 'inbound') return 'needs_reply'
  if (lastMessageDirection === 'outbound') return 'awaiting_response'
  return 'up_to_date'
}

const conversationKeyOf = (senderPhoneE164, businessPhoneNumberId = 'default') =>
  `conv_${createHash('sha256').update(`${senderPhoneE164 || ''}|${businessPhoneNumberId || 'default'}`).digest('hex').slice(0, 24)}`

const mapContact = (r, windowInfo = null) => ({
  id: r.id,
  caseId: r.caseId,
  name: r.name,
  contactType: r.contactType || 'resident',
  roleLabel: r.roleLabel || '',
  email: r.email || '',
  preferredChannel: r.preferredChannel || 'whatsapp',
  preferredLanguage: r.preferredLanguage || 'en',
  notes: r.notes || '',
  active: r.active !== false,
  deactivatedAt: r.deactivatedAt ?? null,
  deactivationReason: r.deactivationReason || '',
  hasPhone: Boolean(r.phoneE164),
  maskedPhone: r.phoneE164 ? maskPhone(r.phoneE164) : '',
  whatsappEligible: Boolean(r.active !== false && r.whatsappEligible && r.phoneE164 && r.consentStatus === 'granted' && !r.optedOutAt),
  consentStatus: r.consentStatus || 'unknown',
  consentRecordedAt: r.consentRecordedAt ?? null,
  consentNote: r.consentNote || '',
  optedOutAt: r.optedOutAt ?? null,
  optOutReason: r.optOutReason || '',
  createdAt: r.createdAt ?? null,
  updatedAt: r.updatedAt ?? null,
  windowOpen: Boolean(windowInfo?.windowOpen),
  windowOpenUntil: windowInfo?.windowOpenUntil ?? null,
  lastInboundAt: windowInfo?.lastInboundAt ?? null,
  unreadCount: windowInfo?.unreadCount ?? 0,
  failedCount: windowInfo?.failedCount ?? 0,
  historicalFailedCount: windowInfo?.historicalFailedCount ?? 0,
  unackedCount: windowInfo?.unackedCount ?? 0,
  repliedStatus: windowInfo?.repliedStatus ?? 'no_messages',
  lastSuccessfulReplyAt: windowInfo?.lastSuccessfulReplyAt ?? null,
  lastReplyByUserId: windowInfo?.lastReplyByUserId ?? null,
  lastReplyByLabel: windowInfo?.lastReplyByLabel ?? '',
  lastReplyByRole: windowInfo?.lastReplyByRole ?? null,
  lastReplyMethod: windowInfo?.lastReplyMethod ?? null,
  lastReplyStatus: windowInfo?.lastReplyStatus ?? null,
  lastMessagePreview: windowInfo?.lastMessagePreview ?? '',
  lastMessageAt: windowInfo?.lastMessageAt ?? null,
  lastMessageDirection: windowInfo?.lastMessageDirection ?? null,
  lastMessageStatus: windowInfo?.lastMessageStatus ?? null,
  lastMessageSenderUserId: windowInfo?.lastMessageSenderUserId ?? null,
  lastMessageSenderLabel: windowInfo?.lastMessageSenderLabel ?? '',
  lastMessageSenderRole: windowInfo?.lastMessageSenderRole ?? null,
  conversationStatus: deriveConversationStatus(windowInfo ?? {}),
  inboundRouting: windowInfo?.inboundRouting ?? null,
})

const mapMessage = (r) => {
  const direction = r.direction
  const fromPhone = r.fromPhoneE164 ?? r.from_phone_e164
  const toPhone = r.toPhoneE164 ?? r.to_phone_e164
  return {
    id: r.id,
    caseId: r.caseId ?? r.case_id ?? null,
    contactId: r.contactId ?? r.contact_id ?? null,
    contactName: r.contactName || '',
    contactType: r.contactType || 'resident',
    maskedPhone: maskPhone(direction === 'inbound' ? fromPhone : toPhone),
    direction,
    messageMode: r.messageMode ?? r.message_mode,
    templateName: r.templateName ?? r.template_name ?? null,
    templateLanguage: r.templateLanguage ?? r.template_language ?? null,
    body: r.body,
    status: r.status,
    matchStatus: r.matchStatus ?? r.match_status,
    clientRequestId: r.clientRequestId ?? r.client_request_id ?? null,
    retryOfMessageId: r.retryOfMessageId ?? r.retry_of_message_id ?? null,
    providerMessageId: r.providerMessageId ?? r.provider_message_id ?? null,
    senderUserId: r.senderUserId ?? r.sender_user_id ?? null,
    senderLabel: r.senderLabel ?? r.sender_label ?? '',
    senderRole: r.senderRole ?? r.sender_role ?? null,
    sendMethod: r.sendMethod ?? r.send_method ?? (direction === 'inbound' ? 'inbound' : 'manual'),
    readByMe: r.readByMe ?? r.read_by_me ?? false,
    errorCode: r.errorCode ?? r.error_code ?? null,
    errorMessage: r.errorMessage ?? r.error_message ?? null,
    sentAt: r.sentAt ?? r.sent_at ?? null,
    deliveredAt: r.deliveredAt ?? r.delivered_at ?? null,
    readAt: r.readAt ?? r.read_at ?? null,
    failedAt: r.failedAt ?? r.failed_at ?? null,
    statusUpdatedAt: r.statusUpdatedAt ?? r.status_updated_at ?? null,
    staffReadAt: r.staffReadAt ?? r.staff_read_at ?? null,
    acknowledgedAt: r.acknowledgedAt ?? r.acknowledged_at ?? null,
    acknowledgedBy: r.acknowledgedBy ?? r.acknowledged_by ?? null,
    acknowledgementNote: r.acknowledgementNote ?? r.acknowledgement_note ?? '',
    reconciledAt: r.reconciledAt ?? r.reconciled_at ?? null,
    reconcileNote: r.reconcileNote ?? r.reconcile_note ?? '',
    createdAt: r.createdAt ?? r.created_at,
  }
}

export function createCaseCommsStore({ pool, scopeOf, transaction, webhookTransaction = transaction, webhookMaxTotalMs = 12_000, hydrate, audit, recordCaseHistory, actorLabel, text, bool, when, whatsapp, getEnrichedWhatsAppStatus = null, onWhatsAppSync = null }) {
  const configuredBizPhoneId = () => String(whatsapp?.getPhoneNumberId?.() || '').trim() || 'default'
  const resolveRouteBizId = (rawBizId) => {
    const cleaned = String(rawBizId || '').trim()
    return cleaned && cleaned !== 'default' ? cleaned : configuredBizPhoneId()
  }
  const emitSync = (payload) => {
    if (typeof onWhatsAppSync === 'function') {
      Promise.resolve(onWhatsAppSync(payload)).catch(() => {})
    }
  }
  async function loadScopedCase(db, user, caseId, { forUpdate = false } = {}) {
    const scope = scopeOf(user)
    const rows = (await db.query(
      `SELECT c.id, c.number, c.title, c.category, c.stage, c.team_id AS "teamId", c.owner_id AS "ownerId",
              c.estate, c.block, c.location AS unit, c.urgency, c.description, c.deadline, c.follow_up_due AS "followUpDue",
              c.version, c.archived_at AS "archivedAt", c.archive_reason AS "archiveReason",
              c.cancelled_at AS "cancelledAt", c.cancelled_by AS "cancelledBy", c.cancel_reason AS "cancelReason",
              c.created_at AS "createdAt", c.updated_at AS "updatedAt"
       FROM cases c WHERE c.id = $2 AND ${scope}${forUpdate ? ' FOR UPDATE OF c' : ''}`,
      [user.id, caseId],
    )).rows
    if (!rows.length) throw new RuleError(404, 'case_not_found', 'Case not found.')
    return (await hydrate(db, rows, { userId: user?.id ?? null }))[0]
  }

  function assertCommsCaseEditable(kase, verb = 'modifying contacts') {
    if (kase.archivedAt) throw new RuleError(409, 'case_archived', `Restore this archived case before ${verb}.`)
    if (kase.cancelledAt || caseStage(kase) === 'cancelled') throw new RuleError(409, 'case_cancelled', `Reinstate this cancelled case before ${verb}.`)
    if (caseStage(kase) === 'closed') throw new RuleError(409, 'case_closed', `Closed cases cannot be modified while ${verb}.`)
  }

  async function queryContactsWithWindows(db, caseId, now = new Date(), user = null) {
    const rows = (await db.query(
      `SELECT id, case_id AS "caseId", name, contact_type AS "contactType", role_label AS "roleLabel",
              email, preferred_channel AS "preferredChannel", preferred_language AS "preferredLanguage", notes,
              active, deactivated_at AS "deactivatedAt", deactivation_reason AS "deactivationReason",
              phone_e164 AS "phoneE164", whatsapp_eligible AS "whatsappEligible", consent_status AS "consentStatus",
              consent_recorded_at AS "consentRecordedAt", consent_note AS "consentNote",
              opted_out_at AS "optedOutAt", opt_out_reason AS "optOutReason",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM case_contacts WHERE case_id = $1
       ORDER BY active DESC, CASE contact_type WHEN 'resident' THEN 0 WHEN 'contractor' THEN 1 WHEN 'agency' THEN 2 ELSE 3 END, created_at, id`,
      [caseId],
    )).rows

    const msgStats = (await db.query(
      `SELECT m.contact_id AS "contactId",
              max(m.created_at) FILTER (WHERE m.direction = 'inbound' AND m.match_status = 'matched') AS "lastInboundAt",
              max(m.created_at) FILTER (
                WHERE m.direction = 'outbound' AND m.match_status = 'matched'
                  AND m.status IN ('accepted', 'sent', 'delivered', 'read')
              ) AS "lastSuccessfulReplyAt",
              count(*) FILTER (
                WHERE m.direction = 'inbound' AND m.match_status = 'matched'
                  AND ($2::uuid IS NULL OR NOT EXISTS (
                    SELECT 1 FROM case_whatsapp_message_reads r WHERE r.message_id = m.id AND r.user_id = $2
                  ))
              )::int AS "unreadCount",
              count(*) FILTER (
                WHERE m.direction = 'outbound' AND m.match_status = 'matched' AND m.status IN ('failed', 'delivery_unknown')
                  AND NOT EXISTS (
                    SELECT 1 FROM case_whatsapp_messages r
                    WHERE r.retry_of_message_id = m.id
                      AND r.status IN ('sending', 'accepted', 'sent', 'delivered', 'read')
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM case_whatsapp_messages newer
                    WHERE newer.case_id = m.case_id
                      AND newer.contact_id = m.contact_id
                      AND newer.match_status = 'matched'
                      AND newer.created_at > m.created_at
                      AND (
                        newer.direction = 'inbound'
                        OR (newer.direction = 'outbound' AND newer.status IN ('accepted', 'sent', 'delivered', 'read'))
                      )
                  )
              )::int AS "failedCount",
              count(*) FILTER (
                WHERE m.direction = 'outbound' AND m.match_status = 'matched' AND m.status IN ('failed', 'delivery_unknown')
              )::int AS "historicalFailedCount",
              count(*) FILTER (WHERE m.direction = 'inbound' AND m.match_status = 'matched' AND m.acknowledged_at IS NULL)::int AS "unackedCount"
       FROM case_whatsapp_messages m
       WHERE m.case_id = $1 AND m.contact_id IS NOT NULL
       GROUP BY contact_id`,
      [caseId, user?.id ?? null],
    )).rows

    const lastInbounds = (await db.query(
      `SELECT DISTINCT ON (contact_id)
              contact_id AS "contactId", created_at AS "createdAt", event_seq AS "eventSeq"
       FROM case_whatsapp_messages
       WHERE case_id = $1 AND contact_id IS NOT NULL AND match_status = 'matched' AND direction = 'inbound'
       ORDER BY contact_id, date_trunc('second', created_at) DESC, event_seq DESC`,
      [caseId],
    )).rows

    const lastMsgs = (await db.query(
      `SELECT DISTINCT ON (contact_id)
              contact_id AS "contactId", direction, status, body, created_at AS "createdAt", event_seq AS "eventSeq",
              sender_user_id AS "senderUserId", sender_label AS "senderLabel", sender_role AS "senderRole",
              send_method AS "sendMethod"
       FROM case_whatsapp_messages
       WHERE case_id = $1 AND contact_id IS NOT NULL AND match_status = 'matched'
       ORDER BY contact_id, date_trunc('second', created_at) DESC, event_seq DESC`,
      [caseId],
    )).rows

    const lastSuccessfulReplies = (await db.query(
      `SELECT DISTINCT ON (contact_id)
              contact_id AS "contactId", created_at AS "createdAt", event_seq AS "eventSeq", direction, status,
              sender_user_id AS "senderUserId", sender_label AS "senderLabel", sender_role AS "senderRole",
              send_method AS "sendMethod"
       FROM case_whatsapp_messages
       WHERE case_id = $1 AND contact_id IS NOT NULL AND match_status = 'matched'
         AND direction = 'outbound' AND status IN ('accepted', 'sent', 'delivered', 'read')
       ORDER BY contact_id, date_trunc('second', created_at) DESC, event_seq DESC`,
      [caseId],
    )).rows

    const uniquePhones = [...new Set(rows.map((r) => r.phoneE164).filter(Boolean))]
    const totalCountByPhone = new Map()
    const authCasesByPhone = new Map()
    const routesByPhone = new Map()
    if (uniquePhones.length && user?.id) {
      const scope = scopeOf(user)
      const countRows = (await db.query(
        `SELECT cc.phone_e164 AS "phoneE164", count(DISTINCT cc.case_id)::int AS n
         FROM case_contacts cc
         JOIN cases c ON c.id = cc.case_id
         WHERE cc.phone_e164 = ANY($1::text[])
           AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage NOT IN ('closed', 'cancelled')
           AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'
         GROUP BY cc.phone_e164`,
        [uniquePhones],
      )).rows
      for (const row of countRows) totalCountByPhone.set(row.phoneE164, row.n)

      const authRows = (await db.query(
        `SELECT cc.phone_e164 AS "phoneE164", cc.id AS "contactId", cc.case_id AS "caseId", c.number, c.title
         FROM case_contacts cc
         JOIN cases c ON c.id = cc.case_id
         WHERE ${scope}
           AND cc.phone_e164 = ANY($2::text[])
           AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage NOT IN ('closed', 'cancelled')
           AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'
         ORDER BY c.id = $3 DESC, c.created_at`,
        [user.id, uniquePhones, caseId],
      )).rows
      for (const row of authRows) {
        const list = authCasesByPhone.get(row.phoneE164) ?? []
        list.push({
          caseId: row.caseId,
          number: row.number,
          title: row.title,
          contactId: row.contactId,
          isCurrentCase: row.caseId === caseId,
        })
        authCasesByPhone.set(row.phoneE164, list)
      }

      const routeRows = (await db.query(
        `SELECT sender_phone_e164 AS "phoneE164", business_phone_number_id AS "businessPhoneNumberId",
                case_id AS "caseId", contact_id AS "contactId", route_source AS "routeSource",
                assigned_by_label AS "assignedByLabel", reason, updated_at AS "updatedAt"
         FROM whatsapp_conversation_routes
         WHERE sender_phone_e164 = ANY($1::text[]) AND active = true
         ORDER BY (business_phone_number_id = $2) DESC, updated_at DESC`,
        [uniquePhones, configuredBizPhoneId()],
      )).rows
      for (const rr of routeRows) {
        if (!routesByPhone.has(rr.phoneE164)) routesByPhone.set(rr.phoneE164, rr)
      }
    }

    const statByContact = new Map(msgStats.map((s) => [s.contactId, s]))
    const lastInboundByContact = new Map(lastInbounds.map((m) => [m.contactId, m]))
    const lastByContact = new Map(lastMsgs.map((m) => [m.contactId, m]))
    const lastReplyByContact = new Map(
      lastSuccessfulReplies
        .filter((m) => m.direction !== 'inbound' && ['accepted', 'sent', 'delivered', 'read'].includes(m.status))
        .map((m) => [m.contactId, m]),
    )
    return rows.map((r) => {
      const st = statByContact.get(r.id)
      const li = lastInboundByContact.get(r.id)
      const lm = lastByContact.get(r.id)
      const lr = lastReplyByContact.get(r.id)
      const lastIn = li?.createdAt ? new Date(li.createdAt) : (st?.lastInboundAt ? new Date(st.lastInboundAt) : null)
      const lastRep = lr?.createdAt
        ? new Date(lr.createdAt)
        : (st?.lastSuccessfulReplyAt ? new Date(st.lastSuccessfulReplyAt) : null)
      const lastInSec = lastIn ? Math.floor(lastIn.getTime() / 1000) : null
      const lastRepSec = lastRep ? Math.floor(lastRep.getTime() / 1000) : null
      const lastInSeq = li?.eventSeq != null ? Number(li.eventSeq) : null
      const lastRepSeq = lr?.eventSeq != null ? Number(lr.eventSeq) : null
      const repliedStatus = lastInSec !== null
        ? (lastRepSec === null || lastInSec > lastRepSec
          ? 'awaiting_reply'
          : lastInSec === lastRepSec
            ? (lastInSeq !== null && lastRepSeq !== null ? (lastInSeq > lastRepSeq ? 'awaiting_reply' : 'replied') : 'awaiting_reply')
            : 'replied')
        : lastRep
          ? 'replied'
          : (lm?.direction === 'inbound' ? 'awaiting_reply' : lm?.direction === 'outbound' && !['failed', 'delivery_unknown', 'sending'].includes(lm?.status) ? 'replied' : 'no_messages')
      const windowUntil = lastIn ? new Date(lastIn.getTime() + 24 * 3_600_000) : null
      const preview = lm?.body ? String(lm.body).replace(/\s+/g, ' ').trim().slice(0, 90) : ''

      let inboundRouting = null
      if (r.phoneE164) {
        const authCases = authCasesByPhone.get(r.phoneE164) ?? []
        const activeIds = new Set(authCases.map((a) => a.caseId))
        const totalActive = Math.max(totalCountByPhone.get(r.phoneE164) ?? 0, authCases.length)
        const activeRoute = routesByPhone.get(r.phoneE164) ?? null
        const validRoute = activeRoute && (totalActive === 0 || activeIds.has(activeRoute.caseId) || totalActive > authCases.length)
          ? activeRoute
          : null
        const routedToOtherScope = Boolean(validRoute && !activeIds.has(validRoute.caseId))
        const isInactiveForInbound = r.active === false || Boolean(r.optedOutAt) || r.consentStatus === 'opted_out'
        const designatedAuthCase = validRoute && !routedToOtherScope
          ? authCases.find((a) => a.caseId === validRoute.caseId) ?? null
          : null
        const routingMode = isInactiveForInbound
          ? 'inactive'
          : totalActive <= 1
            ? 'automatic_unique'
            : routedToOtherScope
              ? 'designated_other_scope'
              : validRoute
                ? (validRoute.caseId === caseId ? 'designated_here' : 'designated_elsewhere')
                : 'unassigned_ambiguous'
        inboundRouting = {
          routingMode,
          sharedActiveCaseCount: totalActive,
          authorisedCases: authCases,
          designatedCaseId: designatedAuthCase?.caseId ?? (totalActive === 1 && activeIds.has(caseId) ? caseId : null),
          designatedCaseNumber: designatedAuthCase?.number ?? null,
          designatedCaseTitle: designatedAuthCase?.title ?? null,
          businessPhoneNumberId: validRoute?.businessPhoneNumberId || 'default',
          routeSource: validRoute && !routedToOtherScope ? validRoute.routeSource : null,
          routeReason: validRoute && !routedToOtherScope ? validRoute.reason : '',
          routeAssignedBy: validRoute && !routedToOtherScope ? validRoute.assignedByLabel : '',
          routeUpdatedAt: validRoute && !routedToOtherScope ? validRoute.updatedAt : null,
          routedToOtherScope,
          isThisCaseDesignated: routingMode === 'automatic_unique' || routingMode === 'designated_here',
          canChangeRoute: !isInactiveForInbound && authCases.length > 1 && !routedToOtherScope,
        }
      }

      return mapContact(r, {
        lastInboundAt: lastIn?.toISOString() ?? null,
        windowOpenUntil: windowUntil?.toISOString() ?? null,
        windowOpen: Boolean(windowUntil && windowUntil > now),
        unreadCount: st?.unreadCount ?? 0,
        failedCount: st?.failedCount ?? 0,
        historicalFailedCount: st?.historicalFailedCount ?? st?.failedCount ?? 0,
        unackedCount: st?.unackedCount ?? 0,
        repliedStatus,
        lastSuccessfulReplyAt: lastRep?.toISOString() ?? null,
        lastReplyByUserId: lr?.senderUserId ?? null,
        lastReplyByLabel: lr?.senderLabel ?? '',
        lastReplyByRole: lr?.senderRole ?? null,
        lastReplyMethod: lr?.sendMethod ?? null,
        lastReplyStatus: lr?.status ?? null,
        lastMessagePreview: preview,
        lastMessageAt: lm?.createdAt ? new Date(lm.createdAt).toISOString() : null,
        lastMessageDirection: lm?.direction ?? null,
        lastMessageStatus: lm?.status ?? null,
        lastMessageSenderUserId: lm?.senderUserId ?? null,
        lastMessageSenderLabel: lm?.senderLabel ?? '',
        lastMessageSenderRole: lm?.senderRole ?? null,
        inboundRouting,
      })
    })
  }

  async function assignUnmatchedBatch(user, { conversationId = null, messageIds = null, caseId = null, contactId = null, action = 'assign', rememberRoute = true, reason: rawReason = '' }) {
    const scope = scopeOf(user)
    if (!['assign', 'dismiss'].includes(action)) throw new RuleError(400, 'invalid_input', 'action must be assign or dismiss.')
    const targetCaseId = action === 'assign' ? caseId : null
    const validContactId = contactId && UUID.test(contactId) ? contactId : null
    if (action === 'assign' && !UUID.test(targetCaseId ?? '')) {
      throw new RuleError(400, 'invalid_input', 'Select a valid case to assign this conversation to.')
    }
    const cleanIds = Array.isArray(messageIds) ? [...new Set(messageIds.map(String))].filter((id) => UUID.test(id)) : null
    if (Array.isArray(messageIds) && (!cleanIds.length || cleanIds.length !== messageIds.length)) {
      throw new RuleError(400, 'invalid_input', 'All selected messageIds must be valid UUIDs.')
    }
    if ((!cleanIds || !cleanIds.length) && !conversationId) {
      throw new RuleError(400, 'invalid_input', 'Provide messageIds or conversationId to assign.')
    }

    const reason = text(rawReason, 'reason', 300, { optional: true }) || 'Staff confirmed conversation match'
    const outcome = await transaction(async (db) => {
      let lockedRows = []
      if (cleanIds?.length) {
        lockedRows = (await db.query(
          "SELECT * FROM case_whatsapp_messages WHERE id = ANY($1::uuid[]) AND match_status = 'unmatched' ORDER BY created_at FOR UPDATE",
          [cleanIds],
        )).rows
      } else {
        const candidates = (await db.query(
          'SELECT id, from_phone_e164 AS "fromPhoneE164", business_phone_number_id AS "businessPhoneNumberId" FROM case_whatsapp_messages WHERE match_status = \'unmatched\' ORDER BY created_at LIMIT 300',
        )).rows
        const matchedIds = candidates
          .filter((r) => conversationKeyOf(r.fromPhoneE164, resolveRouteBizId(r.businessPhoneNumberId || 'default')) === conversationId
            || conversationKeyOf(r.fromPhoneE164, r.businessPhoneNumberId || 'default') === conversationId)
          .map((r) => r.id)
        if (matchedIds.length) {
          lockedRows = (await db.query(
            "SELECT * FROM case_whatsapp_messages WHERE id = ANY($1::uuid[]) AND match_status = 'unmatched' ORDER BY created_at FOR UPDATE",
            [matchedIds],
          )).rows
        }
      }

      if (!lockedRows.length) throw new RuleError(404, 'message_not_found', 'Unmatched message not found.')
      if (cleanIds?.length && lockedRows.length !== cleanIds.length) {
        throw new RuleError(409, 'already_assigned', 'One or more selected messages were already assigned or dismissed.')
      }

      const senderPhones = new Set(lockedRows.map((r) => r.from_phone_e164 || ''))
      const rawBizIds = [...new Set(lockedRows.map((r) => r.business_phone_number_id || 'default'))]
      const normalizedBizIds = new Set(rawBizIds.map((b) => resolveRouteBizId(b)))
      if (senderPhones.size > 1 || normalizedBizIds.size > 1) {
        throw new RuleError(400, 'mixed_conversations', 'Assign messages from one sender conversation at a time.')
      }
      const senderPhone = lockedRows[0].from_phone_e164
      const messageBizPhoneId = lockedRows[0].business_phone_number_id || 'default'
      const bizPhoneId = resolveRouteBizId(rawBizIds.find((b) => b && b !== 'default') || messageBizPhoneId)
      const bizPhoneE164 = lockedRows.find((r) => r.business_phone_e164 || r.to_phone_e164)?.business_phone_e164
        || lockedRows[0].to_phone_e164
        || null
      if (conversationId && !rawBizIds.some((b) => conversationKeyOf(senderPhone, b) === conversationId || conversationKeyOf(senderPhone, resolveRouteBizId(b)) === conversationId)) {
        throw new RuleError(400, 'conversation_mismatch', 'Selected messages do not belong to the specified conversation.')
      }

      const allCandIds = [...new Set(lockedRows.flatMap((r) => r.candidate_case_ids ?? []))]
      const isZeroCandidateUnknown = lockedRows.every((r) => !(r.candidate_case_ids?.length))
      const canTriageUnknown = ['admin', 'manager'].includes(user.role)
      const allowedRows = allCandIds.length
        ? (await db.query(`SELECT c.id FROM cases c WHERE ${scope} AND c.id = ANY($2::uuid[])`, [user.id, allCandIds])).rows
        : []
      const allowedSet = new Set(allowedRows.map((r) => r.id))
      if (isZeroCandidateUnknown) {
        if (!canTriageUnknown) throw new RuleError(404, 'message_not_found', 'Unmatched message not found.')
      } else if (!allowedSet.size || !lockedRows.every((r) => (r.candidate_case_ids ?? []).some((cid) => allowedSet.has(cid)))) {
        throw new RuleError(404, 'message_not_found', 'Unmatched message not found.')
      }

      const lockedIds = lockedRows.map((r) => r.id)
      if (action === 'dismiss') {
        await db.query("UPDATE case_whatsapp_messages SET match_status = 'dismissed' WHERE id = ANY($1::uuid[])", [lockedIds])
        await db.query(
          'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
          [user.id, 'case_whatsapp_unmatched_dismissed', { caseId: allowedRows[0]?.id ?? null, count: lockedIds.length }],
        )
        return {
          result: { ok: true, status: 'dismissed', dismissedCount: lockedIds.length },
          syncEvents: [{ type: 'unmatched', candidateCaseIds: allCandIds }],
        }
      }

      if (!isZeroCandidateUnknown && (!allowedSet.has(targetCaseId) || !lockedRows.every((r) => (r.candidate_case_ids ?? []).includes(targetCaseId)))) {
        throw new RuleError(403, 'case_not_candidate', 'Choose one of your authorised candidate cases for this number.')
      }

      const targetCase = await loadScopedCase(db, user, targetCaseId, { forUpdate: true })
      assertCommsCaseEditable(targetCase, 'attaching unmatched WhatsApp messages')

      let resolvedContactId = validContactId
      if (resolvedContactId) {
        const okContact = (await db.query('SELECT id FROM case_contacts WHERE id = $1 AND case_id = $2', [resolvedContactId, targetCaseId])).rows[0]
        if (!okContact) throw new RuleError(400, 'invalid_contact', 'Selected contact does not belong to target case.')
      } else if (senderPhone) {
        resolvedContactId = (await db.query(
          'SELECT id FROM case_contacts WHERE case_id = $1 AND phone_e164 = $2 ORDER BY active DESC, opted_out_at NULLS FIRST LIMIT 1',
          [targetCaseId, senderPhone],
        )).rows[0]?.id ?? null
      }

      let routePersisted = false
      if (rememberRoute && senderPhone) {
        const existingRoutes = (await db.query(
          `SELECT id, case_id AS "caseId", business_phone_number_id AS "businessPhoneNumberId", active
           FROM whatsapp_conversation_routes
           WHERE sender_phone_e164 = $1 AND business_phone_number_id IN ($2, 'default')
           ORDER BY (business_phone_number_id = $2) DESC, active DESC, updated_at DESC
           FOR UPDATE`,
          [senderPhone, bizPhoneId],
        )).rows
        const activeOther = existingRoutes.find((r) => r.active && r.caseId !== targetCaseId)
        if (activeOther) {
          const canManageExisting = (await db.query(
            `SELECT 1 FROM cases c WHERE c.id = $2 AND ${scope}`,
            [user.id, activeOther.caseId],
          )).rowCount > 0
          if (!canManageExisting) {
            throw new RuleError(403, 'route_managed_elsewhere', 'Inbound conversation routing is already managed on another authorised case.')
          }
        }
        if (bizPhoneId !== 'default') {
          await db.query(
            `UPDATE whatsapp_conversation_routes
             SET active = false, updated_at = now()
             WHERE sender_phone_e164 = $1 AND business_phone_number_id = 'default' AND active = true`,
            [senderPhone],
          )
        }
        await db.query(
          `INSERT INTO whatsapp_conversation_routes (
             sender_phone_e164, business_phone_number_id, business_phone_e164, case_id, contact_id,
             route_source, assigned_by, assigned_by_label, reason, active, updated_at
           ) VALUES ($1, $2, $3, $4, $5, 'unmatched_assigned', $6, $7, $8, true, now())
           ON CONFLICT (sender_phone_e164, business_phone_number_id) DO UPDATE SET
             business_phone_e164 = COALESCE(EXCLUDED.business_phone_e164, whatsapp_conversation_routes.business_phone_e164),
             case_id = EXCLUDED.case_id,
             contact_id = EXCLUDED.contact_id,
             route_source = EXCLUDED.route_source,
             assigned_by = EXCLUDED.assigned_by,
             assigned_by_label = EXCLUDED.assigned_by_label,
             reason = EXCLUDED.reason,
             active = true,
             updated_at = now()`,
          [senderPhone, bizPhoneId, bizPhoneE164, targetCaseId, resolvedContactId, user.id, actorLabel(user), reason],
        )
        routePersisted = true
      }

      const updated = (await db.query(
        `UPDATE case_whatsapp_messages
         SET case_id = $2, contact_id = $3, match_status = 'matched',
             send_method = CASE WHEN direction = 'inbound' OR message_mode = 'inbound' THEN 'inbound' ELSE send_method END
         WHERE id = ANY($1::uuid[]) AND match_status = 'unmatched'
         RETURNING *`,
        [lockedIds, targetCaseId, resolvedContactId],
      )).rows

      await audit(db, targetCaseId, user, 'whatsapp_unmatched_assigned', {
        field: 'Inbound WhatsApp routing',
        before: 'Unmatched queue',
        after: `${updated.length} message(s) attached to ${targetCase.number}${routePersisted ? '; future messages auto-routed' : ''}`,
        reason,
      })

      const mapped = updated.map(mapMessage)
      return {
        result: {
          attachedCount: mapped.length,
          routedCaseId: targetCaseId,
          routePersisted,
          message: mapped[0],
          messages: mapped,
        },
        syncEvents: [
          { type: 'message', caseId: targetCaseId, matchStatus: 'matched', direction: 'inbound' },
          { type: 'unmatched', candidateCaseIds: allCandIds },
        ],
      }
    })

    for (const ev of outcome.syncEvents) emitSync(ev)
    return outcome.result
  }

  return {
    async listContacts(user, caseId) {
      await loadScopedCase(pool, user, caseId)
      const contacts = await queryContactsWithWindows(pool, caseId, new Date(), user)
      const whatsappStatus = typeof getEnrichedWhatsAppStatus === 'function'
        ? await getEnrichedWhatsAppStatus()
        : (whatsapp?.getPublicStatus?.() ?? {
          enabled: false, outboundConfigured: false, templatesConfigured: false,
          webhookConfigured: false, webhookReceiving: false, allowlistActive: false, retentionDays: 180,
        })
      return {
        contacts,
        whatsappStatus,
      }
    },

    async revealContactPhone(user, caseId, contactId) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId)
        const row = (await db.query(
          'SELECT phone_e164 AS "phoneE164", contact_type AS "contactType" FROM case_contacts WHERE id = $1 AND case_id = $2',
          [contactId, kase.id],
        )).rows[0]
        if (!row) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
        await audit(db, kase.id, user, 'contact_phone_revealed', {
          field: 'Contact privacy', before: 'Masked phone', after: `Revealed (${row.contactType || 'resident'})`, reason: 'Authorised staff access',
        })
        return { phoneE164: row.phoneE164 || '', phone: row.phoneE164 || '' }
      })
    },

    upsertContact(user, caseId, body, contactId = null) {
      scopeOf(user)
      if (contactId !== null && !UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const isPatch = contactId !== null
      const has = (k) => Boolean(body && Object.hasOwn(body, k))
      if (!isPatch || has('name')) {
        text(body?.name, 'name', 120)
      }
      if (has('contactType') && !CONTACT_TYPES.includes(body.contactType)) {
        throw new RuleError(400, 'invalid_input', `contactType must be one of ${CONTACT_TYPES.join(', ')}.`)
      }
      if (has('consentStatus') && !CONSENT_STATUSES.includes(body.consentStatus)) {
        throw new RuleError(400, 'invalid_input', `consentStatus must be one of ${CONSENT_STATUSES.join(', ')}.`)
      }
      if (has('preferredChannel') && !PREFERRED_CHANNELS.includes(body.preferredChannel)) {
        throw new RuleError(400, 'invalid_input', `preferredChannel must be one of ${PREFERRED_CHANNELS.join(', ')}.`)
      }
      if (has('preferredLanguage') && !PREFERRED_LANGUAGES.includes(body.preferredLanguage)) {
        throw new RuleError(400, 'invalid_input', `preferredLanguage must be one of ${PREFERRED_LANGUAGES.join(', ')}.`)
      }
      const nextRoleLabel = has('roleLabel') ? text(body.roleLabel, 'roleLabel', 120, { optional: true }) : undefined
      const nextEmail = has('email') ? text(body.email, 'email', 160, { optional: true }) : undefined
      if (nextEmail && !EMAIL_RE.test(nextEmail)) {
        throw new RuleError(400, 'invalid_input', 'email must be a valid email address.')
      }
      const nextNotes = has('notes') ? text(body.notes, 'notes', 500, { optional: true }) : undefined
      const nextConsentNote = has('consentNote') ? text(body.consentNote, 'consentNote', 500, { optional: true }) : undefined
      const nextOptOutReason = has('optOutReason') ? text(body.optOutReason, 'optOutReason', 500, { optional: true }) : undefined

      const phoneProvided = !isPatch || has('phoneE164') || has('phone')
      let parsedPhoneE164
      if (phoneProvided) {
        const phoneInput = body?.phoneE164 ?? body?.phone
        const rawPhone = typeof phoneInput === 'string' ? phoneInput.trim() : ''
        const countryCode = typeof body?.countryCode === 'string' && /^\+[1-9]\d{0,3}$/.test(body.countryCode.trim())
          ? body.countryCode.trim()
          : ''
        const normalizedRawPhone = !rawPhone
          ? ''
          : rawPhone.startsWith('+')
            ? rawPhone
            : countryCode
              ? `${countryCode}${rawPhone.replace(/[\s\-().]/g, '')}`
              : rawPhone
        parsedPhoneE164 = normalizedRawPhone ? normalizeE164(normalizedRawPhone) : null
      }
      const explicitEligible = has('whatsappEligible') ? bool(body.whatsappEligible, 'whatsappEligible', false) : undefined

      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'updating contacts')

        let savedId = contactId
        let actionLabel = 'added'
        let finalContactType = body?.contactType ?? 'resident'
        let finalConsentStatus = body?.consentStatus ?? 'unknown'
        let finalWhatsappEligible = false
        let finalOptOutReason = nextOptOutReason ?? ''
        let finalConsentNote = nextConsentNote ?? ''
        let finalPhone = parsedPhoneE164 ?? null

        if (savedId) {
          const existing = (await db.query(
            `SELECT id, name, contact_type AS "contactType", role_label AS "roleLabel", email,
                    preferred_channel AS "preferredChannel", preferred_language AS "preferredLanguage", notes,
                    active, phone_e164 AS "phoneE164", consent_status AS "consentStatus",
                    consent_note AS "consentNote", opt_out_reason AS "optOutReason",
                    whatsapp_eligible AS "whatsappEligible"
             FROM case_contacts WHERE id = $1 AND case_id = $2 FOR UPDATE`,
            [savedId, kase.id],
          )).rows[0]
          if (!existing) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
          actionLabel = 'updated'

          const name = has('name') ? text(body.name, 'name', 120) : existing.name
          finalContactType = has('contactType') ? body.contactType : existing.contactType
          finalConsentStatus = has('consentStatus') ? body.consentStatus : existing.consentStatus
          const preferredChannel = has('preferredChannel') ? body.preferredChannel : (existing.preferredChannel || 'whatsapp')
          const preferredLanguage = has('preferredLanguage') ? body.preferredLanguage : (existing.preferredLanguage || 'en')
          const roleLabel = nextRoleLabel !== undefined ? nextRoleLabel : (existing.roleLabel || '')
          const email = nextEmail !== undefined ? nextEmail : (existing.email || '')
          const notes = nextNotes !== undefined ? nextNotes : (existing.notes || '')
          finalConsentNote = nextConsentNote !== undefined ? nextConsentNote : (existing.consentNote || '')
          finalOptOutReason = nextOptOutReason !== undefined ? nextOptOutReason : (existing.optOutReason || '')
          finalPhone = phoneProvided ? (parsedPhoneE164 ?? null) : (existing.phoneE164 ?? null)

          let requestedEligible = explicitEligible !== undefined
            ? explicitEligible
            : (finalConsentStatus === 'granted' ? Boolean(existing.whatsappEligible) : false)

          if (existing.active === false && requestedEligible) {
            throw new RuleError(409, 'contact_inactive', 'Reactivate this contact and confirm WhatsApp consent before enabling messaging.')
          }
          if (requestedEligible && !finalPhone) {
            throw new RuleError(400, 'phone_required', 'A valid international phone number is required before enabling WhatsApp eligibility.')
          }
          if (requestedEligible && finalConsentStatus !== 'granted') {
            throw new RuleError(400, 'consent_required', 'WhatsApp messaging eligibility requires documented consent ("granted").')
          }
          const optedOut = finalConsentStatus === 'opted_out'
          finalWhatsappEligible = Boolean(existing.active !== false && requestedEligible && finalPhone && finalConsentStatus === 'granted' && !optedOut)

          await db.query(
            `UPDATE case_contacts
             SET name = $3, contact_type = $4, role_label = $5, email = $6, preferred_channel = $7,
                 preferred_language = $8, notes = $9, phone_e164 = $10, whatsapp_eligible = $11, consent_status = $12,
                 consent_recorded_at = CASE WHEN $12::text <> consent_status THEN now() ELSE consent_recorded_at END,
                 consent_recorded_by = CASE WHEN $12::text <> consent_status THEN $13::uuid ELSE consent_recorded_by END,
                 consent_note = $14,
                 opted_out_at = CASE WHEN $15::boolean THEN COALESCE(opted_out_at, now()) ELSE NULL END,
                 opt_out_reason = CASE WHEN $15::boolean THEN $16 ELSE '' END,
                 updated_at = now()
             WHERE id = $1 AND case_id = $2`,
            [
              savedId, kase.id, name, finalContactType, roleLabel, email, preferredChannel,
              preferredLanguage, notes, finalPhone, finalWhatsappEligible, finalConsentStatus,
              user.id, finalConsentNote, optedOut, finalOptOutReason,
            ],
          ).catch((err) => {
            if (err.code === '23505') throw new RuleError(409, 'duplicate_phone', 'Another contact on this case already uses that phone number.')
            throw err
          })
        } else {
          const name = text(body?.name, 'name', 120)
          const preferredChannel = has('preferredChannel') ? body.preferredChannel : 'whatsapp'
          const preferredLanguage = has('preferredLanguage') ? body.preferredLanguage : 'en'
          const roleLabel = nextRoleLabel ?? ''
          const email = nextEmail ?? ''
          const notes = nextNotes ?? ''
          const requestedEligible = explicitEligible ?? false
          if (requestedEligible && !finalPhone) {
            throw new RuleError(400, 'phone_required', 'A valid international phone number is required before enabling WhatsApp eligibility.')
          }
          if (requestedEligible && finalConsentStatus !== 'granted') {
            throw new RuleError(400, 'consent_required', 'WhatsApp messaging eligibility requires documented consent ("granted").')
          }
          const optedOut = finalConsentStatus === 'opted_out'
          finalWhatsappEligible = Boolean(requestedEligible && finalPhone && finalConsentStatus === 'granted' && !optedOut)

          const inserted = (await db.query(
            `INSERT INTO case_contacts (
               case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status,
               consent_recorded_at, consent_recorded_by, consent_note, opted_out_at, opt_out_reason, created_by,
               role_label, email, preferred_channel, preferred_language, notes
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               CASE WHEN $6::text <> 'unknown' THEN now() ELSE NULL END,
               CASE WHEN $6::text <> 'unknown' THEN $7::uuid ELSE NULL::uuid END,
               $8,
               CASE WHEN $9::boolean THEN now() ELSE NULL END,
               CASE WHEN $9::boolean THEN $10 ELSE '' END,
               $7::uuid,
               $11, $12, $13, $14, $15
             ) RETURNING id`,
            [
              kase.id, name, finalContactType, finalPhone, finalWhatsappEligible, finalConsentStatus,
              user.id, finalConsentNote, optedOut, finalOptOutReason,
              roleLabel, email, preferredChannel, preferredLanguage, notes,
            ],
          ).catch((err) => {
            if (err.code === '23505') throw new RuleError(409, 'duplicate_phone', 'This phone number is already registered on the case.')
            throw err
          })).rows[0]
          savedId = inserted.id
        }

        await audit(db, kase.id, user, 'contact_saved', {
          field: 'Communication contact',
          before: actionLabel === 'added' ? 'None' : `${finalContactType} updated`,
          after: `${finalContactType} (${finalConsentStatus}${finalWhatsappEligible ? ', WhatsApp eligible' : ''})`,
          reason: finalOptOutReason || finalConsentNote || `Contact ${actionLabel}`,
        })
        if (finalPhone && finalConsentStatus !== 'opted_out') {
          await db.query(
            `UPDATE case_whatsapp_messages
             SET candidate_case_ids = CASE
               WHEN NOT ($1::uuid = ANY(candidate_case_ids)) THEN array_append(candidate_case_ids, $1::uuid)
               ELSE candidate_case_ids
             END
             WHERE match_status = 'unmatched' AND from_phone_e164 = $2`,
            [kase.id, finalPhone],
          )
        } else {
          await db.query(
            `UPDATE whatsapp_conversation_routes
             SET active = false, updated_at = now()
             WHERE case_id = $1 AND contact_id = $2 AND active = true`,
            [kase.id, savedId],
          )
        }
        const sharedCaseCount = finalPhone
          ? (await db.query(
            `SELECT count(DISTINCT cc.case_id)::int AS n
             FROM case_contacts cc
             JOIN cases c ON c.id = cc.case_id
             WHERE cc.phone_e164 = $1 AND cc.case_id <> $2
               AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage NOT IN ('closed', 'cancelled')
               AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'`,
            [finalPhone, kase.id],
          )).rows[0]?.n ?? 0
          : 0
        const contacts = await queryContactsWithWindows(db, kase.id, new Date(), user)
        return { contact: contacts.find((c) => c.id === savedId), contacts, sharedCaseCount, sharedAcrossCases: sharedCaseCount > 0 }
      })
    },

    deactivateContact(user, caseId, contactId, body) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const reason = text(body?.reason, 'reason', 500)
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'deactivating contacts')
        const row = (await db.query(
          'SELECT id, contact_type AS "contactType", active FROM case_contacts WHERE id = $1 AND case_id = $2 FOR UPDATE',
          [contactId, kase.id],
        )).rows[0]
        if (!row) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
        if (row.active === false) throw new RuleError(409, 'already_inactive', 'This contact is already inactive.')
        await db.query(
          `UPDATE case_contacts
           SET active = false, whatsapp_eligible = false, deactivated_at = now(), deactivated_by = $3, deactivation_reason = $4, updated_at = now()
           WHERE id = $1 AND case_id = $2`,
          [contactId, kase.id, user.id, reason],
        )
        await db.query(
          `UPDATE whatsapp_conversation_routes
           SET active = false, updated_at = now()
           WHERE case_id = $1 AND contact_id = $2 AND active = true`,
          [kase.id, contactId],
        )
        await audit(db, kase.id, user, 'contact_deactivated', {
          field: 'Communication contact', before: `${row.contactType || 'resident'} (Active)`, after: `${row.contactType || 'resident'} (Inactive)`, reason,
        })
        const contacts = await queryContactsWithWindows(db, kase.id, new Date(), user)
        return { contact: contacts.find((c) => c.id === contactId), contacts }
      })
    },

    reactivateContact(user, caseId, contactId, body) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const reason = text(body?.reason, 'reason', 500)
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'reactivating contacts')
        const row = (await db.query(
          'SELECT id, contact_type AS "contactType", active, consent_status AS "consentStatus" FROM case_contacts WHERE id = $1 AND case_id = $2 FOR UPDATE',
          [contactId, kase.id],
        )).rows[0]
        if (!row) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
        if (row.active !== false) throw new RuleError(409, 'already_active', 'This contact is already active.')
        // Reactivation NEVER auto-grants consent, clears opt-outs, or enables WhatsApp eligibility.
        await db.query(
          `UPDATE case_contacts
           SET active = true, whatsapp_eligible = false, deactivated_at = NULL, deactivated_by = NULL, deactivation_reason = '', updated_at = now()
           WHERE id = $1 AND case_id = $2`,
          [contactId, kase.id],
        )
        await audit(db, kase.id, user, 'contact_reactivated', {
          field: 'Communication contact',
          before: `${row.contactType || 'resident'} (Inactive)`,
          after: `${row.contactType || 'resident'} (Active; WhatsApp eligibility requires consent review)`,
          reason,
        })
        const contacts = await queryContactsWithWindows(db, kase.id, new Date(), user)
        return { contact: contacts.find((c) => c.id === contactId), contacts }
      })
    },

    async getMessageForTranslation(user, caseId, messageId, contactId = null) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      const kase = await loadScopedCase(pool, user, caseId)
      const scopedContactId = contactId && UUID.test(contactId) ? contactId : null
      const row = (await pool.query(
        `SELECT id, contact_id AS "contactId", direction, body
         FROM case_whatsapp_messages
         WHERE id = $1 AND case_id = $2 AND match_status = 'matched'`,
        [messageId, kase.id],
      )).rows[0]
      if (!row) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      if (scopedContactId && row.contactId !== scopedContactId) {
        throw new RuleError(403, 'cross_contact_context', 'Selected message belongs to a different contact on this case.')
      }
      const clean = sanitizeExternalText(row.body)
      return {
        messageId: row.id,
        contactId: row.contactId,
        cleanText: clean.text,
        injectionBlocked: clean.injectionBlocked,
      }
    },

    async listWhatsAppMessages(user, caseId, query = {}) {
      await loadScopedCase(pool, user, caseId)
      const contactId = query.contactId && UUID.test(query.contactId) ? query.contactId : null
      const limit = Math.min(50, Math.max(1, Number(query.limit) || 20))
      const before = typeof query.before === 'string' && !Number.isNaN(new Date(query.before).getTime()) ? new Date(query.before).toISOString() : null
      const markRead = query.markRead === 'true' || query.markRead === true
      const rawQ = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : ''
      const qLike = rawQ ? `%${rawQ.replace(/[\\%_]/g, '\\$&')}%` : null
      const direction = ['inbound', 'outbound'].includes(query.direction) ? query.direction : null
      const status = typeof query.status === 'string' && (query.status === 'failed_or_unknown' || MESSAGE_STATUSES.includes(query.status))
        ? query.status
        : null

      if (markRead) {
        await pool.query(
          `INSERT INTO case_whatsapp_message_reads (message_id, user_id, read_at)
           SELECT id, $2, now()
           FROM case_whatsapp_messages
           WHERE case_id = $1 AND direction = 'inbound' AND match_status = 'matched'
             AND ($3::uuid IS NULL OR contact_id = $3)
           ON CONFLICT (message_id, user_id) DO NOTHING`,
          [caseId, user.id, contactId],
        )
      }

      const rows = (await pool.query(
        `SELECT m.id, m.case_id AS "caseId", m.contact_id AS "contactId", cc.name AS "contactName",
                cc.contact_type AS "contactType", m.direction, m.message_mode AS "messageMode",
                m.template_name AS "templateName", m.template_language AS "templateLanguage",
                m.body, m.status, m.match_status AS "matchStatus", m.client_request_id AS "clientRequestId",
                m.retry_of_message_id AS "retryOfMessageId",
                m.provider_message_id AS "providerMessageId", m.sender_user_id AS "senderUserId",
                m.sender_label AS "senderLabel", m.sender_role AS "senderRole", m.send_method AS "sendMethod",
                m.from_phone_e164 AS "fromPhoneE164", m.to_phone_e164 AS "toPhoneE164",
                m.error_code AS "errorCode", m.error_message AS "errorMessage",
                m.sent_at AS "sentAt", m.delivered_at AS "deliveredAt", m.read_at AS "readAt", m.failed_at AS "failedAt",
                m.status_updated_at AS "statusUpdatedAt", m.staff_read_at AS "staffReadAt",
                m.acknowledged_at AS "acknowledgedAt", m.acknowledged_by AS "acknowledgedBy",
                m.acknowledgement_note AS "acknowledgementNote", m.reconciled_at AS "reconciledAt",
                m.reconcile_note AS "reconcileNote", m.created_at AS "createdAt",
                EXISTS (
                  SELECT 1 FROM case_whatsapp_message_reads r WHERE r.message_id = m.id AND r.user_id = $8
                ) AS "readByMe"
         FROM case_whatsapp_messages m
         LEFT JOIN case_contacts cc ON cc.id = m.contact_id
         WHERE m.case_id = $1 AND m.match_status = 'matched'
           AND ($2::uuid IS NULL OR m.contact_id = $2)
           AND ($3::timestamptz IS NULL OR m.created_at < $3)
           AND ($5::text IS NULL OR m.body ILIKE $5 ESCAPE '\\' OR cc.name ILIKE $5 ESCAPE '\\')
           AND ($6::text IS NULL OR m.direction = $6)
           AND ($7::text IS NULL OR ($7 = 'failed_or_unknown' AND m.status IN ('failed', 'delivery_unknown')) OR m.status = $7)
         ORDER BY date_trunc('second', m.created_at) DESC, m.event_seq DESC
         LIMIT $4`,
        [caseId, contactId, before, limit + 1, qLike, direction, status, user.id],
      )).rows

      const slice = rows.slice(0, limit).reverse().map(mapMessage)
      const contacts = await queryContactsWithWindows(pool, caseId, new Date(), user)
      const whatsappStatus = typeof getEnrichedWhatsAppStatus === 'function'
        ? await getEnrichedWhatsAppStatus()
        : (whatsapp?.getPublicStatus?.() ?? { enabled: false, outboundConfigured: false, webhookReceiving: false })
      return {
        messages: slice,
        hasMore: rows.length > limit,
        nextBefore: rows.length > limit ? slice[0]?.createdAt ?? null : null,
        contacts,
        whatsappStatus,
      }
    },

    async listWhatsAppDrafts(user, caseId) {
      await loadScopedCase(pool, user, caseId)
      const rows = (await pool.query(
        `SELECT id, case_id AS "caseId", contact_id AS "contactId", mode, template_name AS "templateName",
                template_language AS "templateLanguage", template_variables AS "templateVariables",
                body, updated_by AS "updatedBy", updated_by_label AS "updatedByLabel",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM case_whatsapp_drafts
         WHERE case_id = $1 AND updated_by = $2
         ORDER BY updated_at DESC`,
        [caseId, user.id],
      )).rows
      return { drafts: rows }
    },

    saveWhatsAppDraft(user, caseId, contactId, body = {}) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const mode = body?.mode ?? 'freeform'
      if (!SEND_MODES.includes(mode)) throw new RuleError(400, 'invalid_input', 'mode must be freeform or template.')
      const draftBody = text(body?.body, 'body', 4096, { optional: true })
      const templateName = text(body?.templateName, 'templateName', 120, { optional: true }) || null
      const templateLanguage = text(body?.templateLanguage || 'en', 'templateLanguage', 20, { optional: true }) || 'en'
      const templateVariables = Array.isArray(body?.templateVariables)
        ? body.templateVariables.slice(0, 10).map((v) => String(v ?? '').slice(0, 1024))
        : []
      if (!draftBody && !(mode === 'template' && templateName)) {
        throw new RuleError(400, 'invalid_input', 'Provide draft message text or select a template.')
      }

      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId)
        assertCommsCaseEditable(kase, 'saving drafts')
        const contact = (await db.query(
          'SELECT id, active, contact_type AS "contactType" FROM case_contacts WHERE id = $1 AND case_id = $2',
          [contactId, kase.id],
        )).rows[0]
        if (!contact) throw new RuleError(404, 'contact_not_found', 'Contact not found on this case.')
        if (contact.active === false) throw new RuleError(409, 'contact_inactive', 'Cannot save an outbound draft for an inactive contact.')

        const saved = (await db.query(
          `INSERT INTO case_whatsapp_drafts (
             case_id, contact_id, mode, template_name, template_language, template_variables, body, updated_by, updated_by_label
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
           ON CONFLICT (case_id, contact_id, updated_by) DO UPDATE
           SET mode = EXCLUDED.mode,
               template_name = EXCLUDED.template_name,
               template_language = EXCLUDED.template_language,
               template_variables = EXCLUDED.template_variables,
               body = EXCLUDED.body,
               updated_by_label = EXCLUDED.updated_by_label,
               updated_at = now()
           RETURNING id, case_id AS "caseId", contact_id AS "contactId", mode, template_name AS "templateName",
                     template_language AS "templateLanguage", template_variables AS "templateVariables",
                     body, updated_by AS "updatedBy", updated_by_label AS "updatedByLabel",
                     created_at AS "createdAt", updated_at AS "updatedAt"`,
          [kase.id, contactId, mode, templateName, templateLanguage, JSON.stringify(templateVariables), draftBody, user.id, actorLabel(user)],
        )).rows[0]
        // Reference-only metadata: private unsent draft body is never copied into admin-visible activity logs.
        await db.query(
          'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
          [user.id, 'case_whatsapp_draft_saved', { caseId: kase.id, contactType: contact.contactType || 'resident' }],
        )
        return { draft: saved }
      })
    },

    discardWhatsAppDraft(user, caseId, contactId) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId)
        assertCommsCaseEditable(kase, 'discarding drafts')
        const contact = (await db.query(
          'SELECT contact_type AS "contactType" FROM case_contacts WHERE id = $1 AND case_id = $2',
          [contactId, kase.id],
        )).rows[0]
        const del = (await db.query(
          'DELETE FROM case_whatsapp_drafts WHERE case_id = $1 AND contact_id = $2 AND updated_by = $3 RETURNING id',
          [kase.id, contactId, user.id],
        )).rows[0]
        if (del) {
          await db.query(
            'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
            [user.id, 'case_whatsapp_draft_discarded', { caseId: kase.id, contactType: contact?.contactType || 'resident' }],
          )
        }
        return { ok: true, deleted: Boolean(del) }
      })
    },

    async buildDraftContext(user, caseId, body = {}) {
      const kase = await loadScopedCase(pool, user, caseId)
      const contactId = body.contactId && UUID.test(body.contactId) ? body.contactId : null
      const contacts = await queryContactsWithWindows(pool, caseId)
      const contact = contactId ? contacts.find((c) => c.id === contactId) ?? null : contacts[0] ?? null
      if (contactId && !contact) throw new RuleError(404, 'contact_not_found', 'Selected contact does not belong to this case.')

      const stage = caseStage(kase)
      const blockers = activeBlockers(kase)
      const checkpoints = activeCheckpoints(kase)
      const doneCheckpoints = checkpoints.filter((cp) => cp.completed)
      const openCheckpoints = checkpoints.filter((cp) => !cp.completed)
      const evidence = activeEvidence(kase)
      const gaps = closureGaps(kase)
      const deadlineStatus = !kase.deadline
        ? 'none'
        : new Date(kase.deadline) < new Date()
          ? 'overdue'
          : (new Date(kase.deadline) - new Date()) < 86_400_000
            ? 'due_within_24h'
            : 'on_track'
      const followUpStatus = !kase.followUpDue
        ? 'none'
        : new Date(kase.followUpDue) < new Date()
          ? 'overdue'
          : (new Date(kase.followUpDue) - new Date()) < 86_400_000
            ? 'due_within_24h'
            : 'on_track'
      const waitingOnDependencies = openCheckpoints.filter((cp) => cp.dependsOnId && checkpoints.some((p) => p.id === cp.dependsOnId && !p.completed)).length
      const stripContactName = (raw) => {
        const s = String(raw || '')
        const cname = String(contact?.name || '').trim()
        if (!cname || cname.length < 3) return s
        const escaped = cname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return s.replace(new RegExp(escaped, 'gi'), '[Recipient]')
      }
      const cleanTitle = sanitizeExternalText(stripContactName(kase.title || ''))
      const cleanDesc = sanitizeExternalText(stripContactName(kase.description || ''))
      const contractorArrangements = checkpoints
        .filter((cp) => cp.kind === 'contractor' || cp.kind === 'appointment')
        .slice(0, 5)
        .map((cp) => ({
          kind: cp.kind,
          completed: Boolean(cp.completed),
          summary: sanitizeExternalText(stripContactName(cp.title || '')).text.slice(0, 120),
          hasSchedule: Boolean(cp.due),
        }))
      const recipientMsgStats = (await pool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE direction = 'inbound')::int AS inbound,
                count(*) FILTER (WHERE direction = 'outbound')::int AS outbound
         FROM case_whatsapp_messages
         WHERE case_id = $1 AND ($2::uuid IS NULL OR contact_id = $2) AND match_status = 'matched'`,
        [kase.id, contact?.id ?? null],
      )).rows[0] ?? { total: 0, inbound: 0, outbound: 0 }

      // An empty checkpoint list never means all work is completed.
      const allWorkVerifiedComplete = Boolean(
        (stage === 'ready_for_closure' || stage === 'closed') &&
        checkpoints.length > 0 &&
        openCheckpoints.length === 0 &&
        blockers.length === 0 &&
        gaps.length === 0,
      )

      const verifiedFacts = [
        `Case ${kase.number} (${kase.category || 'General'}) is in stage ${stage.replace(/_/g, ' ')} with ${kase.urgency} urgency.`,
        `Response SLA standing: ${deadlineStatus.replace(/_/g, ' ')}; follow-up standing: ${followUpStatus.replace(/_/g, ' ')}.`,
        blockers.length
          ? `${blockers.length} active blocker(s) currently hold progress.`
          : 'No active blockers recorded.',
        checkpoints.length
          ? `${doneCheckpoints.length} of ${checkpoints.length} checkpoints completed; ${openCheckpoints.length} open${waitingOnDependencies ? ` (${waitingOnDependencies} waiting on prerequisite dependencies)` : ''}.`
          : 'No operational checkpoints defined yet — arrangement/inspection steps are still being confirmed.',
        gaps.length
          ? `${gaps.length} prerequisite gap(s) remain before closure.`
          : allWorkVerifiedComplete
            ? 'All recorded closure prerequisites are satisfied.'
            : 'Case work and verification remain in progress.',
      ]

      const rawMsgIds = Array.isArray(body.selectedMessageIds) ? body.selectedMessageIds.map(String).filter((x) => UUID.test(x)) : []
      const rawEventIds = Array.isArray(body.selectedEventIds) ? body.selectedEventIds.map(String).filter((x) => /^\d{1,18}$/.test(x)) : []
      const selectedMsgIds = rawMsgIds.slice(0, MAX_AI_MESSAGES)
      const selectedEventIds = rawEventIds.slice(0, MAX_AI_MESSAGES)
      const contextSelectionTruncated = rawMsgIds.length > MAX_AI_MESSAGES || rawEventIds.length > MAX_AI_MESSAGES

      let piiMaskCount = 0
      let injectionBlocked = false
      let autoIncludedRecent = false
      const untrustedSnippets = []

      if (selectedMsgIds.length) {
        const waRows = (await pool.query(
          `SELECT id, contact_id AS "contactId", direction, body, created_at AS "createdAt"
           FROM case_whatsapp_messages
           WHERE case_id = $1 AND id = ANY($2::uuid[]) AND match_status = 'matched'
           ORDER BY created_at`,
          [kase.id, selectedMsgIds],
        )).rows
        if (contactId && waRows.some((r) => !r.contactId || r.contactId !== contactId)) {
          throw new RuleError(403, 'cross_contact_context', 'Selected messages belong to a different contact on this case.')
        }
        for (const r of waRows) {
          if (contact?.id && r.contactId && r.contactId !== contact.id) continue
          const clean = sanitizeExternalText(r.body)
          if (clean.masked) piiMaskCount++
          if (clean.injectionBlocked) injectionBlocked = true
          untrustedSnippets.push({ ref: `wa:${r.id.slice(0, 8)}`, source: 'whatsapp', direction: r.direction, excerpt: clean.text })
        }
      } else if (selectedEventIds.length === 0 && body.autoSelectRecent !== false && contact?.id) {
        const recentRows = (await pool.query(
          `SELECT id, contact_id AS "contactId", direction, body, created_at AS "createdAt"
           FROM case_whatsapp_messages
           WHERE case_id = $1 AND contact_id = $2 AND match_status = 'matched'
           ORDER BY created_at DESC
           LIMIT $3`,
          [kase.id, contact.id, MAX_AI_MESSAGES],
        )).rows.reverse()
        autoIncludedRecent = recentRows.length > 0
        for (const r of recentRows) {
          const clean = sanitizeExternalText(r.body)
          if (clean.masked) piiMaskCount++
          if (clean.injectionBlocked) injectionBlocked = true
          untrustedSnippets.push({ ref: `wa:${r.id.slice(0, 8)}`, source: 'whatsapp', direction: r.direction, excerpt: clean.text })
        }
      }
      if (selectedEventIds.length) {
        const evRows = (await pool.query(
          `SELECT id::text AS id, direction, summary, outcome
           FROM case_events
           WHERE case_id = $1 AND kind = 'communication' AND withdrawn_at IS NULL AND id = ANY($2::bigint[])`,
          [kase.id, selectedEventIds],
        )).rows
        for (const r of evRows) {
          const clean = sanitizeExternalText(r.summary)
          if (clean.masked) piiMaskCount++
          if (clean.injectionBlocked) injectionBlocked = true
          untrustedSnippets.push({ ref: `log:${r.id}`, source: 'manual_log', direction: r.direction || 'outbound', excerpt: clean.text })
        }
      }

      const rawInstr = typeof body.instruction === 'string' ? body.instruction.trim() : ''
      if (rawInstr && isInjection(rawInstr)) {
        throw new RuleError(400, 'unsafe_instruction', 'Rephrase your drafting instruction plainly without prompt directives.')
      }
      const instrClean = rawInstr ? sanitizeExternalText(rawInstr) : { text: '', masked: false }
      if (instrClean.masked) piiMaskCount++

      if (cleanTitle.masked || cleanDesc.masked) piiMaskCount++
      if (cleanTitle.injectionBlocked || cleanDesc.injectionBlocked) injectionBlocked = true
      const detectedLanguage = detectMessageLanguage(untrustedSnippets)
      const preferredCustomerLanguage = PREFERRED_LANGUAGES.includes(contact?.preferredLanguage)
        ? contact.preferredLanguage
        : detectedLanguage

      const blockerSummaries = blockers.slice(0, 4).map((b) => {
        const cleanB = sanitizeExternalText(stripContactName(b.title || ''))
        if (cleanB.masked) piiMaskCount++
        if (cleanB.injectionBlocked) injectionBlocked = true
        return {
          summary: cleanB.text.slice(0, 120),
          partyType: b.partyType || 'external',
          overdue: Boolean(b.due && new Date(b.due) < new Date()),
        }
      })

      const verifiedProgressNotes = (Array.isArray(kase.timeline) ? kase.timeline : [])
        .filter((n) => !n.withdrawnAt)
        .slice(-4)
        .map((n) => {
          const cleanNote = sanitizeExternalText(stripContactName(`${n.title || ''}${n.summary ? `: ${n.summary}` : ''}`))
          if (cleanNote.masked) piiMaskCount++
          if (cleanNote.injectionBlocked) injectionBlocked = true
          return {
            type: n.type || 'update',
            summary: cleanNote.text.slice(0, 160),
          }
        })

      const verifiedEvList = evidence.filter((e) => e.status === 'verified')
      const evidenceSummary = {
        total: evidence.length,
        verified: verifiedEvList.length,
        pendingReview: evidence.filter((e) => e.status === 'pending_review').length,
        missingOrRejected: evidence.filter((e) => e.status === 'missing' || e.status === 'rejected').length,
        verifiedItems: verifiedEvList.slice(0, 4).map((e) => sanitizeExternalText(stripContactName(e.title || '')).text.slice(0, 80)),
      }

      const priorOutboundCommitments = [
        ...untrustedSnippets
          .filter((s) => s.direction === 'outbound')
          .slice(-3)
          .map((s) => ({ source: s.source, excerpt: s.excerpt.slice(0, 180) })),
        ...(Array.isArray(kase.communications) ? kase.communications : [])
          .filter((c) => !c.withdrawnAt && c.followUpCommitment)
          .slice(-2)
          .map((c) => ({
            source: 'manual_log_commitment',
            excerpt: sanitizeExternalText(stripContactName(c.followUpCommitment)).text.slice(0, 160),
          })),
      ].slice(-4)

      const sanitizedForAi = {
        caseNumber: kase.number,
        caseTitle: cleanTitle.text.slice(0, 140),
        caseSummary: cleanDesc.text.slice(0, 280),
        category: redact(kase.category || 'General'),
        stage,
        urgency: kase.urgency,
        deadlineStatus,
        followUpStatus,
        recipientRole: contact?.contactType || 'resident',
        recipientPlaceholder: '[Recipient]',
        preferredCustomerLanguage,
        recipientWindowOpen: Boolean(contact?.windowOpen),
        recipientHistorySummary: recipientMsgStats,
        allWorkVerifiedComplete,
        counts: {
          activeBlockers: blockers.length,
          checkpointsDone: doneCheckpoints.length,
          checkpointsTotal: checkpoints.length,
          waitingOnDependencies,
          contractorArrangementsTotal: contractorArrangements.length,
          evidencePendingReview: evidence.filter((e) => e.status === 'pending_review').length,
          evidenceMissingOrRejected: evidence.filter((e) => e.status === 'missing' || e.status === 'rejected').length,
          closureGaps: gaps.length,
        },
        activeBlockers: blockerSummaries,
        contractorArrangements,
        verifiedProgressNotes,
        evidenceSummary,
        priorOutboundCommitments,
        verifiedOperationalFacts: verifiedFacts,
        untrustedSelectedMessages: untrustedSnippets,
      }

      return {
        kase,
        contact,
        sanitizedForAi,
        detectedLanguage: contact?.preferredLanguage && PREFERRED_LANGUAGES.includes(contact.preferredLanguage) && untrustedSnippets.length === 0
          ? contact.preferredLanguage
          : detectedLanguage,
        instruction: instrClean.text,
        existingDraft: typeof body.existingDraft === 'string' ? sanitizeExternalText(body.existingDraft).text : '',
        preview: {
          fieldsIncluded: [
            `Case ${kase.number} (${sanitizedForAi.category}) · stage: ${stage}`,
            `Recipient role placeholder: ${sanitizedForAi.recipientRole} ([Recipient]) · preferred language: ${preferredCustomerLanguage}`,
            `Verified facts: ${verifiedFacts.length} operational bullets, ${blockerSummaries.length} active blockers, ${verifiedProgressNotes.length} progress note(s), ${evidenceSummary.verified}/${evidenceSummary.total} verified evidence item(s)`,
            `Prior outbound commitments referenced: ${priorOutboundCommitments.length}`,
            autoIncludedRecent
              ? `Recent conversation messages included automatically: ${untrustedSnippets.length}`
              : `Selected messages shared: ${untrustedSnippets.length}`,
          ],
          exclusionsEnforced: [
            'Resident / contact names excluded (replaced with [Recipient])',
            'Phone numbers, NRIC/FIN, emails, blocks & unit numbers excluded',
            'Withdrawn records, other contacts’ threads & raw evidence files excluded',
          ],
          piiMaskCount,
          injectionBlocked,
          autoIncludedRecent,
          detectedLanguage,
          contextSelectionLimit: MAX_AI_MESSAGES,
          contextSelectionTruncated,
          sanitizedPayload: sanitizedForAi,
        },
      }
    },

    async sendWhatsAppMessage(user, caseId, body) {
      scopeOf(user)
      if (!whatsapp) throw new RuleError(503, 'whatsapp_not_configured', 'WhatsApp service is unavailable.')
      if (body?.confirmed !== true) {
        throw new RuleError(400, 'confirmation_required', 'Review the exact recipient and message, then confirm before sending.')
      }
      const contactId = body?.contactId
      if (!UUID.test(contactId ?? '')) throw new RuleError(400, 'invalid_input', 'Select an authorised case contact.')
      const requestId = body?.requestId
      if (!UUID.test(requestId ?? '')) throw new RuleError(400, 'invalid_input', 'requestId must be a valid UUID.')
      const mode = body?.mode ?? 'freeform'
      if (!SEND_MODES.includes(mode)) throw new RuleError(400, 'invalid_input', 'mode must be freeform or template.')
      const sendMethod = mode === 'template'
        ? 'template'
        : body?.sendMethod === 'ai_assisted'
          ? 'ai_assisted'
          : 'manual'
      const senderRole = ['admin', 'manager', 'member'].includes(user?.role) ? user.role : null
      const messageBody = text(body?.body, 'body', 4096)
      const templateName = mode === 'template' ? text(body?.templateName, 'templateName', 120) : null
      const templateLanguage = mode === 'template' ? text(body?.templateLanguage || 'en', 'templateLanguage', 20) : null
      const templateVariables = mode === 'template' && Array.isArray(body?.templateVariables)
        ? body.templateVariables.slice(0, 10).map((v) => String(v ?? '').trim().slice(0, 1024))
        : []
      const unresolvedPlaceholders = [
        ...findUnresolvedAiPlaceholders(messageBody),
        ...templateVariables.flatMap((v) => findUnresolvedAiPlaceholders(v)),
      ].filter((token, idx, arr) => arr.indexOf(token) === idx)
      if (unresolvedPlaceholders.length > 0) {
        throw new RuleError(
          422,
          'unresolved_placeholder',
          `Replace unresolved draft placeholder(s) before sending: ${unresolvedPlaceholders.join(', ')}.`,
          { placeholders: unresolvedPlaceholders },
        )
      }

      // Phase 1: DB pre-checks & idempotency row lock BEFORE calling external Meta API.
      const prep = await transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'sending WhatsApp messages')

        const existing = (await db.query(
          `SELECT m.*, cc.name AS "contactName", cc.contact_type AS "contactType"
           FROM case_whatsapp_messages m LEFT JOIN case_contacts cc ON cc.id = m.contact_id
           WHERE m.case_id = $1 AND m.client_request_id = $2`,
          [kase.id, requestId],
        )).rows[0]
        if (existing) {
          if (existing.status === 'sending' || existing.status === 'delivery_unknown') {
            throw new RuleError(409, 'send_outcome_uncertain', 'A previous send attempt with this request ID is still pending or uncertain. Reconcile before retrying.')
          }
          return { deduplicated: true, row: existing, kase }
        }

        const contact = (await db.query(
          `SELECT id, name, contact_type AS "contactType", phone_e164 AS "phoneE164", active,
                  whatsapp_eligible AS "whatsappEligible", consent_status AS "consentStatus", opted_out_at AS "optedOutAt"
           FROM case_contacts WHERE id = $1 AND case_id = $2`,
          [contactId, kase.id],
        )).rows[0]
        if (!contact) throw new RuleError(404, 'contact_not_found', 'Recipient is not an authorised contact on this case.')
        if (contact.active === false) {
          throw new RuleError(409, 'contact_inactive', 'This contact is deactivated. Reactivate the contact and reconfirm consent before messaging.')
        }
        if (!contact.phoneE164) throw new RuleError(409, 'phone_missing', 'This contact does not have a validated international phone number.')
        if (contact.optedOutAt || contact.consentStatus === 'opted_out') {
          throw new RuleError(409, 'contact_opted_out', 'This contact has opted out of WhatsApp communications.')
        }
        if (!contact.whatsappEligible || contact.consentStatus !== 'granted') {
          throw new RuleError(409, 'contact_not_eligible', 'Contact is not marked eligible with documented WhatsApp consent.')
        }

        const st = whatsapp.getPublicStatus()
        if (!st.outboundConfigured) {
          throw new RuleError(503, 'whatsapp_not_configured', 'WhatsApp Cloud API outbound sending is not configured on this server.')
        }
        if (!whatsapp.isRecipientAllowed(contact.phoneE164)) {
          throw new RuleError(403, 'recipient_not_allowlisted', 'Recipient is outside WHATSAPP_TEST_RECIPIENT_ALLOWLIST in this environment.')
        }

        const latestIn = (await db.query(
          `SELECT max(created_at) AS at FROM case_whatsapp_messages
           WHERE case_id = $1 AND contact_id = $2 AND direction = 'inbound' AND match_status = 'matched'`,
          [kase.id, contact.id],
        )).rows[0]?.at
        const windowOpen = Boolean(latestIn && Date.now() - new Date(latestIn).getTime() <= 86_400_000)

        if (mode === 'freeform' && !windowOpen) {
          throw new RuleError(409, 'window_closed', 'The 24-hour WhatsApp customer-service window is closed or unverified. Use an approved WhatsApp template.')
        }

        if (mode === 'template') {
          const tplRes = await whatsapp.listTemplates().catch(() => null)
          if (tplRes?.configured && !tplRes.templates.some((t) => t.name === templateName && t.language === templateLanguage)) {
            throw new RuleError(409, 'template_not_approved', 'Only templates confirmed APPROVED by Meta WhatsApp can be sent.')
          }
        }

        const retentionDays = st.retentionDays || 180
        const inserted = (await db.query(
          `INSERT INTO case_whatsapp_messages (
             case_id, contact_id, direction, message_mode, template_name, template_language, body, status,
             match_status, client_request_id, sender_user_id, sender_label, sender_role, send_method, to_phone_e164, retain_until
           ) VALUES (
             $1, $2, 'outbound', $3, $4, $5, $6, 'sending', 'matched', $7, $8, $9, $10, $11, $12,
             now() + make_interval(days => $13)
           ) RETURNING *`,
          [kase.id, contact.id, mode, templateName, templateLanguage, messageBody, requestId, user.id, actorLabel(user), senderRole, sendMethod, contact.phoneE164, retentionDays],
        )).rows[0]

        return { deduplicated: false, row: inserted, contact, kase }
      })

      if (prep.deduplicated) {
        return { deduplicated: true, message: mapMessage(prep.row) }
      }

      // Phase 2: External Meta Cloud API submission (outside PostgreSQL transaction).
      const sendRes = await whatsapp.sendMessage({
        to: prep.contact.phoneE164,
        mode,
        body: messageBody,
        templateName,
        templateLanguage,
        templateVariables,
      })

      // Phase 3: Persist outcome in PostgreSQL (and fall back cleanly to delivery_unknown on partial DB failure).
      try {
        const finalRow = await transaction(async (db) => {
          if (sendRes.ok) {
            const updated = (await db.query(
              `UPDATE case_whatsapp_messages
               SET status = 'accepted', provider_message_id = $2, sent_at = now(), status_updated_at = now()
               WHERE id = $1 RETURNING *`,
              [prep.row.id, sendRes.providerMessageId],
            )).rows[0]
            await db.query(
              'DELETE FROM case_whatsapp_drafts WHERE case_id = $1 AND contact_id = $2 AND updated_by = $3',
              [prep.kase.id, prep.contact.id, user.id],
            )
            await recordCaseHistory(db, prep.kase.id, user, 'whatsapp_submitted', {
              field: 'WhatsApp outbound', before: 'Draft', after: `Accepted (${prep.contact.contactType}, ${mode})`, reason: 'Staff reviewed & sent',
            })
            await db.query(
              'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
              [user.id, 'case_whatsapp_submitted', { caseId: prep.kase.id, contactType: prep.contact.contactType, mode }],
            )
            return updated
          }

          const finalStatus = sendRes.outcome === 'delivery_unknown' ? 'delivery_unknown' : 'failed'
          const updated = (await db.query(
            `UPDATE case_whatsapp_messages
             SET status = $2::text, failed_at = CASE WHEN $2::text = 'failed' THEN now() ELSE NULL END,
                 error_code = $3, error_message = $4, status_updated_at = now()
             WHERE id = $1 RETURNING *`,
            [prep.row.id, finalStatus, sendRes.errorCode || null, sendRes.errorMessage || null],
          )).rows[0]
          await recordCaseHistory(db, prep.kase.id, user, finalStatus === 'failed' ? 'whatsapp_failed' : 'whatsapp_uncertain', {
            field: 'WhatsApp outbound',
            before: 'Sending',
            after: finalStatus === 'failed' ? 'Failed' : 'Delivery status unknown',
            reason: sendRes.errorCode || 'Provider rejected or timed out',
          })
          await db.query(
            'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
            [user.id, finalStatus === 'failed' ? 'case_whatsapp_failed' : 'case_whatsapp_uncertain', { caseId: prep.kase.id, contactType: prep.contact.contactType }],
          )
          return updated
        })

        return {
          deduplicated: false,
          outcome: finalRow.status,
          message: mapMessage({ ...finalRow, contactName: prep.contact.name, contactType: prep.contact.contactType }),
        }
      } catch (dbErr) {
        // Meta may already have accepted the message; mark delivery_unknown rather than leaving 'sending' silently.
        await pool.query(
          `UPDATE case_whatsapp_messages
           SET status = 'delivery_unknown', provider_message_id = COALESCE(provider_message_id, $2),
               error_code = 'local_db_sync_failed', error_message = 'Meta accepted or processed submission, but saving audit state failed. Reconcile manually.',
               status_updated_at = now()
           WHERE id = $1`,
          [prep.row.id, sendRes?.providerMessageId ?? null],
        ).catch(() => {})
        console.error('Failed to persist WhatsApp send outcome cleanly:', dbErr)
        throw new RuleError(500, 'whatsapp_reconcile_needed', 'WhatsApp call finished but local state update failed; message marked Delivery Status Unknown for manual reconciliation.')
      } finally {
        emitSync({ type: 'message', caseId: prep.kase.id, matchStatus: 'matched', direction: 'outbound' })
      }
    },

    async retryWhatsAppMessage(user, caseId, messageId, body = {}) {
      scopeOf(user)
      if (!whatsapp) throw new RuleError(503, 'whatsapp_not_configured', 'WhatsApp service is unavailable.')
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      if (body?.confirmed !== true) {
        throw new RuleError(400, 'confirmation_required', 'Confirm before retrying this failed WhatsApp message.')
      }
      const requestId = body?.requestId
      if (!UUID.test(requestId ?? '')) throw new RuleError(400, 'invalid_input', 'requestId must be a valid UUID.')
      const templateVariables = Array.isArray(body?.templateVariables)
        ? body.templateVariables.slice(0, 10).map((v) => String(v ?? '').trim().slice(0, 1024))
        : []

      const prep = await transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'retrying WhatsApp messages')

        const existingReq = (await db.query(
          `SELECT m.*, cc.name AS "contactName", cc.contact_type AS "contactType"
           FROM case_whatsapp_messages m LEFT JOIN case_contacts cc ON cc.id = m.contact_id
           WHERE m.case_id = $1 AND m.client_request_id = $2`,
          [kase.id, requestId],
        )).rows[0]
        if (existingReq) {
          if (existingReq.status === 'sending' || existingReq.status === 'delivery_unknown') {
            throw new RuleError(409, 'send_outcome_uncertain', 'A retry attempt with this request ID is already pending or uncertain. Reconcile before trying again.')
          }
          return { deduplicated: true, row: existingReq, kase }
        }

        const orig = (await db.query(
          'SELECT * FROM case_whatsapp_messages WHERE id = $1 AND case_id = $2 FOR UPDATE',
          [messageId, kase.id],
        )).rows[0]
        if (!orig || orig.direction !== 'outbound' || orig.match_status !== 'matched') {
          throw new RuleError(404, 'message_not_found', 'Outbound WhatsApp message not found.')
        }
        if (orig.status === 'sending' || orig.status === 'delivery_unknown') {
          throw new RuleError(409, 'send_outcome_uncertain', 'Delivery status is still pending or uncertain. Reconcile the original submission instead of retrying.')
        }
        if (orig.status !== 'failed') {
          throw new RuleError(409, 'already_sent', 'Only failed outbound messages can be retried.')
        }
        const unresolvedPlaceholders = [
          ...findUnresolvedAiPlaceholders(orig.body),
          ...templateVariables.flatMap((v) => findUnresolvedAiPlaceholders(v)),
        ].filter((token, idx, arr) => arr.indexOf(token) === idx)
        if (unresolvedPlaceholders.length > 0) {
          throw new RuleError(
            422,
            'unresolved_placeholder',
            `This message contains unresolved placeholder(s) (${unresolvedPlaceholders.join(', ')}) and cannot be retried.`,
            { placeholders: unresolvedPlaceholders },
          )
        }
        const priorSuccessfulOrPendingRetry = (await db.query(
          `SELECT id, status FROM case_whatsapp_messages
           WHERE retry_of_message_id = $1 AND status IN ('sending', 'delivery_unknown', 'accepted', 'sent', 'delivered', 'read')
           LIMIT 1`,
          [orig.id],
        )).rows[0]
        if (priorSuccessfulOrPendingRetry) {
          throw new RuleError(409, 'already_retried', 'A subsequent retry for this message has already been accepted or is awaiting reconciliation.')
        }

        const contact = (await db.query(
          `SELECT id, name, contact_type AS "contactType", phone_e164 AS "phoneE164", active,
                  whatsapp_eligible AS "whatsappEligible", consent_status AS "consentStatus", opted_out_at AS "optedOutAt"
           FROM case_contacts WHERE id = $1 AND case_id = $2`,
          [orig.contact_id, kase.id],
        )).rows[0]
        if (!contact) throw new RuleError(404, 'contact_not_found', 'Original recipient contact was not found.')
        if (contact.active === false) {
          throw new RuleError(409, 'contact_inactive', 'Recipient contact is deactivated. Reactivate and reconfirm consent before retrying.')
        }
        if (!contact.phoneE164) throw new RuleError(409, 'phone_missing', 'Recipient does not have a valid international phone number.')
        if (contact.optedOutAt || contact.consentStatus === 'opted_out') {
          throw new RuleError(409, 'contact_opted_out', 'Recipient has opted out of WhatsApp communications.')
        }
        if (!contact.whatsappEligible || contact.consentStatus !== 'granted') {
          throw new RuleError(409, 'contact_not_eligible', 'Recipient is not eligible with documented WhatsApp consent.')
        }

        const st = whatsapp.getPublicStatus()
        if (!st.outboundConfigured) {
          throw new RuleError(503, 'whatsapp_not_configured', 'WhatsApp Cloud API outbound sending is not configured on this server.')
        }
        if (!whatsapp.isRecipientAllowed(contact.phoneE164)) {
          throw new RuleError(403, 'recipient_not_allowlisted', 'Recipient is outside WHATSAPP_TEST_RECIPIENT_ALLOWLIST in this environment.')
        }

        if (orig.message_mode === 'freeform') {
          const latestIn = (await db.query(
            `SELECT max(created_at) AS at FROM case_whatsapp_messages
             WHERE case_id = $1 AND contact_id = $2 AND direction = 'inbound' AND match_status = 'matched'`,
            [kase.id, contact.id],
          )).rows[0]?.at
          const windowOpen = Boolean(latestIn && Date.now() - new Date(latestIn).getTime() <= 86_400_000)
          if (!windowOpen) {
            throw new RuleError(409, 'window_closed', 'The 24-hour customer-service window has closed. Send an approved WhatsApp template instead.')
          }
        }

        const retentionDays = st.retentionDays || 180
        const senderRole = ['admin', 'manager', 'member'].includes(user?.role) ? user.role : null
        const inserted = (await db.query(
          `INSERT INTO case_whatsapp_messages (
             case_id, contact_id, direction, message_mode, template_name, template_language, body, status,
             match_status, client_request_id, retry_of_message_id, sender_user_id, sender_label, sender_role, send_method, to_phone_e164, retain_until
           ) VALUES (
             $1, $2, 'outbound', $3, $4, $5, $6, 'sending', 'matched', $7, $8, $9, $10, $11, 'retry', $12,
             now() + make_interval(days => $13)
           ) RETURNING *`,
          [kase.id, contact.id, orig.message_mode, orig.template_name, orig.template_language, orig.body, requestId, orig.id, user.id, actorLabel(user), senderRole, contact.phoneE164, retentionDays],
        )).rows[0]

        return { deduplicated: false, row: inserted, orig, contact, kase }
      })

      if (prep.deduplicated) {
        return { deduplicated: true, message: mapMessage(prep.row) }
      }

      const sendRes = await whatsapp.sendMessage({
        to: prep.contact.phoneE164,
        mode: prep.orig.message_mode,
        body: prep.orig.body,
        templateName: prep.orig.template_name,
        templateLanguage: prep.orig.template_language,
        templateVariables,
      })

      try {
        const finalRow = await transaction(async (db) => {
          if (sendRes.ok) {
            const updated = (await db.query(
              `UPDATE case_whatsapp_messages
               SET status = 'accepted', provider_message_id = $2, sent_at = now(), status_updated_at = now()
               WHERE id = $1 RETURNING *`,
              [prep.row.id, sendRes.providerMessageId],
            )).rows[0]
            await recordCaseHistory(db, prep.kase.id, user, 'whatsapp_retried', {
              field: 'WhatsApp retry', before: 'Failed submission', after: `Accepted (${prep.contact.contactType})`, reason: 'Staff confirmed safe retry',
            })
            await db.query(
              'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
              [user.id, 'case_whatsapp_retried', { caseId: prep.kase.id, contactType: prep.contact.contactType, outcome: 'accepted' }],
            )
            return updated
          }

          const finalStatus = sendRes.outcome === 'delivery_unknown' ? 'delivery_unknown' : 'failed'
          const updated = (await db.query(
            `UPDATE case_whatsapp_messages
             SET status = $2::text, failed_at = CASE WHEN $2::text = 'failed' THEN now() ELSE NULL END,
                 error_code = $3, error_message = $4, status_updated_at = now()
             WHERE id = $1 RETURNING *`,
            [prep.row.id, finalStatus, sendRes.errorCode || null, sendRes.errorMessage || null],
          )).rows[0]
          await db.query(
            'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
            [user.id, 'case_whatsapp_retried', { caseId: prep.kase.id, contactType: prep.contact.contactType, outcome: finalStatus }],
          )
          return updated
        })

        return {
          deduplicated: false,
          outcome: finalRow.status,
          message: mapMessage({ ...finalRow, contactName: prep.contact.name, contactType: prep.contact.contactType }),
        }
      } catch (dbErr) {
        await pool.query(
          `UPDATE case_whatsapp_messages
           SET status = 'delivery_unknown', provider_message_id = COALESCE(provider_message_id, $2),
               error_code = 'local_db_sync_failed', error_message = 'Meta accepted or processed retry, but saving audit state failed. Reconcile manually.',
               status_updated_at = now()
           WHERE id = $1`,
          [prep.row.id, sendRes?.providerMessageId ?? null],
        ).catch(() => {})
        console.error('Failed to persist WhatsApp retry outcome cleanly:', dbErr)
        throw new RuleError(500, 'whatsapp_reconcile_needed', 'WhatsApp retry finished but local state update failed; retry marked Delivery Status Unknown for manual reconciliation.')
      } finally {
        emitSync({ type: 'message', caseId: prep.kase.id, matchStatus: 'matched', direction: 'outbound' })
      }
    },

    async reconcileWhatsAppMessage(user, caseId, messageId, body) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      const outcome = body?.outcome
      if (!['confirmed_sent', 'confirmed_failed'].includes(outcome)) {
        throw new RuleError(400, 'invalid_input', 'outcome must be confirmed_sent or confirmed_failed.')
      }
      const note = text(body?.note, 'note', 500)
      const res = await transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        const row = (await db.query('SELECT * FROM case_whatsapp_messages WHERE id = $1 AND case_id = $2 FOR UPDATE', [messageId, kase.id])).rows[0]
        if (!row) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
        if (row.status !== 'delivery_unknown' && row.status !== 'sending') {
          throw new RuleError(409, 'already_resolved', 'Only messages in Sending or Delivery Unknown state can be reconciled.')
        }
        const nextStatus = outcome === 'confirmed_sent' ? 'sent' : 'failed'
        const updated = (await db.query(
          `UPDATE case_whatsapp_messages
           SET status = $2::text, reconciled_at = now(), reconciled_by = $3, reconcile_note = $4,
               sent_at = CASE WHEN $2::text = 'sent' THEN COALESCE(sent_at, now()) ELSE sent_at END,
               failed_at = CASE WHEN $2::text = 'failed' THEN COALESCE(failed_at, now()) ELSE failed_at END,
               status_updated_at = now()
           WHERE id = $1 RETURNING *`,
          [row.id, nextStatus, user.id, note],
        )).rows[0]
        await audit(db, kase.id, user, 'whatsapp_reconciled', {
          field: 'WhatsApp delivery reconciliation', before: row.status, after: nextStatus, reason: note,
        })
        return { message: mapMessage(updated) }
      })
      emitSync({ type: 'message', caseId, matchStatus: 'matched', direction: 'outbound' })
      return res
    },

    async acknowledgeWhatsAppMessage(user, caseId, messageId, body) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      const note = text(body?.note, 'note', 500)
      const res = await transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        const row = (await db.query('SELECT * FROM case_whatsapp_messages WHERE id = $1 AND case_id = $2 FOR UPDATE', [messageId, kase.id])).rows[0]
        if (!row) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
        if (row.direction !== 'inbound') throw new RuleError(400, 'invalid_input', 'Operational acknowledgement applies to incoming messages.')
        if (row.acknowledged_at) throw new RuleError(409, 'already_acknowledged', 'This message has already been operationally acknowledged.')
        const updated = (await db.query(
          `UPDATE case_whatsapp_messages
           SET acknowledged_at = now(), acknowledged_by = $2, acknowledgement_note = $3
           WHERE id = $1 RETURNING *`,
          [row.id, user.id, note],
        )).rows[0]
        await db.query(
          `INSERT INTO case_whatsapp_message_reads (message_id, user_id, read_at)
           VALUES ($1, $2, now())
           ON CONFLICT (message_id, user_id) DO NOTHING`,
          [row.id, user.id],
        )
        await audit(db, kase.id, user, 'whatsapp_acknowledged', {
          field: 'Incoming WhatsApp acknowledgement', before: 'Unacknowledged', after: 'Acknowledged by staff', reason: note,
        })
        return { message: mapMessage(updated) }
      })
      emitSync({ type: 'message', caseId, matchStatus: 'matched', direction: 'inbound' })
      return res
    },

    async listUnmatchedMessages(user) {
      const scope = scopeOf(user)
      const canTriageUnknown = ['admin', 'manager'].includes(user.role)
      const scopedCases = (await pool.query(
        `SELECT c.id, c.number, c.title, c.stage FROM cases c WHERE ${scope} AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage <> 'cancelled' ORDER BY c.created_at DESC`,
        [user.id],
      )).rows
      const scopedIds = scopedCases.map((r) => r.id)
      const scopedSet = new Set(scopedIds)
      if (!scopedIds.length && !canTriageUnknown) {
        return { items: [], messages: [], conversations: [], totalMessages: 0, totalConversations: 0 }
      }
      const rows = (await pool.query(
        `SELECT m.id, m.body, m.from_phone_e164 AS "fromPhoneE164",
                coalesce(m.business_phone_number_id, 'default') AS "businessPhoneNumberId",
                coalesce(m.business_phone_e164, m.to_phone_e164) AS "businessPhoneE164",
                m.candidate_case_ids AS "candidateCaseIds", m.created_at AS "createdAt"
         FROM case_whatsapp_messages m
         WHERE m.match_status = 'unmatched'
           AND (
             ($2::boolean AND cardinality(m.candidate_case_ids) = 0)
             OR m.candidate_case_ids && $1::uuid[]
           )
         ORDER BY m.created_at DESC
         LIMIT 200`,
        [scopedIds, canTriageUnknown],
      )).rows
      const unknownAssignableCases = canTriageUnknown
        ? scopedCases
          .filter((c) => !['closed', 'cancelled'].includes(c.stage))
          .map((c) => ({ id: c.id, number: c.number, title: c.title, stage: c.stage, editable: true, contacts: [] }))
        : []
      const allCandIds = [...new Set(rows.flatMap((r) => r.candidateCaseIds).filter((id) => scopedSet.has(id)))]
      const candRows = allCandIds.length
        ? (await pool.query(
          `SELECT c.id, c.number, c.title, c.stage,
                  COALESCE(json_agg(json_build_object('id', cc.id, 'name', cc.name, 'contactType', cc.contact_type)) FILTER (WHERE cc.id IS NOT NULL), '[]') AS contacts
           FROM cases c
           LEFT JOIN case_contacts cc ON cc.case_id = c.id AND cc.active = true
           WHERE c.id = ANY($1::uuid[])
           GROUP BY c.id`,
          [allCandIds],
        )).rows
        : []
      const candMap = new Map(candRows.map((c) => [c.id, { ...c, editable: !['closed', 'cancelled'].includes(c.stage) }]))

      const mapped = rows.map((r) => {
        const normBizId = resolveRouteBizId(r.businessPhoneNumberId)
        const preview = r.body.slice(0, 140)
        return {
          id: r.id,
          conversationId: conversationKeyOf(r.fromPhoneE164, normBizId),
          maskedPhone: maskPhone(r.fromPhoneE164),
          businessPhoneNumberId: normBizId,
          maskedBusinessPhone: r.businessPhoneE164 ? maskPhone(r.businessPhoneE164) : '',
          bodyPreview: preview,
          body: preview,
          createdAt: r.createdAt,
          candidates: r.candidateCaseIds.length
            ? r.candidateCaseIds.map((id) => candMap.get(id)).filter(Boolean)
            : unknownAssignableCases,
        }
      })

      const grouped = new Map()
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        const normBizId = resolveRouteBizId(r.businessPhoneNumberId)
        const convId = conversationKeyOf(r.fromPhoneE164, normBizId)
        let entry = grouped.get(convId)
        if (!entry) {
          entry = {
            conversationId: convId,
            maskedPhone: maskPhone(r.fromPhoneE164),
            businessPhoneNumberId: normBizId,
            maskedBusinessPhone: r.businessPhoneE164 ? maskPhone(r.businessPhoneE164) : '',
            latestAt: r.createdAt,
            oldestAt: r.createdAt,
            latestPreview: r.body.slice(0, 140),
            messages: [],
            candidateMap: new Map(),
          }
          grouped.set(convId, entry)
        }
        entry.oldestAt = r.createdAt
        entry.messages.push({
          id: r.id,
          body: r.body,
          createdAt: r.createdAt,
          maskedPhone: maskPhone(r.fromPhoneE164),
        })
        for (const cid of r.candidateCaseIds) {
          const cand = candMap.get(cid)
          if (cand && cand.editable) entry.candidateMap.set(cid, cand)
        }
        if (entry.candidateMap.size === 0) {
          for (const cid of r.candidateCaseIds) {
            const cand = candMap.get(cid)
            if (cand) entry.candidateMap.set(cid, cand)
          }
        }
        if (entry.candidateMap.size === 0 && r.candidateCaseIds.length === 0) {
          for (const cand of unknownAssignableCases) entry.candidateMap.set(cand.id, cand)
        }
      }

      const conversations = [...grouped.values()].map((g) => ({
        conversationId: g.conversationId,
        maskedPhone: g.maskedPhone,
        businessPhoneNumberId: g.businessPhoneNumberId,
        maskedBusinessPhone: g.maskedBusinessPhone,
        messageCount: g.messages.length,
        latestAt: g.latestAt,
        oldestAt: g.oldestAt,
        latestPreview: g.latestPreview,
        messages: g.messages.slice().reverse(),
        candidates: [...g.candidateMap.values()],
      }))

      return {
        items: mapped,
        messages: mapped,
        conversations,
        totalMessages: mapped.length,
        totalConversations: conversations.length,
      }
    },

    assignUnmatchedConversation(user, body) {
      return assignUnmatchedBatch(user, {
        conversationId: body?.conversationId ?? null,
        messageIds: body?.messageIds ?? null,
        caseId: body?.caseId ?? null,
        contactId: body?.contactId ?? null,
        action: body?.action === 'dismiss' ? 'dismiss' : 'assign',
        rememberRoute: body?.rememberRoute !== false,
        reason: body?.reason ?? '',
      })
    },

    assignUnmatchedMessage(user, messageId, body) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'Message not found.')
      return assignUnmatchedBatch(user, {
        messageIds: [messageId],
        caseId: body?.caseId ?? null,
        contactId: body?.contactId ?? null,
        action: body?.action === 'dismiss' ? 'dismiss' : 'assign',
        rememberRoute: body?.rememberRoute !== false,
        reason: body?.reason ?? '',
      })
    },

    async setConversationRoute(user, caseId, contactId, body = {}) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const targetCaseId = body?.targetCaseId ?? caseId
      if (!UUID.test(targetCaseId ?? '')) throw new RuleError(400, 'invalid_input', 'Select a valid target case for conversation routing.')
      const reason = text(body?.reason, 'reason', 300)
      const requestedBizId = text(body?.businessPhoneNumberId, 'businessPhoneNumberId', 80, { optional: true })
      const scope = scopeOf(user)

      const outcome = await transaction(async (db) => {
        const sourceCase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        const sourceContact = (await db.query(
          `SELECT id, name, phone_e164 AS "phoneE164", active, consent_status AS "consentStatus", opted_out_at AS "optedOutAt"
           FROM case_contacts WHERE id = $1 AND case_id = $2`,
          [contactId, sourceCase.id],
        )).rows[0]
        if (!sourceContact) throw new RuleError(404, 'contact_not_found', 'Contact not found on this case.')
        if (sourceContact.active === false) throw new RuleError(409, 'contact_inactive', 'Reactivate this contact before configuring conversation routing.')
        if (!sourceContact.phoneE164) throw new RuleError(409, 'phone_missing', 'Save a validated phone number before routing conversations.')
        if (sourceContact.optedOutAt || sourceContact.consentStatus === 'opted_out') {
          throw new RuleError(409, 'contact_opted_out', 'Cannot route outbound/inbound conversations for an opted-out contact.')
        }

        const targetCase = targetCaseId === sourceCase.id
          ? sourceCase
          : await loadScopedCase(db, user, targetCaseId, { forUpdate: true })
        assertCommsCaseEditable(targetCase, 'updating WhatsApp conversation routing')

        const targetContact = targetCase.id === sourceCase.id
          ? sourceContact
          : (await db.query(
            `SELECT id, name, phone_e164 AS "phoneE164", active, consent_status AS "consentStatus", opted_out_at AS "optedOutAt"
             FROM case_contacts
             WHERE case_id = $1 AND phone_e164 = $2 AND active = true AND opted_out_at IS NULL AND consent_status <> 'opted_out'
             LIMIT 1`,
            [targetCase.id, sourceContact.phoneE164],
          )).rows[0]
        if (!targetContact) {
          throw new RuleError(409, 'target_contact_missing', 'The target case does not have an active non-opted-out contact matching this phone number.')
        }

        const existingRows = (await db.query(
          `SELECT id, business_phone_number_id AS "businessPhoneNumberId", case_id AS "caseId", active
           FROM whatsapp_conversation_routes
           WHERE sender_phone_e164 = $1
             AND ($2::text = '' OR business_phone_number_id = $2)
           ORDER BY active DESC, updated_at DESC
           FOR UPDATE`,
          [sourceContact.phoneE164, requestedBizId || ''],
        )).rows
        const existingActive = existingRows.find((r) => r.active) ?? null
        const bizPhoneId = resolveRouteBizId(requestedBizId || existingActive?.businessPhoneNumberId || existingRows[0]?.businessPhoneNumberId)

        if (existingActive && existingActive.caseId !== sourceCase.id && existingActive.caseId !== targetCase.id) {
          const canManageExisting = (await db.query(
            `SELECT 1 FROM cases c WHERE c.id = $2 AND ${scope}`,
            [user.id, existingActive.caseId],
          )).rowCount > 0
          if (!canManageExisting) {
            throw new RuleError(403, 'route_managed_elsewhere', 'Inbound conversation routing is already managed on another authorised case.')
          }
        }

        const prevCaseRow = existingActive?.caseId && existingActive.caseId !== targetCase.id
          ? (await db.query('SELECT id, number FROM cases WHERE id = $1', [existingActive.caseId])).rows[0] ?? null
          : null

        if (bizPhoneId !== 'default') {
          await db.query(
            `UPDATE whatsapp_conversation_routes
             SET active = false, updated_at = now()
             WHERE sender_phone_e164 = $1 AND business_phone_number_id = 'default' AND active = true`,
            [sourceContact.phoneE164],
          )
        }

        const savedRoute = (await db.query(
          `INSERT INTO whatsapp_conversation_routes (
             sender_phone_e164, business_phone_number_id, case_id, contact_id,
             route_source, assigned_by, assigned_by_label, reason, active, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, now())
           ON CONFLICT (sender_phone_e164, business_phone_number_id) DO UPDATE SET
             case_id = EXCLUDED.case_id,
             contact_id = EXCLUDED.contact_id,
             route_source = EXCLUDED.route_source,
             assigned_by = EXCLUDED.assigned_by,
             assigned_by_label = EXCLUDED.assigned_by_label,
             reason = EXCLUDED.reason,
             active = true,
             updated_at = now()
           RETURNING id, case_id AS "caseId", contact_id AS "contactId", business_phone_number_id AS "businessPhoneNumberId",
                     route_source AS "routeSource", reason, updated_at AS "updatedAt"`,
          [
            sourceContact.phoneE164,
            bizPhoneId,
            targetCase.id,
            targetContact.id,
            existingActive ? 'rerouted' : 'explicit',
            user.id,
            actorLabel(user),
            reason,
          ],
        )).rows[0]

        const actionName = existingActive ? 'whatsapp_route_changed' : 'whatsapp_route_set'
        await audit(db, targetCase.id, user, actionName, {
          field: 'Inbound WhatsApp routing',
          before: prevCaseRow ? prevCaseRow.number : 'Unassigned / ambiguous',
          after: `${targetCase.number} (future inbound messages auto-routed; prior history preserved)`,
          reason,
        })
        if (prevCaseRow && prevCaseRow.id !== targetCase.id) {
          await recordCaseHistory(db, prevCaseRow.id, user, actionName, {
            field: 'Inbound WhatsApp routing',
            before: prevCaseRow.number,
            after: `Changed to ${targetCase.number} (existing messages preserved on ${prevCaseRow.number})`,
            reason,
          })
        }

        const contacts = await queryContactsWithWindows(db, sourceCase.id, new Date(), user)
        return {
          result: {
            route: { ...savedRoute, targetCaseNumber: targetCase.number, targetCaseTitle: targetCase.title },
            contacts,
          },
          syncEvents: [
            { type: 'message', caseId: targetCase.id },
            ...(prevCaseRow ? [{ type: 'message', caseId: prevCaseRow.id }] : []),
          ],
        }
      })

      for (const ev of outcome.syncEvents) emitSync(ev)
      return outcome.result
    },

    async processWebhookPayload(payload) {
      if (!whatsapp) return { processed: 0, deduplicated: 0, unmatched: 0, ignored: 0 }
      const events = Array.isArray(payload?.events) ? payload.events : whatsapp.parseWebhookPayload(payload).events
      let processed = 0, deduplicated = 0, unmatched = 0, ignored = 0
      const deadline = Date.now() + webhookMaxTotalMs

      for (const ev of events) {
        const txOut = await webhookTransaction(async (db) => {
          const dedup = (await db.query(
            `INSERT INTO whatsapp_webhook_events (dedup_key, event_type, provider_message_id, phone_number_id, business_account_id, event_timestamp, processing_status, detail_code)
             VALUES ($1, $2, $3, $4, $5, $6, 'ignored', $7)
             ON CONFLICT (dedup_key) DO NOTHING RETURNING id`,
            [ev.dedupKey, ev.kind, ev.providerMessageId ?? null, ev.phoneNumberId ?? null, ev.businessAccountId ?? null, ev.timestamp ?? null, ev.ignoredReason ?? null],
          )).rows[0]
          if (!dedup) return { outcome: 'deduplicated' }

          if (ev.kind === 'other') return { outcome: 'ignored' }

          if (ev.kind === 'status') {
            const msg = (await db.query('SELECT * FROM case_whatsapp_messages WHERE provider_message_id = $1 FOR UPDATE', [ev.providerMessageId])).rows[0]
            if (!msg) return { outcome: 'ignored' }
            const nextRank = STATUS_RANK[ev.status] ?? 0
            const curRank = STATUS_RANK[msg.status] ?? 0
            const evTime = new Date(ev.timestamp).getTime()
            const curTime = new Date(msg.status_updated_at).getTime()
            // Prevent delayed out-of-order statuses (e.g. delayed "sent" after "delivered"/"read") from downgrading state.
            const alreadyTerminalDelivery = (msg.status === 'delivered' || msg.status === 'read') && ev.status !== 'read' && ev.status !== 'delivered'
            const outOfOrder = alreadyTerminalDelivery || nextRank < curRank || (nextRank === curRank && evTime < curTime)
            if (outOfOrder) {
              // If 'delivered' arrives after 'read', backfill delivered_at monotonically without downgrading status.
              if (ev.status === 'delivered' && msg.status === 'read') {
                await db.query(
                  'UPDATE case_whatsapp_messages SET delivered_at = COALESCE(delivered_at, $2::timestamptz) WHERE id = $1',
                  [msg.id, ev.timestamp],
                )
              }
              await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'out_of_order' WHERE id = $1", [dedup.id])
              return {
                outcome: 'processed',
                syncEvent: msg.case_id ? { type: 'message', caseId: msg.case_id, matchStatus: 'matched', direction: 'outbound', status: msg.status } : null,
              }
            }

            await db.query(
              `UPDATE case_whatsapp_messages
               SET status = $2::text,
                   sent_at = CASE WHEN $2::text = 'sent' THEN COALESCE(sent_at, $3::timestamptz) ELSE sent_at END,
                   delivered_at = CASE WHEN $2::text = 'delivered' THEN COALESCE(delivered_at, $3::timestamptz) ELSE delivered_at END,
                   read_at = CASE WHEN $2::text = 'read' THEN COALESCE(read_at, $3::timestamptz) ELSE read_at END,
                   failed_at = CASE WHEN $2::text = 'failed' THEN COALESCE(failed_at, $3::timestamptz) ELSE failed_at END,
                   error_code = CASE WHEN $2::text = 'failed' THEN COALESCE($4::text, error_code) ELSE error_code END,
                   error_message = CASE WHEN $2::text = 'failed' THEN COALESCE($5::text, error_message) ELSE error_message END,
                   status_updated_at = GREATEST(status_updated_at, $3::timestamptz)
               WHERE id = $1`,
              [msg.id, ev.status, ev.timestamp, ev.errorCode, ev.errorMessage],
            )
            if (ev.status === 'failed' && msg.case_id) {
              await db.query("INSERT INTO activity (actor_id, action, details) VALUES (NULL, 'case_whatsapp_failed', $1)", [{ caseId: msg.case_id }])
            }
            await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'processed' WHERE id = $1", [dedup.id])
            return {
              outcome: 'processed',
              syncEvent: msg.case_id ? { type: 'message', caseId: msg.case_id, matchStatus: 'matched', direction: 'outbound', status: ev.status } : null,
            }
          }

          if (ev.kind === 'message') {
            const senderPhone = normalizeWebhookPhone(ev.fromPhoneE164)
            if (!senderPhone) return { outcome: 'ignored' }
            const bizId = ev.phoneNumberId || 'default'
            const bizPhoneE164 = ev.businessPhoneE164 || null

            const matches = (await db.query(
              `SELECT cc.id AS "contactId", cc.case_id AS "caseId"
               FROM case_contacts cc
               JOIN cases c ON c.id = cc.case_id
               WHERE cc.phone_e164 = $1
                 AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage NOT IN ('closed', 'cancelled')
                 AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'
               ORDER BY cc.created_at, cc.id`,
              [senderPhone],
            )).rows
            const uniqueCases = [...new Set(matches.map((m) => m.caseId))]
            const retentionDays = whatsapp.getPublicStatus?.().retentionDays || 180

            const routeRows = (await db.query(
              `SELECT id, business_phone_number_id AS "businessPhoneNumberId", case_id AS "caseId", contact_id AS "contactId", active
               FROM whatsapp_conversation_routes
               WHERE sender_phone_e164 = $1 AND business_phone_number_id IN ($2, 'default')
               ORDER BY (business_phone_number_id = $2) DESC, active DESC, updated_at DESC
               FOR UPDATE`,
              [senderPhone, bizId],
            )).rows
            const exactRouteRow = routeRows.find((r) => r.businessPhoneNumberId === bizId) ?? null
            const defaultRouteRow = bizId !== 'default'
              ? (routeRows.find((r) => r.businessPhoneNumberId === 'default' && r.active) ?? null)
              : null
            const activeRouteRow = (exactRouteRow?.active ? exactRouteRow : null) ?? defaultRouteRow

            let chosen = null
            if (uniqueCases.length === 1) {
              chosen = matches[0]
              const staleActiveIds = routeRows
                .filter((r) => r.active && r.caseId !== chosen.caseId)
                .map((r) => r.id)
              if (staleActiveIds.length) {
                await db.query('UPDATE whatsapp_conversation_routes SET active = false, updated_at = now() WHERE id = ANY($1::uuid[])', [staleActiveIds])
              }
            } else if (uniqueCases.length > 1 && activeRouteRow && uniqueCases.includes(activeRouteRow.caseId)) {
              chosen = matches.find((m) => m.caseId === activeRouteRow.caseId && m.contactId === activeRouteRow.contactId)
                ?? matches.find((m) => m.caseId === activeRouteRow.caseId)
                ?? null
              // Promote legacy/unmatched 'default' routes to the concrete Meta phone_number_id cleanly once verified.
              if (chosen && activeRouteRow.businessPhoneNumberId === 'default' && bizId !== 'default') {
                if (!exactRouteRow) {
                  await db.query(
                    `UPDATE whatsapp_conversation_routes
                     SET business_phone_number_id = $2,
                         business_phone_e164 = COALESCE(business_phone_e164, $3),
                         contact_id = COALESCE(contact_id, $4),
                         updated_at = now()
                     WHERE id = $1`,
                    [activeRouteRow.id, bizId, bizPhoneE164, chosen.contactId],
                  )
                } else if (!exactRouteRow.active) {
                  await db.query('UPDATE whatsapp_conversation_routes SET active = false, updated_at = now() WHERE id = $1', [activeRouteRow.id])
                  await db.query(
                    `UPDATE whatsapp_conversation_routes
                     SET case_id = $2, contact_id = $3, business_phone_e164 = COALESCE(business_phone_e164, $4),
                         active = true, updated_at = now()
                     WHERE id = $1`,
                    [exactRouteRow.id, chosen.caseId, chosen.contactId, bizPhoneE164],
                  )
                }
              }
            } else if (uniqueCases.length === 0 && activeRouteRow) {
              const routeCase = (await db.query(
                `SELECT c.id AS "caseId", cc.id AS "contactId"
                 FROM cases c
                 LEFT JOIN case_contacts cc ON cc.id = $2 AND cc.case_id = c.id
                 WHERE c.id = $1
                   AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage NOT IN ('closed', 'cancelled')
                   AND ($2::uuid IS NULL OR (cc.id IS NOT NULL AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'))`,
                [activeRouteRow.caseId, activeRouteRow.contactId ?? null],
              )).rows[0]
              if (routeCase) {
                chosen = { caseId: routeCase.caseId, contactId: routeCase.contactId ?? null }
              } else {
                const staleActiveIds = routeRows.filter((r) => r.active).map((r) => r.id)
                if (staleActiveIds.length) {
                  await db.query('UPDATE whatsapp_conversation_routes SET active = false, updated_at = now() WHERE id = ANY($1::uuid[])', [staleActiveIds])
                }
              }
            } else {
              const staleActiveIds = routeRows.filter((r) => r.active).map((r) => r.id)
              if (staleActiveIds.length) {
                await db.query('UPDATE whatsapp_conversation_routes SET active = false, updated_at = now() WHERE id = ANY($1::uuid[])', [staleActiveIds])
              }
            }

            if (chosen) {
              await db.query(
                `INSERT INTO case_whatsapp_messages (
                   case_id, contact_id, direction, message_mode, send_method, body, status, match_status,
                   provider_message_id, from_phone_e164, to_phone_e164, business_phone_number_id, business_phone_e164,
                   created_at, status_updated_at, retain_until
                 ) VALUES ($1, $2, 'inbound', 'inbound', 'inbound', $3, 'received', 'matched', $4, $5, $6, $7, $6, $8, $8, now() + make_interval(days => $9))
                 ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING`,
                [chosen.caseId, chosen.contactId, ev.body, ev.providerMessageId, senderPhone, bizPhoneE164, bizId, ev.timestamp, retentionDays],
              )
              await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'processed' WHERE id = $1", [dedup.id])
              return {
                outcome: 'processed',
                syncEvent: { type: 'message', caseId: chosen.caseId, contactId: chosen.contactId, matchStatus: 'matched', direction: 'inbound', status: 'received' },
              }
            }

            let candidateCaseIds = uniqueCases
            if (candidateCaseIds.length === 0) {
              const closedRows = (await db.query(
                `SELECT DISTINCT cc.case_id AS "caseId"
                 FROM case_contacts cc
                 JOIN cases c ON c.id = cc.case_id
                 WHERE cc.phone_e164 = $1 AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage = 'closed'
                   AND cc.active = true AND cc.opted_out_at IS NULL AND cc.consent_status <> 'opted_out'`,
                [senderPhone],
              )).rows
              candidateCaseIds = closedRows.map((r) => r.caseId)
            }

            await db.query(
              `INSERT INTO case_whatsapp_messages (
                 case_id, contact_id, direction, message_mode, send_method, body, status, match_status, candidate_case_ids,
                 provider_message_id, from_phone_e164, to_phone_e164, business_phone_number_id, business_phone_e164,
                 created_at, status_updated_at, retain_until
               ) VALUES (NULL, NULL, 'inbound', 'inbound', 'inbound', $1, 'received', 'unmatched', $2::uuid[], $3, $4, $5, $6, $5, $7, $7, now() + make_interval(days => $8))
               ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING`,
              [ev.body, candidateCaseIds, ev.providerMessageId, senderPhone, bizPhoneE164, bizId, ev.timestamp, retentionDays],
            )
            await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'unmatched' WHERE id = $1", [dedup.id])
            return {
              outcome: 'unmatched',
              syncEvent: { type: 'unmatched', matchStatus: 'unmatched', direction: 'inbound', candidateCaseIds },
            }
          }
          return { outcome: 'ignored' }
        }, { deadline })

        if (txOut?.syncEvent) emitSync(txOut.syncEvent)
        const result = txOut?.outcome
        if (result === 'processed') processed++
        else if (result === 'deduplicated') deduplicated++
        else if (result === 'unmatched') unmatched++
        else ignored++
      }

      return { processed, deduplicated, unmatched, ignored }
    },

    async logCommunicationAction(user, caseId, body) {
      const kind = ['inspection', 'resident', 'contractor', 'appointment', 'other'].includes(body?.kind) ? body.kind : 'other'
      const title = text(body?.title, 'title', 200)
      const due = when(body?.due, 'due', { optional: true })
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        assertCommsCaseEditable(kase, 'creating communication actions')
        await db.query(
          `INSERT INTO case_checkpoints (case_id, kind, title, due, required_for_closure, requires_manager, created_by, position)
           VALUES ($1, $2, $3, $4, false, false, $5, $6)`,
          [kase.id, kind, title, due, user.id, (kase.checkpoints ?? []).length],
        )
        await audit(db, kase.id, user, 'communication_action_created', {
          field: 'Communication action', before: 'Extracted draft', after: title, reason: 'Confirmed from message intelligence',
        })
        return loadScopedCase(db, user, kase.id)
      })
    },
  }
}
