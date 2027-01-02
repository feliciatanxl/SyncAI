import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Badge, Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  MessageBar, MessageBarBody, MessageBarTitle, SearchBox, Select, Spinner, Tab, TabList,
} from '@fluentui/react-components'
import {
  Add20Regular, Board20Regular, BriefcaseSearch24Regular,
  Chat16Regular, CheckmarkCircle24Regular, Clock24Regular, Dismiss16Regular, Folder24Regular, PauseCircle24Regular,
  TextBulletListLtr20Regular, Warning24Regular,
} from '@fluentui/react-icons'
import PageHeader, { HeroStat } from '../../components/PageHeader.jsx'
import { useLocale, useT } from '../../lib/i18n.js'
import { SINGAPORE, useNow } from '../../lib/time.js'
import {
  byPriority, canUseCaseCentre, caseStage, caseSummary, checkTransition,
  deadlineCountdown, detectFollowUps, isActiveWorkflowCase, shiftCounts, STAGES, URGENCIES, visibleCases,
} from './caseLogic.js'
import { caseDataMode, createCaseService } from './caseService.js'
import ArchiveCaseDialog from './ArchiveCaseDialog.jsx'
import CaseDetails, { outcomeTab } from './CaseDetails.jsx'
import CaseStageDialog from './CaseStageDialog.jsx'
import CreateCaseDialog from './CreateCaseDialog.jsx'
import CaseCreatedDialog from './CaseCreatedDialog.jsx'
import EditCaseDialog from './EditCaseDialog.jsx'
import { CaseBoard, CaseTable } from './CaseViews.jsx'
import FollowUpRadar from './FollowUpRadar.jsx'
import NextUp from './NextUp.jsx'
import './cases.css'

const CARDS = ['open', 'critical', 'overdue', 'blocked', 'ready']
const CARD_ICONS = {
  open: <Folder24Regular />,
  critical: <Warning24Regular />,
  overdue: <Clock24Regular />,
  blocked: <PauseCircle24Regular />,
  ready: <CheckmarkCircle24Regular />,
}
const CARD_FILTER = {
  open: (c) => isActiveWorkflowCase(c),
  critical: (c) => isActiveWorkflowCase(c) && c.urgency === 'critical',
  overdue: (c, now) => isActiveWorkflowCase(c) && deadlineCountdown(c.deadline, now).tone === 'overdue',
  blocked: (c) => isActiveWorkflowCase(c) && caseStage(c) === 'pending_external',
  ready: (c) => isActiveWorkflowCase(c) && caseStage(c) === 'ready_for_closure',
}
const URGENCY_RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const QUICK_FILTERS = ['all', 'mine', 'overdue', 'dueSoon', 'blocked', 'ready', 'unreadComms']
const EMPTY_FILTERS = { q: '', estate: '', block: '', urgency: '', stage: '', teamId: '', ownerId: '', quick: 'all', card: '' }

// Category C — Operations Command & Case Action Centre. `service` can be injected (tests); otherwise chosen by caseDataMode().
export default function CaseActionCentre({ me, getToken, service: injected, onCasesChanged, deepLink }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const service = useMemo(() => injected ?? createCaseService({ mode: caseDataMode(), me, getToken }), [injected, me, getToken])
  const [data, setData] = useState(null)
  const [activeCasesCache, setActiveCasesCache] = useState(null)
  const [hydratedById, setHydratedById] = useState({})
  const [detailLoadingId, setDetailLoadingId] = useState(null)
  const [error, setError] = useState(null)
  const [recoverTick, setRecoverTick] = useState(0)
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null)
  const [archiveMode, setArchiveMode] = useState('active')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [sortBy, setSortBy] = useState('priority')
  const [sortDir, setSortDir] = useState('asc')
  const [view, setView] = useState('list')
  const [openId, setOpenId] = useState(null)
  const [tab, setTab] = useState('overview')
  const [focusTarget, setFocusTarget] = useState(null)
  const [moveId, setMoveId] = useState(null)
  const [moveTarget, setMoveTarget] = useState('')
  const [movingId, setMovingId] = useState(null)
  const [dropError, setDropError] = useState(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)
  const [editId, setEditId] = useState(null)
  const [archivePrompt, setArchivePrompt] = useState(null)
  const [unmatchedOpen, setUnmatchedOpen] = useState(false)
  const [unmatchedConvs, setUnmatchedConvs] = useState([])
  const [unmatchedBusy, setUnmatchedBusy] = useState(false)
  const [unmatchedError, setUnmatchedError] = useState(null)
  const [assignPick, setAssignPick] = useState({})
  const [msgPickByConv, setMsgPickByConv] = useState({})
  const [rememberPickByConv, setRememberPickByConv] = useState({})
  const [sseConnected, setSseConnected] = useState(false)

  const loadSeqRef = useRef(0)
  const detailSeqRef = useRef(0)
  const listInFlightRef = useRef(false)
  const openIdRef = useRef(null)
  const lastTriggerRef = useRef(null)
  const dialogTriggerRef = useRef(null)
  const recoverAttemptRef = useRef(0)
  const archiveModeRef = useRef(archiveMode)
  archiveModeRef.current = archiveMode
  const lastFingerprintRef = useRef(null)
  const onCasesChangedRef = useRef(onCasesChanged)
  useEffect(() => { onCasesChangedRef.current = onCasesChanged }, [onCasesChanged])

  const casesFingerprint = (mode, res) => {
    const list = Array.isArray(res?.cases) ? res.cases : []
    return [
      mode,
      res?.archivedCount ?? 0,
      res?.cancelledCount ?? 0,
      res?.unmatchedWhatsappCount ?? 0,
      res?.unmatchedConversationCount ?? 0,
      ...list.map((c) => [
        c.id, c.stage, c.ownerId ?? '', c.urgency ?? '',
        c.deadline ?? '', c.updatedAt ?? '', c.archivedAt ?? '', c.cancelledAt ?? '',
        c.version ?? 1, c.whatsappUnreadCount ?? 0, c.whatsappAlertCount ?? 0, c.whatsappUnackedCount ?? 0,
      ].join(':')),
    ].join('|')
  }

  const load = useCallback((mode = archiveModeRef.current, { background = false } = {}) => {
    if (background && listInFlightRef.current) return Promise.resolve(null)
    const seq = ++loadSeqRef.current
    listInFlightRef.current = true
    if (!background) setError(null)
    const params = mode === 'archived'
      ? { archived: 'archived', summary: '1' }
      : mode === 'cancelled'
        ? { archived: 'cancelled', summary: '1' }
        : { summary: '1' }
    return service.list(params).then(
      (res) => {
        if (seq !== loadSeqRef.current) return null
        recoverAttemptRef.current = 0
        setError(null)
        setData(res)
        setLastRefreshedAt(new Date())
        if (mode === 'active') {
          setActiveCasesCache((res.cases ?? []).filter((c) => !c.archivedAt && caseStage(c) !== 'cancelled'))
        }
        const prevFp = lastFingerprintRef.current
        const nextFp = casesFingerprint(mode, res)
        lastFingerprintRef.current = nextFp
        if (background && prevFp !== null && prevFp.startsWith(`${mode}|`) && nextFp !== prevFp) {
          onCasesChangedRef.current?.()
        }
        return res
      },
      (err) => {
        if (seq !== loadSeqRef.current) return null
        if (!background) {
          setData(null)
          setError(err)
        } else {
          setRecoverTick((v) => v + 1)
        }
        return null
      },
    ).finally(() => {
      if (seq === loadSeqRef.current) listInFlightRef.current = false
    })
  }, [service])

  const hydrateCase = useCallback((id, { silent = false } = {}) => {
    if (!id || typeof service.get !== 'function') return
    const seq = ++detailSeqRef.current
    if (!silent) setDetailLoadingId(id)
    service.get(id).then(
      (full) => {
        if (seq !== detailSeqRef.current || !full) return
        setHydratedById((prev) => ({ ...prev, [full.id]: full }))
      },
      () => {},
    ).finally(() => {
      if (!silent && seq === detailSeqRef.current) setDetailLoadingId(null)
    })
  }, [service])

  const loadRef = useRef(load)
  loadRef.current = load
  const hydrateCaseRef = useRef(hydrateCase)
  hydrateCaseRef.current = hydrateCase

  // A new service means a new account or role: invalidate all in-flight sequences and drop prior state cleanly.
  useEffect(() => {
    loadSeqRef.current += 1
    detailSeqRef.current += 1
    listInFlightRef.current = false
    lastFingerprintRef.current = null
    recoverAttemptRef.current = 0
    setError(null)
    setData(null)
    setActiveCasesCache(null)
    setHydratedById({})
    setDetailLoadingId(null)
    setArchiveMode('active')
    setFilters(EMPTY_FILTERS)
    setOpenId(null)
    setEditId(null)
    setArchivePrompt(null)
    setDropError(null)
    setUnmatchedOpen(false)
    setLastRefreshedAt(null)
  }, [service, me?.id])

  useEffect(() => {
    openIdRef.current = openId
  }, [openId])

  useEffect(() => { setData(null); load(archiveMode) }, [load, archiveMode])

  // Keep table, Kanban, metrics and open case details synced automatically across minutes and hours
  // while respecting server rate limits (15s interval + immediate sync when regaining visibility/focus).
  useEffect(() => {
    if (!canUseCaseCentre(me) || error) return undefined
    const sync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      load(archiveMode, { background: true })
      if (openIdRef.current) hydrateCase(openIdRef.current, { silent: true })
    }
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') sync()
    }
    const id = setInterval(sync, sseConnected ? 30_000 : 15_000)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    if (typeof window !== 'undefined') window.addEventListener('focus', onVisible)
    return () => {
      clearInterval(id)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      if (typeof window !== 'undefined') window.removeEventListener('focus', onVisible)
    }
  }, [me, archiveMode, error, sseConnected, load, hydrateCase])

  // Bounded automatic recovery after transient network, 429 rate-limit, or 5xx errors so the portal self-heals.
  useEffect(() => {
    if (!canUseCaseCentre(me) || !error || data) return undefined
    const status = error?.status ?? 0
    const recoverable = status === 0 || status === 429 || status >= 500
    if (!recoverable || recoverAttemptRef.current >= 5) return undefined
    const attempt = recoverAttemptRef.current
    const backoff = [3_000, 6_000, 12_000, 20_000, 30_000][attempt] ?? 30_000
    const waitMs = Math.min(60_000, Math.max(error?.retryAfterMs ?? 0, backoff))
    const timer = setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      recoverAttemptRef.current += 1
      loadRef.current(archiveModeRef.current, { background: true })
    }, waitMs)
    return () => clearTimeout(timer)
  }, [me, error, data, recoverTick])

  useEffect(() => {
    if (!canUseCaseCentre(me) || error || typeof service.subscribeWhatsAppSync !== 'function') {
      setSseConnected(false)
      return undefined
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null
    let prevStatus = 'idle'
    const stop = service.subscribeWhatsAppSync({
      signal: ctrl?.signal,
      onStatusChange: (status) => {
        const next = status || 'idle'
        const reconnected = next === 'connected' && prevStatus === 'reconnecting'
        prevStatus = next
        setSseConnected(next === 'connected')
        if (reconnected) {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          loadRef.current(archiveModeRef.current, { background: true })
          onCasesChangedRef.current?.()
          if (openIdRef.current) hydrateCaseRef.current(openIdRef.current, { silent: true })
        }
      },
      onEvent: (ev) => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        loadRef.current(archiveModeRef.current, { background: true })
        onCasesChangedRef.current?.()
        if (ev?.type === 'resync' && openIdRef.current) {
          hydrateCaseRef.current(openIdRef.current, { silent: true })
        } else if (ev?.caseId && ev.caseId === openIdRef.current) {
          hydrateCaseRef.current(ev.caseId, { silent: true })
        }
      },
    })
    return () => {
      ctrl?.abort()
      stop?.()
      setSseConnected(false)
    }
  }, [service, me, error])

  // Open deep-linked case/tab from notifications or filtered KPI cards from Live Case Workload dashboard.
  useEffect(() => {
    if (!deepLink) return
    if (deepLink.caseId) {
      setArchiveMode('active')
      setFocusTarget(null)
      setTab(deepLink.tab || 'overview')
      setOpenId(deepLink.caseId)
      hydrateCase(deepLink.caseId)
    } else if (deepLink.cardFilter) {
      setArchiveMode('active')
      setOpenId(null)
      setFocusTarget(null)
      setFilters({ ...EMPTY_FILTERS, card: deepLink.cardFilter })
    }
  }, [deepLink, hydrateCase])

  // Stable action bindings: identity depends ONLY on `service` so 15s clock ticks or parent state never trigger child refetch loops.
  const actions = useMemo(() => {
    const act = (fn, { refreshActive = false, closeIfModeMoved = false } = {}) => (fn
      ? (...args) => fn(...args).then(async (r) => {
        if (closeIfModeMoved) {
          setOpenId(null)
          setFocusTarget(null)
        } else if (r && r.id && Array.isArray(r.history)) {
          setHydratedById((prev) => ({ ...prev, [r.id]: r }))
        } else if (openIdRef.current) {
          hydrateCaseRef.current(openIdRef.current, { silent: true })
        }
        const curMode = archiveModeRef.current
        await loadRef.current(curMode, { silent: true })
        if (refreshActive && curMode !== 'active') {
          service.list({ summary: '1' })
            .then((res) => setActiveCasesCache((res.cases ?? []).filter((c) => !c.archivedAt && caseStage(c) !== 'cancelled')))
            .catch(() => {})
        }
        onCasesChangedRef.current?.()
        return r
      })
      : undefined)

    const refreshAfterComms = async () => {
      if (openIdRef.current) hydrateCaseRef.current(openIdRef.current, { silent: true })
      await loadRef.current(archiveModeRef.current, { silent: true })
      onCasesChangedRef.current?.()
    }

    const wrapCommsRefresh = (fn) => (fn
      ? async (...args) => {
        const res = await fn(...args)
        await refreshAfterComms()
        return res
      }
      : undefined)

    return {
      addNote: act(service.addNote),
      updateNote: act(service.updateNote),
      withdrawNote: act(service.withdrawNote),
      logCommunication: act(service.logCommunication),
      updateCommunication: act(service.updateCommunication),
      voidCommunication: act(service.voidCommunication),
      decideRequest: act(service.decideRequest),
      requestReassignment: act(service.requestReassignment),
      moveStage: act(service.moveStage),
      update: act(service.update),
      changeAssignee: act(service.changeAssignee),
      archive: act(service.archive, { closeIfModeMoved: true }),
      restore: act(service.restore, { refreshActive: true, closeIfModeMoved: true }),
      cancel: act(service.cancel, { closeIfModeMoved: true }),
      reinstate: act(service.reinstate, { refreshActive: true, closeIfModeMoved: true }),
      addBlocker: act(service.addBlocker),
      updateBlocker: act(service.updateBlocker),
      resolveBlocker: act(service.resolveBlocker),
      reopenBlocker: act(service.reopenBlocker),
      withdrawBlocker: act(service.withdrawBlocker),
      reinstateBlocker: act(service.reinstateBlocker),
      addCheckpoint: act(service.addCheckpoint),
      updateCheckpoint: act(service.updateCheckpoint),
      completeCheckpoint: act(service.completeCheckpoint),
      withdrawCheckpoint: act(service.withdrawCheckpoint),
      reinstateCheckpoint: act(service.reinstateCheckpoint),
      addEvidence: act(service.addEvidence),
      uploadEvidenceFile: act(service.uploadEvidenceFile),
      downloadEvidenceFile: service.downloadEvidenceFile,
      updateEvidence: act(service.updateEvidence),
      verifyEvidence: act(service.verifyEvidence),
      withdrawEvidence: act(service.withdrawEvidence),
      reinstateEvidence: act(service.reinstateEvidence),
      generateBrief: service.generateBrief,
      listContacts: service.listContacts,
      createContact: service.createContact,
      updateContact: service.updateContact,
      deactivateContact: service.deactivateContact,
      reactivateContact: service.reactivateContact,
      revealContactPhone: service.revealContactPhone,
      setConversationRoute: wrapCommsRefresh(service.setConversationRoute),
      subscribeWhatsAppSync: service.subscribeWhatsAppSync,
      listWhatsAppMessages: service.listWhatsAppMessages,
      listWhatsAppDrafts: service.listWhatsAppDrafts,
      saveWhatsAppDraft: service.saveWhatsAppDraft,
      discardWhatsAppDraft: service.discardWhatsAppDraft,
      listWhatsAppTemplates: service.listWhatsAppTemplates,
      getWhatsAppDraftContext: service.getWhatsAppDraftContext,
      draftWhatsAppReply: service.draftWhatsAppReply,
      summarizeConversation: service.summarizeConversation,
      translateMessage: service.translateMessage,
      sendWhatsAppMessage: wrapCommsRefresh(service.sendWhatsAppMessage),
      retryWhatsAppMessage: wrapCommsRefresh(service.retryWhatsAppMessage),
      reconcileWhatsAppMessage: wrapCommsRefresh(service.reconcileWhatsAppMessage),
      acknowledgeWhatsAppMessage: wrapCommsRefresh(service.acknowledgeWhatsAppMessage),
      analyzeCommunications: service.analyzeCommunications,
      createCommunicationAction: act(service.createCommunicationAction),
      ...(service.create && { create: act(service.create) }),
    }
  }, [service])

  const refreshAfterComms = useCallback(async () => {
    if (openIdRef.current) hydrateCaseRef.current(openIdRef.current, { silent: true })
    await loadRef.current(archiveModeRef.current, { silent: true })
    onCasesChangedRef.current?.()
  }, [])

  if (!canUseCaseCentre(me)) return null

  const scoped = data ? visibleCases(data.cases, me, data.managedOfficerIds) : []
  const cases = archiveMode === 'archived'
    ? scoped.filter((c) => Boolean(c.archivedAt))
    : archiveMode === 'cancelled'
      ? scoped.filter((c) => !c.archivedAt && caseStage(c) === 'cancelled')
      : scoped.filter((c) => !c.archivedAt && caseStage(c) !== 'cancelled')
  const activeSource = archiveMode === 'active'
    ? cases
    : (activeCasesCache ? visibleCases(activeCasesCache, me, data?.managedOfficerIds) : [])
  const shift = shiftCounts(activeSource, now)
  const unreadCommsCount = activeSource.filter((c) =>
    (c.whatsappUnreadCount || 0) > 0 || (c.whatsappAlertCount || 0) > 0).length
  const unmatchedCount = data?.unmatchedWhatsappCount ?? 0
  const unmatchedConversationCount = data?.unmatchedConversationCount ?? unmatchedCount

  const canCreate = Boolean(actions.create && data?.teams?.length)
  const captureDialogTrigger = () => {
    if (typeof document === 'undefined') return
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('[role="menu"]')) {
      dialogTriggerRef.current = active
    } else if (openId) {
      dialogTriggerRef.current = document.querySelector('.case-details-workspace .case-ws-topbar button')
    }
  }
  const restoreDialogFocus = () => {
    const target = dialogTriggerRef.current
    dialogTriggerRef.current = null
    if (typeof requestAnimationFrame !== 'function') return
    requestAnimationFrame(() => {
      if (target && target.isConnected && typeof target.focus === 'function') {
        target.focus()
      } else if (openIdRef.current) {
        document.querySelector('.case-details-workspace .case-ws-topbar button')?.focus?.()
      }
    })
  }
  const createButton = canCreate && archiveMode === 'active' && (
    <Button className="case-create-btn" appearance="primary" size="small" icon={<Add20Regular />} onClick={() => { captureDialogTrigger(); setCreating(true) }}>
      {t('cases.create.button')}
    </Button>
  )

  const header = (
    <PageHeader
      icon={<BriefcaseSearch24Regular />}
      eyebrow={t('cases.eyebrow')}
      title={t('nav.cases')}
      description={`${t('cases.lead')} ${t(`cases.scope.${me.role}`)}`}
    >
      <HeroStat
        value={now.toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: 'numeric', minute: '2-digit' })}
        label={now.toLocaleDateString(locale, { timeZone: SINGAPORE, weekday: 'short', day: 'numeric', month: 'short' })}
      />
      {data && <HeroStat value={shift.overdue} label={t('cases.shift.overdue')} tone={shift.overdue ? 'warn' : undefined} />}
      {data && <HeroStat value={shift.dueSoon} label={t('cases.shift.dueSoon')} />}
    </PageHeader>
  )
  if (error) {
    return (
      <>
        {header}
        <MessageBar intent="error" layout="multiline" className="portal-error">
          <MessageBarBody>
            <MessageBarTitle>{error.status === 404 ? t('cases.apiMissing') : error.status === 403 ? t('cases.forbidden') : t('cases.loadFailed')}</MessageBarTitle>
            {error.status === 404 ? t('cases.apiMissingText') : error.status === 403 ? t('cases.forbiddenText') : error.message}
          </MessageBarBody>
          <Button onClick={() => { recoverAttemptRef.current = 0; load(archiveMode) }}>{t('app.retry')}</Button>
        </MessageBar>
      </>
    )
  }
  if (!data) return <>{header}<Spinner label={t('cases.loading')} className="portal-loading" /></>

  const officerName = (id) => data.officers.find((o) => o.id === id)?.name ?? t('cases.unassigned')
  const followUpCount = (c) => (c.archivedAt ? 0 : detectFollowUps(c, now).length)
  const summary = caseSummary(activeSource, now)
  const findings = activeSource.flatMap((c) => detectFollowUps(c, now))
    // Critical first, then soonest deadline.
    .sort((a, b) => (b.severity === 'critical') - (a.severity === 'critical') || new Date(a.due ?? 8.64e15) - new Date(b.due ?? 8.64e15))
  const estates = [...new Set(cases.map((c) => c.estate).filter(Boolean))].sort()
  const blocks = [...new Set(cases.filter((c) => !filters.estate || c.estate === filters.estate).map((c) => c.block).filter(Boolean))].sort()
  const archivedCount = data.archivedCount ?? scoped.filter((c) => c.archivedAt).length
  const cancelledCount = data.cancelledCount ?? scoped.filter((c) => !c.archivedAt && caseStage(c) === 'cancelled').length

  const matchesQuick = (c) => {
    if (!filters.quick || filters.quick === 'all') return true
    if (filters.quick === 'mine') return c.ownerId === me.id
    if (filters.quick === 'overdue') return isActiveWorkflowCase(c) && deadlineCountdown(c.deadline, now).tone === 'overdue'
    if (filters.quick === 'dueSoon') return isActiveWorkflowCase(c) && deadlineCountdown(c.deadline, now).tone === 'soon'
    if (filters.quick === 'blocked') return isActiveWorkflowCase(c) && caseStage(c) === 'pending_external'
    if (filters.quick === 'ready') return isActiveWorkflowCase(c) && caseStage(c) === 'ready_for_closure'
    if (filters.quick === 'unreadComms') {
      return (c.whatsappUnreadCount || 0) > 0 || (c.whatsappAlertCount || 0) > 0
    }
    return true
  }

  const q = filters.q.trim().toLowerCase()
  const filteredCases = cases.filter((c) =>
    (!q || c.number.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || (c.block && c.block.toLowerCase().includes(q))) &&
    (!filters.estate || c.estate === filters.estate) &&
    (!filters.block || c.block === filters.block) &&
    (!filters.urgency || c.urgency === filters.urgency) &&
    (!filters.stage || caseStage(c) === filters.stage) &&
    (!filters.teamId || c.teamId === filters.teamId) &&
    (!filters.ownerId || c.ownerId === filters.ownerId) &&
    (!filters.card || CARD_FILTER[filters.card](c, now)) &&
    matchesQuick(c))

  const shown = sortBy === 'priority'
    ? byPriority(filteredCases, now)
    : [...filteredCases].sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1
      if (sortBy === 'deadline') {
        const ad = a.deadline ? new Date(a.deadline).getTime() : 8.64e15
        const bd = b.deadline ? new Date(b.deadline).getTime() : 8.64e15
        return (ad - bd) * dir || a.number.localeCompare(b.number)
      }
      if (sortBy === 'urgency') {
        return ((URGENCY_RANK[a.urgency] ?? 9) - (URGENCY_RANK[b.urgency] ?? 9)) * dir || a.number.localeCompare(b.number)
      }
      if (sortBy === 'followUps') {
        return (followUpCount(a) - followUpCount(b)) * dir || a.number.localeCompare(b.number)
      }
      return a.number.localeCompare(b.number) * dir
    })

  const filtered = Boolean(
    filters.q || filters.estate || filters.block || filters.urgency || filters.stage || filters.teamId || filters.ownerId || filters.card || (filters.quick && filters.quick !== 'all'),
  )
  const setFilter = (key) => (_e, d) => setFilters((f) => (key === 'estate' ? { ...f, estate: d.value, block: '' } : { ...f, [key]: d.value }))
  const handleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(col)
      setSortDir(col === 'followUps' ? 'desc' : 'asc')
    }
  }

  const openCase = (id, startTab = 'overview', target = null) => {
    if (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('.case-details-workspace')) {
      lastTriggerRef.current = document.activeElement
    }
    setFocusTarget(target)
    setTab(startTab)
    setOpenId(id)
    const cachedSummary = [...cases, ...activeSource].find((c) => c.id === id)
    if (cachedSummary?.detailHydrated === false) hydrateCase(id)
  }
  const closeCase = () => {
    setOpenId(null)
    setFocusTarget(null)
    const trigger = lastTriggerRef.current
    lastTriggerRef.current = null
    if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
      requestAnimationFrame(() => {
        if (trigger.isConnected) trigger.focus()
      })
    }
  }
  const actOnFinding = (f) => {
    openCase(f.caseId, outcomeTab(f), { type: f.record?.type, id: f.record?.id, ruleId: f.ruleId, findingId: f.id })
  }

  const normalizeUnmatchedConversations = (res) => {
    if (Array.isArray(res?.conversations) && res.conversations.length) return res.conversations
    const rows = res?.messages ?? res?.items ?? []
    const byKey = new Map()
    for (const m of rows) {
      const key = m.conversationId || `${m.maskedPhone || m.id}|${m.businessPhoneNumberId || 'default'}`
      let entry = byKey.get(key)
      if (!entry) {
        entry = {
          conversationId: key,
          maskedPhone: m.maskedPhone || '',
          businessPhoneNumberId: m.businessPhoneNumberId || 'default',
          maskedBusinessPhone: m.maskedBusinessPhone || '',
          messageCount: 0,
          latestAt: m.createdAt,
          messages: [],
          candidates: m.candidates ?? [],
        }
        byKey.set(key, entry)
      }
      entry.messages.push({ id: m.id, body: m.body || m.bodyPreview || '', createdAt: m.createdAt, maskedPhone: m.maskedPhone })
      entry.messageCount = entry.messages.length
      if (new Date(m.createdAt) > new Date(entry.latestAt)) entry.latestAt = m.createdAt
    }
    return [...byKey.values()].map((c) => ({
      ...c,
      messages: [...c.messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)),
    }))
  }

  const refreshUnmatchedState = (convs) => {
    setUnmatchedConvs(convs)
    const msgState = {}
    const remState = {}
    for (const c of convs) {
      msgState[c.conversationId] = (c.messages ?? []).map((m) => m.id)
      remState[c.conversationId] = true
    }
    setMsgPickByConv(msgState)
    setRememberPickByConv(remState)
  }

  const openUnmatchedDrawer = async () => {
    captureDialogTrigger()
    setUnmatchedOpen(true)
    setUnmatchedError(null)
    if (!service.listUnmatchedMessages) return
    setUnmatchedBusy(true)
    try {
      const res = await service.listUnmatchedMessages()
      refreshUnmatchedState(normalizeUnmatchedConversations(res))
    } catch (err) {
      setUnmatchedError(err.message)
    } finally {
      setUnmatchedBusy(false)
    }
  }
  const assignUnmatchedConv = async (conv, action = 'assign') => {
    const convId = conv.conversationId
    const caseId = assignPick[convId]
    const selectedMsgIds = (msgPickByConv[convId] ?? (conv.messages ?? []).map((m) => m.id)).filter(Boolean)
    if (action === 'assign' && (!caseId || !selectedMsgIds.length)) return
    const rememberRoute = rememberPickByConv[convId] !== false
    setUnmatchedBusy(true)
    setUnmatchedError(null)
    try {
      if (typeof service.assignUnmatchedConversation === 'function') {
        await service.assignUnmatchedConversation({
          conversationId: convId,
          messageIds: selectedMsgIds,
          caseId,
          action,
          rememberRoute,
        })
      } else if (typeof service.assignUnmatchedMessage === 'function') {
        for (const msgId of selectedMsgIds) {
          await service.assignUnmatchedMessage(msgId, { caseId, action, rememberRoute })
        }
      }
      if (service.listUnmatchedMessages) {
        const res = await service.listUnmatchedMessages()
        refreshUnmatchedState(normalizeUnmatchedConversations(res))
      } else {
        setUnmatchedConvs((prev) => prev.filter((c) => c.conversationId !== convId))
      }
      await refreshAfterComms()
    } catch (err) {
      setUnmatchedError(err.message)
    } finally {
      setUnmatchedBusy(false)
    }
  }

  const allLoaded = [...cases, ...activeSource.filter((a) => !cases.some((c) => c.id === a.id))]
  const rawOpened = allLoaded.find((c) => c.id === openId) ?? null
  const hydratedOpened = openId ? hydratedById[openId] : null
  const opened = rawOpened ? (hydratedOpened || rawOpened) : null
  const moving = allLoaded.find((c) => c.id === moveId) ?? null
  const editing = hydratedById[editId] ?? allLoaded.find((c) => c.id === editId) ?? null
  const startMove = (id, target = '') => { captureDialogTrigger(); setDropError(null); setMoveTarget(target); setMoveId(id) }

  // A drop that needs nothing more moves straight away; anything needing a reason, approval or refusal opens the dialog, rolling back cleanly on error.
  const dropCase = async (id, target) => {
    const kase = cases.find((c) => c.id === id)
    if (!kase) return
    const approvalsReady = data.integrations?.approvalsApi !== false
    const check = checkTransition(kase, target, me, data.managedOfficerIds)
    const blockedByMissingApprovals = !approvalsReady && (check.needsApproval || caseStage(kase) === 'closed')
    if (check.allowed && !check.needsReason && !check.needsApproval && !blockedByMissingApprovals) {
      setMovingId(id)
      setDropError(null)
      try {
        await actions.moveStage(id, target, '', kase.version)
      } catch (err) {
        setDropError(err?.message || t('cases.loadFailed'))
      } finally {
        setMovingId(null)
      }
    } else {
      startMove(id, target)
    }
  }

  const applyQuick = (key) => {
    setArchiveMode('active')
    setFilters((f) => ({
      ...f,
      card: '',
      stage: '',
      quick: key || 'all',
    }))
  }

  const viewProps = {
    cases: shown,
    followUpCount,
    officerName,
    now,
    movingId,
    onOpen: openCase,
    onMove: startMove,
    onDrop: dropCase,
    sortBy,
    sortDir,
    onSort: handleSort,
  }

  return (
    <>
      {header}
      <div className="case-summary" role="group" aria-label={t('cases.summary')}>
        {CARDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`case-stat case-stat-${id}`}
            aria-pressed={archiveMode === 'active' && filters.card === id}
            onClick={() => {
              setArchiveMode('active')
              setFilters((f) => ({ ...f, quick: 'all', card: archiveMode !== 'active' || f.card !== id ? id : '' }))
            }}
          >
            <span className="case-stat-icon" aria-hidden="true">{CARD_ICONS[id]}</span>
            <span className="case-stat-text">
              <strong>{summary[id] ?? 0}</strong>
              <span>{t(`cases.card.${id}`)}</span>
            </span>
          </button>
        ))}
      </div>

      {unmatchedCount > 0 && (
        <div className="case-unmatched-banner" role="region" aria-label={t('cases.wa.unmatchedReview')}>
          <div className="case-unmatched-banner-main">
            <span className="case-unmatched-icon" aria-hidden="true">
              <Warning24Regular />
            </span>
            <div className="case-unmatched-copy">
              <strong className="case-unmatched-title">
                {data?.unmatchedConversationCount !== undefined && data.unmatchedConversationCount !== unmatchedCount
                  ? (unmatchedConversationCount === 1
                    ? t('cases.wa.unmatchedConvOne', { msgs: unmatchedCount })
                    : t('cases.wa.unmatchedConvMany', { n: unmatchedConversationCount, msgs: unmatchedCount }))
                  : (unmatchedCount === 1
                    ? t('cases.wa.unmatchedTitleOne')
                    : t('cases.wa.unmatchedTitle', { n: unmatchedCount }))}
              </strong>
              <p className="case-unmatched-desc">{t('cases.wa.unmatchedConvLead')}</p>
            </div>
          </div>
          <Button
            size="medium"
            appearance="primary"
            className="case-unmatched-cta"
            icon={<Chat16Regular />}
            onClick={openUnmatchedDrawer}
          >
            {t('cases.wa.unmatchedReview')}
          </Button>
        </div>
      )}

      <div className="case-attention-grid">
        <NextUp cases={byPriority(activeSource, now)} now={now} officerName={officerName} onStart={openCase} />
        <FollowUpRadar findings={findings} now={now} onOpen={(id) => openCase(id)} onAct={actOnFinding} />
      </div>

      <section id="operational" className="panel case-list-panel" aria-labelledby="cases-h">
        <div className="panel-head">
          <div>
            <h2 id="cases-h">{t('cases.list.title')}</h2>
            <p className="muted small case-count" aria-live="polite">
              <span className="case-live-dot" aria-hidden="true" />
              {t('cases.showing', { n: shown.length, total: cases.length })}
              {lastRefreshedAt && ` · ${t('cases.lastRefreshed', {
                time: lastRefreshedAt.toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: '2-digit', minute: '2-digit' }),
              })}`}
            </p>
          </div>
          <div className="case-view-controls">
            <TabList
              selectedValue={archiveMode}
              onTabSelect={(_e, d) => { setFilters(EMPTY_FILTERS); setOpenId(null); setFocusTarget(null); setArchiveMode(d.value) }}
              appearance="subtle"
              size="small"
              aria-label={t('cases.viewActive')}
            >
              <Tab value="active">{t('cases.viewActive')}</Tab>
              <Tab value="cancelled">{t('cases.viewCancelled', { n: cancelledCount })}</Tab>
              <Tab value="archived">{t('cases.viewArchived', { n: archivedCount })}</Tab>
            </TabList>
            <span className="case-controls-sep" aria-hidden="true" />
            {archiveMode === 'active' && (
              <TabList
                selectedValue={view}
                onTabSelect={(_e, d) => setView(d.value)}
                appearance="subtle"
                size="small"
                className="case-view-switch"
                aria-label={t('cases.viewMode')}
              >
                <Tab value="list" icon={<TextBulletListLtr20Regular />}>{t('cases.viewList')}</Tab>
                <Tab value="board" icon={<Board20Regular />}>{t('cases.viewBoard')}</Tab>
              </TabList>
            )}
            {createButton && <><span className="case-controls-sep" aria-hidden="true" />{createButton}</>}
          </div>
        </div>

        <div className="case-filters case-toolbar">
          <SearchBox value={filters.q} onChange={setFilter('q')} placeholder={t('cases.search')} aria-label={t('cases.search')} />
          <Select value={filters.estate} onChange={setFilter('estate')} aria-label={t('cases.estate')}>
            <option value="">{t('cases.allEstates')}</option>
            {estates.map((e) => <option key={e} value={e}>{e}</option>)}
          </Select>
          <Select value={filters.block} onChange={setFilter('block')} aria-label={t('cases.create.f.block')} disabled={blocks.length === 0}>
            <option value="">{t('cases.allBlocks')}</option>
            {blocks.map((b) => <option key={b} value={b}>{b}</option>)}
          </Select>
          {(data.teams?.length ?? 0) > 1 && (
            <Select value={filters.teamId} onChange={setFilter('teamId')} aria-label={t('cases.filter.team')}>
              <option value="">{t('cases.allTeams')}</option>
              {data.teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
            </Select>
          )}
          {me.role === 'manager' && (data.officers?.length ?? 0) > 1 && (
            <Select value={filters.ownerId} onChange={setFilter('ownerId')} aria-label={t('cases.filter.officer')}>
              <option value="">{t('cases.allOfficers')}</option>
              {data.officers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          )}
          <Select value={filters.urgency} onChange={setFilter('urgency')} aria-label={t('cases.col.urgency')}>
            <option value="">{t('cases.allUrgencies')}</option>
            {URGENCIES.map((u) => <option key={u} value={u}>{t(`cases.urgency.${u}`)}</option>)}
          </Select>
          {archiveMode === 'active' && (
            <Select value={filters.stage} onChange={setFilter('stage')} aria-label={t('cases.col.stage')}>
              <option value="">{t('cases.allStages')}</option>
              {STAGES.filter((s) => s !== 'cancelled').map((s) => <option key={s} value={s}>{t(`cases.stage.${s}`)}</option>)}
            </Select>
          )}
          <Select
            value={filters.card ? 'all' : filters.quick}
            onChange={(_e, d) => applyQuick(d.value)}
            aria-label={t('cases.quick.label')}
          >
            {QUICK_FILTERS.map((qk) => {
              const countTag = qk === 'overdue' ? shift.overdue
                : qk === 'dueSoon' ? shift.dueSoon
                  : qk === 'blocked' ? summary.blocked
                    : qk === 'ready' ? summary.ready
                      : qk === 'unreadComms' ? unreadCommsCount
                        : null
              const label = qk === 'all' ? t('cases.quick.label') : t(`cases.quick.${qk}`)
              return (
                <option key={qk} value={qk}>
                  {countTag !== null ? `${label} (${countTag})` : label}
                </option>
              )
            })}
          </Select>
          <Select
            value={sortBy}
            onChange={(_e, d) => { setSortBy(d.value); setSortDir(d.value === 'followUps' ? 'desc' : 'asc') }}
            aria-label={t('cases.sortByLabel')}
          >
            <option value="priority">{t('cases.sort.priority')}</option>
            <option value="deadline">{t('cases.sort.deadline')}</option>
            <option value="urgency">{t('cases.sort.urgency')}</option>
            <option value="followUps">{t('cases.sort.followUps')}</option>
            <option value="number">{t('cases.sort.number')}</option>
          </Select>
          {filtered && (
            <Button appearance="subtle" icon={<Dismiss16Regular />} onClick={() => { setFilters(EMPTY_FILTERS); setSortBy('priority') }}>
              {t('cases.clear')}
            </Button>
          )}
        </div>

        {dropError && (
          <MessageBar intent="error" className="case-stage-check">
            <MessageBarBody>{dropError}</MessageBarBody>
          </MessageBar>
        )}
        {cases.length === 0 ? (
          <p className="empty">
            {archiveMode === 'archived'
              ? t('cases.archivedEmpty')
              : archiveMode === 'cancelled'
                ? t('cases.cancelledEmpty')
                : `${t('cases.empty')} ${!canCreate && actions.create ? t('cases.create.noTeams') : ''}`.trim()}
          </p>
        )
          : shown.length === 0 ? <p className="empty">{t('cases.noMatch')}</p>
            : (archiveMode !== 'active' || view === 'list') ? <CaseTable {...viewProps} /> : <CaseBoard {...viewProps} />}
      </section>

      <CaseDetails
        kase={opened}
        detailLoading={detailLoadingId === openId}
        tab={tab}
        onTab={(nextTab) => { setFocusTarget(null); setTab(nextTab) }}
        onClose={closeCase}
        me={me}
        now={now}
        officers={data.officers}
        reassignableOfficers={data.reassignableOfficers}
        teams={data.teams ?? []}
        categories={data.categories ?? []}
        integrations={data.integrations}
        whatsappStatus={data.whatsappStatus}
        officerName={officerName}
        actions={actions}
        onMove={startMove}
        onEdit={actions.update ? (c) => { captureDialogTrigger(); setEditId(c.id) } : undefined}
        onArchive={actions.archive ? (c) => { captureDialogTrigger(); setArchivePrompt({ kase: c, mode: 'archive' }) } : undefined}
        onRestore={actions.restore ? (c) => { captureDialogTrigger(); setArchivePrompt({ kase: c, mode: 'restore' }) } : undefined}
        onCancel={actions.cancel ? (c) => { captureDialogTrigger(); setArchivePrompt({ kase: c, mode: 'cancel' }) } : undefined}
        onReinstate={actions.reinstate ? (c) => { captureDialogTrigger(); setArchivePrompt({ kase: c, mode: 'reinstate' }) } : undefined}
        focusTarget={focusTarget}
        onClearFocus={() => setFocusTarget(null)}
      />
      {canCreate && (
        <CreateCaseDialog
          open={creating} teams={data.teams} categories={data.categories ?? []} onCreate={actions.create}
          onClose={(kase) => { setCreating(false); if (kase) setCreated(kase); else restoreDialogFocus() }}
        />
      )}
      <CaseCreatedDialog
        kase={created} officerName={officerName}
        onOpen={() => { const id = created.id; dialogTriggerRef.current = null; setCreated(null); openCase(id) }}
        onClose={() => { setCreated(null); restoreDialogFocus() }}
      />
      {editing && actions.update && (
        <EditCaseDialog
          key={`${editing.id}:${editing.version}`}
          kase={editing}
          categories={data.categories ?? []}
          onClose={() => { setEditId(null); restoreDialogFocus() }}
          onSave={actions.update}
          onReload={() => load(archiveMode)}
        />
      )}
      {archivePrompt && (
        <ArchiveCaseDialog
          key={`${archivePrompt.kase.id}:${archivePrompt.mode}:${archivePrompt.kase.version}`}
          kase={archivePrompt.kase}
          mode={archivePrompt.mode}
          onClose={() => { setArchivePrompt(null); restoreDialogFocus() }}
          onConfirm={{
            restore: actions.restore,
            cancel: actions.cancel,
            reinstate: actions.reinstate,
            archive: actions.archive,
          }[archivePrompt.mode]}
        />
      )}
      <CaseStageDialog
        key={`${moveId}:${moveTarget}`} kase={moving} initialTarget={moveTarget} me={me} managedOfficerIds={data.managedOfficerIds}
        integrations={data.integrations} onClose={() => { setMoveId(null); restoreDialogFocus() }} onSubmit={actions.moveStage}
      />

      <Dialog open={unmatchedOpen} onOpenChange={(_, d) => { if (!d.open) { setUnmatchedOpen(false); restoreDialogFocus() } }}>
        <DialogSurface className="case-create-dialog">
          <DialogBody>
            <DialogTitle>
              {t('cases.wa.unmatchedReview')}
              {unmatchedConvs.length > 0 && ` (${unmatchedConvs.length})`}
            </DialogTitle>
            <DialogContent>
              <p className="small muted">{t('cases.wa.unmatchedConvLead')}</p>
              {unmatchedError && <MessageBar intent="error"><MessageBarBody>{unmatchedError}</MessageBarBody></MessageBar>}
              {unmatchedBusy && !unmatchedConvs.length && <Spinner size="small" label={t('cases.loading')} />}
              {!unmatchedBusy && unmatchedConvs.length === 0 && <p className="empty small">{t('cases.wa.unmatchedEmpty')}</p>}
              <div className="case-unmatched-list">
                {unmatchedConvs.map((conv) => {
                  const selectedMsgs = msgPickByConv[conv.conversationId] ?? (conv.messages ?? []).map((m) => m.id)
                  const rememberRoute = rememberPickByConv[conv.conversationId] !== false
                  return (
                    <div key={conv.conversationId} className="case-unmatched-item">
                      <div className="case-unmatched-meta">
                        <div>
                          <strong>{conv.maskedPhone}</strong>
                          {conv.maskedBusinessPhone && (
                            <span className="case-unmatched-biz"> · {t('cases.wa.unmatchedBizNum')}: {conv.maskedBusinessPhone}</span>
                          )}
                        </div>
                        <Badge appearance="tint" color="warning" size="small">
                          {t('cases.wa.unmatchedPendingList', { n: conv.messages?.length ?? conv.messageCount ?? 0 })}
                        </Badge>
                      </div>

                      <div className="case-unmatched-conv-msgs" role="group" aria-label={t('cases.wa.unmatchedPendingList', { n: conv.messages?.length ?? 0 })}>
                        {(conv.messages ?? []).map((m) => {
                          const checked = selectedMsgs.includes(m.id)
                          return (
                            <label key={m.id} className="case-unmatched-conv-msg">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...selectedMsgs, m.id]
                                    : selectedMsgs.filter((x) => x !== m.id)
                                  setMsgPickByConv((prev) => ({ ...prev, [conv.conversationId]: next }))
                                }}
                              />
                              <span className="case-unmatched-conv-msg-body">
                                <span className="case-unmatched-body">{m.body}</span>
                                <span className="muted small">
                                  {new Date(m.createdAt).toLocaleString(locale, { timeZone: SINGAPORE, dateStyle: 'medium', timeStyle: 'short' })}
                                </span>
                              </span>
                            </label>
                          )
                        })}
                      </div>

                      <label className="case-unmatched-route-opt">
                        <input
                          type="checkbox"
                          checked={rememberRoute}
                          onChange={(e) => setRememberPickByConv((prev) => ({ ...prev, [conv.conversationId]: e.target.checked }))}
                        />
                        <span>{t('cases.wa.unmatchedRememberRoute')}</span>
                      </label>

                      <div className="case-unmatched-assign">
                        <Select
                          value={assignPick[conv.conversationId] ?? ''}
                          onChange={(_e, d) => setAssignPick((p) => ({ ...p, [conv.conversationId]: d.value }))}
                          aria-label={t('cases.wa.unmatchedSelect')}
                        >
                          <option value="">{t('cases.create.choose')}</option>
                          {(conv.candidates ?? []).map((cand) => (
                            <option key={cand.id} value={cand.id} disabled={cand.editable === false}>
                              {cand.number} — {cand.title}{cand.editable === false ? ` (${t('cases.stage.closed')})` : ''}
                            </option>
                          ))}
                        </Select>
                        <Button
                          appearance="primary"
                          size="small"
                          disabled={!assignPick[conv.conversationId] || !selectedMsgs.length || unmatchedBusy}
                          onClick={() => assignUnmatchedConv(conv, 'assign')}
                        >
                          {t('cases.wa.unmatchedAssignConv')}
                        </Button>
                        <Button
                          appearance="subtle"
                          size="small"
                          disabled={!selectedMsgs.length || unmatchedBusy}
                          onClick={() => assignUnmatchedConv(conv, 'dismiss')}
                        >
                          {t('cases.wa.unmatchedDismissConv')}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={() => setUnmatchedOpen(false)}>{t('cases.create.close')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  )
}
