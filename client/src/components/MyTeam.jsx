import { useEffect, useState } from 'react'
import {
  Avatar,
  Badge,
  Button,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  SearchBox,
  Spinner,
} from '@fluentui/react-components'
import {
  ChevronDown20Regular,
  ChevronUp20Regular,
  PeopleTeam20Regular,
  PeopleTeam24Regular,
} from '@fluentui/react-icons'
import { apiRequest } from '../lib/api.js'
import { useLocale, useT } from '../lib/i18n.js'
import { SINGAPORE, singaporeDayKey, useNow } from '../lib/time.js'
import { canUseCaseCentre, deadlineCountdown, isActiveWorkflowCase, visibleCases } from '../features/cases/caseLogic.js'
import { caseDataMode, createCaseService } from '../features/cases/caseService.js'
import PageHeader, { HeroStat } from './PageHeader.jsx'

const STATUS_COLOR = { pending: 'warning', active: 'success', disabled: 'subtle' }

// A manager's view of the teams they lead. The server only ever returns those teams.
export default function MyTeam({ me, getToken }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const [teams, setTeams] = useState(null)
  const [workload, setWorkload] = useState({})
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [expandedIds, setExpandedIds] = useState(() => new Set())

  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/my-teams', { getToken, signal: controller.signal }).then(
      (list) => {
        if (controller.signal.aborted) return
        setTeams(list)
        if (list && list.length > 0) {
          // By default expand the first team (or all if 2 or fewer) so it feels approachable
          setExpandedIds(new Set(list.length <= 2 ? list.map((item) => item.id) : [list[0].id]))
        }
      },
      (err) => !controller.signal.aborted && setError(err)
    )
    return () => controller.abort()
  }, [getToken, attempt])

  useEffect(() => {
    if (!me || !canUseCaseCentre(me)) {
      setWorkload({})
      return undefined
    }
    let live = true
    const mode = caseDataMode()
    createCaseService({ mode, me, getToken }).list().then(
      (data) => {
        if (!live) return
        const byOfficer = {}
        const refNow = new Date()
        for (const c of visibleCases(data.cases ?? [], me, data.managedOfficerIds)) {
          if (!isActiveWorkflowCase(c) || !c.ownerId) continue
          const cur = byOfficer[c.ownerId] ?? { open: 0, overdue: 0 }
          cur.open += 1
          if (deadlineCountdown(c.deadline, refNow).tone === 'overdue') cur.overdue += 1
          byOfficer[c.ownerId] = cur
        }
        setWorkload(byOfficer)
      },
      () => { if (live) setWorkload({}) },
    )
    return () => { live = false }
  }, [me, getToken, attempt])

  const allMembers = (teams ?? []).flatMap((team) => team.members)
  const today = singaporeDayKey(now)
  const wasActiveToday = (m) => m.lastActiveAt && singaporeDayKey(m.lastActiveAt) === today
  const totalActiveToday = allMembers.filter(wasActiveToday).length
  const nameOf = (m) => m.displayName || m.email || t('app.unnamed')

  // Filter teams and their members based on search box
  const q = query.trim().toLowerCase()
  const shownTeams = (teams ?? []).filter((team) => {
    if (!q) return true
    if (team.name.toLowerCase().includes(q)) return true
    return (team.members ?? []).some(
      (m) => nameOf(m).toLowerCase().includes(q) || (m.email && m.email.toLowerCase().includes(q))
    )
  })

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allExpanded = shownTeams.length > 0 && shownTeams.every((team) => expandedIds.has(team.id))
  const toggleAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set())
    } else {
      setExpandedIds(new Set(shownTeams.map((team) => team.id)))
    }
  }

  const hasMultipleTeams = (teams ?? []).length > 1
  const hasAnyMembers = allMembers.length > 0
  const showToolbar = hasMultipleTeams || hasAnyMembers

  return (
    <>
      <PageHeader icon={<PeopleTeam24Regular />} title={t('nav.team')} description={t('myteam.lead')}>
        <HeroStat value={teams ? teams.length : '–'} label={t('myteam.stat.teams')} />
        <HeroStat value={teams ? allMembers.length : '–'} label={t('myteam.stat.members')} />
        <HeroStat value={teams ? totalActiveToday : '–'} label={t('myteam.stat.activeToday')} />
      </PageHeader>

      {error ? (
        <MessageBar intent="error" className="portal-error">
          <MessageBarBody>
            <MessageBarTitle>{t('err.loadTeams')}</MessageBarTitle>
            {t('myteam.loadRetry')}
          </MessageBarBody>
          <Button onClick={() => { setError(null); setTeams(null); setAttempt((n) => n + 1) }}>{t('app.retry')}</Button>
        </MessageBar>
      ) : teams == null ? (
        <div className="panel">
          <Spinner size="small" label={t('app.loading')} />
        </div>
      ) : teams.length === 0 ? (
        <div className="panel empty-card">
          <div className="empty-card-header">
            <div className="empty-card-content">
              <span className="empty-card-icon" aria-hidden="true">
                <PeopleTeam24Regular />
              </span>
              <div className="empty-card-text">
                <h3>{t('myteam.emptyTitle')}</h3>
                <p>{t('myteam.none')}</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {showToolbar && (
            <div className="teams-toolbar">
              <div className="teams-toolbar-left">
                <SearchBox
                  className="teams-search"
                  placeholder={t('myteam.search')}
                  value={query}
                  onChange={(_e, d) => setQuery(d.value)}
                  aria-label={t('myteam.search')}
                />
                {hasMultipleTeams && (
                  <Button
                    appearance="subtle"
                    icon={allExpanded ? <ChevronUp20Regular /> : <ChevronDown20Regular />}
                    onClick={toggleAll}
                  >
                    {allExpanded ? t('teams.collapseAll') : t('teams.expandAll')}
                  </Button>
                )}
              </div>
            </div>
          )}

          {shownTeams.length === 0 ? (
            <div className="panel empty">
              <PeopleTeam20Regular />
              <p>{t('myteam.noMatch', { q: query })}</p>
            </div>
          ) : (
            <div className="teams-list">
              {shownTeams.map((team) => {
                const isExpanded = expandedIds.has(team.id)
                const teamMembers = team.members ?? []
                const activeCount = teamMembers.filter(wasActiveToday).length
                const memberCountLabel =
                  teamMembers.length === 1
                    ? t('teams.memberCountOne')
                    : t('teams.memberCount', { n: teamMembers.length })

                return (
                  <section key={team.id} className="managed-team-card" aria-labelledby={`myteam-${team.id}`}>
                    <h2 className="managed-team-heading">
                      <button
                        type="button"
                        className="managed-team-toggle"
                        aria-expanded={isExpanded}
                        aria-controls={`myteam-content-${team.id}`}
                        onClick={() => toggleExpand(team.id)}
                      >
                        <span className="team-card-icon" aria-hidden="true"><PeopleTeam20Regular /></span>
                        <span className="managed-team-info">
                          <span id={`myteam-${team.id}`} className="managed-team-name">{team.name}</span>
                          <span className="managed-team-counts">
                            <span>{memberCountLabel}</span>
                            <span>{t(activeCount === 1 ? 'myteam.activeCountOne' : 'myteam.activeCount', { n: activeCount })}</span>
                          </span>
                        </span>
                        <span className="team-avatar-stack managed-team-avatars" aria-hidden="true">
                          {teamMembers.slice(0, 4).map((m) => (
                            <Avatar key={m.id} name={nameOf(m)} size={24} color="colorful" />
                          ))}
                          {teamMembers.length > 4 && <span className="team-avatar-more">+{teamMembers.length - 4}</span>}
                        </span>
                        <ChevronDown20Regular className="managed-team-chevron" aria-hidden="true" />
                      </button>
                    </h2>
                    <div hidden={!isExpanded} id={`myteam-content-${team.id}`} className="managed-team-content">
                      {teamMembers.length === 0 ? (
                        <div className="managed-team-empty">
                          <h3>{t('teams.noMembers')}</h3>
                          <p className="muted">{t('myteam.emptyMembersHint')}</p>
                        </div>
                      ) : (
                        <ul className="managed-team-list">
                          {teamMembers.map((m) => (
                            <li key={m.id} className="managed-team-person">
                              <Avatar name={nameOf(m)} size={36} color="colorful" aria-hidden="true" />
                              <div className="managed-team-person-info">
                                <strong>{nameOf(m)}</strong>
                                {m.email && <span className="muted small">{m.email}</span>}
                                {m.role && <span className="muted small">{t(`role.${m.role}`)}</span>}
                              </div>
                              <div className="managed-team-person-meta">
                                {workload[m.id]?.open > 0 && (
                                  <Badge appearance="tint" color={workload[m.id].overdue > 0 ? 'warning' : 'informative'}>
                                    {t('myteam.workloadSummary', workload[m.id])}
                                  </Badge>
                                )}
                                <Badge appearance="tint" color={STATUS_COLOR[m.status]}>{t(`status.${m.status}`)}</Badge>
                                <span className="muted small">
                                  {t('people.lastActive')}{' · '}
                                  {m.lastActiveAt
                                    ? <time dateTime={m.lastActiveAt}>{new Date(m.lastActiveAt).toLocaleString(locale, {
                                        timeZone: SINGAPORE, dateStyle: 'medium', timeStyle: 'short',
                                      })}</time>
                                    : t('lastActive.never')}
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                )
              })}
            </div>
          )}
        </>
      )}
    </>
  )
}
