import { useCallback, useEffect, useState } from 'react'
import { Badge, Button } from '@fluentui/react-components'
import {
  ArrowRight16Regular, BrainCircuit24Regular, BriefcaseSearch20Regular, ChatSparkle20Regular, CalendarLtr20Regular, CalendarLtr24Regular, Grid20Regular, PeopleTeam20Regular,
  PersonClock24Regular, PersonProhibited24Regular, Settings20Regular,
  TaskListLtr20Regular, TaskListLtr24Regular, CheckmarkCircle20Filled, Circle20Regular, Clock20Regular, DismissCircle20Regular,
} from '@fluentui/react-icons'
import AssistantChat from '../components/AssistantChat.jsx'
import CaseActionCentre from '../features/cases/CaseActionCentre.jsx'
import MicrosoftToDo from '../components/MicrosoftToDo.jsx'
import MyTeam from '../components/MyTeam.jsx'
import RoleOverviewCard from '../components/RoleOverviewCard.jsx'
import OutlookCalendar from '../components/OutlookCalendar.jsx'
import PageHeader from '../components/PageHeader.jsx'
import PortalShell from '../components/PortalShell.jsx'
import SettingsPanel from '../components/SettingsPanel.jsx'
import { clearReturnSection, returnSection } from '../auth/msal.js'
import { useLocale, useT } from '../lib/i18n.js'
import { memberSections } from '../lib/sections.js'
import { canUseCaseCentre, caseSummary, visibleCases } from '../features/cases/caseLogic.js'
import { caseNotifications } from '../features/cases/caseNotifications.js'
import { caseDataMode, createCaseService } from '../features/cases/caseService.js'
import { greetingKey, greetingName, useNow } from '../lib/time.js'

const ICONS = {
  overview: <Grid20Regular />,
  assistant: <ChatSparkle20Regular />,
  cases: <BriefcaseSearch20Regular />,
  tasks: <TaskListLtr20Regular />,
  plan: <CalendarLtr20Regular />,
  team: <PeopleTeam20Regular />,
  settings: <Settings20Regular />,
}

// Portal for team members and managers. Tasks, plans and team workload arrive with the planning engine,
// so those pages explain what's coming instead of showing made-up data.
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
  const notifState = useCaseNotifications(me, getToken, current, casesVersion)

  const openFromNotification = (nextSection, notif) => {
    setSection(nextSection)
    if (notif?.caseId) {
      setCaseLink({ caseId: notif.caseId, tab: notif.tab || 'timeline', seq: Date.now() + Math.random() })
    }
  }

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
      onSection={setSection}
      account={{ name, email: me.email, photo, tenantId, onSwitchAccount, onSignOut }}
    >
      {current === 'overview' ? (
        <Overview me={me} name={name} goTo={setSection} getToken={getToken} casesVersion={casesVersion} />
      ) : current === 'cases' ? (
        <CaseActionCentre me={me} getToken={getToken} deepLink={caseLink} onCasesChanged={() => setCasesVersion((v) => v + 1)} />
      ) : current === 'tasks' ? (
        <ComingSoon icon={<TaskListLtr24Regular />} title={t('nav.tasks')} heading={t('member.tasks.heading')} text={t('member.tasks.text')}>
          <MicrosoftToDo me={me} />
        </ComingSoon>
      ) : current === 'plan' ? (
        <ComingSoon icon={<CalendarLtr24Regular />} title={t('nav.plan')} heading={t('member.plan.heading')} text={t('member.plan.text')}>
          <OutlookCalendar me={me} />
        </ComingSoon>
      ) : current === 'team' ? (
        <MyTeam me={me} getToken={getToken} />
      ) : current === 'assistant' ? (
        <AssistantChat me={me} name={name} photo={photo} chat={chat} goTo={setSection} available={ids} getToken={getToken} />
      ) : (
        <SettingsPanel />
      )}
    </PortalShell>
  )
}

function Overview({ me, name, goTo, getToken, casesVersion }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const active = me.status === 'active'
  const isAdminAccount = me.role === 'admin'
  const [liveSummary, setLiveSummary] = useState(null)
  const mode = caseDataMode()

  useEffect(() => {
    if (!active || !canUseCaseCentre(me)) {
      setLiveSummary(null)
      return undefined
    }
    let live = true
    createCaseService({ mode, me, getToken }).list().then(
      (data) => {
        if (!live) return
        const mineOrTeam = visibleCases(data.cases ?? [], me, data.managedOfficerIds)
        setLiveSummary(caseSummary(mineOrTeam, new Date()))
      },
      () => { if (live) setLiveSummary(null) },
    )
    return () => { live = false }
  }, [active, me, getToken, mode, casesVersion])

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
          {canUseCaseCentre(me) && liveSummary && (
            <section className="panel member-today" aria-labelledby="cases-overview-h">
              <div className="panel-head">
                <h2 id="cases-overview-h">{t('member.cases.title')}</h2>
                <Badge appearance="tint" color="brand">{t('nav.cases')}</Badge>
              </div>
              <p className="muted small">{t('member.cases.subtitle')}</p>
              <div className="member-cases-summary">
                <div className="member-cases-metric">
                  <strong>{liveSummary.open}</strong>
                  <span>{t('cases.card.open')}</span>
                </div>
                <div className={`member-cases-metric${liveSummary.critical > 0 ? ' is-critical' : ''}`}>
                  <strong>{liveSummary.critical}</strong>
                  <span>{t('cases.card.critical')}</span>
                </div>
                <div className={`member-cases-metric${liveSummary.overdue > 0 ? ' is-warn' : ''}`}>
                  <strong>{liveSummary.overdue}</strong>
                  <span>{t('cases.card.overdue')}</span>
                </div>
                <div className={`member-cases-metric${liveSummary.blocked > 0 ? ' is-warn' : ''}`}>
                  <strong>{liveSummary.blocked}</strong>
                  <span>{t('cases.card.blocked')}</span>
                </div>
                <div className="member-cases-metric">
                  <strong>{liveSummary.ready}</strong>
                  <span>{t('cases.card.ready')}</span>
                </div>
              </div>
              <Button appearance="primary" icon={<ArrowRight16Regular />} iconPosition="after" onClick={() => goTo('cases')}>
                {t('member.cases.openCentre')}
              </Button>
            </section>
          )}

          <section className="panel member-today" aria-labelledby="today-h">
            <div className="panel-head">
              <h2 id="today-h">{t('member.today.title')}</h2>
              <Badge appearance="tint" color="brand">{t('member.soon')}</Badge>
            </div>
            {/* Illustration of a day plan's shape only: placeholder bars in the priority colours, no made-up tasks. */}
            <div className="plan-preview" aria-hidden="true">
              {['safety', 'deadline', 'service', 'admin'].map((kind) => (
                <div key={kind} className={`plan-row ${kind}`}>
                  <span className="plan-time" />
                  <span className="plan-bar" />
                  <span className="plan-tag" />
                </div>
              ))}
            </div>
            <div className="today-note">
              <CalendarLtr24Regular />
              <p><strong>{t('member.today.empty')}</strong><br /><span className="muted">{t('member.plan.text')}</span></p>
            </div>
            <Button icon={<ArrowRight16Regular />} iconPosition="after" onClick={() => goTo('plan')}>{t('nav.plan')}</Button>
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

// What's ready for this person and what's still to come, from their real account state.
function SetupCard({ me, wide }) {
  const t = useT()
  const approval = { active: 'done', pending: 'waiting', disabled: 'off' }[me.status]
  const isAdminAccount = me.role === 'admin'
  const placed = (me.teams ?? []).some((team) => team.kind === (me.role === 'manager' ? 'manager' : 'member'))
  const steps = isAdminAccount
    ? [
      { key: 'signedIn', state: 'done' },
      { key: 'approved', state: approval },
      { key: 'adminAccess', state: approval },
    ]
    : [
      { key: 'signedIn', state: 'done' },
      { key: 'approved', state: approval },
      { key: me.role === 'manager' ? 'teamManager' : 'team', state: placed ? 'done' : me.status === 'disabled' ? 'off' : 'waiting' },
      { key: 'tasks', state: 'soon' },
      { key: 'calendar', state: 'soon' },
    ]
  const icon = { done: <CheckmarkCircle20Filled />, waiting: <Clock20Regular />, off: <DismissCircle20Regular />, soon: <Circle20Regular /> }
  const label = { done: t('member.setup.done'), waiting: t('member.setup.waiting'), off: t('member.setup.off'), soon: t('member.soon') }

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
            <span className="setup-state">{label[s.state]}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function ComingSoon({ icon, title, heading, text, children }) {
  const t = useT()
  return (
    <>
      <PageHeader icon={icon} title={title} badge={<span className="hero-badge">{t('member.soon')}</span>} description={heading} />
      {children}
      <section className="panel coming-soon">
        <span className="coming-icon" aria-hidden="true">{icon}</span>
        <p className="muted">{text}</p>
      </section>
    </>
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
    return () => { live = false }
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
