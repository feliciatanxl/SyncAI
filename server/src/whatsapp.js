// Meta WhatsApp Business Cloud API adapter and webhook verifier.
// Keeps tokens and App Secret strictly server-side, masks numbers for UI logs, enforces optional
// development test-recipient allowlists, and maps timeouts/5xx responses to uncertain outcomes so callers
// never silently retry and double-send.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { RuleError } from './teams.js'

const E164 = /^\+[1-9]\d{7,14}$/
const SG_LOCAL_8 = /^[689]\d{7}$/
const API_VERSION = /^v\d{2}\.\d$/

export function normalizeOrgDisplayPhone(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  let cleaned = String(raw).trim().replace(/[\s\-().]/g, '')
  if (!cleaned) return null
  if (cleaned.startsWith('00')) cleaned = `+${cleaned.slice(2)}`
  const bare = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned
  if (SG_LOCAL_8.test(bare)) return `+65${bare}`
  const candidate = cleaned.startsWith('+') ? cleaned : `+${cleaned}`
  return E164.test(candidate) ? candidate : null
}

export function normalizeWebhookPhone(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  let trimmed = String(raw).trim()
  if (!trimmed) return null
  if (trimmed.startsWith('00')) trimmed = `+${trimmed.slice(2)}`
  else if (!trimmed.startsWith('+')) trimmed = `+${trimmed}`
  const compact = `+${trimmed.slice(1).replace(/[\s\-().]/g, '')}`
  return E164.test(compact) ? compact : null
}

export function normalizeE164(raw) {
  if (typeof raw !== 'string') throw new RuleError(400, 'invalid_phone', 'Phone number must use international E.164 format (e.g. +6591234567).')
  const trimmed = raw.trim()
  if (!trimmed.startsWith('+')) {
    throw new RuleError(400, 'invalid_phone', 'Include the country code starting with "+" (e.g. +6591234567).')
  }
  const compact = `+${trimmed.slice(1).replace(/[\s\-().]/g, '')}`
  if (!E164.test(compact)) {
    throw new RuleError(400, 'invalid_phone', 'Enter a valid international E.164 phone number (e.g. +6591234567).')
  }
  return compact
}

export function maskPhone(e164) {
  if (!e164 || typeof e164 !== 'string') return ''
  const s = e164.trim()
  if (s.length <= 6) return '••••'
  const prefix = s.startsWith('+65') ? '+65' : s.slice(0, 3)
  return `${prefix} •••• ${s.slice(-4)}`
}

export function safeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const ha = createHash('sha256').update(a, 'utf8').digest()
  const hb = createHash('sha256').update(b, 'utf8').digest()
  return timingSafeEqual(ha, hb)
}

export const sanitizeMetaDetail = (raw) => String(raw || '')
  .replace(/\+?\d[\d\s\-()]{6,}\d/g, '[number]')
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 220)

export function safeMetaError(status, payload) {
  const err = payload?.error ?? {}
  const code = err.code != null ? String(err.code) : String(status || 'unknown')
  const rawDetail = sanitizeMetaDetail(err.error_user_msg || err.error_data?.details || err.message || '')
  const lowerDetail = rawDetail.toLowerCase()
  if (status === 401 || code === '190') {
    return {
      code: 'whatsapp_auth_expired',
      message: 'WhatsApp API access token is expired or invalid. Ask an administrator to renew server credentials.',
      uncertain: false,
    }
  }
  if (code === '131042' || /\b(payment|billing)\b/.test(lowerDetail)) {
    return {
      code: 'whatsapp_payment_required',
      message: 'Meta WhatsApp Business payment or billing setup is required before messages can be delivered (Meta 131042). Add or verify a payment method in Meta Business Suite / WhatsApp Manager.',
      uncertain: false,
    }
  }
  if (code === '131031' || code === '131009' || code === '368' || /\b(eligib|locked|suspended|restricted|disabled)\b/.test(lowerDetail)) {
    return {
      code: 'whatsapp_business_ineligible',
      message: `Meta WhatsApp Business eligibility or policy restriction prevented delivery (Meta ${code}). Check WhatsApp Manager business verification and account status.`,
      uncertain: false,
    }
  }
  if (code === '131047') {
    return {
      code: 'window_closed',
      message: 'More than 24 hours have elapsed since this contact last replied. Wait for the contact to send a new WhatsApp message before replying free-form.',
      uncertain: false,
    }
  }
  if (code === '131026' || code === '131021') {
    return {
      code: 'recipient_unreachable',
      message: 'WhatsApp reported that this recipient number cannot receive messages.',
      uncertain: false,
    }
  }
  if (code === '132000' || code === '132001' || code === '132005' || code === '132012' || code === '135000') {
    return {
      code: 'template_error',
      message: 'The selected WhatsApp template is not approved or its parameters do not match Meta’s template definition.',
      uncertain: false,
    }
  }
  if (status === 429 || code === '130429' || code === '80007') {
    return {
      code: 'whatsapp_rate_limited',
      message: 'WhatsApp rate limit reached. Wait a moment before submitting again.',
      uncertain: false,
    }
  }
  if (status >= 500 || !status) {
    return {
      code: 'whatsapp_uncertain',
      message: 'WhatsApp returned a server error. Delivery outcome is uncertain — verify before sending again.',
      uncertain: true,
    }
  }
  return {
    code: `meta_${code}`,
    message: `WhatsApp rejected this message submission (Meta ${code}). Verify connected Phone Number ID, recipient phone number, business status, and WhatsApp permissions.`,
    uncertain: false,
  }
}

export function createWhatsAppService({
  enabled = false,
  apiVersion = 'v21.0',
  accessToken = '',
  phoneNumberId = '',
  businessAccountId = '',
  displayPhoneNumber = '',
  verifyToken = '',
  appSecret = '',
  testAllowlist = [],
  webhookPublicUrl = '',
  retentionDays = 180,
  timeoutMs = 15_000,
  fetchImpl = fetch,
} = {}) {
  const version = API_VERSION.test(apiVersion || '') ? apiVersion : 'v21.0'
  const cleanAllowlist = new Set(
    (Array.isArray(testAllowlist) ? testAllowlist : String(testAllowlist || '').split(','))
      .map((x) => x.trim())
      .filter((x) => E164.test(x)),
  )
  const retention = Number.isInteger(Number(retentionDays)) && Number(retentionDays) > 0 ? Number(retentionDays) : 180

  const outboundConfigured = Boolean(enabled && accessToken && phoneNumberId)
  const templatesConfigured = Boolean(outboundConfigured && businessAccountId)
  const webhookConfigured = Boolean(verifyToken && appSecret)
  const webhookReceiving = Boolean(webhookConfigured && String(webhookPublicUrl || '').trim())
  const configuredDisplayPhone = String(displayPhoneNumber || '').trim()
    ? (normalizeOrgDisplayPhone(displayPhoneNumber) || sanitizeMetaDetail(displayPhoneNumber))
    : null

  let cachedTemplates = { at: 0, list: null }

  return {
    getPhoneNumberId: () => String(phoneNumberId || '').trim(),
    getPublicStatus() {
      return {
        enabled: Boolean(enabled),
        outboundConfigured,
        templatesConfigured,
        wabaConfigured: Boolean(businessAccountId),
        webhookConfigured,
        webhookReceiving,
        webhookUrlConfigured: Boolean(String(webhookPublicUrl || '').trim()),
        displayPhoneNumber: configuredDisplayPhone,
        allowlistActive: cleanAllowlist.size > 0,
        allowlistCount: cleanAllowlist.size,
        apiVersion: version,
        retentionDays: retention,
      }
    },

    async verifyConnection() {
      const checkedAt = new Date().toISOString()
      if (!outboundConfigured) {
        return {
          ok: false,
          code: 'whatsapp_not_configured',
          message: 'WhatsApp Cloud API outbound credentials (WHATSAPP_ENABLED, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are not configured on this server.',
          verifiedAt: checkedAt,
        }
      }
      const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating`
      let res
      try {
        res = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        return {
          ok: false,
          code: 'whatsapp_unreachable',
          message: 'Could not reach Meta Graph API to verify WhatsApp connection.',
          verifiedAt: checkedAt,
        }
      }
      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        const mapped = safeMetaError(res.status, payload)
        return {
          ok: false,
          code: mapped.code,
          message: mapped.message,
          verifiedAt: checkedAt,
        }
      }
      const resolvedPhone = normalizeOrgDisplayPhone(payload?.display_phone_number || '') || sanitizeMetaDetail(payload?.display_phone_number || '') || configuredDisplayPhone
      return {
        ok: true,
        code: 'ok',
        message: 'Meta WhatsApp Business connection verified.',
        displayPhoneNumber: resolvedPhone || null,
        verifiedName: sanitizeMetaDetail(payload?.verified_name || '') || null,
        qualityRating: sanitizeMetaDetail(payload?.quality_rating || '') || null,
        verifiedAt: checkedAt,
      }
    },

    isRecipientAllowed(phoneE164) {
      if (!E164.test(phoneE164 || '')) return false
      if (cleanAllowlist.size === 0) return true
      return cleanAllowlist.has(phoneE164)
    },

    verifyWebhookChallenge(params = {}) {
      const mode = params.mode ?? params['hub.mode']
      const token = params.token ?? params['hub.verify_token']
      const challenge = params.challenge ?? params['hub.challenge']
      if (!verifyToken) return { ok: false, status: 503, message: 'WhatsApp webhook verify token is not configured.' }
      if (mode === 'subscribe' && typeof challenge === 'string' && challenge.length > 0 && safeEqualStr(token, verifyToken)) {
        return { ok: true, status: 200, challenge }
      }
      return { ok: false, status: 403, message: 'Webhook verification failed.' }
    },

    verifyWebhookSignature(rawBody, signatureHeader) {
      if (!appSecret || !Buffer.isBuffer(rawBody) || typeof signatureHeader !== 'string') return false
      const m = signatureHeader.match(/^sha256=([a-f0-9]{64})$/i)
      if (!m) return false
      const expected = createHmac('sha256', appSecret).update(rawBody).digest()
      const provided = Buffer.from(m[1], 'hex')
      return expected.length === provided.length && timingSafeEqual(expected, provided)
    },

    parseWebhookPayload(payload) {
      if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
        return { events: [] }
      }
      const events = []
      for (const entry of payload.entry) {
        const entryWabaId = entry?.id ? String(entry.id) : null
        if (businessAccountId && entryWabaId && entryWabaId !== businessAccountId) {
          events.push({
            dedupKey: `ignored-waba:${entryWabaId}:${JSON.stringify(entry?.changes?.[0]?.value?.metadata ?? {})}`.slice(0, 220),
            kind: 'other',
            ignoredReason: 'waba_mismatch',
            businessAccountId: entryWabaId,
          })
          continue
        }
        for (const change of entry?.changes ?? []) {
          const val = change?.value ?? {}
          const metaPhoneId = val?.metadata?.phone_number_id ? String(val.metadata.phone_number_id) : null
          const businessPhoneE164 = normalizeWebhookPhone(val?.metadata?.display_phone_number)
          const canonicalBizPhoneId = metaPhoneId || phoneNumberId || 'default'
          const hasWebhookItems = (Array.isArray(val.messages) && val.messages.length > 0) || (Array.isArray(val.statuses) && val.statuses.length > 0)
          if (phoneNumberId && ((metaPhoneId && metaPhoneId !== phoneNumberId) || (!metaPhoneId && hasWebhookItems))) {
            events.push({
              dedupKey: `ignored-phone:${metaPhoneId || 'missing'}:${val?.messages?.[0]?.id || val?.statuses?.[0]?.id || 'no-id'}`.slice(0, 220),
              kind: 'other',
              ignoredReason: metaPhoneId ? 'phone_mismatch' : 'phone_missing',
              phoneNumberId: metaPhoneId,
              businessPhoneE164,
              businessAccountId: entryWabaId,
            })
            continue
          }
          for (const msg of val.messages ?? []) {
            if (!msg?.id) continue
            const rawFrom = normalizeWebhookPhone(msg.from ?? val.contacts?.[0]?.wa_id)
            if (!rawFrom) continue
            const ts = msg.timestamp && /^\d+$/.test(String(msg.timestamp)) ? new Date(Number(msg.timestamp) * 1000).toISOString() : new Date().toISOString()
            const textBody = msg.type === 'text'
              ? String(msg.text?.body ?? '').trim()
              : msg.type === 'button'
                ? String(msg.button?.text ?? '').trim()
                : msg.type === 'interactive'
                  ? String(msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ?? '').trim()
                  : ''
            const summary = textBody || `[${msg.type || 'media'} message received via WhatsApp — view attachments in WhatsApp Business Manager]`
            events.push({
              dedupKey: `msg:${msg.id}`.slice(0, 220),
              kind: 'message',
              providerMessageId: String(msg.id),
              fromPhoneE164: rawFrom,
              messageType: String(msg.type || 'text'),
              body: summary.slice(0, 4096),
              timestamp: ts,
              phoneNumberId: canonicalBizPhoneId,
              businessPhoneE164,
              businessAccountId: entryWabaId,
            })
          }
          for (const st of val.statuses ?? []) {
            if (!st?.id || !st?.status) continue
            const rawStatus = String(st.status).toLowerCase()
            if (!['sent', 'delivered', 'read', 'failed'].includes(rawStatus)) continue
            const ts = st.timestamp && /^\d+$/.test(String(st.timestamp)) ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString()
            const errObj = Array.isArray(st.errors) && st.errors[0] ? st.errors[0] : null
            const webhookErrMsg = errObj
              ? sanitizeMetaDetail(
                [errObj.title, errObj.error_data?.details || errObj.message]
                  .filter(Boolean)
                  .join(' — '),
              ) || null
              : null
            events.push({
              dedupKey: `status:${st.id}:${rawStatus}:${st.timestamp ?? ''}`.slice(0, 220),
              kind: 'status',
              providerMessageId: String(st.id),
              status: rawStatus,
              timestamp: ts,
              errorCode: errObj?.code != null ? String(errObj.code) : null,
              errorMessage: webhookErrMsg,
              phoneNumberId: canonicalBizPhoneId,
              businessPhoneE164,
              businessAccountId: entryWabaId,
            })
          }
        }
      }
      return { events }
    },

    async listTemplates({ force = false } = {}) {
      if (!templatesConfigured) {
        return { configured: false, templates: [], message: 'WhatsApp template listing requires WHATSAPP_ENABLED=true, access token, phone number ID, and WABA ID.' }
      }
      if (!force && cachedTemplates.list && Date.now() - cachedTemplates.at < 60_000) {
        return { configured: true, templates: cachedTemplates.list }
      }
      const url = `https://graph.facebook.com/${version}/${encodeURIComponent(businessAccountId)}/message_templates?fields=name,status,language,category,components&limit=100`
      let res
      try {
        res = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        throw new RuleError(504, 'whatsapp_unreachable', 'Could not reach Meta WhatsApp API to verify templates.')
      }
      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        const mapped = safeMetaError(res.status, payload)
        throw new RuleError(res.status >= 500 ? 502 : 400, mapped.code, mapped.message)
      }
      const approved = (payload?.data ?? [])
        .filter((t) => String(t.status).toUpperCase() === 'APPROVED')
        .map((t) => {
          const bodyComp = (t.components ?? []).find((c) => String(c.type).toUpperCase() === 'BODY')
          const bodyText = String(bodyComp?.text ?? '')
          const matches = bodyText.match(/\{\{\d+\}\}/g) ?? []
          const maxIndex = matches.reduce((mx, m) => Math.max(mx, Number(m.slice(2, -2)) || 0), 0)
          return {
            name: String(t.name),
            language: String(t.language || 'en'),
            category: String(t.category || 'UTILITY'),
            bodyText,
            variableCount: maxIndex,
          }
        })
      cachedTemplates = { at: Date.now(), list: approved }
      return { configured: true, templates: approved }
    },

    async sendMessage({ to, mode = 'freeform', body, templateName, templateLanguage = 'en', templateVariables = [] }) {
      if (!outboundConfigured) {
        throw new RuleError(503, 'whatsapp_not_configured', 'WhatsApp Cloud API outbound sending is not configured on this server.')
      }
      if (!this.isRecipientAllowed(to)) {
        throw new RuleError(403, 'recipient_not_allowlisted', 'Outbound sending in this environment is restricted to approved test allowlist numbers.')
      }
      const recipientDigits = to.replace(/^\+/, '')
      const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`
      const requestBody = mode === 'template'
        ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipientDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: templateLanguage || 'en' },
            ...(templateVariables.length ? {
              components: [{
                type: 'body',
                parameters: templateVariables.map((v) => ({ type: 'text', text: String(v).slice(0, 1024) })),
              }],
            } : {}),
          },
        }
        : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipientDigits,
          type: 'text',
          text: { preview_url: false, body },
        }

      let res
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        return {
          ok: false,
          outcome: 'delivery_unknown',
          errorCode: 'whatsapp_timeout',
          errorMessage: 'Submission timed out waiting for WhatsApp. Do not blindly retry — verify delivery status before sending again.',
        }
      }

      const data = await res.json().catch(() => null)
      if (res.ok && data?.messages?.[0]?.id) {
        return {
          ok: true,
          outcome: 'accepted',
          providerMessageId: String(data.messages[0].id),
        }
      }
      if (res.ok) {
        return {
          ok: false,
          outcome: 'delivery_unknown',
          errorCode: 'malformed_provider_response',
          errorMessage: 'WhatsApp returned an incomplete acknowledgement. Confirm delivery state before retrying.',
        }
      }
      const mapped = safeMetaError(res.status, data)
      return {
        ok: false,
        outcome: mapped.uncertain ? 'delivery_unknown' : 'failed',
        errorCode: mapped.code,
        errorMessage: mapped.message,
      }
    },
  }
}
