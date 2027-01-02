import { useCallback, lazy, Suspense, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { MsalContext } from '@azure/msal-react'
import { Badge, Button, Skeleton, SkeletonItem, Spinner } from '@fluentui/react-components'
import {
  ArrowRight16Regular, BrainCircuit24Regular, BriefcaseSearch20Regular, ChatSparkle20Regular, CalendarLtr20Regular, CalendarLtr24Regular,
  CheckmarkCircle20Filled, CheckmarkCircle24Regular, Circle20Regular, Clock20Regular, Clock24Regular, DismissCircle20Regular,
  Folder24Regular, Grid20Regular, PauseCircle24Regular, PeopleTeam20Regular, PersonClock24Regular, PersonProhibited24Regular,
  Settings20Regular, TaskListLtr20Regular, TaskListLtr24Regular, Warning24Regular,
} from '@fluentui/react-icons'
import AssistantChat from '../components/AssistantChat.jsx'
import CaseActionCentre from '../features/cases/CaseActionCentre.jsx'
import MicrosoftToDo from '../components/MicrosoftToDo.jsx'
import MyTeam from '../components/MyTeam.jsx'
import RoleOverviewCard from '../components/RoleOverviewCard.jsx'
import PageHeader from '../components/PageHeader.jsx'
import PortalShell from '../components/PortalShell.jsx'
import SettingsPanel from '../components/SettingsPanel.jsx'
import WhatsAppIntegrationCard from '../components/WhatsAppIntegrationCard.jsx'
import { clearReturnSection, returnSection } from '../auth/msal.js'
import { apiRequest } from '../lib/api.js'
import { isGraphFeatureConnected, subscribeGraphConnection } from '../lib/graph.js'
import { useLocale, useT } from '../lib/i18n.js'
import { memberSections } from '../lib/sections.js'
import { canUseCaseCentre, caseSummary, visibleCases } from '../features/cases/caseLogic.js'
import { caseNotifications } from '../features/cases/caseNotifications.js'
import { caseDataMode, createCaseService } from '../features/cases/caseService.js'
import { visibleDuties } from '../features/planning/planning.js'
import { SINGAPORE, greetingKey, greetingName, useNow } from '../lib/time.js'

const TeamCalendar = lazy(() => import('../features/planning/TeamCalendar.jsx'))

const ICONS = {
  overview: <Grid20Regular />,
  assistant: <ChatSparkle20Regular />,
  cases: <BriefcaseSearch20Regular />,
  tasks: <TaskListLtr20Regular />,
  plan: <CalendarLtr20Regular />,
  team: <PeopleTeam20Regular />,
  settings: <Settings20Regular />,
}

// Portal for team members and managers.
export default function MemberPortal({ me, photo, chat, tenantId, getToken, onSignOut, onSwitchAccount, topBanner }) {
  const t = useT()
  // Back from Microsoft's consent screen: reopen the section that asked (cleared once read).
  const [section, setSection] = useState(() => returnSection('overview'))
  useEffect(clearReturnSection, [])
  const ids = memberSections(me)
  const current = ids.includes(section) ? section : 'overview'
  const active = me.status === 'active'
  const name = me.displayName || me.email || t('app.unnamed')
  const [casesVersion, setCasesVersion] = useState(0)
  const [caseLink, setCaseLink] = useState(null)
  const [planLink, setPlanLink] = useState(null)
  const notifState = useCaseNotifications(me, getToken, current, casesVersion)

  const openFromNotification = (nextSection, notif) => {
    setSection(nextSection)
    if (notif?.caseId) {
      setCaseLink({ caseId: notif.caseId, tab: notif.tab || 'timeline', seq: Date.now() + Math.random() })
    }
  }

  const openCasesFiltered = useCallback((cardFilter) => {
    setSection('cases')
    setCaseLink({ cardFilter, seq: Date.now() + Math.random() })
  }, [])

  return (
    <PortalShell
      userId={me.id}
      topBanner={topBanner}
      notifications={notifState.items}
      notificationProps={{
        onOpen: openFromNotification,
        onMarkRead: notifState.markRead,
        loading: notifState.loading,
        error: notifState.error,
        onRetry: notifState.retry,
      }}
      tag={active ? t(`role.${me.role}`) : t(`status.${me.status}`)}
      sections={ids.map((id) => ({ id, icon: ICONS[id] }))}
      section={current}
      onSection={(next) => { setPlanLink(null); setSection(next) }}
      account={{ name, email: me.email, photo, tenantId, onSwitchAccount, onSignOut }}
    >
      {current === 'overview' ? (
        <Overview me={me} name={name} goTo={setSection} onOpenCasesFiltered={openCasesFiltered} getToken={getToken} casesVersion={casesVersion} />
      ) : current === 'cases' ? (
        <CaseActionCentre me={me} getToken={getToken} deepLink={caseLink} onCasesChanged={() => setCasesVersion((v) => v + 1)} />
      ) : current === 'tasks' ? (
        <>
          <PageHeader icon={<TaskListLtr24Regular />} title={t('nav.tasks')} description={t('todo.lead')} />
          <MicrosoftToDo me={me} getToken={getToken} onOpenPlan={(link) => { setPlanLink(link); setSection('plan') }} />
        </>
      ) : current === 'plan' ? (
        <Suspense fallback={<Spinner label={t('app.loading')} />}>
          <TeamCalendar key={me.id} me={me} getToken={getToken} deepLink={planLink} />
        </Suspense>
      ) : current === 'team' ? (
        <MyTeam me={me} getToken={getToken} />
      ) : current === 'assistant' ? (
        <AssistantChat me={me} name={name} photo={photo} chat={chat} goTo={setSection} available={ids} getToken={getToken} />
      ) : (
        <>
          <SettingsPanel />
          {active && <WhatsAppIntegrationCard me={me} getToken={getToken} />}
        </>
      )}
    </PortalShell>
  )
}

const WORKLOAD_KPIS = [
  { id: 'open', labelKey: 'cases.card.open', icon: Folder24Regular, tone: 'brand' },
  { id: 'critical', labelKey: 'cases.card.critical', icon: Warning24Regular, tone: 'critical', whenPositive: true },
  { id: 'overdue', labelKey: 'cases.card.overdue', icon: Clock24Regular, tone: 'warning', whenPositive: true },
  { id: 'blocked', labelKey: 'cases.card.blocked', icon: PauseCircle24Regular, tone: 'warning', whenPositive: true },
  { id: 'ready', labelKey: 'cases.card.ready', icon: CheckmarkCircle24Regular, tone: 'success', whenPositive: true },
]

function singaporeDayRange(refDate) {
  const sgDay = new Intl.DateTimeFormat('en-CA', { timeZone: SINGAPORE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(refDate)
  const start = new Date(`${sgDay}T00:00:00+08:00`)
  const end = new Date(`${sgDay}T23:59:59.999+08:00`)
  return { start: start.toISOString(), end: end.toISOString() }
}

function Overview({ me, name, goTo, onOpenCasesFiltered, getToken, casesVersion }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const active = me.status === 'active'
  const isAdminAccount = me.role === 'admin'
  const [summaryState, setSummaryState] = useState({ status: 'idle', summary: null })
  const [planState, setPlanState] = useState({ status: 'idle', items: [] })
  const mode = caseDataMode()

  useEffect(() => {
    if (!active || !canUseCaseCentre(me)) {
      setSummaryState({ status: 'idle', summary: null })
      return undefined
    }
    let live = true
    setSummaryState((prev) => ({ status: prev.summary ? 'ready' : 'loading', summary: prev.summary }))
    createCaseService({ mode, me, getToken }).list().then(
      (data) => {
        if (!live) return
        const mineOrTeam = visibleCases(data.cases ?? [], me, data.managedOfficerIds)
        setSummaryState({ status: 'ready', summary: caseSummary(mineOrTeam, new Date()) })
      },
      () => {
        if (live) setSummaryState((prev) => (prev.summary ? prev : { status: 'error', summary: null }))
      },
    )
    return () => { live = false }
  }, [active, me, getToken, mode, casesVersion])

  useEffect(() => {
    if (!active || mode !== 'api' || typeof getToken !== 'function') {
      setPlanState({ status: 'ready', items: [] })
      return undefined
    }
    const controller = new AbortController()
    const range = singaporeDayRange(new Date())
    setPlanState((prev) => ({ status: prev.items.length ? 'ready' : 'loading', items: prev.items }))
    apiRequest('/planning/calendar?' + new URLSearchParams(range).toString(), { getToken, signal: controller.signal }).then(
      (data) => {
        if (controller.signal.aborted) return
        const mine = visibleDuties(data?.assignments ?? [], { mine: true, userId: me.id, officers: [], category: '' })
        const protectedDuties = mine.filter((d) => d.status === 'protected')
        const fixedHistory = data?.fixedHistory ?? []
        const accepted = data?.accepted ?? []
        const seen = new Set()
        const items = [...protectedDuties, ...fixedHistory, ...accepted]
          .filter((entry) => {
            if (!entry?.id || !entry?.startAt) return false
            if (seen.has(entry.id)) return false
            seen.add(entry.id)
            return entry.startAt < range.end && (entry.endAt || entry.startAt) > range.start
          })
          .sort((a, b) => new Date(a.startAt) - new Date(b.startAt))
        setPlanState({ status: 'ready', items })
      },
      (err) => {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setPlanState({ status: 'ready', items: [] })
        }
      },
    )
    return () => controller.abort()
  }, [active, me?.id, mode, getToken])

  const heroText = active
    ? t('member.hero.active')
    : me.status === 'pending'
      ? t(isAdminAccount ? 'ws.pendingAdminBody' : 'ws.pendingBody')
      : t(isAdminAccount ? 'ws.disabledAdminBody' : 'ws.disabledBody')

  return (
    <>
      <section className="portal-hero" aria-labelledby="hero-h">
        <div>
          <p className="portal-hero-date">
            <time dateTime={now.toISOString()}>
              {now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}
              {now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
            </time>
          </p>
          <h1 id="hero-h">{t(greetingKey(now), { name: greetingName(name) })}</h1>
          <p>{heroText}</p>
        </div>
        <div className="portal-hero-usp">
          <BrainCircuit24Regular />
          <span><strong>{t('usp.name')}</strong> {t('usp.short')}</span>
        </div>
      </section>

      {active ? (
        <div className="member-grid">
          {canUseCaseCentre(me) && (
            <section className="panel member-workload-panel" aria-labelledby="cases-overview-h">
              <div className="panel-head member-panel-head">
                <div>
                  <h2 id="cases-overview-h">{t('member.cases.title')}</h2>
                  <p className="muted small">{t('member.cases.subtitle')}</p>
                </div>
                <Button appearance="primary" size="small" icon={<ArrowRight16Regular />} iconPosition="after" onClick={() => goTo('cases')}>
                  {t('member.cases.openCentre')}
                </Button>
              </div>
              {summaryState.status === 'loading' ? (
                <div className="member-kpi-grid" aria-label={t('member.cases.loading')}>
                  {WORKLOAD_KPIS.map((k) => (
                    <Skeleton key={k.id} className="member-kpi-skeleton">
                      <SkeletonItem style={{ height: 76, borderRadius: 10 }} />
                    </Skeleton>
                  ))}
                </div>
              ) : summaryState.status === 'error' ? (
                <p className="muted small">{t('member.cases.error')}</p>
              ) : summaryState.summary && (
                <div className="member-kpi-grid" role="group" aria-label={t('member.cases.title')}>
                  {WORKLOAD_KPIS.map(({ id, labelKey, icon: Icon, tone, whenPositive }) => {
                    const value = summaryState.summary[id] ?? 0
                    const label = t(labelKey)
                    const activeTone = whenPositive ? (value > 0 ? `tone-${tone}` : 'tone-muted') : `tone-${tone}`
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`member-kpi-card ${activeTone}`}
                        aria-label={t('member.cases.kpiAction', { label, n: value })}
                        onClick={() => onOpenCasesFiltered(id)}
                      >
                        <span className="member-kpi-icon" aria-hidden="true">
                          <Icon />
                        </span>
                        <span className="member-kpi-body">
                          <strong className="member-kpi-value">{value}</strong>
                          <span className="member-kpi-label">{label}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          <section className="panel member-plan-panel" aria-labelledby="today-h">
            <div className="panel-head member-panel-head">
              <div>
                <h2 id="today-h">{t('member.today.title')}</h2>
                <p className="muted small">
                  {planState.items.length === 1
                    ? t('member.today.countOne')
                    : planState.items.length > 1
                      ? t('member.today.countMany', { n: planState.items.length })
                      : t('member.today.liveBadge')}
                </p>
              </div>
              <Badge appearance="tint" color={planState.items.length > 0 ? 'success' : 'brand'}>
                {t('nav.plan')}
              </Badge>
            </div>
            {planState.status === 'loading' ? (
              <div className="member-plan-loading">
                <Skeleton><SkeletonItem style={{ height: 52, borderRadius: 8 }} /></Skeleton>
                <Skeleton><SkeletonItem style={{ height: 52, borderRadius: 8 }} /></Skeleton>
              </div>
            ) : planState.items.length > 0 ? (
              <ul className="member-plan-list">
                {planState.items.slice(0, 4).map((item) => {
                  const startStr = new Date(item.startAt).toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: 'numeric', minute: '2-digit' })
                  const endStr = item.endAt
                    ? new Date(item.endAt).toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: 'numeric', minute: '2-digit' })
                    : null
                  return (
                    <li key={item.id} className="member-plan-item">
                      <span className="member-plan-time">{endStr ? `${startStr} – ${endStr}` : startStr}</span>
                      <span className="member-plan-title">{item.title || t('member.today.duty')}</span>
                      <Badge appearance="tint" color={item.status === 'protected' ? 'brand' : 'success'} size="small">
                        {item.status === 'protected' ? t('member.today.protected') : t('member.today.duty')}
                      </Badge>
                    </li>
                  )
                })}
                {planState.items.length > 4 && (
                  <li className="muted small member-plan-more">
                    {t('member.today.moreItems', { n: planState.items.length - 4 })}
                  </li>
                )}
              </ul>
            ) : (
              <div className="today-note member-plan-empty">
                <CalendarLtr24Regular aria-hidden="true" />
                <div>
                  <strong>{t('member.today.noneToday')}</strong>
                  <p className="muted small">{t('member.today.noneTodayHint')}</p>
                </div>
              </div>
            )}
            <div className="member-plan-footer">
              <Button appearance="secondary" icon={<ArrowRight16Regular />} iconPosition="after" onClick={() => goTo('plan')}>
                {t('member.today.openPlan')}
              </Button>
            </div>
          </section>

          <RoleOverviewCard me={me} onViewTeam={() => goTo('team')} />

          <SetupCard me={me} />

        </div>
      ) : (
        <div className="member-grid">
          <section className={`panel status-panel ${me.status}`} aria-labelledby="status-h">
            <span className="card-icon">{me.status === 'pending' ? <PersonClock24Regular /> : <PersonProhibited24Regular />}</span>
            <div>
              <h2 id="status-h">{me.status === 'pending' ? t('ws.pendingTitle') : t('ws.disabledTitle')}</h2>
              <p className="muted">
                {me.status === 'pending'
                  ? t(isAdminAccount ? 'ws.pendingAdminBody' : 'member.pending.next')
                  : t(isAdminAccount ? 'ws.disabledAdminBody' : 'ws.disabledBody')}
              </p>
            </div>
          </section>
          <SetupCard me={me} wide />
        </div>
      )}
    </>
  )
}

function useGraphSetupStates(account) {
  const sig = useSyncExternalStore(
    subscribeGraphConnection,
    () => `${isGraphFeatureConnected('tasks', account)}:${isGraphFeatureConnected('calendar', account)}`,
  )
  const [tasks, calendar] = sig.split(':')
  return { tasks: tasks === 'true', calendar: calendar === 'true' }
}

// What's ready for this person and their live Microsoft 365 connections, from their real account state.
function SetupCard({ me, wide }) {
  const t = useT()
  const msal = useContext(MsalContext)
  const account = msal?.instance?.getActiveAccount?.() ?? msal?.accounts?.[0] ?? null
  const graphConnected = useGraphSetupStates(account)
  const approval = { active: 'done', pending: 'waiting', disabled: 'off' }[me.status]
  const isAdminAccount = me.role === 'admin'
  const placed = (me.teams ?? []).some((team) => team.kind === (me.role === 'manager' ? 'manager' : 'member'))
  const graphStepState = (key) => {
    if (me.status === 'disabled') return { state: 'off', text: t('member.setup.off') }
    if (me.status === 'pending') return { state: 'waiting', text: t('member.setup.waiting') }
    return graphConnected[key]
      ? { state: 'done', text: t('member.setup.connected') }
      : { state: 'not-connected', text: t('cal.notConnected') }
  }
  const steps = isAdminAccount
    ? [
      { key: 'signedIn', state: 'done', text: t('member.setup.done') },
      { key: 'approved', state: approval, text: t(`member.setup.${approval}`) },
      { key: 'adminAccess', state: approval, text: t(`member.setup.${approval}`) },
    ]
    : [
      { key: 'signedIn', state: 'done', text: t('member.setup.done') },
      { key: 'approved', state: approval, text: t(`member.setup.${approval}`) },
      {
        key: me.role === 'manager' ? 'teamManager' : 'team',
        state: placed ? 'done' : me.status === 'disabled' ? 'off' : 'waiting',
        text: placed ? t('member.setup.done') : me.status === 'disabled' ? t('member.setup.off') : t('member.setup.waiting'),
      },
      { key: 'tasks', ...graphStepState('tasks') },
      { key: 'calendar', ...graphStepState('calendar') },
    ]
  const icon = {
    done: <CheckmarkCircle20Filled />,
    waiting: <Clock20Regular />,
    off: <DismissCircle20Regular />,
    'not-connected': <Circle20Regular />,
  }

  return (
    <section className={`panel member-side setup-card ${wide ? 'wide' : ''}`} aria-labelledby="setup-h">
      <div className="panel-head">
        <h2 id="setup-h">{t('member.setup.title')}</h2>
      </div>
      <p className="muted">{t('member.setup.lead')}</p>
      <ol className="setup-list">
        {steps.map((s) => (
          <li key={s.key} className={`setup-step ${s.state}`}>
            <span className="setup-icon" aria-hidden="true">{icon[s.state]}</span>
            <span className="setup-name">{t(`member.setup.${s.key}`)}</span>
            <span className="setup-state">{s.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Actionable in-app notifications backed by Express/PostgreSQL `/api/notifications` + `/api/notifications/read`.
// People without the Case Action Centre get an empty list. Errors are surfaced honestly in the bell popover.
function useCaseNotifications(me, getToken, section, casesVersion) {
  const t = useT()
  const [raw, setRaw] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)
  const mode = caseDataMode()

  useEffect(() => {
    setRaw([])
    setError(null)
    if (!canUseCaseCentre(me)) return
    let live = true
    setLoading(true)
    const service = createCaseService({ mode, me, getToken })
    const promise = mode === 'api' && service.listNotifications
      ? service.listNotifications().then((res) => res.items ?? [])
      : service.list().then((data) => caseNotifications(visibleCases(data.cases, me, data.managedOfficerIds), me))
    promise.then(
      (list) => {
        if (!live) return
        setRaw(list)
        setLoading(false)
      },
      (err) => {
        if (!live) return
        setRaw([])
        setError(err)
        setLoading(false)
      },
    )
    let stopStream = null
    if (mode === 'api' && typeof service.subscribeWhatsAppSync === 'function') {
      stopStream = service.subscribeWhatsAppSync({
        onEvent: () => {
          if (!live || !service.listNotifications) return
          service.listNotifications().then((res) => {
            if (live) setRaw(res.items ?? [])
          }).catch(() => {})
        },
      })
    }
    return () => {
      live = false
      stopStream?.()
    }
  }, [me, getToken, section, casesVersion, reloadTick, mode])

  const markRead = useCallback((ids) => {
    if (mode !== 'api' || !canUseCaseCentre(me)) return
    const idSet = new Set(ids)
    setRaw((prev) => prev.map((n) => (idSet.has(n.id) ? { ...n, read: true } : n)))
    createCaseService({ mode, me, getToken }).markNotificationsRead(ids).catch(() => {})
  }, [mode, me, getToken])

  const items = raw.map((n) => ({
    id: n.id,
    title: t(n.key, n.vars),
    detail: n.caseTitle,
    section: 'cases',
    caseId: n.caseId,
    tab: n.tab || 'timeline',
    tone: n.tone,
    tag: t(n.tagKey || n.key.replace('notif.case.', 'notif.tag.')),
    action: t('notif.viewCase'),
    ...(typeof n.read === 'boolean' && { read: n.read }),
  }))

  return {
    items,
    loading,
    error,
    markRead: mode === 'api' ? markRead : undefined,
    retry: () => setReloadTick((x) => x + 1),
  }
}
