// Case-based EM Services Communications workspace: conversation sidebar, integrated AI composer,
// recipient-isolated drafts, contextual AI actions, activity log, simplified contact drawer,
// and live background message/status polling.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Avatar, Badge, Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger,
  MessageBar, MessageBarBody, SearchBox, Select, Spinner, Tab, TabList, Textarea,
} from '@fluentui/react-components'
import {
  Add16Regular, ArrowDown16Regular, ArrowLeft16Regular, Chat16Regular, Checkmark12Regular, Checkmark16Regular,
  CheckmarkCircle16Regular, Clock16Regular, Delete16Regular, Dismiss16Regular,
  DocumentText16Regular, Edit16Regular, Eye16Regular, EyeOff16Regular, History16Regular, Info16Regular,
  MoreHorizontal16Regular, Options16Regular, PanelLeftContract16Regular, PanelLeftExpand16Regular, People16Regular,
  PersonAdd16Regular, Search16Regular, Send16Regular, Settings16Regular, Shield16Regular, Sparkle16Regular,
  TextBulletListLtr16Regular, Translate16Regular, Warning12Regular, Warning16Regular,
} from '@fluentui/react-icons'
import { useLocale, useT } from '../../lib/i18n.js'
import { SINGAPORE } from '../../lib/time.js'
import { activeBlockers, activeCheckpoints, caseStage, detectFollowUps, extractTaskDraft, findUnresolvedAiPlaceholders, resolveLocalWhatsAppPlaceholders } from './caseLogic.js'
import { StageBadge, UrgencyBadge } from './CaseViews.jsx'

const MAX_CONTEXT_MSGS = 5
// Current MVP uses direct in-app free-form replies inside active messaging windows; template UI stays hidden for future reuse.
const SHOW_WHATSAPP_TEMPLATES = false
const COMM_CHANNELS = ['Phone', 'Email', 'SMS', 'In person', 'WhatsApp (manual)', 'Teams (manual)', 'Telegram (manual)']
const COMM_OUTCOMES = ['', 'Connected', 'No answer', 'Left message', 'Confirmed', 'Pending reply', 'Escalated']
const COUNTRY_CODES = ['+65', '+60', '+62', '+44', '+61', '+1']
const PREFERRED_CHANNELS = ['whatsapp', 'phone', 'email', 'in_person']

const STATUS_META = {
  needs_reply: { color: 'warning', badgeKey: 'cases.comm.status.needs_reply' },
  sending_failed: { color: 'danger', badgeKey: 'cases.comm.status.sending_failed' },
  followup_required: { color: 'informative', badgeKey: 'cases.comm.status.followup_required' },
  awaiting_response: { color: 'subtle', badgeKey: 'cases.comm.status.awaiting_response' },
  up_to_date: { color: 'success', badgeKey: 'cases.comm.status.up_to_date' },
}

const MSG_STATUS_META = {
  sending: { color: 'informative', key: 'cases.wa.status.sending' },
  accepted: { color: 'informative', key: 'cases.wa.status.accepted' },
  sent: { color: 'informative', key: 'cases.wa.status.sent' },
  delivered: { color: 'success', key: 'cases.wa.status.delivered' },
  read: { color: 'success', key: 'cases.wa.status.read' },
  received: { color: 'brand', key: 'cases.wa.status.received' },
  failed: { color: 'danger', key: 'cases.wa.status.failed' },
  delivery_unknown: { color: 'warning', key: 'cases.wa.status.delivery_unknown' },
}

const LANG_LABELS = { en: 'English', zh: '中文', ms: 'Bahasa Melayu', ta: 'தமிழ்' }

const randomRequestId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`)

const EMPTY_DRAFT_STATE = () => ({
  draft: '',
  aiGenerated: false,
  aiModeUsed: null,
  aiSource: null,
  model: null,
  fallbackReason: null,
  cautions: [],
  detectedLanguage: null,
  tone: 'professional',
  lang: 'auto',
  instruction: '',
  selectedWaIds: [],
  sendMode: null,
  templateName: '',
  templateVars: ['', '', ''],
  privacyPreview: null,
  sendConfirmed: false,
  draftStartedAt: null,
  dismissedConcurrentReplyId: null,
  requestId: randomRequestId(),
})

function mergeThreadMessages(existing = [], incoming = []) {
  if (!existing.length) return incoming
  if (!incoming.length) return existing
  const byId = new Map()
  for (const m of existing) byId.set(m.id, m)
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)))
}

const roleLabel = (contactType, t) => (contactType === 'operational'
  ? t('cases.comm.staffRole')
  : t(`cases.wa.contactType.${contactType || 'resident'}`))

const sgDayKey = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: SINGAPORE })

const fmtSgTime = (iso, locale) => (iso
  ? new Date(iso).toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: '2-digit', minute: '2-digit' })
  : '')

const fmtSgFull = (iso, locale) => (iso
  ? new Date(iso).toLocaleString(locale, { timeZone: SINGAPORE, dateStyle: 'medium', timeStyle: 'short' })
  : '')

const fmtSidebarTime = (iso, locale, t) => {
  if (!iso) return ''
  const today = sgDayKey(Date.now())
  const yesterday = sgDayKey(Date.now() - 86_400_000)
  const day = sgDayKey(iso)
  if (day === today) return fmtSgTime(iso, locale)
  if (day === yesterday) return t('cases.comm.yesterday')
  return new Date(iso).toLocaleDateString(locale, { timeZone: SINGAPORE, day: 'numeric', month: 'short' })
}

const fmtThreadDay = (iso, locale, t) => {
  const today = sgDayKey(Date.now())
  const yesterday = sgDayKey(Date.now() - 86_400_000)
  const day = sgDayKey(iso)
  if (day === today) return t('cases.comm.today')
  if (day === yesterday) return t('cases.comm.yesterday')
  return new Date(iso).toLocaleDateString(locale, { timeZone: SINGAPORE, weekday: 'short', day: 'numeric', month: 'short' })
}

const safeIsoOrNull = (local) => {
  if (!local) return null
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const toLocalInput = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const sg = new Date(d.toLocaleString('en-US', { timeZone: SINGAPORE }))
  const pad = (n) => String(n).padStart(2, '0')
  return `${sg.getFullYear()}-${pad(sg.getMonth() + 1)}-${pad(sg.getDate())}T${pad(sg.getHours())}:${pad(sg.getMinutes())}`
}

const derivedStatusOf = (c) => c?.conversationStatus || (
  (c?.failedCount || 0) > 0
    ? 'sending_failed'
    : c?.repliedStatus === 'awaiting_reply'
      ? 'needs_reply'
      : c?.repliedStatus === 'replied'
        ? 'awaiting_response'
        : ((c?.unreadCount || 0) > 0 || c?.lastMessageDirection === 'inbound')
          ? 'needs_reply'
          : c?.lastMessageDirection === 'outbound'
            ? 'awaiting_response'
            : 'up_to_date'
)

const statusPriority = { sending_failed: 0, needs_reply: 1, followup_required: 2, awaiting_response: 3, up_to_date: 4 }

// Selects the default conversation preferring active unread/recent threads without interrupting active drafts.
function pickDefaultContactId(list = [], prevId = '', draftsByContact = {}) {
  if (prevId && list.some((c) => c.id === prevId)) return prevId
  const activeDraftOwner = Object.entries(draftsByContact).find(([, ds]) => ds?.draft?.trim())?.[0]
  if (activeDraftOwner && list.some((c) => c.id === activeDraftOwner)) return activeDraftOwner
  const sorted = [...list].sort((a, b) => {
    const aOff = a.active === false ? 1 : 0
    const bOff = b.active === false ? 1 : 0
    if (aOff !== bOff) return aOff - bOff
    const aUnread = (a.unreadCount || 0) > 0 ? 0 : 1
    const bUnread = (b.unreadCount || 0) > 0 ? 0 : 1
    if (aUnread !== bUnread) return aUnread - bUnread
    const pa = statusPriority[derivedStatusOf(a)] ?? 9
    const pb = statusPriority[derivedStatusOf(b)] ?? 9
    if (pa !== pb) return pa - pb
    const ta = new Date(a.lastMessageAt || a.createdAt || 0).getTime()
    const tb = new Date(b.lastMessageAt || b.createdAt || 0).getTime()
    return tb - ta
  })
  return sorted[0]?.id ?? ''
}

const senderRoleLabel = (role, t) => (
  role === 'manager'
    ? t('cases.comm.roleManager')
    : role === 'member'
      ? t('cases.comm.roleOfficer')
      : ''
)

const sendMethodLabel = (method, t) => (
  method === 'ai_assisted'
    ? t('cases.comm.sendMethodAi')
    : method === 'retry'
      ? t('cases.comm.sendMethodRetry')
      : method === 'template'
        ? t('cases.comm.sendMethodTemplate')
        : ''
)

const channelKey = (ch) => String(ch || '').replace(/\s*\((simulated|manual)\)$/i, '')

const classifyWaError = (msgOrStatus, t) => {
  const code = String(msgOrStatus?.errorCode || msgOrStatus?.lastErrorCode || '').toLowerCase()
  const raw = String(msgOrStatus?.errorMessage || '').toLowerCase()
  if (code === 'whatsapp_not_configured' || code === 'not_configured') return t('cases.wa.errorNotConfigured')
  if (code === 'whatsapp_payment_required' || code === '131042' || /\b(131042|payment|billing)\b/.test(raw)) {
    return msgOrStatus?.errorMessage || t('cases.wa.errorPaymentRequired')
  }
  if (code === 'whatsapp_business_ineligible' || code === '131031' || /\b(131031|eligib|locked|suspended|restricted)\b/.test(raw)) {
    return msgOrStatus?.errorMessage || t('cases.wa.errorBusinessIneligible')
  }
  if (code === 'recipient_not_allowlisted') return msgOrStatus?.errorMessage || t('cases.wa.errorAllowlist')
  if (code === 'window_closed' || code === '131047' || /\b(131047|re-engagement)\b/.test(raw)) {
    return msgOrStatus?.errorMessage || t('cases.wa.errorWindowClosed')
  }
  if (code === 'auth_failed' || code === 'whatsapp_auth_expired' || code === 'oauth_error' || /\b(190|token|unauthori|auth)\b/.test(raw)) {
    return t('cases.wa.errorAuthFailed')
  }
  if (code === 'rate_limited' || code === 'whatsapp_rate_limited' || /\b(rate limit|130429|131056|too many requests)\b/.test(raw)) {
    return t('cases.wa.errorRateLimited')
  }
  if (code === 'provider_unavailable' || /\b(unavailable|503|502|504|timeout)\b/.test(raw)) return t('cases.wa.errorProviderUnavailable')
  return msgOrStatus?.errorMessage || ''
}

function getAvailabilityInfo({ contact, waStatus, sendMode, hasTemplate, locked, draftText, unresolvedPlaceholders = [], t, locale }) {
  if (locked) {
    return { tone: 'neutral', text: t('cases.comm.availArchived'), canSend: false, disabledReason: t('cases.comm.availArchived') }
  }
  if (!contact) {
    return { tone: 'neutral', text: '', canSend: false, disabledReason: t('cases.comm.selectContactPrompt') }
  }
  if (contact.active === false) {
    const reason = t('cases.comm.availInactive')
    return { tone: 'danger', text: reason, canSend: false, disabledReason: reason }
  }
  if (contact.optedOutAt || contact.consentStatus === 'opted_out') {
    const reason = t('cases.comm.availOptedOut')
    return { tone: 'danger', text: reason, canSend: false, disabledReason: reason }
  }
  if (!contact.whatsappEligible || contact.consentStatus !== 'granted' || !contact.hasPhone) {
    const reason = t('cases.comm.availNoPermission')
    return { tone: 'warning', text: reason, canSend: false, disabledReason: reason }
  }
  if (!waStatus?.outboundConfigured) {
    const reason = t('cases.wa.errorNotConfigured')
    return { tone: 'warning', text: reason, canSend: false, disabledReason: reason }
  }
  if (waStatus?.lastErrorCode === 'auth_failed') {
    const reason = t('cases.wa.errorAuthFailed')
    return { tone: 'danger', text: reason, canSend: false, disabledReason: reason }
  }
  const closedText = SHOW_WHATSAPP_TEMPLATES ? t('cases.comm.availTemplateOnly') : t('cases.comm.availWaitingInbound')
  const availText = contact.windowOpen
    ? (contact.windowOpenUntil ? t('cases.comm.availUntil', { time: fmtSgFull(contact.windowOpenUntil, locale) }) : t('cases.comm.availCanReply'))
    : closedText
  const placeholderReason = unresolvedPlaceholders.length > 0
    ? t('cases.wa.unresolvedPlaceholders', { tokens: unresolvedPlaceholders.join(', ') })
    : ''
  if (SHOW_WHATSAPP_TEMPLATES && sendMode === 'template') {
    const ok = hasTemplate && draftText.trim().length > 0 && unresolvedPlaceholders.length === 0
    return {
      tone: contact.windowOpen ? 'success' : 'warning',
      text: availText,
      canSend: ok,
      disabledReason: placeholderReason || (!hasTemplate ? t('cases.wa.noTemplates') : !draftText.trim() ? t('cases.wa.draftPlaceholder') : ''),
    }
  }
  if (!contact.windowOpen) {
    return { tone: 'warning', text: availText, canSend: false, disabledReason: closedText }
  }
  if (unresolvedPlaceholders.length > 0) {
    return { tone: 'warning', text: availText, canSend: false, disabledReason: placeholderReason }
  }
  return {
    tone: 'success',
    text: availText,
    canSend: draftText.trim().length > 0,
    disabledReason: draftText.trim().length > 0 ? '' : t('cases.wa.draftPlaceholder'),
  }
}

export default function CaseCommsWorkspace(props) {
  const { kase, me } = props
  return <CaseCommsInner key={`${kase.id}:${me?.id || 'anon'}`} {...props} />
}

function CaseCommsInner({ kase, me, teams, actions, integrations, whatsappStatus, focusTarget }) {
  const t = useT()
  const locale = useLocale()
  const locked = Boolean(kase.archivedAt) || ['closed', 'cancelled'].includes(caseStage(kase))
  const isManager = me?.role === 'manager'
  const meName = me?.displayName || me?.email || ''
  const initialView = focusTarget?.ruleId === 'resident_callback' ? 'activity' : 'conversations'

  const [subtab, setSubtab] = useState(initialView)
  const [insightsOpen, setInsightsOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileShowThread, setMobileShowThread] = useState(false)

  // Live contacts & active WhatsApp conversation thread state
  const [contacts, setContacts] = useState([])
  const [selectedContactId, setSelectedContactId] = useState('')
  const [contactsLoading, setContactsLoading] = useState(false)
  const [contactsError, setContactsError] = useState(null)
  const [revealedPhones, setRevealedPhones] = useState({})
  const [sidebarSearch, setSidebarSearch] = useState('')
  const [sidebarFilter, setSidebarFilter] = useState('all')
  const [showInactiveContacts, setShowInactiveContacts] = useState(false)

  const [waMessages, setWaMessages] = useState([])
  const [waHasMore, setWaHasMore] = useState(false)
  const [waNextBefore, setWaNextBefore] = useState(null)
  const [waLoading, setWaLoading] = useState(false)
  const [waRefreshing, setWaRefreshing] = useState(false)
  const [waError, setWaError] = useState(null)
  const [waLiveStatus, setWaLiveStatus] = useState(whatsappStatus ?? null)
  const [lastSyncedAt, setLastSyncedAt] = useState(null)
  const [templates, setTemplates] = useState([])
  const [templatesConfigured, setTemplatesConfigured] = useState(false)
  const [threadSearch, setThreadSearch] = useState('')
  const [threadFilter, setThreadFilter] = useState('all')
  const [threadSearchOpen, setThreadSearchOpen] = useState(false)
  const [showJumpLatest, setShowJumpLatest] = useState(false)

  // Per-contact isolated drafts, language preferences, summaries, translations & AI intelligence
  const [draftsByContact, setDraftsByContact] = useState({})
  const [savedDraftMeta, setSavedDraftMeta] = useState({})
  const [draftSaveBusy, setDraftSaveBusy] = useState(false)
  const [discardDraftOpen, setDiscardDraftOpen] = useState(false)
  const [preferredLangByContact, setPreferredLangByContact] = useState({})
  const [summaryByContact, setSummaryByContact] = useState({})
  const [intelByContact, setIntelByContact] = useState({})
  const [translationsByMsg, setTranslationsByMsg] = useState({})
  const [translatingMsgId, setTranslatingMsgId] = useState(null)

  const [draftBusy, setDraftBusy] = useState(false)
  const [draftError, setDraftError] = useState(null)
  const [summaryBusy, setSummaryBusy] = useState(false)
  const [intelBusy, setIntelBusy] = useState(false)
  const [intelError, setIntelError] = useState(null)
  const [intelSavedNote, setIntelSavedNote] = useState('')
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [selectMsgsMode, setSelectMsgsMode] = useState(false)
  const [contextLimitHit, setContextLimitHit] = useState(false)
  const [showPreviewDialog, setShowPreviewDialog] = useState(false)

  // Send confirmation, failure, retry & reconciliation state
  const [reviewOpen, setReviewOpen] = useState(false)
  const [sendBusy, setSendBusy] = useState(false)
  const [sendError, setSendError] = useState(null)
  const [sendNotice, setSendNotice] = useState(null)
  const [optimisticSending, setOptimisticSending] = useState(null)
  const [sseState, setSseState] = useState('idle')
  const [routeDialogOpen, setRouteDialogOpen] = useState(false)
  const [routeTargetCaseId, setRouteTargetCaseId] = useState('')
  const [routeReason, setRouteReason] = useState('')
  const [routeBusy, setRouteBusy] = useState(false)
  const [routeError, setRouteError] = useState(null)
  const [routeNotice, setRouteNotice] = useState(null)
  const [retryTargetMsg, setRetryTargetMsg] = useState(null)
  const [retryRequestId, setRetryRequestId] = useState('')
  const [retryBusy, setRetryBusy] = useState(false)
  const [retryError, setRetryError] = useState(null)
  const [reconcileId, setReconcileId] = useState(null)
  const [reconcileOutcome, setReconcileOutcome] = useState('confirmed_sent')
  const [reconcileNote, setReconcileNote] = useState('')
  const [ackId, setAckId] = useState(null)
  const [ackNote, setAckNote] = useState('')

  // Contact Drawer / Detail / Status / Settings / Log Communication Dialogs
  const [contactDialogOpen, setContactDialogOpen] = useState(false)
  const [editingContactId, setEditingContactId] = useState(null)
  const [contactDetailId, setContactDetailId] = useState(null)
  const [contactStatusTarget, setContactStatusTarget] = useState(null) // { contact, action: 'deactivate' | 'reactivate' }
  const [contactStatusReason, setContactStatusReason] = useState('')
  const [contactStatusBusy, setContactStatusBusy] = useState(false)
  const [contactStatusError, setContactStatusError] = useState(null)
  const [sharedPhoneWarning, setSharedPhoneWarning] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [logDialogOpen, setLogDialogOpen] = useState(focusTarget?.ruleId === 'resident_callback')
  const [logChannelFilter, setLogChannelFilter] = useState('all')
  const [logContactFilter, setLogContactFilter] = useState('all')
  const [showVoidedComms, setShowVoidedComms] = useState(false)
  const [commEditTarget, setCommEditTarget] = useState(null)
  const [commVoidTarget, setCommVoidTarget] = useState(null)
  const [commVoidReason, setCommVoidReason] = useState('')
  const [commExpandedRevs, setCommExpandedRevs] = useState({})
  const [selectedLogIds, setSelectedLogIds] = useState([])
  const [taskDraft, setTaskDraft] = useState(null)
  const [logBusy, setLogBusy] = useState(false)
  const [logError, setLogError] = useState(null)

  const threadRef = useRef(null)
  const threadSeqRef = useRef(0)
  const contactsAbortRef = useRef(null)
  const threadAbortRef = useRef(null)
  const pollInFlightRef = useRef(false)
  const pendingPollRef = useRef(false)
  const prevSseStateRef = useRef('idle')
  const selectedContactRef = useRef('')
  const forceScrollBottomRef = useRef(false)
  const nearBottomRef = useRef(true)
  const scrollRafRef = useRef(0)
  const lastSavedSigRef = useRef({})
  const pollFnRef = useRef(null)
  const draftsByContactRef = useRef({})
  const insightsBtnRef = useRef(null)
  const insightsCloseRef = useRef(null)
  const wasInsightsOpenRef = useRef(false)

  useEffect(() => {
    draftsByContactRef.current = draftsByContact
  }, [draftsByContact])

  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') {
      wasInsightsOpenRef.current = insightsOpen
      return undefined
    }
    if (insightsOpen && !wasInsightsOpenRef.current) {
      requestAnimationFrame(() => insightsCloseRef.current?.focus?.())
    } else if (!insightsOpen && wasInsightsOpenRef.current) {
      requestAnimationFrame(() => insightsBtnRef.current?.focus?.())
    }
    wasInsightsOpenRef.current = insightsOpen
    return undefined
  }, [insightsOpen])

  const selectedContact = contacts.find((c) => c.id === selectedContactId) ?? contacts[0] ?? null
  useEffect(() => {
    selectedContactRef.current = selectedContact?.id ?? ''
  }, [selectedContact?.id])

  const rawDraftState = selectedContact?.id ? draftsByContact[selectedContact.id] : null
  const currentDraftState = selectedContact?.id
    ? {
      ...EMPTY_DRAFT_STATE(),
      lang: preferredLangByContact[selectedContact.id] || 'auto',
      ...(rawDraftState ?? {}),
      sendMode: SHOW_WHATSAPP_TEMPLATES ? (rawDraftState?.sendMode || 'freeform') : 'freeform',
    }
    : { ...EMPTY_DRAFT_STATE(), sendMode: 'freeform' }

  const updateContactDraft = useCallback((contactId, updater) => {
    if (!contactId) return
    setDraftsByContact((prev) => {
      const base = prev[contactId] ?? {
        ...EMPTY_DRAFT_STATE(),
        lang: preferredLangByContact[contactId] || 'auto',
      }
      const nextPatch = typeof updater === 'function' ? updater(base) : updater
      const merged = { ...base, ...nextPatch }
      const contentChanged =
        merged.draft !== base.draft ||
        merged.sendMode !== base.sendMode ||
        merged.templateName !== base.templateName ||
        (merged.templateVars ?? []).join('|') !== (base.templateVars ?? []).join('|')
      if (contentChanged && nextPatch.sendConfirmed === undefined) {
        merged.sendConfirmed = false
        merged.requestId = randomRequestId()
      }
      if (!base.draft.trim() && merged.draft.trim()) {
        merged.draftStartedAt = nextPatch.draftStartedAt || base.draftStartedAt || new Date().toISOString()
        merged.dismissedConcurrentReplyId = null
      } else if (!merged.draft.trim() && merged.sendMode !== 'template') {
        merged.draftStartedAt = null
        merged.dismissedConcurrentReplyId = null
        merged.aiModeUsed = null
      }
      return { ...prev, [contactId]: merged }
    })
  }, [preferredLangByContact])

  // Escape key closes the on-demand Insights drawer first without dismissing CaseDetails.
  useEffect(() => {
    if (!insightsOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      if (document.querySelectorAll('[role="dialog"]').length > 1) return
      e.preventDefault()
      e.stopPropagation()
      setInsightsOpen(false)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [insightsOpen])

  const loadContactsAndTemplates = useCallback(async ({ silent = false } = {}) => {
    if (!actions?.listContacts) return
    if (!silent) {
      contactsAbortRef.current?.abort()
      contactsAbortRef.current = typeof AbortController === 'function' ? new AbortController() : null
      setContactsLoading(true)
      setContactsError(null)
    }
    const signal = !silent ? contactsAbortRef.current?.signal : undefined
    try {
      const res = await actions.listContacts(kase.id, signal ? { signal } : undefined)
      if (signal?.aborted) return
      const list = res?.contacts ?? []
      setContacts(list)
      if (res?.whatsappStatus) setWaLiveStatus(res.whatsappStatus)
      setSelectedContactId((prev) => pickDefaultContactId(list, prev, draftsByContactRef.current))
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) return
      if (!silent) setContactsError(err.message)
    } finally {
      if (!silent && !signal?.aborted) setContactsLoading(false)
    }
    if (SHOW_WHATSAPP_TEMPLATES && !silent && actions?.listWhatsAppTemplates) {
      actions.listWhatsAppTemplates(kase.id, false, signal ? { signal } : undefined).then((res) => {
        if (signal?.aborted) return
        setTemplatesConfigured(Boolean(res?.configured))
        const list = res?.templates ?? []
        setTemplates(list)
      }).catch(() => {})
    }
    if (!silent && actions?.listWhatsAppDrafts) {
      actions.listWhatsAppDrafts(kase.id, signal ? { signal } : undefined).then((res) => {
        if (signal?.aborted) return
        const rows = res?.drafts ?? []
        if (!rows.length) return
        setDraftsByContact((prev) => {
          const next = { ...prev }
          for (const d of rows) {
            if (!d?.contactId || next[d.contactId]?.draft?.trim()) continue
            const vars = Array.isArray(d.templateVariables) ? [...d.templateVariables, '', '', ''].slice(0, 3) : ['', '', '']
            next[d.contactId] = {
              ...EMPTY_DRAFT_STATE(),
              sendMode: d.mode || 'freeform',
              draft: d.body || '',
              templateName: d.templateName || '',
              templateVars: vars,
              lang: d.templateLanguage || 'auto',
              draftStartedAt: d.updatedAt || new Date().toISOString(),
            }
            lastSavedSigRef.current[d.contactId] = JSON.stringify({ mode: d.mode || 'freeform', body: d.body || '', templateName: d.templateName || '', vars })
          }
          return next
        })
        setSavedDraftMeta((prev) => {
          const next = { ...prev }
          for (const d of rows) {
            if (d?.contactId) next[d.contactId] = { updatedAt: d.updatedAt, restored: true }
          }
          return next
        })
      }).catch(() => {})
    }
  }, [actions, kase.id])

  useEffect(() => {
    loadContactsAndTemplates()
    return () => {
      contactsAbortRef.current?.abort()
    }
  }, [loadContactsAndTemplates])

  const loadThread = useCallback(async (contactId, { before = null, append = false, silent = false } = {}) => {
    if (!actions?.listWhatsAppMessages || !contactId) {
      if (!silent) {
        setWaMessages([])
        setWaHasMore(false)
      }
      return
    }
    const seq = ++threadSeqRef.current
    if (!silent) {
      threadAbortRef.current?.abort()
      threadAbortRef.current = typeof AbortController === 'function' ? new AbortController() : null
    }
    const signal = !silent ? threadAbortRef.current?.signal : undefined
    const el = threadRef.current
    const wasNearBottom = el ? (el.scrollHeight - el.scrollTop - el.clientHeight < 90) : true
    const prevScrollHeight = el?.scrollHeight ?? 0
    const prevScrollTop = el?.scrollTop ?? 0

    if (silent) {
      setWaRefreshing(true)
    } else {
      setWaLoading(true)
      setWaError(null)
    }
    try {
      const res = await actions.listWhatsAppMessages(kase.id, {
        contactId,
        limit: 20,
        markRead: !append,
        ...(before ? { before } : {}),
      }, signal ? { signal } : undefined)
      if (signal?.aborted || seq !== threadSeqRef.current) return
      const rows = res?.messages ?? []
      setWaMessages((prev) => {
        if (append) return mergeThreadMessages(rows, prev)
        if (silent) return mergeThreadMessages(prev, rows)
        return rows
      })
      setWaHasMore(Boolean(res?.hasMore))
      setWaNextBefore(res?.nextBefore ?? null)
      if (res?.contacts) setContacts(res.contacts)
      if (res?.whatsappStatus) setWaLiveStatus(res.whatsappStatus)
      setLastSyncedAt(new Date())

      if (append && el) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = requestAnimationFrame(() => {
          el.scrollTop = Math.max(0, el.scrollHeight - prevScrollHeight + prevScrollTop)
          const dist = el.scrollHeight - el.scrollTop - el.clientHeight
          nearBottomRef.current = dist < 90
          setShowJumpLatest(dist > 140)
        })
      } else if ((forceScrollBottomRef.current || wasNearBottom) && el) {
        forceScrollBottomRef.current = false
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight
          nearBottomRef.current = true
          setShowJumpLatest(false)
        })
      } else if (el) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = requestAnimationFrame(() => {
          el.scrollTop = prevScrollTop
          const dist = el.scrollHeight - el.scrollTop - el.clientHeight
          nearBottomRef.current = dist < 90
          setShowJumpLatest(dist > 140 || rows.length > 0)
        })
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) return
      if (!silent && seq === threadSeqRef.current) setWaError(err.message)
    } finally {
      if (silent) setWaRefreshing(false)
      else if (seq === threadSeqRef.current && !signal?.aborted) setWaLoading(false)
    }
  }, [actions, kase.id])

  useEffect(() => {
    if (selectedContact?.id) {
      forceScrollBottomRef.current = true
      nearBottomRef.current = true
      loadThread(selectedContact.id)
      return () => {
        threadAbortRef.current?.abort()
        cancelAnimationFrame(scrollRafRef.current)
      }
    }
    setWaMessages([])
    setWaHasMore(false)
    return undefined
  }, [kase.id, selectedContact?.id, loadThread])

  // Controlled live sync (SSE stream + safety background polling) whenever CaseCommsWorkspace is open,
  // preserving drafts and scroll position while queuing any SSE event arriving mid-poll.
  useEffect(() => {
    if (!actions?.listWhatsAppMessages && !actions?.listContacts) return undefined
    const poll = async ({ force = false } = {}) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (pollInFlightRef.current) {
        if (force) pendingPollRef.current = true
        return
      }
      pollInFlightRef.current = true
      try {
        const activeId = selectedContactRef.current
        if (activeId && actions?.listWhatsAppMessages) await loadThread(activeId, { silent: true })
        else await loadContactsAndTemplates({ silent: true })
      } finally {
        pollInFlightRef.current = false
        if (pendingPollRef.current) {
          pendingPollRef.current = false
          void poll({ force: false })
        }
      }
    }
    pollFnRef.current = poll
    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void poll({ force: true })
    }
    const timer = setInterval(() => { void poll({ force: false }) }, sseState === 'connected' ? 20_000 : 5_000)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onFocusOrVisible)
    if (typeof window !== 'undefined') window.addEventListener('focus', onFocusOrVisible)
    return () => {
      if (pollFnRef.current === poll) pollFnRef.current = null
      clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onFocusOrVisible)
      if (typeof window !== 'undefined') window.removeEventListener('focus', onFocusOrVisible)
    }
  }, [sseState, actions?.listWhatsAppMessages, actions?.listContacts, loadThread, loadContactsAndTemplates])

  const subscribeSseFn = actions?.subscribeWhatsAppSync
  useEffect(() => {
    if (typeof subscribeSseFn !== 'function') return undefined
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null
    const stop = subscribeSseFn({
      signal: ctrl?.signal,
      onStatusChange: (rawStatus) => {
        const nextStatus = rawStatus || 'idle'
        const prev = prevSseStateRef.current
        prevSseStateRef.current = nextStatus
        setSseState(nextStatus)
        if (nextStatus === 'connected' && prev === 'reconnecting') {
          void pollFnRef.current?.({ force: true })
        }
      },
      onEvent: (ev) => {
        if (!ev || ev.caseId === kase.id || ev.type === 'unmatched' || ev.type === 'resync') {
          void pollFnRef.current?.({ force: true })
        }
      },
    })
    return () => {
      ctrl?.abort()
      stop?.()
      prevSseStateRef.current = 'idle'
      setSseState('idle')
    }
  }, [kase.id, subscribeSseFn])

  const handleThreadScroll = useCallback(() => {
    const el = threadRef.current
    if (!el) return
    cancelAnimationFrame(scrollRafRef.current)
    forceScrollBottomRef.current = false
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    nearBottomRef.current = dist < 90
    setShowJumpLatest(dist > 140)
  }, [])

  const inactiveContactsCount = useMemo(
    () => contacts.filter((c) => c.active === false).length,
    [contacts],
  )

  const filteredContacts = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase()
    return contacts
      .filter((c) => {
        if (!showInactiveContacts && c.active === false && c.id !== selectedContact?.id) return false
        if (sidebarFilter === 'needs_reply') {
          const st = derivedStatusOf(c)
          if (st !== 'needs_reply' && st !== 'sending_failed' && st !== 'followup_required') return false
        } else if (sidebarFilter === 'resident' && c.contactType !== 'resident') {
          return false
        } else if (sidebarFilter === 'contractor' && c.contactType !== 'contractor') {
          return false
        } else if (sidebarFilter === 'agency' && c.contactType !== 'agency') {
          return false
        }
        if (!q) return true
        return (
          c.name.toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.roleLabel || '').toLowerCase().includes(q) ||
          (c.lastMessagePreview || '').toLowerCase().includes(q) ||
          roleLabel(c.contactType, t).toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const aOff = a.active === false ? 1 : 0
        const bOff = b.active === false ? 1 : 0
        if (aOff !== bOff) return aOff - bOff
        const pa = statusPriority[derivedStatusOf(a)] ?? 9
        const pb = statusPriority[derivedStatusOf(b)] ?? 9
        if (pa !== pb) return pa - pb
        const ta = new Date(a.lastMessageAt || a.createdAt || 0).getTime()
        const tb = new Date(b.lastMessageAt || b.createdAt || 0).getTime()
        return tb - ta
      })
  }, [contacts, sidebarSearch, sidebarFilter, showInactiveContacts, selectedContact?.id, t])

  const displayedWaMessages = useMemo(() => {
    const q = threadSearch.trim().toLowerCase()
    const baseList = optimisticSending &&
      selectedContact?.id === optimisticSending.contactId &&
      !waMessages.some((m) => m.clientRequestId && m.clientRequestId === optimisticSending.clientRequestId)
      ? [...waMessages, optimisticSending]
      : waMessages
    return baseList.filter((m) => {
      if (threadFilter === 'inbound' && m.direction !== 'inbound') return false
      if (threadFilter === 'outbound' && m.direction !== 'outbound') return false
      if (threadFilter === 'failed_or_unknown' && !['failed', 'delivery_unknown'].includes(m.status)) return false
      if (!q) return true
      return (
        (m.body || '').toLowerCase().includes(q) ||
        (m.templateName || '').toLowerCase().includes(q) ||
        (m.senderLabel || '').toLowerCase().includes(q) ||
        (m.errorMessage || '').toLowerCase().includes(q)
      )
    })
  }, [waMessages, optimisticSending, selectedContact?.id, threadSearch, threadFilter])

  const totalUnread = contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0)
  const activeTemplate = currentDraftState.templateName
    ? (templates.find((tp) => tp.name === currentDraftState.templateName) ?? null)
    : null
  const effectiveBody = currentDraftState.sendMode === 'template' && activeTemplate
    ? activeTemplate.bodyText.replace(/\{\{(\d+)\}\}/g, (_, idx) => currentDraftState.templateVars[Number(idx) - 1]?.trim() || `[#${idx}]`)
    : currentDraftState.draft
  const unresolvedPlaceholders = useMemo(() => findUnresolvedAiPlaceholders(effectiveBody), [effectiveBody])

  const availability = getAvailabilityInfo({
    contact: selectedContact,
    waStatus: waLiveStatus,
    sendMode: currentDraftState.sendMode,
    hasTemplate: Boolean(activeTemplate),
    locked,
    draftText: effectiveBody,
    unresolvedPlaceholders,
    t,
    locale,
  })

  // Discreet conflict detection: notifies if a colleague replied after this user began drafting, without overwriting private drafts.
  const conflictingReply = useMemo(() => {
    if (!selectedContact?.id || !currentDraftState.draft.trim() || !currentDraftState.draftStartedAt) return null
    const startedMs = new Date(currentDraftState.draftStartedAt).getTime()
    if (Number.isNaN(startedMs)) return null
    const threadMatch = [...waMessages]
      .reverse()
      .find((m) => (
        m.contactId === selectedContact.id
        && m.direction === 'outbound'
        && m.senderUserId
        && m.senderUserId !== me?.id
        && !['failed', 'delivery_unknown'].includes(m.status)
        && new Date(m.createdAt).getTime() > startedMs
      ))
    if (threadMatch) {
      if (currentDraftState.dismissedConcurrentReplyId === threadMatch.id) return null
      return {
        id: threadMatch.id,
        who: threadMatch.senderLabel || t('cases.comm.staffRole'),
        at: threadMatch.createdAt,
      }
    }
    if (
      selectedContact.lastReplyByUserId
      && selectedContact.lastReplyByUserId !== me?.id
      && selectedContact.lastSuccessfulReplyAt
      && new Date(selectedContact.lastSuccessfulReplyAt).getTime() > startedMs
    ) {
      const fid = `summary:${selectedContact.lastSuccessfulReplyAt}`
      if (currentDraftState.dismissedConcurrentReplyId === fid) return null
      return {
        id: fid,
        who: selectedContact.lastReplyByLabel || t('cases.comm.staffRole'),
        at: selectedContact.lastSuccessfulReplyAt,
      }
    }
    return null
  }, [selectedContact, waMessages, currentDraftState.draft, currentDraftState.draftStartedAt, currentDraftState.dismissedConcurrentReplyId, me?.id, t])

  const selectConversation = (contactId) => {
    setSelectedContactId(contactId)
    setMobileShowThread(true)
    setReviewOpen(false)
    setTemplateDialogOpen(false)
    setShowJumpLatest(false)
    setSendError(null)
    setSendNotice(null)
    setDraftError(null)
    setContextLimitHit(false)
  }

  const toggleWaContextMsg = (msgId) => {
    if (!selectedContact?.id) return
    const cur = currentDraftState.selectedWaIds
    if (cur.includes(msgId)) {
      setContextLimitHit(false)
      updateContactDraft(selectedContact.id, { selectedWaIds: cur.filter((x) => x !== msgId) })
      return
    }
    if (cur.length >= MAX_CONTEXT_MSGS) {
      setContextLimitHit(true)
      return
    }
    setContextLimitHit(false)
    updateContactDraft(selectedContact.id, { selectedWaIds: [...cur, msgId] })
  }

  const openContactForm = (contact = null) => {
    setEditingContactId(contact?.id ?? null)
    setSharedPhoneWarning(0)
    setContactDialogOpen(true)
  }

  const revealPhone = async (contactId) => {
    if (revealedPhones[contactId]) {
      setRevealedPhones((p) => { const n = { ...p }; delete n[contactId]; return n })
      return
    }
    if (!actions?.revealContactPhone) return
    try {
      const res = await actions.revealContactPhone(kase.id, contactId)
      if (res?.phone) setRevealedPhones((p) => ({ ...p, [contactId]: res.phone }))
    } catch (err) {
      setContactsError(err.message)
    }
  }

  const runAiDraft = async (mode, overrideIds = null) => {
    if (!actions?.draftWhatsAppReply || !selectedContact?.id) return
    const targetContactId = selectedContact.id
    const ds = draftsByContact[targetContactId] ?? currentDraftState
    setDraftBusy(true)
    setDraftError(null)
    try {
      const selectedMessageIds = Array.isArray(overrideIds) ? overrideIds : ds.selectedWaIds
      const res = await actions.draftWhatsAppReply(kase.id, {
        contactId: targetContactId,
        selectedMessageIds,
        selectedEventIds: [],
        language: ds.lang || 'auto',
        tone: ds.tone || 'professional',
        mode,
        existingDraft: ds.draft,
        instruction: ds.instruction,
      })
      const rawSuggested = res?.draft || ''
      const suggestedText = resolveLocalWhatsAppPlaceholders(rawSuggested, {
        contactName: selectedContact.name,
        caseNumber: kase.number,
        senderName: me?.displayName,
      })
      const hasExistingDraft = Boolean(ds.draft && ds.draft.trim())
      const isAdditiveSuggest = mode === 'generate' || mode === 'progress_update'
      if (hasExistingDraft && isAdditiveSuggest && suggestedText) {
        updateContactDraft(targetContactId, {
          pendingSuggestion: {
            text: suggestedText,
            mode,
            aiSource: res?.aiSource ?? null,
            model: res?.model ?? null,
            fallbackReason: res?.fallbackReason ?? null,
            cautions: res?.cautions ?? [],
            detectedLanguage: res?.detectedLanguage ?? ds.detectedLanguage,
            privacyPreview: res?.preview ?? ds.privacyPreview,
          },
        })
      } else {
        updateContactDraft(targetContactId, {
          previousDraft: hasExistingDraft && suggestedText && suggestedText !== ds.draft ? ds.draft : null,
          draft: suggestedText || ds.draft,
          pendingSuggestion: null,
          aiGenerated: true,
          aiModeUsed: mode,
          aiSource: res?.aiSource ?? null,
          model: res?.model ?? null,
          fallbackReason: res?.fallbackReason ?? null,
          cautions: res?.cautions ?? [],
          detectedLanguage: res?.detectedLanguage ?? ds.detectedLanguage,
          privacyPreview: res?.preview ?? ds.privacyPreview,
          ...(ds.sendMode === 'template' && selectedContact.windowOpen ? { sendMode: 'freeform' } : {}),
        })
      }
    } catch (err) {
      setDraftError(err.message)
    } finally {
      setDraftBusy(false)
    }
  }

  const loadPrivacyPreview = async () => {
    if (!selectedContact?.id) return
    if (!actions?.getWhatsAppDraftContext) {
      if (currentDraftState.privacyPreview) setShowPreviewDialog(true)
      return
    }
    try {
      const res = await actions.getWhatsAppDraftContext(kase.id, {
        contactId: selectedContact.id,
        selectedMessageIds: currentDraftState.selectedWaIds,
        selectedEventIds: [],
        instruction: currentDraftState.instruction,
        existingDraft: currentDraftState.draft,
      })
      if (res?.preview) updateContactDraft(selectedContact.id, { privacyPreview: res.preview })
      setShowPreviewDialog(true)
    } catch (err) {
      setDraftError(err.message)
    }
  }

  const runSummarize = async () => {
    if (!selectedContact?.id) return
    const targetContactId = selectedContact.id
    setSummaryBusy(true)
    try {
      if (actions?.summarizeConversation) {
        const res = await actions.summarizeConversation(kase.id, {
          contactId: targetContactId,
          selectedMessageIds: currentDraftState.selectedWaIds,
          language: currentDraftState.lang === 'auto' ? 'en' : currentDraftState.lang,
        })
        setSummaryByContact((prev) => ({
          ...prev,
          [targetContactId]: {
            ...(res?.summary ?? {}),
            aiSource: res?.aiSource,
            model: res?.model,
            fallbackReason: res?.fallbackReason,
          },
        }))
      }
      setInsightsOpen(true)
    } catch (err) {
      setDraftError(err.message)
    } finally {
      setSummaryBusy(false)
    }
  }

  const runIdentifyFollowUps = async (overrideMsgIds = null, overrideEventIds = null) => {
    if (!actions?.analyzeCommunications) return
    const targetContactId = selectedContact?.id || null
    const msgIds = Array.isArray(overrideMsgIds) ? overrideMsgIds : (targetContactId ? currentDraftState.selectedWaIds : [])
    const evIds = Array.isArray(overrideEventIds) ? overrideEventIds : []
    setIntelBusy(true)
    setIntelError(null)
    setIntelSavedNote('')
    setInsightsOpen(true)
    try {
      const res = await actions.analyzeCommunications(kase.id, {
        ...(targetContactId ? { contactId: targetContactId } : {}),
        selectedMessageIds: msgIds,
        selectedEventIds: evIds,
        language: currentDraftState.lang === 'auto' ? 'en' : currentDraftState.lang,
      })
      const items = (res?.actions ?? []).map((a, idx) => ({
        ...a,
        _key: `${Date.now()}-${idx}-${a.title}`,
        dueLocal: a.proposedDue ? toLocalInput(a.proposedDue) : '',
      }))
      setIntelByContact((prev) => ({
        ...prev,
        [targetContactId || '_case']: {
          items,
          analyzedAt: new Date().toISOString(),
          meta: { aiSource: res?.aiSource, model: res?.model, fallbackReason: res?.fallbackReason },
        },
      }))
    } catch (err) {
      setIntelError(err.message)
    } finally {
      setIntelBusy(false)
    }
  }

  const translateSingleMessage = async (msg) => {
    if (!actions?.translateMessage || !msg?.id) return
    const targetLang = currentDraftState.lang && currentDraftState.lang !== 'auto'
      ? currentDraftState.lang
      : 'en'
    setTranslatingMsgId(msg.id)
    try {
      const res = await actions.translateMessage(kase.id, {
        messageId: msg.id,
        contactId: selectedContact?.id || msg.contactId || null,
        language: targetLang,
      })
      setTranslationsByMsg((prev) => ({ ...prev, [msg.id]: res }))
    } catch (err) {
      setWaError(err.message)
    } finally {
      setTranslatingMsgId(null)
    }
  }

  const saveIntelAsCheckpoint = async (item) => {
    if (!item?.title?.trim()) return
    const key = selectedContact?.id || '_case'
    const fn = actions?.createCommunicationAction ?? ((id, payload) => actions.addCheckpoint(id, { ...payload, requiredForClosure: false }))
    if (!fn) return
    setIntelBusy(true)
    setIntelError(null)
    try {
      await fn(kase.id, { kind: item.kind || 'other', title: item.title.trim(), due: safeIsoOrNull(item.dueLocal) })
      setIntelByContact((prev) => {
        const cur = prev[key] ?? { items: [], meta: null }
        return { ...prev, [key]: { ...cur, items: cur.items.filter((x) => x._key !== item._key) } }
      })
      setIntelSavedNote(t('cases.tab.commsSaveCheckpoint'))
    } catch (err) {
      setIntelError(err.message)
    } finally {
      setIntelBusy(false)
    }
  }

  const sendViaWhatsApp = async () => {
    if (!actions?.sendWhatsAppMessage || !selectedContact?.id || !currentDraftState.sendConfirmed) return
    const bodyPlaceholders = findUnresolvedAiPlaceholders(effectiveBody)
    if (bodyPlaceholders.length > 0) {
      setSendError(t('cases.wa.unresolvedPlaceholders', { tokens: bodyPlaceholders.join(', ') }))
      return
    }
    const targetContactId = selectedContact.id
    const raw = draftsByContact[targetContactId]
    const ds = { ...EMPTY_DRAFT_STATE(), ...(raw ?? {}), sendMode: raw?.sendMode || currentDraftState.sendMode || 'freeform' }
    setSendBusy(true)
    setSendError(null)
    setSendNotice(null)
    setOptimisticSending({
      id: `sending-${ds.requestId}`,
      caseId: kase.id,
      contactId: targetContactId,
      direction: 'outbound',
      messageMode: ds.sendMode,
      body: effectiveBody,
      status: 'sending',
      matchStatus: 'matched',
      clientRequestId: ds.requestId,
      senderUserId: me?.id ?? null,
      senderLabel: meName || t('cases.comms.outbound'),
      senderRole: me?.role || null,
      sendMethod: ds.sendMode === 'template' ? 'template' : (ds.aiGenerated ? 'ai_assisted' : 'manual'),
      createdAt: new Date().toISOString(),
    })
    forceScrollBottomRef.current = true
    try {
      const tpl = ds.templateName ? (templates.find((tp) => tp.name === ds.templateName) ?? null) : null
      const vars = ds.sendMode === 'template' && tpl
        ? Array.from({ length: tpl.variableCount || 0 }, (_, i) => ds.templateVars[i]?.trim() || '')
        : []
      const res = await actions.sendWhatsAppMessage(kase.id, {
        contactId: targetContactId,
        requestId: ds.requestId,
        confirmed: true,
        mode: ds.sendMode,
        sendMethod: ds.sendMode === 'template' ? 'template' : (ds.aiGenerated ? 'ai_assisted' : 'manual'),
        body: effectiveBody,
        ...(ds.sendMode === 'template' && tpl ? {
          templateName: tpl.name,
          templateLanguage: tpl.language,
          templateVariables: vars,
        } : {}),
      })
      if (res?.outcome === 'failed' || res?.outcome === 'delivery_unknown') {
        setSendError(classifyWaError(res.message, t) || res.message?.errorMessage || t(`cases.wa.status.${res.outcome}`))
      } else {
        setSendNotice(res?.deduplicated ? t('cases.wa.dedupNotice') : t('cases.wa.acceptedNotice'))
        delete lastSavedSigRef.current[targetContactId]
        setSavedDraftMeta((prev) => {
          const next = { ...prev }
          delete next[targetContactId]
          return next
        })
        updateContactDraft(targetContactId, {
          draft: ds.sendMode === 'freeform' ? '' : ds.draft,
          sendMode: 'freeform',
          templateName: '',
          templateVars: ['', '', ''],
          aiGenerated: false,
          aiModeUsed: null,
          cautions: [],
          sendConfirmed: false,
          draftStartedAt: null,
          dismissedConcurrentReplyId: null,
          requestId: randomRequestId(),
        })
      }
      setReviewOpen(false)
      forceScrollBottomRef.current = true
      await loadThread(targetContactId)
    } catch (err) {
      setSendError(err.message)
    } finally {
      setOptimisticSending(null)
      setSendBusy(false)
    }
  }

  const saveDraftForContact = useCallback(async (contactId, ds) => {
    if (!actions?.saveWhatsAppDraft || !contactId || locked) return
    const contact = contacts.find((c) => c.id === contactId)
    if (contact?.active === false) return
    const tpl = ds.templateName ? (templates.find((tp) => tp.name === ds.templateName) ?? null) : null
    const mode = ds.sendMode || 'freeform'
    const body = ds.draft || ''
    if (!body.trim() && !(mode === 'template' && tpl?.name)) return
    const sig = JSON.stringify({ mode, body, templateName: tpl?.name || '', vars: ds.templateVars || [] })
    if (lastSavedSigRef.current[contactId] === sig) return
    setDraftSaveBusy(true)
    try {
      const res = await actions.saveWhatsAppDraft(kase.id, contactId, {
        mode,
        body,
        ...(tpl?.name ? { templateName: tpl.name, templateLanguage: tpl.language || 'en', templateVariables: ds.templateVars || [] } : {}),
      })
      lastSavedSigRef.current[contactId] = sig
      if (res?.draft) {
        setSavedDraftMeta((prev) => ({ ...prev, [contactId]: { updatedAt: res.draft.updatedAt || new Date().toISOString(), restored: false } }))
      }
    } catch (err) {
      setDraftError(err.message)
    } finally {
      setDraftSaveBusy(false)
    }
  }, [actions, contacts, kase.id, locked, templates])

  const selectedContactActive = selectedContact?.active !== false
  const selectedDraftText = currentDraftState.draft
  const selectedDraftMode = currentDraftState.sendMode
  const selectedDraftTpl = currentDraftState.templateName
  const selectedDraftVarsSig = (currentDraftState.templateVars ?? []).join('|')

  useEffect(() => {
    if (!actions?.saveWhatsAppDraft || !selectedContact?.id || locked || !selectedContactActive) return undefined
    if (!selectedDraftText.trim() && !(selectedDraftMode === 'template' && selectedDraftTpl)) return undefined
    const contactId = selectedContact.id
    const timer = setTimeout(() => {
      const ds = draftsByContact[contactId]
      if (ds) saveDraftForContact(contactId, ds)
    }, 1200)
    return () => clearTimeout(timer)
  }, [
    actions?.saveWhatsAppDraft,
    selectedContact?.id,
    selectedContactActive,
    locked,
    selectedDraftText,
    selectedDraftMode,
    selectedDraftTpl,
    selectedDraftVarsSig,
    draftsByContact,
    saveDraftForContact,
  ])

  const discardCurrentDraft = async () => {
    if (!selectedContact?.id) return
    const contactId = selectedContact.id
    setDraftSaveBusy(true)
    try {
      if (actions?.discardWhatsAppDraft) {
        await actions.discardWhatsAppDraft(kase.id, contactId)
      }
      delete lastSavedSigRef.current[contactId]
      setSavedDraftMeta((prev) => {
        const next = { ...prev }
        delete next[contactId]
        return next
      })
      updateContactDraft(contactId, {
        ...EMPTY_DRAFT_STATE(),
        lang: preferredLangByContact[contactId] || 'auto',
      })
      setDiscardDraftOpen(false)
    } catch (err) {
      setDraftError(err.message)
    } finally {
      setDraftSaveBusy(false)
    }
  }

  const submitRetryMessage = async () => {
    if (!actions?.retryWhatsAppMessage || !retryTargetMsg?.id || !selectedContact?.id) return
    setRetryBusy(true)
    setRetryError(null)
    try {
      const res = await actions.retryWhatsAppMessage(kase.id, retryTargetMsg.id, {
        confirmed: true,
        requestId: retryRequestId || randomRequestId(),
      })
      if (res?.outcome === 'failed' || res?.outcome === 'delivery_unknown') {
        setRetryError(res.message?.errorMessage || classifyWaError(res.message, t) || t(`cases.wa.status.${res.outcome}`))
      } else {
        setSendNotice(res?.deduplicated ? t('cases.wa.dedupNotice') : t('cases.wa.acceptedNotice'))
        setRetryTargetMsg(null)
        forceScrollBottomRef.current = true
      }
      await loadThread(selectedContact.id)
    } catch (err) {
      setRetryError(err.message)
    } finally {
      setRetryBusy(false)
    }
  }

  const submitContactStatusChange = async () => {
    if (!contactStatusTarget?.contact?.id || !contactStatusReason.trim()) return
    const { contact, action } = contactStatusTarget
    const fn = action === 'deactivate' ? actions?.deactivateContact : actions?.reactivateContact
    if (!fn) return
    setContactStatusBusy(true)
    setContactStatusError(null)
    try {
      await fn(kase.id, contact.id, contactStatusReason.trim())
      setContactStatusTarget(null)
      setContactStatusReason('')
      await loadContactsAndTemplates()
    } catch (err) {
      setContactStatusError(err.message)
    } finally {
      setContactStatusBusy(false)
    }
  }

  const submitReconcile = async (msgId) => {
    if (!actions?.reconcileWhatsAppMessage) return
    try {
      await actions.reconcileWhatsAppMessage(kase.id, msgId, { outcome: reconcileOutcome, note: reconcileNote })
      setReconcileId(null)
      setReconcileNote('')
      if (selectedContact?.id) await loadThread(selectedContact.id)
    } catch (err) {
      setWaError(err.message)
    }
  }

  const submitAck = async (msgId) => {
    if (!actions?.acknowledgeWhatsAppMessage) return
    try {
      await actions.acknowledgeWhatsAppMessage(kase.id, msgId, { note: ackNote })
      setAckId(null)
      setAckNote('')
      if (selectedContact?.id) await loadThread(selectedContact.id)
    } catch (err) {
      setWaError(err.message)
    }
  }

  // Activity Log helpers
  const comms = useMemo(
    () => [...(kase.communications ?? [])].sort((a, b) => new Date(b.at) - new Date(a.at)),
    [kase.communications],
  )
  const voidedCommsCount = useMemo(() => comms.filter((m) => Boolean(m.withdrawnAt)).length, [comms])
  const channels = useMemo(() => [...new Set(comms.map((m) => channelKey(m.channel)))], [comms])
  const filteredActivity = comms.filter((m) => {
    if (!showVoidedComms && m.withdrawnAt) return false
    if (logChannelFilter !== 'all' && channelKey(m.channel) !== logChannelFilter) return false
    if (logContactFilter !== 'all' && (m.party || '').toLowerCase() !== logContactFilter.toLowerCase()) return false
    return true
  })

  const currentIntel = intelByContact[selectedContact?.id || '_case'] ?? { items: [], meta: null }
  const currentSummary = selectedContact?.id ? summaryByContact[selectedContact.id] : null
  const editingContact = editingContactId ? contacts.find((c) => c.id === editingContactId) ?? null : null
  const viewingContact = contactDetailId ? contacts.find((c) => c.id === contactDetailId) ?? null : null
  const isContactSendable = Boolean(
    selectedContact && !locked && selectedContact.active !== false && selectedContact.whatsappEligible && selectedContact.consentStatus === 'granted' && selectedContact.hasPhone,
  )
  const canOpenTemplatePicker = Boolean(SHOW_WHATSAPP_TEMPLATES && isContactSendable)
  const windowClosedNoticeVisible = Boolean(isContactSendable && !selectedContact?.windowOpen)

  return (
    <div className="comm-shell">
      {/* Compact Workspace Top Navigation (no duplicated Case ID/title) */}
      <header className="comm-top">
        <div className="comm-top-title">
          <Chat16Regular />
          <h3>{t('cases.d.comms')}</h3>
        </div>
        <TabList
          size="small"
          appearance="subtle"
          selectedValue={subtab}
          onTabSelect={(_e, d) => setSubtab(d.value)}
          className="comm-subnav"
        >
          <Tab value="conversations">
            <span className="comm-tab-lbl">
              {t('cases.comm.navConversations')}
              {totalUnread > 0 && <span className="comm-tab-pill">{totalUnread}</span>}
            </span>
          </Tab>
          <Tab value="activity">
            <span className="comm-tab-lbl">
              {t('cases.comm.navActivity')}
              {comms.length > 0 && <span className="comm-tab-pill is-muted">{comms.length}</span>}
            </span>
          </Tab>
          <Tab value="contacts">
            <span className="comm-tab-lbl">
              {t('cases.comm.navContacts')}
              <span className="comm-tab-pill is-muted">{contacts.length}</span>
            </span>
          </Tab>
        </TabList>
        <div className="comm-top-actions">
          {lastSyncedAt && (
            <span
              className="comm-sync-chip small muted"
              title={sseState === 'reconnecting' ? t('cases.comm.liveReconnecting') : waRefreshing ? t('cases.comm.refreshing') : fmtSgFull(lastSyncedAt.toISOString(), locale)}
            >
              <span
                className={`comm-sync-dot${sseState === 'connected' ? ' is-live' : sseState === 'reconnecting' ? ' is-reconnecting' : ''}`}
                aria-hidden="true"
              />
              {sseState === 'connected' ? `${t('cases.comm.liveConnected')} · ` : ''}
              {t('cases.comm.liveSynced', { time: fmtSgTime(lastSyncedAt.toISOString(), locale) })}
            </span>
          )}
          {subtab === 'conversations' && (
            <Button
              ref={insightsBtnRef}
              size="small"
              appearance={insightsOpen ? 'secondary' : 'subtle'}
              icon={<Sparkle16Regular />}
              aria-expanded={insightsOpen}
              aria-pressed={insightsOpen}
              onClick={() => setInsightsOpen((v) => !v)}
            >
              {t('cases.comm.insights')}
            </Button>
          )}
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button size="small" appearance="subtle" icon={<MoreHorizontal16Regular />} aria-label={t('cases.comm.settingsTitle')} />
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuItem icon={<Settings16Regular />} onClick={() => setSettingsOpen(true)}>
                  {t('cases.comm.settingsTitle')}
                </MenuItem>
                {!locked && actions?.createContact && (
                  <MenuItem icon={<PersonAdd16Regular />} onClick={() => openContactForm(null)}>
                    {t('cases.wa.addContact')}
                  </MenuItem>
                )}
                {!locked && actions?.logCommunication && (
                  <MenuItem icon={<History16Regular />} onClick={() => setLogDialogOpen(true)}>
                    {t('cases.comms.log')}
                  </MenuItem>
                )}
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>
      </header>

      {contactsError && (
        <MessageBar intent="error" className="comm-banner">
          <MessageBarBody>
            <div className="pt-row">
              <span>{contactsError}</span>
              <Button size="small" appearance="subtle" onClick={() => loadContactsAndTemplates()}>
                {t('app.retry')}
              </Button>
            </div>
          </MessageBarBody>
        </MessageBar>
      )}

      {/* VIEW 1: CONVERSATIONS (Compact Sidebar + Priority Thread + On-Demand Insights Overlay) */}
      {subtab === 'conversations' && (
        <div className="comm-body-wrap">
          <div className={`comm-grid${sidebarCollapsed ? ' is-sidebar-collapsed' : ''}${mobileShowThread ? ' is-mobile-thread' : ''}`}>
            {/* Left Conversation Sidebar */}
            <aside className="comm-sidebar" aria-label={t('cases.wa.contacts')}>
              <div className="comm-sidebar-head">
                <div className="comm-sidebar-top">
                  <span className="comm-sidebar-kicker">{t('cases.comm.sidebarTitle')}</span>
                  <div className="comm-sidebar-top-actions">
                    {!locked && actions?.createContact && (
                      <Button size="small" appearance="subtle" icon={<Add16Regular />} onClick={() => openContactForm(null)}>
                        {t('cases.wa.addContact')}
                      </Button>
                    )}
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<PanelLeftContract16Regular />}
                      aria-label={t('cases.comm.collapseSidebar')}
                      title={t('cases.comm.collapseSidebar')}
                      onClick={() => setSidebarCollapsed(true)}
                    />
                  </div>
                </div>
                <SearchBox
                  size="small"
                  value={sidebarSearch}
                  onChange={(_e, d) => setSidebarSearch(d.value)}
                  placeholder={t('cases.comm.searchPlaceholder')}
                  aria-label={t('cases.comm.searchPlaceholder')}
                />
                <Select
                  size="small"
                  className="comm-sidebar-filter-select"
                  value={sidebarFilter}
                  onChange={(_e, d) => setSidebarFilter(d.value)}
                  aria-label={t('cases.comm.filterLabel')}
                >
                  <option value="all">{t('cases.comm.filterAll')}</option>
                  <option value="needs_reply">{t('cases.comm.filterNeedsReply')}</option>
                  <option value="resident">{t('cases.comm.filterResidents')}</option>
                  <option value="contractor">{t('cases.comm.filterContractors')}</option>
                  <option value="agency">{t('cases.comm.filterAgencies')}</option>
                </Select>
                {inactiveContactsCount > 0 && (
                  <label className="small muted pt-inline6">
                    <input
                      type="checkbox"
                      checked={showInactiveContacts}
                      onChange={(e) => setShowInactiveContacts(e.target.checked)}
                    />
                    {t('cases.comm.showInactiveContacts', { n: inactiveContactsCount })}
                  </label>
                )}
              </div>

              <div className="comm-sidebar-list" role="tablist" aria-label={t('cases.wa.contacts')}>
                {contactsLoading && !contacts.length ? (
                  <div className="pt-center"><Spinner size="small" label={t('cases.comm.loadingContacts')} /></div>
                ) : contacts.length === 0 ? (
                  <div className="comm-empty-sidebar">
                    <People16Regular />
                    <p className="small muted">{t('cases.comm.emptySidebar')}</p>
                    {!locked && actions?.createContact && (
                      <Button size="small" appearance="primary" icon={<Add16Regular />} onClick={() => openContactForm(null)}>
                        {t('cases.wa.addContact')}
                      </Button>
                    )}
                  </div>
                ) : filteredContacts.length === 0 ? (
                  <p className="small muted pt-center">{t('cases.comm.emptyFilter')}</p>
                ) : (
                  filteredContacts.map((c) => {
                    const active = selectedContact?.id === c.id
                    const st = derivedStatusOf(c)
                    const meta = STATUS_META[st]
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`comm-conv-item${active ? ' is-active' : ''}${c.active === false ? ' is-inactive' : ''}`}
                        onClick={() => selectConversation(c.id)}
                      >
                        <Avatar name={c.name} size={32} color={c.active === false ? 'neutral' : 'brand'} className="comm-avatar" />
                        <div className="comm-conv-main">
                          <div className="comm-conv-top">
                            <strong className="comm-conv-name">{c.name}</strong>
                            <span className="comm-conv-time">{fmtSidebarTime(c.lastMessageAt || c.updatedAt, locale, t)}</span>
                          </div>
                          <div className="comm-conv-sub">
                            <span className="comm-conv-role">{roleLabel(c.contactType, t)}</span>
                            {c.active === false && <Badge appearance="tint" color="subtle" size="small">{t('cases.comm.inactiveTag')}</Badge>}
                            {c.unreadCount > 0 && <span className="comm-unread-badge">{c.unreadCount}</span>}
                          </div>
                          <p className="comm-conv-preview">{c.lastMessagePreview || t('cases.comm.noMessagesYet')}</p>
                          {st !== 'up_to_date' && c.active !== false && (
                            <span className={`comm-status-chip is-${st}`}>
                              {st === 'sending_failed' && <Warning12Regular aria-hidden="true" />}
                              {st === 'awaiting_response' && c.lastReplyByLabel
                                ? t('cases.comm.repliedBy', { who: c.lastReplyByLabel })
                                : t(meta.badgeKey)}
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </aside>

            {/* Center Main Conversation & Anchored Compact Composer */}
            <section className="comm-main" aria-label={t('cases.wa.thread')}>
              {!selectedContact ? (
                <div className="comm-main-empty">
                  {sidebarCollapsed && (
                    <Button size="small" appearance="subtle" icon={<PanelLeftExpand16Regular />} onClick={() => setSidebarCollapsed(false)}>
                      {t('cases.comm.expandSidebar')}
                    </Button>
                  )}
                  <Chat16Regular />
                  <p className="muted">{contacts.length ? t('cases.comm.selectContactPrompt') : t('cases.comm.emptySidebar')}</p>
                  {!locked && actions?.createContact && contacts.length === 0 && (
                    <Button appearance="primary" size="small" icon={<Add16Regular />} onClick={() => openContactForm(null)}>
                      {t('cases.wa.addContact')}
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  {/* Sticky Conversation Header */}
                  <div className="comm-conv-header">
                    <div className="comm-conv-header-left">
                      <Button
                        size="small"
                        appearance="subtle"
                        icon={<ArrowLeft16Regular />}
                        className="comm-mobile-back"
                        onClick={() => setMobileShowThread(false)}
                        aria-label={t('cases.comm.backToList')}
                      />
                      {sidebarCollapsed && (
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<PanelLeftExpand16Regular />}
                          className="comm-desktop-sidebar-toggle"
                          onClick={() => setSidebarCollapsed(false)}
                          aria-label={t('cases.comm.expandSidebar')}
                          title={t('cases.comm.expandSidebar')}
                        />
                      )}
                      <div className="comm-conv-title-wrap">
                        <div className="comm-conv-title-line">
                          <strong>{selectedContact.name}</strong>
                          {selectedContact.active === false && (
                            <Badge appearance="tint" color="subtle" size="small">{t('cases.comm.inactiveTag')}</Badge>
                          )}
                          <span className="small muted">
                            {roleLabel(selectedContact.contactType, t)} · {revealedPhones[selectedContact.id] || selectedContact.maskedPhone || t('cases.wa.noPhone')}
                          </span>
                          {selectedContact.hasPhone && actions?.revealContactPhone && (
                            <Button
                              size="small"
                              appearance="transparent"
                              icon={revealedPhones[selectedContact.id] ? <EyeOff16Regular /> : <Eye16Regular />}
                              onClick={() => revealPhone(selectedContact.id)}
                              aria-label={revealedPhones[selectedContact.id] ? t('cases.wa.hidePhone') : t('cases.wa.showPhone')}
                            />
                          )}
                        </div>
                        {availability.text && (
                          <p className={`comm-avail-line is-${availability.tone}`}>
                            {availability.text}
                          </p>
                        )}
                        {selectedContact.inboundRouting && selectedContact.inboundRouting.sharedActiveCaseCount > 1 && (
                          <div className="comm-route-bar">
                            <Badge
                              appearance="tint"
                              size="small"
                              color={
                                selectedContact.inboundRouting.routingMode === 'designated_here'
                                  ? 'success'
                                  : selectedContact.inboundRouting.routingMode === 'unassigned_ambiguous'
                                    ? 'warning'
                                    : 'informative'
                              }
                            >
                              {selectedContact.inboundRouting.routingMode === 'designated_here'
                                ? t('cases.wa.routeBadgeHere')
                                : selectedContact.inboundRouting.routingMode === 'designated_elsewhere'
                                  ? t('cases.wa.routeBadgeElsewhere', { case: selectedContact.inboundRouting.designatedCaseNumber || 'Case' })
                                  : selectedContact.inboundRouting.routingMode === 'designated_other_scope'
                                    ? t('cases.wa.routeBadgeOtherScope')
                                    : t('cases.wa.routeBadgeAmbiguous', { n: selectedContact.inboundRouting.sharedActiveCaseCount })}
                            </Badge>
                            {!locked && actions?.setConversationRoute && selectedContact.inboundRouting.canChangeRoute && (
                              <Button
                                size="small"
                                appearance="transparent"
                                onClick={() => {
                                  const ir = selectedContact.inboundRouting
                                  setRouteTargetCaseId(ir.designatedCaseId || kase.id)
                                  setRouteReason('')
                                  setRouteError(null)
                                  setRouteDialogOpen(true)
                                }}
                              >
                                {selectedContact.inboundRouting.routingMode === 'unassigned_ambiguous'
                                  ? t('cases.wa.routeSetBtn')
                                  : t('cases.wa.routeChangeBtn')}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="comm-conv-header-actions">
                      {waMessages.length > 0 && (
                        <Button
                          size="small"
                          appearance={threadSearchOpen || threadSearch.trim() || threadFilter !== 'all' ? 'secondary' : 'subtle'}
                          icon={<Search16Regular />}
                          aria-expanded={threadSearchOpen}
                          aria-label={t('cases.comm.searchMessagesBtn')}
                          title={t('cases.comm.searchMessagesBtn')}
                          onClick={() => setThreadSearchOpen((v) => !v)}
                        />
                      )}
                      {!locked && actions?.logCommunication && (
                        <Button size="small" appearance="subtle" onClick={() => setLogDialogOpen(true)}>
                          {t('cases.comms.log')}
                        </Button>
                      )}
                      <Menu>
                        <MenuTrigger disableButtonEnhancement>
                          <Button size="small" appearance="subtle" icon={<MoreHorizontal16Regular />} aria-label={t('cases.comm.contactActions')} />
                        </MenuTrigger>
                        <MenuPopover>
                          <MenuList>
                            <MenuItem icon={<Info16Regular />} onClick={() => setContactDetailId(selectedContact.id)}>
                              {t('cases.comm.viewDetails')}
                            </MenuItem>
                            {!locked && actions?.updateContact && (
                              <>
                                <MenuItem icon={<Edit16Regular />} onClick={() => openContactForm(selectedContact)}>
                                  {t('cases.ws.edit')}
                                </MenuItem>
                                <MenuItem icon={<Shield16Regular />} onClick={() => openContactForm(selectedContact)}>
                                  {t('cases.comm.managePermission')}
                                </MenuItem>
                              </>
                            )}
                            {!locked && selectedContact.active !== false && actions?.deactivateContact && (
                              <MenuItem onClick={() => { setContactStatusTarget({ contact: selectedContact, action: 'deactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                                {t('cases.comm.deactivateContact')}
                              </MenuItem>
                            )}
                            {!locked && selectedContact.active === false && actions?.reactivateContact && (
                              <MenuItem onClick={() => { setContactStatusTarget({ contact: selectedContact, action: 'reactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                                {t('cases.comm.reactivateContact')}
                              </MenuItem>
                            )}
                            <MenuItem icon={<Sparkle16Regular />} onClick={runSummarize}>
                              {t('cases.comm.viewSummary')}
                            </MenuItem>
                            {!locked && actions?.logCommunication && (
                              <>
                                <MenuItem icon={<History16Regular />} onClick={() => setLogDialogOpen(true)}>
                                  {t('cases.comm.logCall')}
                                </MenuItem>
                                <MenuItem icon={<TextBulletListLtr16Regular />} onClick={() => setLogDialogOpen(true)}>
                                  {t('cases.comm.logOther')}
                                </MenuItem>
                              </>
                            )}
                          </MenuList>
                        </MenuPopover>
                      </Menu>
                    </div>
                  </div>

                  {/* Toggleable Thread Search & Filter Bar */}
                  {waMessages.length > 0 && (threadSearchOpen || threadSearch.trim().length > 0 || threadFilter !== 'all') && (
                    <div className="comm-thread-toolbar">
                      <SearchBox
                        size="small"
                        value={threadSearch}
                        onChange={(_e, d) => setThreadSearch(d.value)}
                        placeholder={t('cases.comm.searchThreadPlaceholder')}
                        aria-label={t('cases.comm.searchThreadPlaceholder')}
                      />
                      <Select
                        size="small"
                        value={threadFilter}
                        onChange={(_e, d) => setThreadFilter(d.value)}
                        aria-label={t('cases.comm.threadFilterAll')}
                      >
                        <option value="all">{t('cases.comm.threadFilterAll')}</option>
                        <option value="inbound">{t('cases.comm.threadFilterInbound')}</option>
                        <option value="outbound">{t('cases.comm.threadFilterOutbound')}</option>
                        <option value="failed_or_unknown">{t('cases.comm.threadFilterFailed')}</option>
                      </Select>
                      <Button
                        size="small"
                        appearance="subtle"
                        icon={<Dismiss16Regular />}
                        aria-label={t('cases.create.dismiss')}
                        onClick={() => {
                          setThreadSearch('')
                          setThreadFilter('all')
                          setThreadSearchOpen(false)
                        }}
                      />
                    </div>
                  )}

                  {/* Priority Independent Scrollable Message Thread */}
                  <div className="comm-thread-wrap">
                    <div className="comm-thread" ref={threadRef} onScroll={handleThreadScroll} role="log" aria-label={t('cases.wa.thread')}>
                      {waError && (
                        <MessageBar intent="error">
                          <MessageBarBody>
                            <div className="pt-row">
                              <span>{waError || t('cases.comm.loadError')}</span>
                              <Button size="small" appearance="subtle" onClick={() => loadThread(selectedContact.id)}>
                                {t('app.retry')}
                              </Button>
                            </div>
                          </MessageBarBody>
                        </MessageBar>
                      )}
                      {waHasMore && (
                        <div className="pt-center">
                          <Button size="small" appearance="subtle" disabled={waLoading} onClick={() => loadThread(selectedContact.id, { before: waNextBefore, append: true })}>
                            {t('cases.wa.loadOlder')}
                          </Button>
                        </div>
                      )}
                      {waLoading && !waMessages.length ? (
                        <div className="pt-center"><Spinner size="small" label={t('cases.comm.loadingMessages')} /></div>
                      ) : waMessages.length === 0 ? (
                        <p className="muted small pt-center pt-m0">{t('cases.wa.noMessages')}</p>
                      ) : displayedWaMessages.length === 0 ? (
                        <p className="muted small pt-center pt-m0">{t('cases.comm.emptyFilter')}</p>
                      ) : (
                        displayedWaMessages.map((m, i) => {
                          const prev = i > 0 ? displayedWaMessages[i - 1] : null
                          const showDay = !prev || sgDayKey(prev.createdAt) !== sgDayKey(m.createdAt)
                          const st = MSG_STATUS_META[m.status] ?? { color: 'subtle', key: 'cases.wa.status.sent' }
                          const OutStatusIcon = m.status === 'failed' || m.status === 'delivery_unknown'
                            ? Warning12Regular
                            : m.status === 'read' || m.status === 'delivered'
                              ? CheckmarkCircle16Regular
                              : m.status === 'sending'
                                ? Clock16Regular
                                : Checkmark12Regular
                          const selectedForAi = currentDraftState.selectedWaIds.includes(m.id)
                          const translation = translationsByMsg[m.id]
                          return (
                            <div key={m.id} className="comm-msg-group">
                              {showDay && (
                                <div className="comm-day-sep" role="separator">
                                  <span>{fmtThreadDay(m.createdAt, locale, t)}</span>
                                </div>
                              )}
                              <article className={`comm-bubble-wrap ${m.direction === 'inbound' ? 'is-in' : 'is-out'}`}>
                                <div className={`pt-wa-msg comm-bubble ${m.direction === 'inbound' ? 'is-in' : 'is-out'}${selectedForAi ? ' is-selected-ai' : ''}`}>
                                  <div className="comm-bubble-head">
                                    <span className="comm-bubble-sender-wrap">
                                      <span className="comm-bubble-sender">
                                        {m.direction === 'inbound' ? selectedContact.name : (m.senderLabel || t('cases.comms.outbound'))}
                                      </span>
                                      {m.direction === 'outbound' && senderRoleLabel(m.senderRole, t) && (
                                        <span className="comm-role-chip">{senderRoleLabel(m.senderRole, t)}</span>
                                      )}
                                      {m.direction === 'outbound' && sendMethodLabel(m.sendMethod, t) && (
                                        <span className="comm-method-chip">{sendMethodLabel(m.sendMethod, t)}</span>
                                      )}
                                    </span>
                                    <div className="pt-inline8">
                                      {selectMsgsMode && (
                                        <label className="small comm-msg-check">
                                          <input
                                            type="checkbox"
                                            checked={selectedForAi}
                                            onChange={() => toggleWaContextMsg(m.id)}
                                            aria-label={t('cases.comm.actionIncludeContext')}
                                          />
                                        </label>
                                      )}
                                      <span className="small muted">{fmtSgTime(m.createdAt, locale)}</span>
                                      {m.direction === 'outbound' && (
                                        <Badge appearance="tint" color={st.color} size="small">
                                          <span className="comm-status-pill">
                                            <OutStatusIcon aria-hidden="true" />
                                            {t(st.key)}
                                          </span>
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                  <p className="pt-fs14 pt-m0 pt-wa-body">{m.body}</p>
                                  {m.templateName && <span className="small muted comm-tpl-note">{t('cases.wa.templateTag', { name: m.templateName })}</span>}
                                  {(m.errorMessage || m.errorCode) && (
                                    <p className="small pt-bad pt-mt4 pt-m0">{classifyWaError(m, t)}</p>
                                  )}

                                  {translation && (
                                    <div className="comm-msg-translation">
                                      <div className="pt-row">
                                        <span className="small pt-bold6">{t('cases.comm.translatedLabel', { lang: LANG_LABELS[translation.targetLanguage] || translation.targetLanguage })}</span>
                                        <button type="button" className="comm-mini-btn" onClick={() => setTranslationsByMsg((p) => { const n = { ...p }; delete n[m.id]; return n })}>
                                          {t('cases.comm.discard')}
                                        </button>
                                      </div>
                                      <p className="small pt-m0">{translation.translation}</p>
                                    </div>
                                  )}

                                  {/* Compact per-message quick actions + overflow menu (secondary actions & optional operational acknowledgement inside menu) */}
                                  <div className="comm-bubble-actions">
                                    {!locked && actions?.draftWhatsAppReply && selectedContact.active !== false && waLiveStatus?.aiDraftingEnabled !== false && (
                                      <button type="button" className="comm-mini-btn" onClick={() => runAiDraft('generate', [m.id])}>
                                        <Sparkle16Regular /> {t('cases.comm.actionReply')}
                                      </button>
                                    )}
                                    {actions?.translateMessage && (
                                      <button type="button" className="comm-mini-btn" disabled={translatingMsgId === m.id} onClick={() => translateSingleMessage(m)}>
                                        <Translate16Regular /> {translatingMsgId === m.id ? t('cases.comm.translating') : t('cases.comm.actionTranslate')}
                                      </button>
                                    )}
                                    {actions?.analyzeCommunications && (
                                      <button type="button" className="comm-mini-btn" onClick={() => runIdentifyFollowUps([m.id], [])}>
                                        {t('cases.comm.actionFindFollowUps')}
                                      </button>
                                    )}
                                    <Menu>
                                      <MenuTrigger disableButtonEnhancement>
                                        <button
                                          type="button"
                                          className="comm-mini-btn"
                                          aria-label={t('cases.comm.messageActions')}
                                          title={t('cases.comm.messageActions')}
                                        >
                                          <MoreHorizontal16Regular />
                                        </button>
                                      </MenuTrigger>
                                      <MenuPopover>
                                        <MenuList>
                                          <MenuItem onClick={() => toggleWaContextMsg(m.id)}>
                                            {selectedForAi ? t('cases.comm.actionIncluded') : t('cases.comm.actionIncludeContext')}
                                          </MenuItem>
                                          {m.direction === 'inbound' && !m.acknowledgedAt && !locked && actions?.acknowledgeWhatsAppMessage && (
                                            <MenuItem icon={<Checkmark16Regular />} onClick={() => { setAckId(m.id); setAckNote('') }}>
                                              {t('cases.comm.ackMenuAction')}
                                            </MenuItem>
                                          )}
                                        </MenuList>
                                      </MenuPopover>
                                    </Menu>
                                  </div>

                                  {/* Status-specific safe workflows (reconcile / retry / optional operational ack prompt or record) */}
                                  {(m.status === 'delivery_unknown' || (m.direction === 'outbound' && m.status === 'failed') || ackId === m.id || m.acknowledgedAt) && (
                                    <div className="comm-bubble-status-ops">
                                      {m.status === 'delivery_unknown' && !locked && (
                                        reconcileId === m.id ? (
                                          <div className="pt-inline8">
                                            <select className="pt-input pt-select" value={reconcileOutcome} onChange={(e) => setReconcileOutcome(e.target.value)}>
                                              <option value="confirmed_sent">{t('cases.wa.reconcileSent')}</option>
                                              <option value="confirmed_failed">{t('cases.wa.reconcileFailed')}</option>
                                            </select>
                                            <input className="pt-input" placeholder={t('cases.common.reason')} value={reconcileNote} onChange={(e) => setReconcileNote(e.target.value)} />
                                            <button type="button" className="pt-btn pt-primary" disabled={!reconcileNote.trim()} onClick={() => submitReconcile(m.id)}>{t('cases.edit.save')}</button>
                                            <button type="button" className="pt-btn pt-subtle" onClick={() => setReconcileId(null)}>{t('cases.common.cancel')}</button>
                                          </div>
                                        ) : (
                                          <button type="button" className="pt-btn pt-secondary" onClick={() => setReconcileId(m.id)}>
                                            <Warning12Regular /> {t('cases.wa.reconcile')}
                                          </button>
                                        )
                                      )}
                                      {m.direction === 'outbound' && m.status === 'failed' && !locked && (
                                        <div className="pt-inline8">
                                          <button
                                            type="button"
                                            className="pt-btn pt-secondary"
                                            onClick={() => {
                                              if (SHOW_WHATSAPP_TEMPLATES && m.messageMode === 'template' && m.templateName) {
                                                updateContactDraft(selectedContact.id, { sendMode: 'template', templateName: m.templateName, draft: m.body || '' })
                                                setTemplateDialogOpen(true)
                                              } else {
                                                updateContactDraft(selectedContact.id, { sendMode: 'freeform', draft: m.body || '', aiGenerated: false })
                                              }
                                              setReviewOpen(false)
                                            }}
                                          >
                                            {t('cases.wa.retryDraft')}
                                          </button>
                                          {actions?.retryWhatsAppMessage && selectedContact?.active !== false && !m.retrySuperseded && (
                                            <button
                                              type="button"
                                              className="pt-btn pt-secondary"
                                              onClick={() => {
                                                setRetryTargetMsg(m)
                                                setRetryRequestId(randomRequestId())
                                                setRetryError(null)
                                              }}
                                            >
                                              {t('cases.wa.retrySendBtn')}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                      {ackId === m.id && m.direction === 'inbound' && !m.acknowledgedAt && !locked && (
                                        <div className="pt-inline8">
                                          <input className="pt-input" placeholder={t('cases.wa.ackPlaceholder')} value={ackNote} onChange={(e) => setAckNote(e.target.value)} />
                                          <button type="button" className="pt-btn pt-primary" onClick={() => submitAck(m.id)}>{t('cases.wa.ackConfirm')}</button>
                                          <button type="button" className="pt-btn pt-subtle" onClick={() => setAckId(null)}>{t('cases.common.cancel')}</button>
                                        </div>
                                      )}
                                      {m.acknowledgedAt && (
                                        <span className="small pt-ok"><Checkmark12Regular /> {t('cases.wa.ackedAt', { time: fmtSgFull(m.acknowledgedAt, locale) })}</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </article>
                            </div>
                          )
                        })
                      )}
                    </div>

                    {showJumpLatest && (
                      <Button
                        size="small"
                        appearance="secondary"
                        icon={<ArrowDown16Regular />}
                        className="comm-jump-latest"
                        onClick={() => {
                          const el = threadRef.current
                          if (el) el.scrollTop = el.scrollHeight
                          nearBottomRef.current = true
                          setShowJumpLatest(false)
                        }}
                      >
                        {t('cases.comm.jumpLatest')}
                      </Button>
                    )}
                  </div>

                  {/* Compact Amber Closed Messaging Window Bar above composer */}
                  {windowClosedNoticeVisible && (
                    <div className="comm-window-banner" role="status">
                      <div className="comm-window-banner-text">
                        <Warning16Regular aria-hidden="true" />
                        <span>{SHOW_WHATSAPP_TEMPLATES ? t('cases.comm.windowClosedBanner') : t('cases.comm.windowClosedDraftOnly')}</span>
                      </div>
                      {SHOW_WHATSAPP_TEMPLATES && (
                        <Button
                          size="small"
                          appearance="primary"
                          icon={<DocumentText16Regular />}
                          onClick={() => setTemplateDialogOpen(true)}
                        >
                          {t('cases.comm.chooseTemplateBtn')}
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Compact Anchored Bottom Composer (Direct manual + AI freeform workflow inside SyncAI) */}
                  {!locked && (
                    <div className="comm-composer">
                      {contextLimitHit && (
                        <MessageBar intent="warning" className="comm-composer-bar">
                          <MessageBarBody>{t('cases.comm.contextLimitWarn', { max: MAX_CONTEXT_MSGS })}</MessageBarBody>
                        </MessageBar>
                      )}

                      {currentDraftState.aiGenerated && (
                        <div className="comm-ai-banner">
                          <div className="pt-row">
                            <span className="comm-ai-banner-title">
                              <Sparkle16Regular /> {t('cases.comm.aiDraftBanner')}
                              <Badge appearance="tint" color={currentDraftState.aiSource === 'groq' ? 'brand' : 'subtle'} size="small">
                                {currentDraftState.aiSource === 'groq' ? t('cases.tab.briefSourceAi') : t('cases.tab.briefSourceRule')}
                              </Badge>
                            </span>
                            <div className="pt-inline8">
                              {(currentDraftState.privacyPreview || actions?.getWhatsAppDraftContext) && (
                                <button type="button" className="comm-mini-btn" onClick={loadPrivacyPreview}>
                                  {t('cases.wa.showPreview')}
                                </button>
                              )}
                              <button type="button" className="comm-mini-btn" disabled={draftBusy || !currentDraftState.draft.trim()} onClick={() => runAiDraft('improve')}>
                                {t('cases.comm.improveDraftShort')}
                              </button>
                              <button type="button" className="comm-mini-btn" disabled={draftBusy} onClick={() => runAiDraft('generate')}>
                                {t('cases.comm.regenerate')}
                              </button>
                              <button
                                type="button"
                                className="comm-mini-btn"
                                onClick={() => updateContactDraft(selectedContact.id, { draft: '', aiGenerated: false, cautions: [], fallbackReason: null })}
                              >
                                {t('cases.comm.discard')}
                              </button>
                            </div>
                          </div>
                          {currentDraftState.fallbackReason && <p className="small muted pt-m0">{currentDraftState.fallbackReason}</p>}
                          {(currentDraftState.cautions ?? []).map((c, idx) => (
                            <p key={idx} className="small pt-warn pt-m0">• {c}</p>
                          ))}
                        </div>
                      )}

                      {conflictingReply && (
                        <MessageBar intent="warning" className="comm-composer-bar comm-conflict-bar">
                          <MessageBarBody>
                            <div className="comm-conflict-row">
                              <span>{t('cases.comm.concurrentReplyWarn', { who: conflictingReply.who, time: fmtSgTime(conflictingReply.at, locale) })}</span>
                              <span className="comm-conflict-actions">
                                <button
                                  type="button"
                                  className="comm-mini-btn"
                                  onClick={() => {
                                    const el = threadRef.current
                                    if (el) el.scrollTop = el.scrollHeight
                                  }}
                                >
                                  {t('cases.comm.reviewThreadBtn')}
                                </button>
                                <button
                                  type="button"
                                  className="comm-mini-btn"
                                  onClick={() => updateContactDraft(selectedContact.id, { dismissedConcurrentReplyId: conflictingReply.id })}
                                >
                                  {t('cases.create.dismiss')}
                                </button>
                              </span>
                            </div>
                          </MessageBarBody>
                        </MessageBar>
                      )}

                      {draftError && <MessageBar intent="error"><MessageBarBody>{draftError}</MessageBarBody></MessageBar>}
                      {sendError && <MessageBar intent="error"><MessageBarBody>{sendError}</MessageBarBody></MessageBar>}
                      {unresolvedPlaceholders.length > 0 && (
                        <MessageBar intent="warning" className="comm-composer-bar">
                          <MessageBarBody>{t('cases.wa.unresolvedPlaceholders', { tokens: unresolvedPlaceholders.join(', ') })}</MessageBarBody>
                        </MessageBar>
                      )}
                      {routeNotice && <MessageBar intent="success"><MessageBarBody>{routeNotice}</MessageBarBody></MessageBar>}
                      {sendNotice && <MessageBar intent="success"><MessageBarBody>{sendNotice}</MessageBarBody></MessageBar>}

                      {currentDraftState.pendingSuggestion?.text && (
                        <MessageBar intent="info" className="comm-suggestion-preview">
                          <MessageBarBody>
                            <div className="comm-suggestion-preview-box">
                              <div className="comm-colleague-row">
                                <strong>{t('cases.comm.suggestionPreviewTitle')}</strong>
                                <span className="comm-colleague-actions">
                                  <button
                                    type="button"
                                    className="comm-mini-btn"
                                    onClick={() => {
                                      const ps = currentDraftState.pendingSuggestion
                                      updateContactDraft(selectedContact.id, {
                                        previousDraft: currentDraftState.draft,
                                        draft: ps.text,
                                        pendingSuggestion: null,
                                        aiGenerated: true,
                                        aiModeUsed: ps.mode,
                                        aiSource: ps.aiSource,
                                        model: ps.model,
                                        fallbackReason: ps.fallbackReason,
                                        cautions: ps.cautions ?? [],
                                        detectedLanguage: ps.detectedLanguage ?? currentDraftState.detectedLanguage,
                                        privacyPreview: ps.privacyPreview ?? currentDraftState.privacyPreview,
                                      })
                                    }}
                                  >
                                    {t('cases.comm.replaceDraft')}
                                  </button>
                                  <button
                                    type="button"
                                    className="comm-mini-btn"
                                    onClick={() => {
                                      const ps = currentDraftState.pendingSuggestion
                                      const sep = currentDraftState.draft.endsWith('\n') ? '' : '\n\n'
                                      updateContactDraft(selectedContact.id, {
                                        previousDraft: currentDraftState.draft,
                                        draft: `${currentDraftState.draft}${sep}${ps.text}`,
                                        pendingSuggestion: null,
                                        aiGenerated: true,
                                        aiModeUsed: ps.mode,
                                        aiSource: ps.aiSource,
                                        model: ps.model,
                                        fallbackReason: ps.fallbackReason,
                                        cautions: ps.cautions ?? [],
                                        detectedLanguage: ps.detectedLanguage ?? currentDraftState.detectedLanguage,
                                        privacyPreview: ps.privacyPreview ?? currentDraftState.privacyPreview,
                                      })
                                    }}
                                  >
                                    {t('cases.comm.insertSuggestion')}
                                  </button>
                                  <button
                                    type="button"
                                    className="comm-mini-btn"
                                    onClick={() => updateContactDraft(selectedContact.id, { pendingSuggestion: null })}
                                  >
                                    {t('cases.comm.keepCurrentDraft')}
                                  </button>
                                </span>
                              </div>
                              <p className="muted small comm-suggestion-preview-text">{currentDraftState.pendingSuggestion.text}</p>
                            </div>
                          </MessageBarBody>
                        </MessageBar>
                      )}

                      {typeof currentDraftState.previousDraft === 'string' && !currentDraftState.pendingSuggestion && (
                        <div className="pt-row">
                          <span className="muted small">{t('cases.comm.draftUpdatedUndo')}</span>
                          <button
                            type="button"
                            className="comm-mini-btn"
                            onClick={() => updateContactDraft(selectedContact.id, {
                              draft: currentDraftState.previousDraft,
                              previousDraft: null,
                            })}
                          >
                            {t('cases.comm.undoDraftChange')}
                          </button>
                        </div>
                      )}

                      {SHOW_WHATSAPP_TEMPLATES && currentDraftState.sendMode === 'template' && activeTemplate && (
                        <div className="pt-row">
                          <span className="comm-template-chip">
                            <DocumentText16Regular aria-hidden="true" />
                            <span>{t('cases.wa.templateTag', { name: activeTemplate.name })} ({activeTemplate.language})</span>
                            <button type="button" className="comm-mini-btn" onClick={() => setTemplateDialogOpen(true)}>
                              {t('cases.common.edit')}
                            </button>
                            <button
                              type="button"
                              className="comm-mini-btn"
                              onClick={() => updateContactDraft(selectedContact.id, { sendMode: 'freeform', templateName: '', templateVars: ['', '', ''] })}
                            >
                              {t('cases.comm.discard')}
                            </button>
                          </span>
                        </div>
                      )}

                      <Textarea
                        resize="vertical"
                        rows={2}
                        disabled={selectedContact.active === false}
                        value={currentDraftState.draft}
                        onChange={(_e, d) => updateContactDraft(selectedContact.id, { draft: d.value })}
                        aria-label={t('cases.wa.draftLabel')}
                        placeholder={selectedContact.windowOpen ? t('cases.wa.draftPlaceholder') : t('cases.comm.windowClosedDraftOnly')}
                        className="comm-textarea"
                      />

                      <div className="comm-composer-foot">
                        <div className="comm-ai-bar">
                          {actions?.draftWhatsAppReply && (
                            <Button
                              size="small"
                              appearance="subtle"
                              icon={<Sparkle16Regular />}
                              disabled={draftBusy || selectedContact.active === false || waLiveStatus?.aiDraftingEnabled === false}
                              title={waLiveStatus?.aiDraftingEnabled === false ? t('cases.comm.aiDraftingDisabled') : undefined}
                              onClick={() => runAiDraft('generate')}
                            >
                              {draftBusy ? t('cases.wa.drafting') : t('cases.comm.suggestReply')}
                            </Button>
                          )}
                          <Menu>
                            <MenuTrigger disableButtonEnhancement>
                              <Button
                                size="small"
                                appearance="subtle"
                                icon={<MoreHorizontal16Regular />}
                                aria-label={t('cases.comm.moreActions')}
                                title={t('cases.comm.moreActions')}
                              />
                            </MenuTrigger>
                            <MenuPopover>
                              <MenuList>
                                {canOpenTemplatePicker && (
                                  <MenuItem icon={<DocumentText16Regular />} onClick={() => setTemplateDialogOpen(true)}>
                                    {t('cases.comm.chooseTemplateBtn')}
                                  </MenuItem>
                                )}
                                {actions?.draftWhatsAppReply && selectedContact.active !== false && waLiveStatus?.aiDraftingEnabled !== false && (
                                  <>
                                    <MenuItem icon={<Edit16Regular />} disabled={draftBusy || !currentDraftState.draft.trim()} onClick={() => runAiDraft('improve')}>
                                      {t('cases.comm.improveReply')}
                                    </MenuItem>
                                    <MenuItem icon={<Sparkle16Regular />} disabled={draftBusy || !currentDraftState.draft.trim()} onClick={() => runAiDraft('professional')}>
                                      {t('cases.comm.makeProfessional')}
                                    </MenuItem>
                                    <MenuItem icon={<Edit16Regular />} disabled={draftBusy || !currentDraftState.draft.trim()} onClick={() => runAiDraft('shorten')}>
                                      {t('cases.comm.makeShorter')}
                                    </MenuItem>
                                    <MenuItem icon={<Sparkle16Regular />} disabled={draftBusy} onClick={() => runAiDraft('progress_update')}>
                                      {t('cases.comm.draftProgress')}
                                    </MenuItem>
                                    <MenuItem icon={<Translate16Regular />} disabled={draftBusy || !currentDraftState.draft.trim()} onClick={() => runAiDraft('translate')}>
                                      {t('cases.wa.translate')}
                                    </MenuItem>
                                  </>
                                )}
                                {actions?.summarizeConversation && (
                                  <MenuItem icon={<TextBulletListLtr16Regular />} disabled={summaryBusy} onClick={runSummarize}>
                                    {t('cases.comm.summariseChat')}
                                  </MenuItem>
                                )}
                                {actions?.analyzeCommunications && (
                                  <MenuItem icon={<Checkmark16Regular />} disabled={intelBusy || waMessages.length === 0} onClick={() => runIdentifyFollowUps()}>
                                    {t('cases.comm.identifyFollowUps')}
                                  </MenuItem>
                                )}
                                <MenuItem icon={<Options16Regular />} onClick={() => setOptionsOpen(true)}>
                                  {t('cases.comm.optionsDialogTitle')}
                                </MenuItem>
                                {actions?.saveWhatsAppDraft && selectedContact.active !== false && (
                                  <MenuItem
                                    disabled={draftSaveBusy || (!currentDraftState.draft.trim() && !(SHOW_WHATSAPP_TEMPLATES && currentDraftState.sendMode === 'template' && activeTemplate))}
                                    onClick={() => saveDraftForContact(selectedContact.id, currentDraftState)}
                                  >
                                    {t('cases.comm.draftSaveBtn')}
                                  </MenuItem>
                                )}
                                {(currentDraftState.draft.trim() || savedDraftMeta[selectedContact.id]) && (
                                  <MenuItem icon={<Delete16Regular />} disabled={draftSaveBusy} onClick={() => setDiscardDraftOpen(true)}>
                                    {t('cases.comm.draftDiscardBtn')}
                                  </MenuItem>
                                )}
                              </MenuList>
                            </MenuPopover>
                          </Menu>
                        </div>

                        <div className="comm-composer-right">
                          <span className="comm-draft-bar">
                            {draftSaveBusy
                              ? t('cases.comm.draftSaving')
                              : savedDraftMeta[selectedContact.id]?.restored
                                ? t('cases.comm.draftRestored')
                                : savedDraftMeta[selectedContact.id]?.updatedAt
                                  ? t('cases.comm.draftSaved', { time: fmtSgTime(savedDraftMeta[selectedContact.id].updatedAt, locale) })
                                  : ''}
                          </span>
                          {(currentDraftState.draft.trim() || savedDraftMeta[selectedContact.id]) && (
                            <Button
                              size="small"
                              appearance="subtle"
                              icon={<Delete16Regular />}
                              aria-label={t('cases.comm.draftDiscardBtn')}
                              title={t('cases.comm.draftDiscardBtn')}
                              disabled={draftSaveBusy}
                              onClick={() => setDiscardDraftOpen(true)}
                            />
                          )}
                          {actions?.sendWhatsAppMessage && (
                            <Button
                              appearance="primary"
                              size="small"
                              icon={<Send16Regular />}
                              disabled={!availability.canSend || sendBusy}
                              title={!availability.canSend ? availability.disabledReason : undefined}
                              onClick={() => setReviewOpen(true)}
                            >
                              {t('cases.wa.reviewSend')}
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>

          {/* On-Demand Right-Side Insights Overlay Drawer (Closed by default; zero compression of thread) */}
          {insightsOpen && (
            <>
              <div className="comm-insights-scrim" aria-hidden="true" onClick={() => setInsightsOpen(false)} />
              <aside className="comm-insights comm-insights-drawer" data-ignore-dirty="true" role="region" aria-label={t('cases.comm.insightsTitle')}>
                <InsightsContent
                  kase={kase}
                  locked={locked}
                  selectedContact={selectedContact}
                  summary={currentSummary}
                  summaryBusy={summaryBusy}
                  draftBusy={draftBusy}
                  intel={currentIntel}
                  intelBusy={intelBusy}
                  intelError={intelError}
                  intelSavedNote={intelSavedNote}
                  waMessagesCount={waMessages.length}
                  closeBtnRef={insightsCloseRef}
                  onClose={() => setInsightsOpen(false)}
                  onSummarize={runSummarize}
                  onSuggestReply={actions?.draftWhatsAppReply && selectedContact?.active !== false && !locked ? () => runAiDraft('generate') : null}
                  onIdentify={() => runIdentifyFollowUps()}
                  onSaveCheckpoint={saveIntelAsCheckpoint}
                  onDismissItem={(key) => setIntelByContact((prev) => {
                    const ck = selectedContact?.id || '_case'
                    const cur = prev[ck] ?? { items: [], meta: null }
                    return { ...prev, [ck]: { ...cur, items: cur.items.filter((x) => x._key !== key) } }
                  })}
                  onUpdateItem={(key, patch) => setIntelByContact((prev) => {
                    const ck = selectedContact?.id || '_case'
                    const cur = prev[ck] ?? { items: [], meta: null }
                    return { ...prev, [ck]: { ...cur, items: cur.items.map((x) => (x._key === key ? { ...x, ...patch } : x)) } }
                  })}
                  actions={actions}
                />
              </aside>
            </>
          )}
        </div>
      )}

      {/* VIEW 2: ACTIVITY LOG */}
      {subtab === 'activity' && (
        <div className="comm-subpage">
          <div className="pt-row pt-mb12">
            <div className="pt-inline8">
              <div className="pt-filter-tabs" role="group" aria-label={t('cases.comms.filterByChannel')}>
                {[['all', t('cases.comms.allChannels'), comms.length], ...channels.map((ch) => [ch, ch, comms.filter((m) => channelKey(m.channel) === ch).length])].map(([key, label, n]) => (
                  <button
                    key={key}
                    type="button"
                    className={`pt-filter-tab ${logChannelFilter === key ? 'is-active' : ''}`}
                    aria-pressed={logChannelFilter === key}
                    onClick={() => setLogChannelFilter(key)}
                  >
                    {label} <span className="pt-count">{n}</span>
                  </button>
                ))}
              </div>
              {contacts.length > 0 && (
                <Select size="small" value={logContactFilter} onChange={(_e, d) => setLogContactFilter(d.value)} aria-label={t('cases.comm.navContacts')}>
                  <option value="all">{t('cases.comm.contactSearchAll')}</option>
                  {contacts.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </Select>
              )}
              {voidedCommsCount > 0 && (
                <label className="small muted pt-inline6">
                  <input type="checkbox" checked={showVoidedComms} onChange={(e) => setShowVoidedComms(e.target.checked)} />
                  {t('cases.tab.commShowVoided', { n: voidedCommsCount })}
                </label>
              )}
            </div>
            <div className="pt-inline8">
              {selectedLogIds.length > 0 && actions?.analyzeCommunications && (
                <Button size="small" appearance="secondary" icon={<Sparkle16Regular />} disabled={intelBusy} onClick={() => { runIdentifyFollowUps([], selectedLogIds); setSubtab('conversations') }}>
                  {t('cases.wa.analyzeSelected', { n: selectedLogIds.length })}
                </Button>
              )}
              {!locked && actions?.logCommunication && (
                <Button size="small" appearance="primary" icon={<Add16Regular />} onClick={() => setLogDialogOpen(true)}>
                  {t('cases.comms.log')}
                </Button>
              )}
            </div>
          </div>

          <div className="pt-list10">
            {filteredActivity.length === 0 ? (
              <p className="muted small pt-center">{t('cases.noComms')}</p>
            ) : (
              filteredActivity.map((m) => {
                const isVoided = Boolean(m.withdrawnAt)
                const canMutateComm = !locked && !isVoided && (isManager || !m.actor || m.actor === meName)
                const revList = m.revisions ?? []
                const revsOpen = Boolean(commExpandedRevs[m.id])
                return (
                  <div key={m.id} className={`pt-comm${isVoided ? ' comm-card-voided' : ''}`}>
                    <div className="pt-row">
                      <div className="pt-inline8">
                        <input
                          type="checkbox"
                          disabled={isVoided}
                          checked={selectedLogIds.includes(String(m.id))}
                          onChange={() => setSelectedLogIds((prev) => (prev.includes(String(m.id)) ? prev.filter((x) => x !== String(m.id)) : prev.length < MAX_CONTEXT_MSGS ? [...prev, String(m.id)] : prev))}
                          aria-label={t('cases.wa.selectLog')}
                        />
                        <span className="pt-tag comm-manual-badge pt-bold6">{t('cases.tab.commManualBadge')}</span>
                        <span className="pt-tag pt-tag-neutral pt-bold6">{m.channel}</span>
                        <strong className="pt-fs13">{m.party}</strong>
                        {m.outcome && <span className="pt-tag pt-tag-brand">{m.outcome}</span>}
                        {isVoided && <Badge appearance="tint" color="subtle" size="small">{t('cases.tab.commVoidedTag')}</Badge>}
                        {m.updatedAt && !isVoided && (
                          <span className="small muted">{t('cases.tab.noteEditedTag', { time: fmtSgTime(m.updatedAt, locale) })}</span>
                        )}
                      </div>
                      <span className="small muted pt-fs12">{fmtSgFull(m.at, locale)}</span>
                    </div>
                    <p className="pt-fs13 pt-m0">{m.summary}</p>
                    {m.followUpCommitment && (
                      <p className="small muted pt-m0"><strong>{t('cases.tab.commsCommitment')}:</strong> {m.followUpCommitment}{m.followUpDue ? ` (${fmtSgFull(m.followUpDue, locale)})` : ''}</p>
                    )}
                    {isVoided && m.withdrawReason && (
                      <p className="small muted pt-m0"><em>{t('cases.common.reason')}: {m.withdrawReason}</em></p>
                    )}
                    {revsOpen && revList.length > 0 && (
                      <div className="pt-revisions pt-mt6">
                        {revList.map((r) => (
                          <div key={r.revisionNumber || r.at} className="small muted">
                            <strong>{t('cases.tab.evRevisionTag', { n: r.revisionNumber })}</strong> ({fmtSgFull(r.editedAt || r.at, locale)}{r.editedByLabel ? ` · ${r.editedByLabel}` : ''}): {r.channel} · {r.party} — {r.summary}
                            {r.editReason ? ` (${r.editReason})` : ''}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="pt-comm-foot muted">
                      <span>{t('cases.comms.direction')}: <em>{m.direction === 'inbound' ? t('cases.comms.inbound') : t('cases.comms.outbound')}</em></span>
                      <div className="pt-inline8">
                        {revList.length > 1 && (
                          <button type="button" className="pt-btn pt-ghost" onClick={() => setCommExpandedRevs((p) => ({ ...p, [m.id]: !p[m.id] }))}>
                            {revsOpen ? t('cases.tab.noteHideHistory') : `${t('cases.tab.noteViewHistory')} (${revList.length})`}
                          </button>
                        )}
                        {!isVoided && !locked && (
                          <button type="button" className="pt-btn pt-ghost" onClick={() => setTaskDraft(extractTaskDraft(m.summary, kase, teams ?? []))}>
                            <Sparkle16Regular /> {t('cases.tab.commsExtract')}
                          </button>
                        )}
                        {canMutateComm && actions?.updateCommunication && (
                          <button type="button" className="pt-btn pt-ghost" onClick={() => { setCommEditTarget(m); setLogError(null) }}>
                            <Edit16Regular /> {t('cases.ws.edit')}
                          </button>
                        )}
                        {canMutateComm && actions?.voidCommunication && (
                          <button type="button" className="pt-btn pt-ghost" onClick={() => { setCommVoidTarget(m); setCommVoidReason(''); setLogError(null) }}>
                            {t('cases.tab.commVoid')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {taskDraft && !locked && (
            <div className="pt-box pt-mt12 pt-form">
              <strong>{t('cases.tab.commsDraftTask')}</strong>
              <div className="pt-grid2">
                <label className="pt-field">
                  <span className="small muted">{t('cases.create.f.title')}</span>
                  <Input size="small" value={taskDraft.title} onChange={(_e, d) => setTaskDraft((td) => ({ ...td, title: d.value }))} />
                </label>
                <label className="pt-field">
                  <span className="small muted">{t('cases.create.f.deadline')}</span>
                  <input type="datetime-local" className="pt-input" value={taskDraft.deadlineLocal} onChange={(e) => setTaskDraft((td) => ({ ...td, deadlineLocal: e.target.value }))} />
                </label>
              </div>
              {integrations?.tasksApi !== true && <p className="small muted pt-m0">{t('cases.tasksUnavailable')}</p>}
              <div className="pt-actions-end">
                <Button size="small" appearance="subtle" onClick={() => setTaskDraft(null)}>{t('cases.common.cancel')}</Button>
                {actions?.addCheckpoint && (
                  <Button
                    size="small"
                    appearance="primary"
                    disabled={!taskDraft.title.trim()}
                    onClick={async () => {
                      await actions.addCheckpoint(kase.id, { kind: 'other', title: taskDraft.title.trim(), due: safeIsoOrNull(taskDraft.deadlineLocal), requiredForClosure: false })
                      setTaskDraft(null)
                    }}
                  >
                    {t('cases.tab.commsSaveCheckpoint')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: CONTACTS DIRECTORY */}
      {subtab === 'contacts' && (
        <div className="comm-subpage">
          <div className="pt-row pt-mb12">
            <div>
              <h4 className="pt-h4">{t('cases.wa.contacts')}</h4>
              <p className="small muted pt-m0">{t('cases.comm.contactsCount', { n: contacts.length })}</p>
            </div>
            <div className="pt-inline8">
              {inactiveContactsCount > 0 && (
                <label className="small muted pt-inline6">
                  <input type="checkbox" checked={showInactiveContacts} onChange={(e) => setShowInactiveContacts(e.target.checked)} />
                  {t('cases.comm.showInactiveContacts', { n: inactiveContactsCount })}
                </label>
              )}
              {!locked && actions?.createContact && (
                <Button size="small" appearance="primary" icon={<PersonAdd16Regular />} onClick={() => openContactForm(null)}>
                  {t('cases.wa.addContact')}
                </Button>
              )}
            </div>
          </div>

          {contacts.length === 0 ? (
            <div className="pt-empty-dashed">
              <p className="muted small pt-m0">{t('cases.comm.emptySidebar')}</p>
            </div>
          ) : (
            <div className="comm-contact-cards">
              {contacts.filter((c) => showInactiveContacts || c.active !== false).map((c) => (
                <article key={c.id} className={`pt-box comm-contact-card${c.active === false ? ' comm-card-voided' : ''}`}>
                  <div className="pt-row">
                    <div className="pt-inline8">
                      <Avatar name={c.name} size={32} color={c.active === false ? 'neutral' : 'brand'} />
                      <div>
                        <strong>{c.name}</strong>
                        <p className="small muted pt-m0">{roleLabel(c.contactType, t)}{c.roleLabel ? ` · ${c.roleLabel}` : ''}</p>
                      </div>
                    </div>
                    <div className="pt-inline6">
                      {c.active === false && (
                        <Badge appearance="tint" color="subtle">{t('cases.comm.inactiveTag')}</Badge>
                      )}
                      <Badge appearance="tint" color={c.consentStatus === 'granted' ? 'success' : c.consentStatus === 'opted_out' ? 'danger' : 'warning'}>
                        {t(`cases.wa.consent.${c.consentStatus || 'unknown'}`)}
                      </Badge>
                    </div>
                  </div>
                  <div className="pt-inline8 small">
                    <span>{revealedPhones[c.id] || c.maskedPhone || t('cases.wa.noPhone')}</span>
                    {c.hasPhone && actions?.revealContactPhone && (
                      <Button size="small" appearance="transparent" icon={revealedPhones[c.id] ? <EyeOff16Regular /> : <Eye16Regular />} onClick={() => revealPhone(c.id)}>
                        {revealedPhones[c.id] ? t('cases.wa.hidePhone') : t('cases.wa.showPhone')}
                      </Button>
                    )}
                  </div>
                  {c.email && <p className="small muted pt-m0">{c.email}</p>}
                  {c.preferredChannel && (
                    <p className="small muted pt-m0">{t('cases.comm.fieldPreferredChannel')}: {t(`cases.comm.channel.${c.preferredChannel}`)}</p>
                  )}
                  <p className="small muted pt-m0">
                    {c.active === false
                      ? t('cases.comm.availInactive')
                      : (c.windowOpen ? t('cases.wa.windowOpen') : t('cases.comm.availTemplateOnly'))}
                  </p>
                  <div className="pt-actions-end">
                    <Button size="small" appearance="subtle" onClick={() => { selectConversation(c.id); setSubtab('conversations') }}>
                      {t('cases.comm.navConversations')}
                    </Button>
                    {!locked && actions?.updateContact && (
                      <Button size="small" appearance="secondary" icon={<Edit16Regular />} onClick={() => openContactForm(c)}>
                        {t('cases.ws.edit')}
                      </Button>
                    )}
                    {!locked && c.active !== false && actions?.deactivateContact && (
                      <Button size="small" appearance="subtle" onClick={() => { setContactStatusTarget({ contact: c, action: 'deactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                        {t('cases.comm.deactivateContact')}
                      </Button>
                    )}
                    {!locked && c.active === false && actions?.reactivateContact && (
                      <Button size="small" appearance="secondary" onClick={() => { setContactStatusTarget({ contact: c, action: 'reactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                        {t('cases.comm.reactivateContact')}
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Simplified Contact Add/Edit Dialog */}
      {contactDialogOpen && (
        <ContactFormDialog
          kaseId={kase.id}
          contact={editingContact}
          initialPreferredLang={editingContact?.id ? (preferredLangByContact[editingContact.id] || 'en') : 'en'}
          actions={actions}
          sharedWarningCount={sharedPhoneWarning}
          onClose={() => setContactDialogOpen(false)}
          onSaved={async (res, chosenLang) => {
            const savedId = res?.contact?.id ?? res?.id
            if (savedId && chosenLang) {
              setPreferredLangByContact((p) => ({ ...p, [savedId]: chosenLang }))
              updateContactDraft(savedId, { lang: chosenLang })
            }
            if (res?.sharedCaseCount > 0) setSharedPhoneWarning(res.sharedCaseCount)
            else setContactDialogOpen(false)
            await loadContactsAndTemplates()
            if (savedId) setSelectedContactId(savedId)
          }}
        />
      )}

      {/* View Contact Details Dialog */}
      <Dialog open={Boolean(viewingContact)} onOpenChange={(_e, d) => !d.open && setContactDetailId(null)}>
        <DialogSurface className="comm-modal-sm">
          {viewingContact && (
            <DialogBody>
              <DialogTitle>
                <div className="pt-row">
                  <span>{viewingContact.name}</span>
                  {viewingContact.active === false && <Badge appearance="tint" color="subtle">{t('cases.comm.inactiveTag')}</Badge>}
                </div>
              </DialogTitle>
              <DialogContent className="pt-form">
                <p className="pt-m0"><strong>{t('cases.comm.fieldRole')}:</strong> {roleLabel(viewingContact.contactType, t)}{viewingContact.roleLabel ? ` · ${viewingContact.roleLabel}` : ''}</p>
                <p className="pt-m0"><strong>{t('cases.comm.fieldMobile')}:</strong> {revealedPhones[viewingContact.id] || viewingContact.maskedPhone || t('cases.wa.noPhone')}</p>
                {viewingContact.email && <p className="pt-m0"><strong>{t('cases.comm.fieldEmail')}:</strong> {viewingContact.email}</p>}
                {viewingContact.preferredChannel && <p className="pt-m0"><strong>{t('cases.comm.fieldPreferredChannel')}:</strong> {t(`cases.comm.channel.${viewingContact.preferredChannel}`)}</p>}
                <p className="pt-m0"><strong>{t('cases.wa.consentLabel')}:</strong> {t(`cases.wa.consent.${viewingContact.consentStatus || 'unknown'}`)}</p>
                {viewingContact.notes && <p className="small muted pt-m0">{viewingContact.notes}</p>}
                {viewingContact.consentNote && <p className="small muted pt-m0">{viewingContact.consentNote}</p>}
              </DialogContent>
              <DialogActions>
                <Button appearance="subtle" onClick={() => setContactDetailId(null)}>{t('cases.create.close')}</Button>
                {!locked && viewingContact.active !== false && actions?.deactivateContact && (
                  <Button appearance="subtle" onClick={() => { const c = viewingContact; setContactDetailId(null); setContactStatusTarget({ contact: c, action: 'deactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                    {t('cases.comm.deactivateContact')}
                  </Button>
                )}
                {!locked && viewingContact.active === false && actions?.reactivateContact && (
                  <Button appearance="secondary" onClick={() => { const c = viewingContact; setContactDetailId(null); setContactStatusTarget({ contact: c, action: 'reactivate' }); setContactStatusReason(''); setContactStatusError(null) }}>
                    {t('cases.comm.reactivateContact')}
                  </Button>
                )}
                {!locked && actions?.updateContact && (
                  <Button appearance="primary" onClick={() => { const c = viewingContact; setContactDetailId(null); openContactForm(c) }}>
                    {t('cases.ws.edit')}
                  </Button>
                )}
              </DialogActions>
            </DialogBody>
          )}
        </DialogSurface>
      </Dialog>

      {/* Safe Retry Failed Message Confirmation Dialog */}
      <Dialog open={Boolean(retryTargetMsg)} onOpenChange={(_e, d) => !d.open && !retryBusy && setRetryTargetMsg(null)}>
        <DialogSurface className="comm-modal-sm">
          {retryTargetMsg && (
            <DialogBody>
              <DialogTitle>{t('cases.wa.retryConfirmTitle')}</DialogTitle>
              <DialogContent className="pt-form">
                <p className="small muted pt-m0">{t('cases.wa.retryConfirmLead')}</p>
                {classifyWaError(retryTargetMsg, t) && (
                  <MessageBar intent="warning"><MessageBarBody>{classifyWaError(retryTargetMsg, t)}</MessageBarBody></MessageBar>
                )}
                <div className="pt-box small pt-wa-body">{retryTargetMsg.body}</div>
                {retryError && <MessageBar intent="error"><MessageBarBody>{retryError}</MessageBarBody></MessageBar>}
              </DialogContent>
              <DialogActions>
                <Button appearance="subtle" disabled={retryBusy} onClick={() => setRetryTargetMsg(null)}>{t('cases.common.cancel')}</Button>
                <Button appearance="primary" icon={<Send16Regular />} disabled={retryBusy} onClick={submitRetryMessage}>
                  {retryBusy ? t('cases.wa.sendingNow') : t('cases.wa.retrySendBtn')}
                </Button>
              </DialogActions>
            </DialogBody>
          )}
        </DialogSurface>
      </Dialog>

      {/* Discard Draft Confirmation Dialog */}
      <Dialog open={discardDraftOpen} onOpenChange={(_e, d) => !d.open && setDiscardDraftOpen(false)}>
        <DialogSurface className="comm-modal-sm">
          <DialogBody>
            <DialogTitle>{t('cases.comm.draftDiscardBtn')}</DialogTitle>
            <DialogContent className="pt-form">
              <p className="small muted pt-m0">{t('cases.comm.discardDraftConfirmLead')}</p>
            </DialogContent>
            <DialogActions>
              <Button appearance="subtle" disabled={draftSaveBusy} onClick={() => setDiscardDraftOpen(false)}>{t('cases.common.cancel')}</Button>
              <Button appearance="primary" disabled={draftSaveBusy} onClick={discardCurrentDraft}>{t('cases.comm.draftDiscardBtn')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Contact Deactivate / Reactivate Dialog */}
      <Dialog open={Boolean(contactStatusTarget)} onOpenChange={(_e, d) => !d.open && !contactStatusBusy && setContactStatusTarget(null)}>
        <DialogSurface className="comm-modal-sm">
          {contactStatusTarget && (
            <form onSubmit={(e) => { e.preventDefault(); submitContactStatusChange() }}>
              <DialogBody>
                <DialogTitle>
                  {contactStatusTarget.action === 'deactivate' ? t('cases.comm.deactivateContact') : t('cases.comm.reactivateContact')} — {contactStatusTarget.contact.name}
                </DialogTitle>
                <DialogContent className="pt-form">
                  <p className="small muted pt-m0">
                    {contactStatusTarget.action === 'deactivate' ? t('cases.comm.deactivateLead') : t('cases.comm.reactivateLead')}
                  </p>
                  {contactStatusError && <MessageBar intent="error"><MessageBarBody>{contactStatusError}</MessageBarBody></MessageBar>}
                  <Field label={t('cases.common.reason')} required>
                    <Input required value={contactStatusReason} onChange={(_e, d) => setContactStatusReason(d.value)} />
                  </Field>
                </DialogContent>
                <DialogActions>
                  <Button appearance="subtle" disabled={contactStatusBusy} onClick={() => setContactStatusTarget(null)}>{t('cases.common.cancel')}</Button>
                  <Button type="submit" appearance="primary" disabled={contactStatusBusy || !contactStatusReason.trim()}>
                    {contactStatusTarget.action === 'deactivate' ? t('cases.comm.deactivateContact') : t('cases.comm.reactivateContact')}
                  </Button>
                </DialogActions>
              </DialogBody>
            </form>
          )}
        </DialogSurface>
      </Dialog>

      {/* Void Manual Communication Dialog */}
      <Dialog open={Boolean(commVoidTarget)} onOpenChange={(_e, d) => !d.open && !logBusy && setCommVoidTarget(null)}>
        <DialogSurface className="comm-modal-sm">
          {commVoidTarget && (
            <form onSubmit={async (e) => {
              e.preventDefault()
              if (!actions?.voidCommunication || !commVoidReason.trim()) return
              setLogBusy(true)
              setLogError(null)
              try {
                await actions.voidCommunication(kase.id, commVoidTarget.id, commVoidReason.trim())
                setCommVoidTarget(null)
                setCommVoidReason('')
              } catch (err) {
                setLogError(err.message)
              } finally {
                setLogBusy(false)
              }
            }}>
              <DialogBody>
                <DialogTitle>{t('cases.tab.commVoid')} — {commVoidTarget.channel}</DialogTitle>
                <DialogContent className="pt-form">
                  {logError && <MessageBar intent="error"><MessageBarBody>{logError}</MessageBarBody></MessageBar>}
                  <div className="pt-box small">{commVoidTarget.summary}</div>
                  <Field label={t('cases.common.reason')} required>
                    <Input required value={commVoidReason} onChange={(_e, d) => setCommVoidReason(d.value)} />
                  </Field>
                </DialogContent>
                <DialogActions>
                  <Button appearance="subtle" disabled={logBusy} onClick={() => setCommVoidTarget(null)}>{t('cases.common.cancel')}</Button>
                  <Button type="submit" appearance="primary" disabled={logBusy || !commVoidReason.trim()}>
                    {t('cases.tab.commVoid')}
                  </Button>
                </DialogActions>
              </DialogBody>
            </form>
          )}
        </DialogSurface>
      </Dialog>

      {/* Review & Send Human Confirmation Dialog */}
      <Dialog open={reviewOpen && Boolean(selectedContact)} onOpenChange={(_e, d) => !d.open && setReviewOpen(false)}>
        <DialogSurface className="comm-modal-md">
          {selectedContact && (
            <DialogBody>
              <DialogTitle>{t('cases.wa.confirmTitle')}</DialogTitle>
              <DialogContent className="pt-form">
                <p className="small pt-m0">
                  {t('cases.wa.confirmRecipient')}: <strong>{selectedContact.name}</strong> ({selectedContact.maskedPhone || '—'}) · {currentDraftState.sendMode === 'template' ? (activeTemplate?.name || 'Template') : t('cases.wa.modeFreeform')}
                </p>
                <div className="pt-box small pt-wa-body">{effectiveBody}</div>
                {unresolvedPlaceholders.length > 0 && (
                  <MessageBar intent="warning"><MessageBarBody>{t('cases.wa.unresolvedPlaceholders', { tokens: unresolvedPlaceholders.join(', ') })}</MessageBarBody></MessageBar>
                )}
                <label className="pt-check-card">
                  <input
                    type="checkbox"
                    checked={currentDraftState.sendConfirmed}
                    onChange={(e) => updateContactDraft(selectedContact.id, { sendConfirmed: e.target.checked })}
                  />
                  <span>{t('cases.wa.confirmCheck')}</span>
                </label>
                {sendError && <MessageBar intent="error"><MessageBarBody>{sendError}</MessageBarBody></MessageBar>}
              </DialogContent>
              <DialogActions>
                <Button appearance="subtle" onClick={() => setReviewOpen(false)}>{t('cases.common.cancel')}</Button>
                <Button
                  appearance="primary"
                  icon={<Send16Regular />}
                  disabled={!currentDraftState.sendConfirmed || unresolvedPlaceholders.length > 0 || sendBusy}
                  onClick={sendViaWhatsApp}
                >
                  {sendBusy ? t('cases.wa.sendingNow') : t('cases.wa.confirmSendNow')}
                </Button>
              </DialogActions>
            </DialogBody>
          )}
        </DialogSurface>
      </Dialog>

      {/* AI Privacy Context Preview Dialog */}
      <Dialog open={showPreviewDialog} onOpenChange={(_e, d) => !d.open && setShowPreviewDialog(false)}>
        <DialogSurface className="comm-modal-md">
          <DialogBody>
            <DialogTitle>{t('cases.wa.showPreview')}</DialogTitle>
            <DialogContent className="pt-form">
              {currentDraftState.privacyPreview ? (
                <>
                  <strong>{t('cases.wa.previewIncluded')}:</strong>
                  <ul className="pt-ul">{(currentDraftState.privacyPreview.fieldsIncluded ?? []).map((x) => <li key={x} className="small">{x}</li>)}</ul>
                  <strong>{t('cases.wa.previewExcluded')}:</strong>
                  <ul className="pt-ul">{(currentDraftState.privacyPreview.exclusionsEnforced ?? []).map((x) => <li key={x} className="small">{x}</li>)}</ul>
                </>
              ) : (
                <Spinner size="small" />
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" onClick={() => setShowPreviewDialog(false)}>{t('cases.create.close')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Manual Log Communication Dialog (Create or Edit/Correct) */}
      {(logDialogOpen || commEditTarget) && (
        <LogCommunicationDialog
          kase={kase}
          selectedContact={selectedContact}
          contacts={contacts}
          initialComm={commEditTarget}
          actions={actions}
          busy={logBusy}
          error={logError}
          onSubmit={async (payload) => {
            setLogBusy(true)
            setLogError(null)
            try {
              if (commEditTarget?.id && actions?.updateCommunication) {
                await actions.updateCommunication(kase.id, commEditTarget.id, payload)
                setCommEditTarget(null)
              } else if (actions?.logCommunication) {
                await actions.logCommunication(kase.id, payload)
                setLogDialogOpen(false)
              }
              return true
            } catch (err) {
              setLogError(err.message)
              return false
            } finally {
              setLogBusy(false)
            }
          }}
          onClose={() => { setLogDialogOpen(false); setCommEditTarget(null) }}
        />
      )}

      {/* Dedicated Approved WhatsApp Template Selection Dialog (hidden while SHOW_WHATSAPP_TEMPLATES=false) */}
      {SHOW_WHATSAPP_TEMPLATES && templateDialogOpen && selectedContact && (
        <TemplateSelectionDialog
          contact={selectedContact}
          maskedPhone={revealedPhones[selectedContact.id] || selectedContact.maskedPhone || t('cases.wa.noPhone')}
          templates={templates}
          templatesConfigured={templatesConfigured}
          initialTemplateName={currentDraftState.templateName || ''}
          initialVars={currentDraftState.templateVars}
          locked={locked}
          waStatus={waLiveStatus}
          onClose={() => setTemplateDialogOpen(false)}
          onReviewSend={({ templateName, templateVars }) => {
            updateContactDraft(selectedContact.id, {
              sendMode: 'template',
              templateName,
              templateVars,
            })
            setTemplateDialogOpen(false)
            setReviewOpen(true)
          }}
        />
      )}

      {/* AI Drafting Options Dialog (keeps composer compact) */}
      <Dialog open={optionsOpen && Boolean(selectedContact)} onOpenChange={(_e, d) => !d.open && setOptionsOpen(false)}>
        <DialogSurface className="comm-modal-md">
          {selectedContact && (
            <DialogBody>
              <DialogTitle>{t('cases.comm.optionsDialogTitle')}</DialogTitle>
              <DialogContent className="pt-form">
                <div className="pt-grid2">
                  <label className="pt-field">
                    <span className="small muted">{t('cases.wa.tone')}</span>
                    <Select value={currentDraftState.tone} onChange={(_e, d) => updateContactDraft(selectedContact.id, { tone: d.value })}>
                      <option value="professional">{t('cases.wa.tone.professional')}</option>
                      <option value="empathetic">{t('cases.wa.tone.empathetic')}</option>
                      <option value="friendly">{t('cases.wa.tone.friendly')}</option>
                      <option value="concise">{t('cases.wa.tone.concise')}</option>
                    </Select>
                  </label>
                  <label className="pt-field">
                    <span className="small muted">{t('cases.wa.lang')}</span>
                    <Select value={currentDraftState.lang} onChange={(_e, d) => updateContactDraft(selectedContact.id, { lang: d.value })}>
                      <option value="auto">
                        {t('cases.comm.langAuto', { lang: LANG_LABELS[currentDraftState.detectedLanguage || 'en'] || 'English' })}
                      </option>
                      <option value="en">English</option>
                      <option value="zh">中文</option>
                      <option value="ms">Bahasa Melayu</option>
                      <option value="ta">தமிழ்</option>
                    </Select>
                  </label>
                </div>
                <label className="pt-field">
                  <span className="small muted">{t('cases.wa.instructionPlaceholder')}</span>
                  <Input
                    value={currentDraftState.instruction}
                    onChange={(_e, d) => updateContactDraft(selectedContact.id, { instruction: d.value })}
                    placeholder={t('cases.wa.instructionPlaceholder')}
                  />
                </label>
                <div className="comm-options-toggles">
                  <Checkbox
                    checked={selectMsgsMode}
                    onChange={(_e, d) => setSelectMsgsMode(Boolean(d.checked))}
                    label={`${t('cases.comm.actionIncludeContext')} (${currentDraftState.selectedWaIds.length}/${MAX_CONTEXT_MSGS})`}
                  />
                  {actions?.getWhatsAppDraftContext && (
                    <Button size="small" appearance="subtle" onClick={loadPrivacyPreview}>
                      {t('cases.wa.showPreview')}
                    </Button>
                  )}
                </div>
              </DialogContent>
              <DialogActions>
                <Button appearance="primary" onClick={() => setOptionsOpen(false)}>{t('cases.create.close')}</Button>
              </DialogActions>
            </DialogBody>
          )}
        </DialogSurface>
      </Dialog>

      {/* Inbound Conversation Case Routing Dialog */}
      <Dialog open={routeDialogOpen && Boolean(selectedContact)} onOpenChange={(_e, d) => !d.open && !routeBusy && setRouteDialogOpen(false)}>
        <DialogSurface className="comm-modal-sm">
          {selectedContact && (
            <form onSubmit={async (e) => {
              e.preventDefault()
              if (!actions?.setConversationRoute || !routeTargetCaseId || !routeReason.trim()) return
              setRouteBusy(true)
              setRouteError(null)
              setRouteNotice(null)
              try {
                const res = await actions.setConversationRoute(kase.id, selectedContact.id, {
                  targetCaseId: routeTargetCaseId,
                  businessPhoneNumberId: selectedContact.inboundRouting?.businessPhoneNumberId || 'default',
                  reason: routeReason.trim(),
                })
                if (res?.contacts) setContacts(res.contacts)
                else await loadContactsAndTemplates()
                setRouteNotice(t('cases.wa.routeSavedNotice'))
                setRouteDialogOpen(false)
              } catch (err) {
                setRouteError(err.message)
              } finally {
                setRouteBusy(false)
              }
            }}>
              <DialogBody>
                <DialogTitle>{t('cases.wa.routeDialogTitle')}</DialogTitle>
                <DialogContent className="pt-form">
                  <p className="small muted pt-m0">{t('cases.wa.routeDialogLead')}</p>
                  {routeError && <MessageBar intent="error"><MessageBarBody>{routeError}</MessageBarBody></MessageBar>}
                  <Field label={t('cases.wa.routeTargetCase')} required>
                    <Select
                      value={routeTargetCaseId}
                      onChange={(_e, d) => setRouteTargetCaseId(d.value)}
                      aria-label={t('cases.wa.routeTargetCase')}
                    >
                      {(selectedContact.inboundRouting?.authorisedCases ?? []).map((cand) => (
                        <option key={cand.caseId} value={cand.caseId}>
                          {cand.number} — {cand.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('cases.common.reason')} required>
                    <Input required value={routeReason} onChange={(_e, d) => setRouteReason(d.value)} placeholder="e.g. Conversation concerns lift fault case" />
                  </Field>
                </DialogContent>
                <DialogActions>
                  <Button appearance="subtle" disabled={routeBusy} onClick={() => setRouteDialogOpen(false)}>{t('cases.common.cancel')}</Button>
                  <Button type="submit" appearance="primary" disabled={routeBusy || !routeTargetCaseId || !routeReason.trim()}>
                    {t('cases.wa.routeSaveBtn')}
                  </Button>
                </DialogActions>
              </DialogBody>
            </form>
          )}
        </DialogSurface>
      </Dialog>

      {/* WhatsApp Connection Settings Dialog (Non-secret org status & diagnostics isolated here) */}
      <Dialog open={settingsOpen} onOpenChange={(_e, d) => !d.open && setSettingsOpen(false)}>
        <DialogSurface className="comm-modal-sm">
          <DialogBody>
            <DialogTitle>{t('cases.comm.settingsTitle')}</DialogTitle>
            <DialogContent className="pt-form">
              <p className="small muted pt-m0">{t('cases.comm.settingsSub')}</p>
              <dl className="comm-settings-meta">
                <div>
                  <dt>{t('cases.comm.bizNumberLabel')}</dt>
                  <dd>{waLiveStatus?.displayPhoneNumber || (waLiveStatus?.outboundConfigured ? t('cases.wa.outboundReady') : '—')}</dd>
                </div>
                <div>
                  <dt>WhatsApp Cloud API</dt>
                  <dd>
                    <Badge appearance="tint" color={waLiveStatus?.outboundConfigured ? 'success' : 'subtle'}>
                      {waLiveStatus?.outboundConfigured ? t('cases.wa.outboundReady') : t('cases.wa.outboundNotConfigured')}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt>Webhook status</dt>
                  <dd>
                    <Badge appearance="tint" color={waLiveStatus?.webhookReceiving ? 'brand' : waLiveStatus?.webhookConfigured ? 'warning' : 'subtle'}>
                      {waLiveStatus?.webhookReceiving ? t('cases.wa.webhookLive') : waLiveStatus?.webhookConfigured ? t('cases.wa.webhookConfiguredOnly') : t('cases.wa.webhookOffline')}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt>{t('cases.comm.syncStatusLabel')}</dt>
                  <dd>
                    <Badge appearance="tint" color={sseState === 'connected' || waLiveStatus?.realtimeSync?.listening ? 'success' : 'subtle'}>
                      {sseState === 'connected' || waLiveStatus?.realtimeSync?.listening ? t('cases.comm.syncActive') : t('cases.comm.syncOffline')}
                    </Badge>
                  </dd>
                </div>
                {waLiveStatus?.lastWebhookAt && (
                  <div>
                    <dt>{t('cases.comm.lastWebhookLabel')}</dt>
                    <dd>{fmtSgFull(waLiveStatus.lastWebhookAt, locale)}</dd>
                  </div>
                )}
                {waLiveStatus?.lastInboundAt && (
                  <div>
                    <dt>{t('cases.comm.lastInboundLabel')}</dt>
                    <dd>{fmtSgFull(waLiveStatus.lastInboundAt, locale)}</dd>
                  </div>
                )}
                {waLiveStatus?.lastOutboundAt && (
                  <div>
                    <dt>{t('cases.comm.lastOutboundLabel')}</dt>
                    <dd>{fmtSgFull(waLiveStatus.lastOutboundAt, locale)}</dd>
                  </div>
                )}
              </dl>
              {waLiveStatus?.apiVersion && <p className="small muted pt-m0">Graph API: {waLiveStatus.apiVersion}</p>}
              {waLiveStatus?.retentionDays && <p className="small muted pt-m0">Message retention: {waLiveStatus.retentionDays} days</p>}
              {waLiveStatus?.lastErrorMessage && (
                <MessageBar intent="warning"><MessageBarBody>{waLiveStatus.lastErrorMessage}</MessageBarBody></MessageBar>
              )}
              {!waLiveStatus?.outboundConfigured && (
                <MessageBar intent="info"><MessageBarBody>{t('cases.wa.setupBanner')}</MessageBarBody></MessageBar>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" onClick={() => setSettingsOpen(false)}>{t('cases.create.close')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  )
}

function TemplateSelectionDialog({
  contact, maskedPhone, templates, templatesConfigured, initialTemplateName, initialVars, locked, waStatus, onClose, onReviewSend,
}) {
  const t = useT()
  const [search, setSearch] = useState('')
  const [chosenName, setChosenName] = useState(() => (
    initialTemplateName && templates.some((tp) => tp.name === initialTemplateName) ? initialTemplateName : ''
  ))
  const [vars, setVars] = useState(() => (Array.isArray(initialVars) ? [...initialVars, '', '', ''].slice(0, 5) : ['', '', '', '', '']))

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return templates
    return templates.filter((tp) => (
      tp.name.toLowerCase().includes(q)
      || (tp.language || '').toLowerCase().includes(q)
      || (tp.bodyText || '').toLowerCase().includes(q)
    ))
  }, [templates, search])

  const selectedTpl = chosenName ? (templates.find((tp) => tp.name === chosenName) ?? null) : null
  const varCount = selectedTpl?.variableCount || 0
  const missingVars = selectedTpl ? Array.from({ length: varCount }, (_, idx) => !(vars[idx] || '').trim()).some(Boolean) : false
  const previewBody = selectedTpl
    ? selectedTpl.bodyText.replace(/\{\{(\d+)\}\}/g, (_, idx) => (vars[Number(idx) - 1] || '').trim() || `[#${idx}]`)
    : ''
  const contactEligible = Boolean(
    !locked
    && contact?.active !== false
    && contact?.whatsappEligible
    && contact?.consentStatus === 'granted'
    && contact?.hasPhone
    && waStatus?.outboundConfigured
    && waStatus?.lastErrorCode !== 'auth_failed',
  )

  return (
    <Dialog open onOpenChange={(_e, d) => !d.open && onClose()}>
      <DialogSurface className="comm-modal-lg comm-template-dialog" aria-labelledby="comm-tpl-dialog-title">
        <DialogBody>
          <DialogTitle id="comm-tpl-dialog-title">{t('cases.comm.templateDialogTitle')}</DialogTitle>
          <DialogContent>
            {!templatesConfigured || templates.length === 0 ? (
              <div className="pt-empty-dashed">
                <p className="small muted pt-m0">{t('cases.wa.noTemplates')}</p>
              </div>
            ) : (
              <div className="comm-tpl-dialog-layout">
                <div className="comm-tpl-list-col">
                  <SearchBox
                    size="small"
                    value={search}
                    onChange={(_e, d) => setSearch(d.value)}
                    placeholder={t('cases.comm.templateSearchPlaceholder')}
                    aria-label={t('cases.comm.templateSearchPlaceholder')}
                  />
                  <div className="comm-tpl-list" role="listbox" aria-label={t('cases.wa.templatePick')}>
                    {filteredTemplates.length === 0 ? (
                      <p className="small muted pt-center pt-m0">{t('cases.comm.emptyFilter')}</p>
                    ) : filteredTemplates.map((tp) => {
                      const active = selectedTpl?.name === tp.name
                      return (
                        <button
                          key={`${tp.name}-${tp.language}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`comm-tpl-item${active ? ' is-selected' : ''}`}
                          onClick={() => setChosenName(tp.name)}
                        >
                          <div className="pt-row">
                            <strong className="small">{tp.name}</strong>
                            <Badge appearance="tint" color={active ? 'brand' : 'subtle'} size="small">{tp.language}</Badge>
                          </div>
                          <span className="small muted">{tp.bodyText}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="comm-tpl-detail-col">
                  {!selectedTpl ? (
                    <div className="pt-empty-dashed">
                      <p className="small muted pt-m0">{t('cases.comm.templateNoSelection')}</p>
                    </div>
                  ) : (
                    <>
                      <div className="pt-row">
                        <strong className="pt-fs14">{selectedTpl.name}</strong>
                        <Badge appearance="tint" color="brand" size="small">{selectedTpl.language}</Badge>
                      </div>

                      {varCount > 0 && (
                        <div className="pt-form">
                          <span className="small pt-bold6">{t('cases.comm.templateVarsLabel')}</span>
                          {Array.from({ length: varCount }, (_, idx) => (
                            <Field key={idx} label={t('cases.comm.templateVarField', { n: idx + 1 })} required>
                              <Input
                                value={vars[idx] ?? ''}
                                onChange={(_e, d) => {
                                  const next = [...vars]
                                  next[idx] = d.value
                                  setVars(next)
                                }}
                              />
                            </Field>
                          ))}
                        </div>
                      )}

                      <div className="pt-field">
                        <span className="small pt-bold6">{t('cases.comm.templatePreviewLabel')}</span>
                        <div className="pt-box small pt-wa-body">{previewBody}</div>
                      </div>

                      <div className="pt-box small">
                        <div className="pt-row">
                          <strong>{t('cases.comm.templateRecipientConfirm', { name: contact.name, phone: maskedPhone })}</strong>
                          <Badge appearance="tint" color={contactEligible ? 'success' : 'warning'} size="small">
                            {t(`cases.wa.consent.${contact.consentStatus || 'unknown'}`)}
                          </Badge>
                        </div>
                      </div>

                      {missingVars && (
                        <p className="small pt-warn pt-m0">{t('cases.comm.templateMissingVars')}</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance="subtle" onClick={onClose}>{t('cases.common.cancel')}</Button>
            <Button
              appearance="primary"
              icon={<Send16Regular />}
              disabled={!selectedTpl || missingVars || !contactEligible}
              onClick={() => onReviewSend({ templateName: selectedTpl.name, templateVars: vars.slice(0, Math.max(varCount, 3)) })}
            >
              {t('cases.wa.reviewSend')}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}

function InsightsContent({
  kase, locked, selectedContact, summary, summaryBusy, draftBusy, intel, intelBusy, intelError, intelSavedNote,
  waMessagesCount, closeBtnRef, onClose, onSummarize, onSuggestReply, onIdentify, onSaveCheckpoint, onDismissItem, onUpdateItem, actions,
}) {
  const t = useT()
  const locale = useLocale()
  const blockers = activeBlockers(kase)
  const checkpoints = activeCheckpoints(kase)
  const openCps = checkpoints.filter((c) => !c.completed)
  const stage = caseStage(kase)
  const findings = detectFollowUps(kase)

  return (
    <div className="comm-insights-inner">
      <div className="pt-row comm-insights-head">
        <strong>{t('cases.comm.insightsTitle')}</strong>
        <Button ref={closeBtnRef} size="small" appearance="subtle" icon={<Dismiss16Regular />} aria-label={t('cases.closeDetails')} onClick={onClose} />
      </div>

      {/* 1. Conversation Summary */}
      <section className="comm-insight-block">
        <div className="pt-row">
          <span className="comm-insight-label">{t('cases.comm.summarySection')}</span>
          <div className="pt-inline8">
            {actions?.summarizeConversation && selectedContact && (
              <Button size="small" appearance="subtle" disabled={summaryBusy} onClick={onSummarize}>
                {summaryBusy ? t('cases.wa.drafting') : t('cases.comm.summariseChat')}
              </Button>
            )}
            {onSuggestReply && (
              <Button size="small" appearance="subtle" icon={<Sparkle16Regular />} disabled={draftBusy} onClick={onSuggestReply}>
                {t('cases.comm.suggestReply')}
              </Button>
            )}
          </div>
        </div>
        {summary ? (
          <div className="comm-summary-cards">
            <div><span className="small muted">{t('cases.comm.summaryAsking')}</span><p className="small pt-m0">{summary.asking}</p></div>
            <div><span className="small muted">{t('cases.comm.summaryCommitments')}</span><p className="small pt-m0">{summary.commitments}</p></div>
            <div><span className="small muted">{t('cases.comm.summaryAwaiting')}</span><p className="small pt-m0">{summary.awaiting}</p></div>
          </div>
        ) : (
          <p className="small muted pt-m0">{t('cases.comm.summaryEmpty')}</p>
        )}
      </section>

      {/* 2. Suggested Follow-up Actions */}
      <section className="comm-insight-block">
        <div className="pt-row">
          <span className="comm-insight-label">{t('cases.comm.followUpBannerTitle')}</span>
          {actions?.analyzeCommunications && (
            <Button size="small" appearance="subtle" icon={<Sparkle16Regular />} disabled={intelBusy || waMessagesCount === 0} onClick={onIdentify}>
              {intelBusy ? t('cases.wa.analyzing') : t('cases.comm.actionFindFollowUps')}
            </Button>
          )}
        </div>
        {intelError && <MessageBar intent="error"><MessageBarBody>{intelError}</MessageBarBody></MessageBar>}
        {intelSavedNote && <p className="small pt-ok pt-m0">{intelSavedNote}</p>}
        {intel.analyzedAt && intel.items.length === 0 && !intelBusy && !intelError && (
          <p className="small muted pt-m0">{t('cases.wa.noFollowUpsFound')}</p>
        )}
        {intel.items.length > 0 && (
          <div className="pt-list8">
            {intel.meta?.fallbackReason && <p className="small muted pt-m0">{intel.meta.fallbackReason}</p>}
            {intel.items.map((item) => (
              <div key={item._key} className="comm-intel-card">
                <div className="pt-row">
                  <strong className="small">{item.title}</strong>
                  <Badge appearance="tint" color="informative" size="small">{item.kind}</Badge>
                </div>
                {item.commitment && <p className="small muted pt-m0">{item.commitment}</p>}
                {item.uncertainty && <p className="small pt-warn pt-m0">{t('cases.wa.intelUncertainty')}: {item.uncertainty}</p>}
                <Input size="small" value={item.title} onChange={(_e, d) => onUpdateItem(item._key, { title: d.value })} aria-label={t('cases.create.f.title')} />
                <input type="datetime-local" className="pt-input" value={item.dueLocal} onChange={(e) => onUpdateItem(item._key, { dueLocal: e.target.value })} aria-label={t('cases.create.f.deadline')} />
                <div className="pt-actions-end">
                  <Button size="small" appearance="subtle" onClick={() => onDismissItem(item._key)}>{t('cases.common.cancel')}</Button>
                  {!locked && (actions?.createCommunicationAction || actions?.addCheckpoint) && (
                    <Button size="small" appearance="primary" disabled={intelBusy || !item.title.trim()} onClick={() => onSaveCheckpoint(item)}>
                      {t('cases.tab.commsSaveCheckpoint')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Relevant Case Context (compact, never full Overview duplication) */}
      <section className="comm-insight-block">
        <span className="comm-insight-label">{t('cases.comm.caseContextSection')}</span>
        <div className="pt-inline8">
          <StageBadge stage={stage} />
          <UrgencyBadge urgency={kase.urgency} />
        </div>
        <dl className="comm-ctx-facts">
          <div><dt>{t('cases.create.f.deadline')}</dt><dd>{kase.deadline ? fmtSgFull(kase.deadline, locale) : '—'}</dd></div>
          <div><dt>{t('cases.d.blockers')}</dt><dd>{blockers.length}</dd></div>
          <div><dt>{t('cases.overview.checkpoints')}</dt><dd>{openCps.length} / {checkpoints.length}</dd></div>
          <div><dt>{t('cases.d.followUps')}</dt><dd>{findings.length}</dd></div>
        </dl>
      </section>
    </div>
  )
}

function ContactFormDialog({ kaseId, contact, initialPreferredLang, actions, sharedWarningCount, onClose, onSaved }) {
  const t = useT()
  const isInactive = contact?.active === false
  const [name, setName] = useState(contact?.name || '')
  const [contactType, setContactType] = useState(contact?.contactType || 'resident')
  const [contactRoleLabel, setContactRoleLabel] = useState(contact?.roleLabel || '')
  const [email, setEmail] = useState(contact?.email || '')
  const [preferredChannel, setPreferredChannel] = useState(contact?.preferredChannel || 'whatsapp')
  const [notes, setNotes] = useState(contact?.notes || '')
  const [countryCode, setCountryCode] = useState('+65')
  const [localPhone, setLocalPhone] = useState('')
  const [preferredLang, setPreferredLang] = useState(contact?.preferredLanguage || initialPreferredLang || 'en')
  const [consentStatus, setConsentStatus] = useState(contact?.consentStatus || 'unknown')
  const [permissionConfirmed, setPermissionConfirmed] = useState(Boolean(contact?.whatsappEligible && contact?.consentStatus === 'granted' && !isInactive))
  const [optOutReason, setOptOutReason] = useState(contact?.optOutReason || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!actions?.createContact && !actions?.updateContact) return
    const trimmedPhone = localPhone.trim()
    const effectiveConsent = consentStatus === 'opted_out'
      ? 'opted_out'
      : consentStatus === 'declined'
        ? 'declined'
        : permissionConfirmed
          ? 'granted'
          : consentStatus === 'granted'
            ? 'unknown'
            : consentStatus
    setBusy(true)
    setError(null)
    try {
      const payload = {
        name: name.trim(),
        contactType,
        roleLabel: contactRoleLabel.trim(),
        email: email.trim(),
        preferredChannel,
        preferredLanguage: preferredLang,
        notes: notes.trim(),
        consentStatus: effectiveConsent,
        whatsappEligible: Boolean(!isInactive && permissionConfirmed && effectiveConsent === 'granted'),
        optOutReason: optOutReason.trim(),
        ...(trimmedPhone ? {
          phone: trimmedPhone,
          ...(trimmedPhone.startsWith('+') ? {} : { countryCode }),
        } : {}),
      }
      const res = contact?.id && actions.updateContact
        ? await actions.updateContact(kaseId, contact.id, payload)
        : await actions.createContact(kaseId, payload)
      await onSaved(res, preferredLang)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_e, d) => !d.open && onClose()}>
      <DialogSurface className="comm-modal-md">
        <form onSubmit={handleSubmit}>
          <DialogBody>
            <DialogTitle>{contact ? t('cases.wa.editContact') : t('cases.wa.addContact')}</DialogTitle>
            <DialogContent className="pt-form">
              <p className="small muted pt-m0">{t('cases.comm.contactDrawerSub')}</p>
              {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              {isInactive && <MessageBar intent="warning"><MessageBarBody>{t('cases.comm.availInactive')}</MessageBarBody></MessageBar>}
              {sharedWarningCount > 0 && (
                <MessageBar intent="warning">
                  <MessageBarBody>{t('cases.comm.sharedPhoneNotice', { n: sharedWarningCount })}</MessageBarBody>
                </MessageBar>
              )}

              <div className="pt-grid2">
                <Field label={t('cases.comm.fieldName')} required>
                  <Input required value={name} onChange={(_e, d) => setName(d.value)} placeholder="Mrs Tan" />
                </Field>
                <Field label={t('cases.comm.fieldRole')}>
                  <Input value={contactRoleLabel} onChange={(_e, d) => setContactRoleLabel(d.value)} placeholder="Unit owner / Site supervisor" />
                </Field>
              </div>

              <div className="comm-role-pills" role="radiogroup" aria-label={t('cases.comm.fieldRole')}>
                {[
                  ['resident', t('cases.wa.contactType.resident')],
                  ['contractor', t('cases.wa.contactType.contractor')],
                  ['agency', t('cases.wa.contactType.agency')],
                  ['operational', t('cases.comm.staffRole')],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={contactType === val}
                    className={`comm-role-pill${contactType === val ? ' is-active' : ''}`}
                    onClick={() => setContactType(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="comm-phone-row">
                <Field label={t('cases.comm.fieldCountryCode')}>
                  <Select value={countryCode} onChange={(_e, d) => setCountryCode(d.value)}>
                    {COUNTRY_CODES.map((cc) => <option key={cc} value={cc}>{cc}</option>)}
                  </Select>
                </Field>
                <Field label={t('cases.comm.fieldMobile')} hint={contact?.maskedPhone ? `${contact.maskedPhone}` : undefined}>
                  <Input
                    value={localPhone}
                    onChange={(_e, d) => setLocalPhone(d.value)}
                    placeholder="9123 4567"
                  />
                </Field>
              </div>

              <div className="pt-grid2">
                <Field label={t('cases.comm.fieldEmail')}>
                  <Input type="email" value={email} onChange={(_e, d) => setEmail(d.value)} placeholder="contact@example.com" />
                </Field>
                <Field label={t('cases.comm.fieldPreferredChannel')}>
                  <Select value={preferredChannel} onChange={(_e, d) => setPreferredChannel(d.value)}>
                    {PREFERRED_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>{t(`cases.comm.channel.${ch}`)}</option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="pt-grid2">
                <Field label={t('cases.comm.fieldPreferredLang')} hint={t('cases.comm.preferredLangHint')}>
                  <Select value={preferredLang} onChange={(_e, d) => setPreferredLang(d.value)}>
                    <option value="en">English</option>
                    <option value="zh">中文</option>
                    <option value="ms">Bahasa Melayu</option>
                    <option value="ta">தமிழ்</option>
                  </Select>
                </Field>
                <Field label={t('cases.wa.consentLabel')}>
                  <Select
                    value={consentStatus}
                    disabled={isInactive}
                    onChange={(_e, d) => {
                      setConsentStatus(d.value)
                      if (d.value !== 'granted') setPermissionConfirmed(false)
                      else setPermissionConfirmed(true)
                    }}
                  >
                    <option value="unknown">{t('cases.wa.consent.unknown')}</option>
                    <option value="granted">{t('cases.wa.consent.granted')}</option>
                    <option value="declined">{t('cases.wa.consent.declined')}</option>
                    <option value="opted_out">{t('cases.wa.consent.opted_out')}</option>
                  </Select>
                </Field>
              </div>

              {consentStatus === 'opted_out' && (
                <Field label={t('cases.common.reason')}>
                  <Input value={optOutReason} onChange={(_e, d) => setOptOutReason(d.value)} />
                </Field>
              )}

              <Field label={t('cases.comm.fieldNotes')}>
                <Textarea rows={2} value={notes} onChange={(_e, d) => setNotes(d.value)} />
              </Field>

              <label className="pt-check-card">
                <input
                  type="checkbox"
                  checked={permissionConfirmed}
                  disabled={isInactive || consentStatus === 'opted_out' || consentStatus === 'declined'}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setPermissionConfirmed(checked)
                    setConsentStatus(checked ? 'granted' : 'unknown')
                  }}
                />
                <span>
                  <strong>{t('cases.comm.permissionConfirm')}</strong>
                  <span className="small muted pt-block">{t('cases.comm.permissionHelper')}</span>
                </span>
              </label>
            </DialogContent>
            <DialogActions>
              <Button appearance="subtle" onClick={onClose}>{sharedWarningCount > 0 ? t('cases.create.close') : t('cases.common.cancel')}</Button>
              <Button type="submit" appearance="primary" disabled={busy || !name.trim()}>
                {t('cases.comm.saveContact')}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}

function LogCommunicationDialog({ kase, selectedContact, contacts = [], initialComm = null, actions, busy, error, onSubmit, onClose }) {
  const t = useT()
  const isEditing = Boolean(initialComm?.id)
  const pendingCps = activeCheckpoints(kase).filter((cp) => !cp.completed && (cp.kind === 'resident' || cp.kind === 'appointment'))
  const [form, setForm] = useState({
    channel: initialComm?.channel || 'Phone',
    direction: initialComm?.direction || 'outbound',
    party: initialComm?.party || selectedContact?.name || kase.resident?.name || '',
    contactId: initialComm?.contactId || selectedContact?.id || '',
    summary: initialComm?.summary || '',
    outcome: initialComm?.outcome || '',
    followUpCommitment: initialComm?.followUpCommitment || '',
    followUpDue: initialComm?.followUpDue ? toLocalInput(initialComm.followUpDue) : '',
    reason: '',
    createFollowUpCheckpoint: false,
    resolveCheckpointId: '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  return (
    <Dialog open onOpenChange={(_e, d) => !d.open && onClose()}>
      <DialogSurface className="comm-modal-md">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!isEditing && !actions?.logCommunication) return
            if (isEditing && !actions?.updateCommunication) return
            await onSubmit({
              channel: form.channel,
              direction: form.direction,
              party: form.party.trim(),
              summary: form.summary.trim(),
              outcome: form.outcome || null,
              followUpCommitment: form.followUpCommitment.trim() || null,
              followUpDue: form.followUpDue ? safeIsoOrNull(form.followUpDue) : null,
              ...(isEditing
                ? { reason: form.reason.trim() }
                : {
                  ...(form.contactId ? { contactId: form.contactId } : {}),
                  ...(form.resolveCheckpointId ? { resolveCheckpointId: form.resolveCheckpointId } : {}),
                  ...(form.createFollowUpCheckpoint ? { createFollowUpCheckpoint: true } : {}),
                }),
            })
          }}
        >
          <DialogBody>
            <DialogTitle>{isEditing ? t('cases.tab.commEditTitle') : t('cases.comms.log')}</DialogTitle>
            <DialogContent className="pt-form">
              {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              <div className="pt-grid2">
                <label className="pt-field">
                  <span className="small muted">{t('cases.comms.channel')}</span>
                  <select className="pt-input" value={form.channel} onChange={set('channel')}>{COMM_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                </label>
                <label className="pt-field">
                  <span className="small muted">{t('cases.comms.direction')}</span>
                  <select className="pt-input" value={form.direction} onChange={set('direction')}>
                    <option value="outbound">{t('cases.comms.outbound')}</option>
                    <option value="inbound">{t('cases.comms.inbound')}</option>
                  </select>
                </label>
                <label className="pt-field">
                  <span className="small muted">{t('cases.comms.party')}</span>
                  <input className="pt-input" value={form.party} onChange={set('party')} required />
                </label>
                <label className="pt-field">
                  <span className="small muted">{t('cases.tab.commsOutcome')}</span>
                  <select className="pt-input" value={form.outcome} onChange={set('outcome')}>
                    {COMM_OUTCOMES.map((o) => <option key={o} value={o}>{o || '—'}</option>)}
                  </select>
                </label>
              </div>
              {!isEditing && contacts.length > 0 && (
                <label className="pt-field">
                  <span className="small muted">{t('cases.tab.commLinkContact')}</span>
                  <select
                    className="pt-input"
                    value={form.contactId}
                    onChange={(e) => {
                      const cid = e.target.value
                      const matched = contacts.find((c) => c.id === cid)
                      setForm((f) => ({ ...f, contactId: cid, ...(matched ? { party: matched.name } : {}) }))
                    }}
                  >
                    <option value="">—</option>
                    {contacts.map((c) => <option key={c.id} value={c.id}>{c.name} ({roleLabel(c.contactType, t)})</option>)}
                  </select>
                </label>
              )}
              <label className="pt-field">
                <span className="small muted">{t('cases.comms.summary')}</span>
                <textarea className="pt-input" rows={3} required value={form.summary} onChange={set('summary')} />
              </label>
              <div className="pt-grid2">
                <label className="pt-field">
                  <span className="small muted">{t('cases.tab.commsCommitment')}</span>
                  <input className="pt-input" value={form.followUpCommitment} onChange={set('followUpCommitment')} maxLength={200} />
                </label>
                <label className="pt-field">
                  <span className="small muted">{t('cases.tab.commsCommitDue')}</span>
                  <input type="datetime-local" className="pt-input" value={form.followUpDue} onChange={set('followUpDue')} />
                </label>
              </div>
              {isEditing ? (
                <label className="pt-field">
                  <span className="small muted">{t('cases.tab.commCorrReason')}</span>
                  <input className="pt-input" required value={form.reason} onChange={set('reason')} maxLength={500} />
                </label>
              ) : (
                <>
                  {form.followUpCommitment.trim() && (
                    <label className="small"><input type="checkbox" checked={form.createFollowUpCheckpoint} onChange={set('createFollowUpCheckpoint')} /> {t('cases.tab.commsAddCp')}</label>
                  )}
                  {pendingCps.length > 0 && (
                    <label className="pt-field">
                      <span className="small muted">{t('cases.tab.commsResolveCp')}</span>
                      <select className="pt-input" value={form.resolveCheckpointId} onChange={set('resolveCheckpointId')}>
                        <option value="">—</option>
                        {pendingCps.map((cp) => <option key={cp.id} value={cp.id}>{cp.title}</option>)}
                      </select>
                    </label>
                  )}
                </>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="subtle" onClick={onClose}>{t('cases.common.cancel')}</Button>
              <Button
                type="submit"
                appearance="primary"
                disabled={busy || !form.party.trim() || !form.summary.trim() || (isEditing && !form.reason.trim())}
              >
                {t('cases.comms.save')}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
