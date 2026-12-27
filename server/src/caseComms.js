// Case-scoped WhatsApp contacts, messaging, 24h customer-service window rules, privacy-minimized AI context,
// unmatched inbound quarantine workflow, and webhook delivery status tracking.
import { isInjection, redact } from './guardrails.js'
import { activeBlockers, activeCheckpoints, activeEvidence, caseStage, closureGaps } from './caseRules.js'
import { maskPhone, normalizeE164 } from './whatsapp.js'
import { RuleError } from './teams.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CONTACT_TYPES = ['resident', 'contractor', 'operational']
const CONSENT_STATUSES = ['unknown', 'granted', 'declined', 'opted_out']
const SEND_MODES = ['freeform', 'template']
const STATUS_RANK = { sending: 0, accepted: 1, sent: 2, delivered: 3, read: 4, failed: 3, received: 5, delivery_unknown: 1 }
const MAX_AI_MESSAGES = 5
const MS_HINT_WORDS = /\b(salam|terima kasih|boleh|tolong|paip|bocor|esok|pagi|petang|malam|selamat|tukang|kemas kini|pemeriksaan|rumah|pintu|lampu|air|sila|hubungi|sudah|belum)\b/i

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

function deriveConversationStatus({ failedCount = 0, unreadCount = 0, unackedCount = 0, lastMessageDirection = null }) {
  if (failedCount > 0) return 'sending_failed'
  if (unreadCount > 0 || lastMessageDirection === 'inbound') return 'needs_reply'
  if (unackedCount > 0) return 'followup_required'
  if (lastMessageDirection === 'outbound') return 'awaiting_response'
  return 'up_to_date'
}

const mapContact = (r, windowInfo = null) => ({
  id: r.id,
  caseId: r.caseId,
  name: r.name,
  contactType: r.contactType || 'resident',
  hasPhone: Boolean(r.phoneE164),
  maskedPhone: r.phoneE164 ? maskPhone(r.phoneE164) : '',
  whatsappEligible: Boolean(r.whatsappEligible && r.phoneE164 && r.consentStatus === 'granted' && !r.optedOutAt),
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
  unackedCount: windowInfo?.unackedCount ?? 0,
  lastMessagePreview: windowInfo?.lastMessagePreview ?? '',
  lastMessageAt: windowInfo?.lastMessageAt ?? null,
  lastMessageDirection: windowInfo?.lastMessageDirection ?? null,
  lastMessageStatus: windowInfo?.lastMessageStatus ?? null,
  conversationStatus: deriveConversationStatus(windowInfo ?? {}),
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
    providerMessageId: r.providerMessageId ?? r.provider_message_id ?? null,
    senderUserId: r.senderUserId ?? r.sender_user_id ?? null,
    senderLabel: r.senderLabel ?? r.sender_label ?? '',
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

export function createCaseCommsStore({ pool, scopeOf, transaction, webhookTransaction = transaction, webhookMaxTotalMs = 12_000, hydrate, audit, recordCaseHistory, actorLabel, text, bool, when, whatsapp }) {
  async function loadScopedCase(db, user, caseId, { forUpdate = false } = {}) {
    const scope = scopeOf(user)
    const rows = (await db.query(
      `SELECT c.id, c.number, c.title, c.category, c.stage, c.team_id AS "teamId", c.owner_id AS "ownerId",
              c.estate, c.block, c.location AS unit, c.urgency, c.description, c.deadline, c.follow_up_due AS "followUpDue",
              c.version, c.archived_at AS "archivedAt", c.archive_reason AS "archiveReason",
              c.created_at AS "createdAt", c.updated_at AS "updatedAt"
       FROM cases c WHERE c.id = $2 AND ${scope}${forUpdate ? ' FOR UPDATE OF c' : ''}`,
      [user.id, caseId],
    )).rows
    if (!rows.length) throw new RuleError(404, 'case_not_found', 'Case not found.')
    return (await hydrate(db, rows))[0]
  }

  async function queryContactsWithWindows(db, caseId, now = new Date()) {
    const rows = (await db.query(
      `SELECT id, case_id AS "caseId", name, contact_type AS "contactType", phone_e164 AS "phoneE164",
              whatsapp_eligible AS "whatsappEligible", consent_status AS "consentStatus",
              consent_recorded_at AS "consentRecordedAt", consent_note AS "consentNote",
              opted_out_at AS "optedOutAt", opt_out_reason AS "optOutReason",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM case_contacts WHERE case_id = $1
       ORDER BY CASE contact_type WHEN 'resident' THEN 0 WHEN 'contractor' THEN 1 ELSE 2 END, created_at, id`,
      [caseId],
    )).rows

    const msgStats = (await db.query(
      `SELECT contact_id AS "contactId",
              max(created_at) FILTER (WHERE direction = 'inbound' AND match_status = 'matched') AS "lastInboundAt",
              count(*) FILTER (WHERE direction = 'inbound' AND match_status = 'matched' AND staff_read_at IS NULL)::int AS "unreadCount",
              count(*) FILTER (WHERE match_status = 'matched' AND status IN ('failed', 'delivery_unknown'))::int AS "failedCount",
              count(*) FILTER (WHERE direction = 'inbound' AND match_status = 'matched' AND acknowledged_at IS NULL)::int AS "unackedCount"
       FROM case_whatsapp_messages
       WHERE case_id = $1 AND contact_id IS NOT NULL
       GROUP BY contact_id`,
      [caseId],
    )).rows

    const lastMsgs = (await db.query(
      `SELECT DISTINCT ON (contact_id)
              contact_id AS "contactId", direction, status, body, created_at AS "createdAt"
       FROM case_whatsapp_messages
       WHERE case_id = $1 AND contact_id IS NOT NULL AND match_status = 'matched'
       ORDER BY contact_id, created_at DESC`,
      [caseId],
    )).rows

    const statByContact = new Map(msgStats.map((s) => [s.contactId, s]))
    const lastByContact = new Map(lastMsgs.map((m) => [m.contactId, m]))
    return rows.map((r) => {
      const st = statByContact.get(r.id)
      const lm = lastByContact.get(r.id)
      const lastIn = st?.lastInboundAt ? new Date(st.lastInboundAt) : null
      const windowUntil = lastIn ? new Date(lastIn.getTime() + 24 * 3_600_000) : null
      const preview = lm?.body ? String(lm.body).replace(/\s+/g, ' ').trim().slice(0, 90) : ''
      return mapContact(r, {
        lastInboundAt: lastIn?.toISOString() ?? null,
        windowOpenUntil: windowUntil?.toISOString() ?? null,
        windowOpen: Boolean(windowUntil && windowUntil > now),
        unreadCount: st?.unreadCount ?? 0,
        failedCount: st?.failedCount ?? 0,
        unackedCount: st?.unackedCount ?? 0,
        lastMessagePreview: preview,
        lastMessageAt: lm?.createdAt ? new Date(lm.createdAt).toISOString() : null,
        lastMessageDirection: lm?.direction ?? null,
        lastMessageStatus: lm?.status ?? null,
      })
    })
  }

  return {
    async listContacts(user, caseId) {
      await loadScopedCase(pool, user, caseId)
      const contacts = await queryContactsWithWindows(pool, caseId)
      return {
        contacts,
        whatsappStatus: whatsapp?.getPublicStatus?.() ?? {
          enabled: false, outboundConfigured: false, templatesConfigured: false,
          webhookConfigured: false, webhookReceiving: false, allowlistActive: false, retentionDays: 180,
        },
      }
    },

    async revealContactPhone(user, caseId, contactId) {
      if (!UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      await loadScopedCase(pool, user, caseId)
      const row = (await pool.query(
        'SELECT phone_e164 AS "phoneE164" FROM case_contacts WHERE id = $1 AND case_id = $2',
        [contactId, caseId],
      )).rows[0]
      if (!row) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      return { phoneE164: row.phoneE164 || '', phone: row.phoneE164 || '' }
    },

    upsertContact(user, caseId, body, contactId = null) {
      scopeOf(user)
      if (contactId !== null && !UUID.test(contactId ?? '')) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
      const name = text(body?.name, 'name', 120)
      const contactType = body?.contactType ?? 'resident'
      if (!CONTACT_TYPES.includes(contactType)) {
        throw new RuleError(400, 'invalid_input', `contactType must be one of ${CONTACT_TYPES.join(', ')}.`)
      }
      const consentStatus = body?.consentStatus ?? 'unknown'
      if (!CONSENT_STATUSES.includes(consentStatus)) {
        throw new RuleError(400, 'invalid_input', `consentStatus must be one of ${CONSENT_STATUSES.join(', ')}.`)
      }
      const consentNote = text(body?.consentNote, 'consentNote', 500, { optional: true })
      const optOutReason = text(body?.optOutReason, 'optOutReason', 500, { optional: true })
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
      const phoneE164 = normalizedRawPhone ? normalizeE164(normalizedRawPhone) : null
      const requestedEligible = bool(body?.whatsappEligible, 'whatsappEligible', false)

      if (requestedEligible && !phoneE164) {
        throw new RuleError(400, 'phone_required', 'A valid international phone number is required before enabling WhatsApp eligibility.')
      }
      if (requestedEligible && consentStatus !== 'granted') {
        throw new RuleError(400, 'consent_required', 'WhatsApp messaging eligibility requires documented consent ("granted").')
      }
      const optedOut = consentStatus === 'opted_out'
      const whatsappEligible = Boolean(requestedEligible && phoneE164 && consentStatus === 'granted' && !optedOut)

      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        if (kase.archivedAt) throw new RuleError(409, 'case_archived', 'Restore this archived case before updating contacts.')

        let savedId = contactId
        let actionLabel = 'added'
        if (savedId) {
          const existing = (await db.query('SELECT id, consent_status AS "consentStatus", whatsapp_eligible AS "whatsappEligible" FROM case_contacts WHERE id = $1 AND case_id = $2', [savedId, kase.id])).rows[0]
          if (!existing) throw new RuleError(404, 'contact_not_found', 'Contact not found.')
          actionLabel = 'updated'
          await db.query(
            `UPDATE case_contacts
             SET name = $3, contact_type = $4, phone_e164 = $5, whatsapp_eligible = $6, consent_status = $7,
                 consent_recorded_at = CASE WHEN $7::text <> consent_status THEN now() ELSE consent_recorded_at END,
                 consent_recorded_by = CASE WHEN $7::text <> consent_status THEN $8::uuid ELSE consent_recorded_by END,
                 consent_note = $9,
                 opted_out_at = CASE WHEN $10::boolean THEN COALESCE(opted_out_at, now()) ELSE NULL END,
                 opt_out_reason = CASE WHEN $10::boolean THEN $11 ELSE '' END,
                 updated_at = now()
             WHERE id = $1 AND case_id = $2`,
            [savedId, kase.id, name, contactType, phoneE164, whatsappEligible, consentStatus, user.id, consentNote, optedOut, optOutReason],
          ).catch((err) => {
            if (err.code === '23505') throw new RuleError(409, 'duplicate_phone', 'Another contact on this case already uses that phone number.')
            throw err
          })
        } else {
          const inserted = (await db.query(
            `INSERT INTO case_contacts (
               case_id, name, contact_type, phone_e164, whatsapp_eligible, consent_status,
               consent_recorded_at, consent_recorded_by, consent_note, opted_out_at, opt_out_reason, created_by
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               CASE WHEN $6::text <> 'unknown' THEN now() ELSE NULL END,
               CASE WHEN $6::text <> 'unknown' THEN $7::uuid ELSE NULL::uuid END,
               $8,
               CASE WHEN $9::boolean THEN now() ELSE NULL END,
               CASE WHEN $9::boolean THEN $10 ELSE '' END,
               $7::uuid
             ) RETURNING id`,
            [kase.id, name, contactType, phoneE164, whatsappEligible, consentStatus, user.id, consentNote, optedOut, optOutReason],
          ).catch((err) => {
            if (err.code === '23505') throw new RuleError(409, 'duplicate_phone', 'This phone number is already registered on the case.')
            throw err
          })).rows[0]
          savedId = inserted.id
        }

        await audit(db, kase.id, user, 'contact_saved', {
          field: 'Communication contact',
          before: actionLabel === 'added' ? 'None' : `${contactType} updated`,
          after: `${contactType} (${consentStatus}${whatsappEligible ? ', WhatsApp eligible' : ''})`,
          reason: optOutReason || consentNote || `Contact ${actionLabel}`,
        })
        const sharedCaseCount = phoneE164
          ? (await db.query(
            `SELECT count(DISTINCT cc.case_id)::int AS n
             FROM case_contacts cc
             JOIN cases c ON c.id = cc.case_id
             WHERE cc.phone_e164 = $1 AND cc.case_id <> $2 AND c.archived_at IS NULL`,
            [phoneE164, kase.id],
          )).rows[0]?.n ?? 0
          : 0
        const contacts = await queryContactsWithWindows(db, kase.id)
        return { contact: contacts.find((c) => c.id === savedId), contacts, sharedCaseCount, sharedAcrossCases: sharedCaseCount > 0 }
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

      const rows = (await pool.query(
        `SELECT m.id, m.case_id AS "caseId", m.contact_id AS "contactId", cc.name AS "contactName",
                cc.contact_type AS "contactType", m.direction, m.message_mode AS "messageMode",
                m.template_name AS "templateName", m.template_language AS "templateLanguage",
                m.body, m.status, m.match_status AS "matchStatus", m.client_request_id AS "clientRequestId",
                m.provider_message_id AS "providerMessageId", m.sender_user_id AS "senderUserId",
                m.sender_label AS "senderLabel", m.from_phone_e164 AS "fromPhoneE164", m.to_phone_e164 AS "toPhoneE164",
                m.error_code AS "errorCode", m.error_message AS "errorMessage",
                m.sent_at AS "sentAt", m.delivered_at AS "deliveredAt", m.read_at AS "readAt", m.failed_at AS "failedAt",
                m.status_updated_at AS "statusUpdatedAt", m.staff_read_at AS "staffReadAt",
                m.acknowledged_at AS "acknowledgedAt", m.acknowledged_by AS "acknowledgedBy",
                m.acknowledgement_note AS "acknowledgementNote", m.reconciled_at AS "reconciledAt",
                m.reconcile_note AS "reconcileNote", m.created_at AS "createdAt"
         FROM case_whatsapp_messages m
         LEFT JOIN case_contacts cc ON cc.id = m.contact_id
         WHERE m.case_id = $1 AND m.match_status = 'matched'
           AND ($2::uuid IS NULL OR m.contact_id = $2)
           AND ($3::timestamptz IS NULL OR m.created_at < $3)
         ORDER BY m.created_at DESC
         LIMIT $4`,
        [caseId, contactId, before, limit + 1],
      )).rows

      if (markRead) {
        await pool.query(
          `UPDATE case_whatsapp_messages
           SET staff_read_at = now(), staff_read_by = $2
           WHERE case_id = $1 AND direction = 'inbound' AND match_status = 'matched' AND staff_read_at IS NULL
             AND ($3::uuid IS NULL OR contact_id = $3)`,
          [caseId, user.id, contactId],
        )
      }

      const slice = rows.slice(0, limit).reverse().map(mapMessage)
      const contacts = await queryContactsWithWindows(pool, caseId)
      return {
        messages: slice,
        hasMore: rows.length > limit,
        nextBefore: rows.length > limit ? slice[0]?.createdAt ?? null : null,
        contacts,
        whatsappStatus: whatsapp?.getPublicStatus?.() ?? { enabled: false, outboundConfigured: false, webhookReceiving: false },
      }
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
           WHERE case_id = $1 AND kind = 'communication' AND id = ANY($2::bigint[])`,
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
        contractorArrangements,
        verifiedOperationalFacts: verifiedFacts,
        untrustedSelectedMessages: untrustedSnippets,
      }

      return {
        kase,
        contact,
        sanitizedForAi,
        detectedLanguage,
        instruction: instrClean.text,
        existingDraft: typeof body.existingDraft === 'string' ? sanitizeExternalText(body.existingDraft).text : '',
        preview: {
          fieldsIncluded: [
            `Case ${kase.number} (${sanitizedForAi.category}) · stage: ${stage}`,
            `Recipient role placeholder: ${sanitizedForAi.recipientRole} ([Recipient])`,
            `Verified facts: ${verifiedFacts.length} operational bullets`,
            autoIncludedRecent
              ? `Recent conversation messages included automatically: ${untrustedSnippets.length}`
              : `Selected messages shared: ${untrustedSnippets.length}`,
          ],
          exclusionsEnforced: [
            'Resident / contact names excluded (replaced with [Recipient])',
            'Phone numbers, NRIC/FIN, emails, blocks & unit numbers excluded',
            'Private notes, other contacts’ threads & evidence attachments excluded',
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
      const messageBody = text(body?.body, 'body', 4096)
      const templateName = mode === 'template' ? text(body?.templateName, 'templateName', 120) : null
      const templateLanguage = mode === 'template' ? text(body?.templateLanguage || 'en', 'templateLanguage', 20) : null
      const templateVariables = mode === 'template' && Array.isArray(body?.templateVariables)
        ? body.templateVariables.slice(0, 10).map((v) => String(v ?? '').trim().slice(0, 1024))
        : []

      // Phase 1: DB pre-checks & idempotency row lock BEFORE calling external Meta API.
      const prep = await transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        if (kase.archivedAt) throw new RuleError(409, 'case_archived', 'Restore this archived case before sending WhatsApp messages.')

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
          `SELECT id, name, contact_type AS "contactType", phone_e164 AS "phoneE164",
                  whatsapp_eligible AS "whatsappEligible", consent_status AS "consentStatus", opted_out_at AS "optedOutAt"
           FROM case_contacts WHERE id = $1 AND case_id = $2`,
          [contactId, kase.id],
        )).rows[0]
        if (!contact) throw new RuleError(404, 'contact_not_found', 'Recipient is not an authorised contact on this case.')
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
             match_status, client_request_id, sender_user_id, sender_label, to_phone_e164, retain_until
           ) VALUES (
             $1, $2, 'outbound', $3, $4, $5, $6, 'sending', 'matched', $7, $8, $9, $10,
             now() + make_interval(days => $11)
           ) RETURNING *`,
          [kase.id, contact.id, mode, templateName, templateLanguage, messageBody, requestId, user.id, actorLabel(user), contact.phoneE164, retentionDays],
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
      }
    },

    reconcileWhatsAppMessage(user, caseId, messageId, body) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      const outcome = body?.outcome
      if (!['confirmed_sent', 'confirmed_failed'].includes(outcome)) {
        throw new RuleError(400, 'invalid_input', 'outcome must be confirmed_sent or confirmed_failed.')
      }
      const note = text(body?.note, 'note', 500)
      return transaction(async (db) => {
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
    },

    acknowledgeWhatsAppMessage(user, caseId, messageId, body) {
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
      const note = text(body?.note, 'note', 500)
      return transaction(async (db) => {
        const kase = await loadScopedCase(db, user, caseId, { forUpdate: true })
        const row = (await db.query('SELECT * FROM case_whatsapp_messages WHERE id = $1 AND case_id = $2 FOR UPDATE', [messageId, kase.id])).rows[0]
        if (!row) throw new RuleError(404, 'message_not_found', 'WhatsApp message not found.')
        if (row.direction !== 'inbound') throw new RuleError(400, 'invalid_input', 'Operational acknowledgement applies to incoming messages.')
        if (row.acknowledged_at) throw new RuleError(409, 'already_acknowledged', 'This message has already been operationally acknowledged.')
        const updated = (await db.query(
          `UPDATE case_whatsapp_messages
           SET acknowledged_at = now(), acknowledged_by = $2, acknowledgement_note = $3,
               staff_read_at = COALESCE(staff_read_at, now()), staff_read_by = COALESCE(staff_read_by, $2)
           WHERE id = $1 RETURNING *`,
          [row.id, user.id, note],
        )).rows[0]
        await audit(db, kase.id, user, 'whatsapp_acknowledged', {
          field: 'Incoming WhatsApp acknowledgement', before: 'Unacknowledged', after: 'Acknowledged by staff', reason: note,
        })
        return { message: mapMessage(updated) }
      })
    },

    async listUnmatchedMessages(user) {
      const scope = scopeOf(user)
      const scopedIds = (await pool.query(`SELECT c.id FROM cases c WHERE ${scope} AND c.archived_at IS NULL`, [user.id])).rows.map((r) => r.id)
      if (!scopedIds.length) return { items: [], messages: [] }
      const rows = (await pool.query(
        `SELECT m.id, m.body, m.from_phone_e164 AS "fromPhoneE164", m.candidate_case_ids AS "candidateCaseIds", m.created_at AS "createdAt"
         FROM case_whatsapp_messages m
         WHERE m.match_status = 'unmatched' AND m.candidate_case_ids && $1::uuid[]
         ORDER BY m.created_at DESC
         LIMIT 25`,
        [scopedIds],
      )).rows
      const allCandIds = [...new Set(rows.flatMap((r) => r.candidateCaseIds).filter((id) => scopedIds.includes(id)))]
      const candRows = allCandIds.length
        ? (await pool.query(
          `SELECT c.id, c.number, c.title,
                  COALESCE(json_agg(json_build_object('id', cc.id, 'name', cc.name, 'contactType', cc.contact_type)) FILTER (WHERE cc.id IS NOT NULL), '[]') AS contacts
           FROM cases c
           LEFT JOIN case_contacts cc ON cc.case_id = c.id
           WHERE c.id = ANY($1::uuid[])
           GROUP BY c.id`,
          [allCandIds],
        )).rows
        : []
      const candMap = new Map(candRows.map((c) => [c.id, c]))
      const mapped = rows.map((r) => {
        const preview = r.body.slice(0, 140)
        return {
          id: r.id,
          maskedPhone: maskPhone(r.fromPhoneE164),
          bodyPreview: preview,
          body: preview,
          createdAt: r.createdAt,
          candidates: r.candidateCaseIds.map((id) => candMap.get(id)).filter(Boolean),
        }
      })
      return { items: mapped, messages: mapped }
    },

    assignUnmatchedMessage(user, messageId, body) {
      const scope = scopeOf(user)
      if (!UUID.test(messageId ?? '')) throw new RuleError(404, 'message_not_found', 'Message not found.')
      const action = body?.action === 'dismiss' ? 'dismiss' : 'assign'
      const targetCaseId = action === 'assign' ? body?.caseId : null
      const contactId = body?.contactId && UUID.test(body.contactId) ? body.contactId : null
      if (action === 'assign' && !UUID.test(targetCaseId ?? '')) throw new RuleError(400, 'invalid_input', 'Select a valid case to assign this message to.')

      return transaction(async (db) => {
        const msg = (await db.query("SELECT * FROM case_whatsapp_messages WHERE id = $1 AND match_status = 'unmatched' FOR UPDATE", [messageId])).rows[0]
        if (!msg) throw new RuleError(404, 'message_not_found', 'Unmatched message not found.')
        const allowedRows = (await db.query(`SELECT c.id FROM cases c WHERE ${scope} AND c.id = ANY($2::uuid[])`, [user.id, msg.candidate_case_ids])).rows
        if (!allowedRows.length) throw new RuleError(404, 'message_not_found', 'Unmatched message not found.')

        if (action === 'dismiss') {
          await db.query("UPDATE case_whatsapp_messages SET match_status = 'dismissed' WHERE id = $1", [msg.id])
          return { ok: true, status: 'dismissed' }
        }

        if (!allowedRows.some((r) => r.id === targetCaseId)) {
          throw new RuleError(403, 'case_not_candidate', 'Choose one of your authorised candidate cases for this number.')
        }
        let resolvedContactId = contactId
        if (resolvedContactId) {
          const okContact = (await db.query('SELECT id FROM case_contacts WHERE id = $1 AND case_id = $2', [resolvedContactId, targetCaseId])).rows[0]
          if (!okContact) throw new RuleError(400, 'invalid_contact', 'Selected contact does not belong to target case.')
        } else {
          resolvedContactId = (await db.query(
            'SELECT id FROM case_contacts WHERE case_id = $1 AND phone_e164 = $2 LIMIT 1',
            [targetCaseId, msg.from_phone_e164],
          )).rows[0]?.id ?? null
        }

        const updated = (await db.query(
          `UPDATE case_whatsapp_messages
           SET case_id = $2, contact_id = $3, match_status = 'matched'
           WHERE id = $1 RETURNING *`,
          [msg.id, targetCaseId, resolvedContactId],
        )).rows[0]
        const reason = text(body?.reason, 'reason', 300, { optional: true }) || 'Staff confirmed recipient match'
        await audit(db, targetCaseId, user, 'whatsapp_unmatched_assigned', {
          field: 'Inbound WhatsApp routing', before: 'Unmatched queue', after: 'Attached to case', reason,
        })
        return { message: mapMessage(updated) }
      })
    },

    async processWebhookPayload(payload) {
      if (!whatsapp) return { processed: 0, deduplicated: 0, unmatched: 0, ignored: 0 }
      const events = Array.isArray(payload?.events) ? payload.events : whatsapp.parseWebhookPayload(payload).events
      let processed = 0, deduplicated = 0, unmatched = 0, ignored = 0
      const deadline = Date.now() + webhookMaxTotalMs

      for (const ev of events) {
        const result = await webhookTransaction(async (db) => {
          const dedup = (await db.query(
            `INSERT INTO whatsapp_webhook_events (dedup_key, event_type, provider_message_id, phone_number_id, business_account_id, event_timestamp, processing_status, detail_code)
             VALUES ($1, $2, $3, $4, $5, $6, 'ignored', $7)
             ON CONFLICT (dedup_key) DO NOTHING RETURNING id`,
            [ev.dedupKey, ev.kind, ev.providerMessageId ?? null, ev.phoneNumberId ?? null, ev.businessAccountId ?? null, ev.timestamp ?? null, ev.ignoredReason ?? null],
          )).rows[0]
          if (!dedup) return 'deduplicated'

          if (ev.kind === 'other') return 'ignored'

          if (ev.kind === 'status') {
            const msg = (await db.query('SELECT * FROM case_whatsapp_messages WHERE provider_message_id = $1 FOR UPDATE', [ev.providerMessageId])).rows[0]
            if (!msg) return 'ignored'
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
              return 'processed'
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
            return 'processed'
          }

          if (ev.kind === 'message') {
            const matches = (await db.query(
              `SELECT cc.id AS "contactId", cc.case_id AS "caseId"
               FROM case_contacts cc
               JOIN cases c ON c.id = cc.case_id
               WHERE cc.phone_e164 = $1 AND c.archived_at IS NULL AND cc.opted_out_at IS NULL`,
              [ev.fromPhoneE164],
            )).rows
            const uniqueCases = [...new Set(matches.map((m) => m.caseId))]
            const retentionDays = whatsapp.getPublicStatus?.().retentionDays || 180

            if (uniqueCases.length === 1) {
              const target = matches[0]
              await db.query(
                `INSERT INTO case_whatsapp_messages (
                   case_id, contact_id, direction, message_mode, body, status, match_status,
                   provider_message_id, from_phone_e164, created_at, status_updated_at, retain_until
                 ) VALUES ($1, $2, 'inbound', 'inbound', $3, 'received', 'matched', $4, $5, $6, $6, now() + make_interval(days => $7))
                 ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING`,
                [target.caseId, target.contactId, ev.body, ev.providerMessageId, ev.fromPhoneE164, ev.timestamp, retentionDays],
              )
              await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'processed' WHERE id = $1", [dedup.id])
              return 'processed'
            }

            await db.query(
              `INSERT INTO case_whatsapp_messages (
                 case_id, contact_id, direction, message_mode, body, status, match_status, candidate_case_ids,
                 provider_message_id, from_phone_e164, created_at, status_updated_at, retain_until
               ) VALUES (NULL, NULL, 'inbound', 'inbound', $1, 'received', 'unmatched', $2::uuid[], $3, $4, $5, $5, now() + make_interval(days => $6))
               ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING`,
              [ev.body, uniqueCases, ev.providerMessageId, ev.fromPhoneE164, ev.timestamp, retentionDays],
            )
            await db.query("UPDATE whatsapp_webhook_events SET processing_status = 'unmatched' WHERE id = $1", [dedup.id])
            return 'unmatched'
          }
          return 'ignored'
        }, { deadline })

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
