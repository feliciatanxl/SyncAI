import { useCallback, useEffect, useState } from 'react'
import {
  Avatar, Badge, Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, DialogTrigger, Field, Input,
  MessageBar, MessageBarBody, MessageBarTitle, SearchBox, Spinner,
} from '@fluentui/react-components'
import {
  Add20Regular, ChevronDown20Regular, ChevronUp20Regular, Delete20Regular, Dismiss16Regular,
  Dismiss20Regular, Edit20Regular, Info16Regular, PeopleTeam24Regular, PeopleTeam20Regular,
  Person20Regular, ShieldPerson20Regular,
} from '@fluentui/react-icons'
import { apiRequest } from '../lib/api.js'
import { useT } from '../lib/i18n.js'
import PageHeader, { HeroStat } from './PageHeader.jsx'

const SUGGESTIONS = ['North estate team', 'South maintenance team', 'Zone 1 operations', 'Central facilities team']

const inTeamAsMember = (u) => (u.teams ?? []).some((t) => t.kind === 'member')

// Admin page for arranging teams. Admins see who is in which team, never anyone's work.
export default function TeamsAdmin({ getToken, people, nameOf, notify, onPeopleChanged, onOpenPeople }) {
  const t = useT()
  const [teams, setTeams] = useState(null)
  const [error, setError] = useState(null)
  const [dialog, setDialog] = useState(null) // { mode: 'create' | 'rename' | 'delete', team? }
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  // Team cards start closed and only open when the admin clicks one.
  const [expandedIds, setExpandedIds] = useState(() => new Set())



  useEffect(() => {
    if (!dialog) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDialog(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialog])

  const errorText = useCallback((err) => (err.body?.code ? t(`teamError.${err.body.code}`, { team: err.body.team ?? '' }) : err.message), [t])

  const load = useCallback((signal) => apiRequest('/teams', { getToken, signal }).then((list) => {
    setTeams(list)
    setError(null)
    return true
  }, (err) => {
    if (err.name !== 'AbortError') setError(err)
    return false
  }), [getToken])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  // Runs a change, then refreshes teams and people so every page agrees.
  async function run(request, success) {
    setBusy(true)
    try {
      await request()
      await Promise.all([load(), onPeopleChanged()])
      notify(success)
      return true
    } catch (err) {
      notify(errorText(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const openDialog = (mode, team) => {
    setName(team?.name ?? '')
    setDialog({ mode, team })
  }

  async function submitDialog(e) {
    e?.preventDefault()
    const { mode, team } = dialog
    const trimmed = name.trim()
    const ok = mode === 'create'
      ? await run(async () => {
          await apiRequest('/teams', { method: 'POST', body: { name: trimmed }, getToken })
        }, t('toast.teamCreated', { team: trimmed }))
      : mode === 'rename'
        ? await run(() => apiRequest(`/teams/${team.id}`, { method: 'PATCH', body: { name: trimmed }, getToken }), t('toast.teamRenamed', { team: trimmed }))
        : await run(() => apiRequest(`/teams/${team.id}`, { method: 'DELETE', getToken }), t('toast.teamDeleted', { team: team.name }))
    if (ok) setDialog(null)
  }

  async function add(team, candidates, kind) {
    setBusy(true)
    try {
      const failures = []
      let added = 0
      // Use the existing validated endpoint once per person so each successful write has its own audit row.
      for (const person of candidates) {
        try {
          await apiRequest(`/teams/${team.id}/members`, { method: 'POST', body: { userId: person.id, kind }, getToken })
          added += 1
        } catch (err) {
          failures.push({ id: person.id, name: nameOf(person), error: err.body?.code ? errorText(err) : t('teamError.addRequest') })
        }
      }
      const [teamsLoaded, peopleLoaded] = await Promise.all([load(), onPeopleChanged()])
      if (added) notify(t('toast.teamAddedCount', { count: added, team: team.name }))
      if (!teamsLoaded || !peopleLoaded) notify(t('teams.refreshFailed'), 'error')
      return failures
    } finally {
      setBusy(false)
    }
  }
  const remove = (team, person) =>
    run(() => apiRequest(`/teams/${team.id}/members/${person.id}`, { method: 'DELETE', getToken }), t('toast.removedFromTeam', { name: nameOf(person), team: team.name }))

  const activeMembers = (people ?? []).filter((p) => p.role === 'member' && p.status === 'active')
  const placed = activeMembers.filter(inTeamAsMember).length

  // Filter teams by search query
  const q = query.trim().toLowerCase()
  const shownTeams = (teams ?? []).filter((team) => {
    if (!q) return true
    if (team.name.toLowerCase().includes(q)) return true
    return team.people.some((p) => (nameOf(p).toLowerCase().includes(q) || (p.email && p.email.toLowerCase().includes(q))))
  })

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <>
      <PageHeader icon={<PeopleTeam24Regular />} title={t('nav.teams')} description={t('teams.lead')}>
        <HeroStat value={teams ? teams.length : '–'} label={t('teams.stat.teams')} />
        <HeroStat value={people ? placed : '–'} label={t('teams.stat.placed')} />
        <HeroStat value={people ? activeMembers.length - placed : '–'} label={t('teams.stat.unplaced')} tone={activeMembers.length - placed > 0 ? 'warn' : undefined} />
      </PageHeader>

      {error && (
        <MessageBar intent="error" className="portal-error">
          <MessageBarBody><MessageBarTitle>{t('err.loadTeams')}</MessageBarTitle>{t('myteam.loadRetry')}</MessageBarBody>
          <Button onClick={() => load()}>{t('app.retry')}</Button>
        </MessageBar>
      )}
      {teams == null ? (
        !error && <div className="panel"><Spinner size="small" label={t('app.loading')} /></div>
      ) : teams.length === 0 ? (
        <div className="panel empty-card">
          <div className="empty-card-header">
            <div className="empty-card-content">
              <span className="empty-card-icon" aria-hidden="true"><PeopleTeam24Regular /></span>
              <div className="empty-card-text">
                <h3>{t('teams.emptyTitle')}</h3>
                <p>{t('teams.empty')}</p>
              </div>
            </div>
            <div className="empty-card-action">
              <Button appearance="primary" size="large" icon={<Add20Regular />} onClick={() => openDialog('create')}>
                {t('teams.new')}
              </Button>
            </div>
          </div>
          <div className="empty-card-footer">
            <span className="empty-card-footer-label">{t('teams.suggestions')}</span>
            <div className="empty-card-chips">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="empty-card-chip"
                  onClick={() => {
                    setName(s)
                    setDialog({ mode: 'create' })
                  }}
                >
                  + {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="teams-toolbar">
            <div className="teams-toolbar-left">
              <SearchBox
                className="teams-search"
                placeholder={t('teams.search')}
                value={query}
                onChange={(_e, d) => setQuery(d.value)}
                aria-label={t('teams.search')}
              />
            </div>
            <div className="teams-toolbar-right">
              <Button appearance="primary" icon={<Add20Regular />} onClick={() => openDialog('create')}>
                {t('teams.new')}
              </Button>
            </div>
          </div>

          {shownTeams.length === 0 ? (
            <div className="panel empty">
              <PeopleTeam20Regular />
              <p>{t('teams.noMatch', { q: query })}</p>
            </div>
          ) : (
            <div className="teams-list">
              {shownTeams.map((team) => (
                <TeamCard
                  key={team.id}
                  team={team}
                  people={people ?? []}
                  nameOf={nameOf}
                  busy={busy}
                  isExpanded={expandedIds.has(team.id)}
                  onToggle={() => toggleExpand(team.id)}
                  onAdd={add}
                  onOpenPeople={onOpenPeople}
                  peopleReady={people != null}
                  onRemove={remove}
                  onRename={() => openDialog('rename', team)}
                  onDelete={() => openDialog('delete', team)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Microsoft 365 style Slide-Over Panel for Create & Rename */}
      {Boolean(dialog && dialog.mode !== 'delete') && (
        <div className="ms-drawer-backdrop" onClick={() => setDialog(null)}>
          <aside
            className="ms-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ms-drawer-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="ms-drawer-header">
              <div className="ms-drawer-title-group">
                <span className="ms-drawer-icon" aria-hidden="true">
                  {dialog.mode === 'create' ? <PeopleTeam24Regular /> : <Edit20Regular />}
                </span>
                <div>
                  <h2 id="ms-drawer-title">{dialog.mode === 'create' ? t('teams.new') : t('teams.rename')}</h2>
                  <p className="ms-drawer-subtitle">
                    {dialog.mode === 'create' ? t('teams.drawerSubtitle') : t('teams.renameSubtitle')}
                  </p>
                </div>
              </div>
              <Button
                appearance="subtle"
                icon={<Dismiss20Regular />}
                aria-label={t('teams.cancel')}
                onClick={() => setDialog(null)}
                className="ms-drawer-close"
              />
            </header>

            <form onSubmit={submitDialog} className="ms-drawer-form">
              <div className="ms-drawer-body">
                <div className="ms-drawer-callout">
                  <Info16Regular />
                  <p>{t('teams.drawerCallout')}</p>
                </div>

                <Field
                  label={<span className="ms-field-label">{t('teams.name')} <span className="ms-required">*</span></span>}
                  hint={<span className="ms-field-hint">{t('teams.nameHint')}</span>}
                >
                  <Input
                    size="large"
                    value={name}
                    onChange={(_e, d) => setName(d.value)}
                    maxLength={80}
                    placeholder={t('teams.namePlaceholder')}
                    autoFocus
                    className="ms-drawer-input"
                  />
                </Field>

                {dialog.mode === 'create' && (
                  <div className="ms-drawer-suggestions">
                    <span className="ms-suggestions-title">{t('teams.suggestions')}</span>
                    <div className="ms-suggestions-chips">
                      {SUGGESTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className="ms-chip"
                          onClick={() => setName(s)}
                        >
                          + {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <footer className="ms-drawer-footer">
                <Button
                  type="submit"
                  appearance="primary"
                  disabled={busy || !name.trim()}
                >
                  {dialog.mode === 'create' ? t('teams.create') : t('teams.save')}
                </Button>
                <Button appearance="secondary" onClick={() => setDialog(null)}>
                  {t('teams.cancel')}
                </Button>
              </footer>
            </form>
          </aside>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(dialog && dialog.mode === 'delete')} onOpenChange={(_e, d) => !d.open && setDialog(null)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>{dialog?.team && t('teams.deleteTitle', { team: dialog.team.name })}</DialogTitle>
            <DialogContent>{t('teams.deleteBody')}</DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={() => setDialog(null)}>{t('teams.cancel')}</Button>
              <Button appearance="primary" onClick={submitDialog} disabled={busy}>{t('teams.delete')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  )
}

function TeamCard({ team, people, nameOf, busy, isExpanded, onToggle, onAdd, onRemove, onRename, onDelete, onOpenPeople, peopleReady }) {
  const t = useT()
  const managers = team.people.filter((p) => p.kind === 'manager')
  const members = team.people.filter((p) => p.kind === 'member')
  const inThisTeam = new Set(team.people.map((p) => p.id))
  const eligible = {
    manager: people.filter((p) => p.role === 'manager' && p.status === 'active' && !inThisTeam.has(p.id)),
    member: people.filter((p) => p.role === 'member' && p.status === 'active' && !inThisTeam.has(p.id) && !inTeamAsMember(p)),
  }

  const managerCountLabel = managers.length === 1 ? t('teams.managerCountOne') : t('teams.managerCount', { n: managers.length })
  const memberCountLabel = members.length === 1 ? t('teams.memberCountOne') : t('teams.memberCount', { n: members.length })

  return (
    <section className={`team-card ${isExpanded ? 'is-expanded' : ''}`} aria-labelledby={`team-${team.id}`}>
      <div
        className="team-card-header"
        onClick={onToggle}
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
      >
        <div className="team-card-main">
          <span className="team-card-icon" aria-hidden="true"><PeopleTeam20Regular /></span>
          <div className="team-card-info">
            <div className="team-card-title-row">
              <h2 id={`team-${team.id}`}>{team.name}</h2>
              <span className="muted small">
                {team.people.length === 1 ? t('teams.countOne') : t('teams.count', { n: team.people.length })}
              </span>
            </div>
            <div className="team-badges-row">
              <span className="team-badge is-manager">
                <ShieldPerson20Regular /> {managerCountLabel}
              </span>
              <span className="team-badge">
                <Person20Regular /> {memberCountLabel}
              </span>
              {team.people.length > 0 && (
                <div className="team-avatar-stack" aria-hidden="true">
                  {team.people.slice(0, 3).map((p) => (
                    <Avatar key={p.id} name={nameOf(p)} size={24} color="colorful" />
                  ))}
                  {team.people.length > 3 && (
                    <span className="team-avatar-more">+{team.people.length - 3}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="team-card-controls" onClick={(e) => e.stopPropagation()}>
          <Button
            appearance="subtle"
            size="small"
            icon={<Edit20Regular />}
            onClick={onRename}
            aria-label={t('teams.renameNamed', { team: team.name })}
            title={t('teams.rename')}
          />
          <Button
            appearance="subtle"
            size="small"
            icon={<Delete20Regular />}
            onClick={onDelete}
            disabled={team.people.length > 0}
            aria-label={t('teams.deleteNamed', { team: team.name })}
            title={team.people.length > 0 ? t('teams.deleteBlocked') : t('teams.delete')}
          />
          <Button
            appearance="subtle"
            size="small"
            icon={isExpanded ? <ChevronUp20Regular /> : <ChevronDown20Regular />}
            onClick={onToggle}
            aria-label={isExpanded ? t('teams.collapseAll') : t('teams.expandAll')}
          />
        </div>
      </div>

      {isExpanded && (
        <div className="team-card-content">
          <TeamSection
            kind="manager"
            title={t('teams.managers')}
            team={team}
            list={managers}
            eligible={eligible.manager}
            hasApproved={people.some((p) => p.role === 'manager' && p.status === 'active')}
            peopleReady={peopleReady}
            onOpenPeople={onOpenPeople}
            nameOf={nameOf}
            busy={busy}
            onAdd={onAdd}
            onRemove={onRemove}
          />
          <TeamSection
            kind="member"
            title={t('teams.members')}
            team={team}
            list={members}
            eligible={eligible.member}
            hasApproved={people.some((p) => p.role === 'member' && p.status === 'active')}
            peopleReady={peopleReady}
            onOpenPeople={onOpenPeople}
            nameOf={nameOf}
            busy={busy}
            onAdd={onAdd}
            onRemove={onRemove}
          />
        </div>
      )}
    </section>
  )
}

function TeamSection({ kind, title, team, list, eligible, nameOf, busy, onAdd, onRemove, hasApproved, onOpenPeople, peopleReady }) {
  const t = useT()

  return (
    <div className="team-section-box">
      <div className="team-section-header">
        <h3>
          {kind === 'manager' ? <ShieldPerson20Regular /> : <Person20Regular />}
          {title}
        </h3>
        <span className="team-section-count">{list.length}</span>
      </div>

      {list.length === 0 ? (
        <p className="team-empty-state-text">
          {kind === 'manager' ? t('teams.noManagers') : t('teams.noMembers')}
        </p>
      ) : (
        <ul className="team-people-list">
          {list.map((p) => (
            <li key={p.id} className="team-person-item">
              <Avatar name={nameOf(p)} size={32} color="colorful" />
              <div className="team-person-details">
                <strong>{nameOf(p)}</strong>
                <span>{p.email}</span>
              </div>
              <Button
                appearance="subtle"
                size="small"
                icon={<Dismiss16Regular />}
                disabled={busy}
                onClick={() => onRemove(team, p)}
                aria-label={t('aria.removeFromTeam', { name: nameOf(p), team: team.name })}
                title={t('teams.remove')}
              />
            </li>
          ))}
        </ul>
      )}

      <AddTeamPeople {...{ kind, team, eligible, nameOf, busy, onAdd, hasApproved, onOpenPeople, peopleReady }} />
    </div>
  )
}

function AddTeamPeople({ kind, team, eligible, nameOf, busy, onAdd, hasApproved, onOpenPeople, peopleReady }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState([])
  const [failures, setFailures] = useState([])
  const q = query.trim().toLowerCase()
  const candidates = eligible.filter((p) => [nameOf(p), p.email].some((v) => v?.toLowerCase().includes(q)))
  const toAdd = eligible.filter((p) => selected.includes(p.id))
  const label = t(`teams.add.${kind}`)

  function changeOpen(next) {
    if (busy) return
    setOpen(next)
    if (next) {
      setQuery('')
      setSelected([])
      setFailures([])
    }
  }

  async function submit() {
    const failed = await onAdd(team, toAdd, kind)
    setFailures(failed)
    setSelected(failed.map((person) => person.id))
    if (!failed.length) setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={(_e, d) => changeOpen(d.open)}>
      <DialogTrigger disableButtonEnhancement>
        <Button icon={<Add20Regular />} disabled={busy}>{label}</Button>
      </DialogTrigger>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>{label}</DialogTitle>
          <DialogContent className="team-picker-content">
            <p className="team-picker-name">{team.name}</p>
            <SearchBox value={query} onChange={(_e, d) => setQuery(d.value)} aria-label={t('people.searchLabel')} placeholder={t('people.search')} />
            {failures.length > 0 && (
              <MessageBar intent="error">
                <MessageBarBody>
                  <MessageBarTitle>{t('teams.addFailed')}</MessageBarTitle>
                  <ul className="team-picker-errors">
                    {failures.map((p) => <li key={p.id}><strong>{p.name}</strong> · {p.error}</li>)}
                  </ul>
                </MessageBarBody>
              </MessageBar>
            )}
            {candidates.length > 0 ? (
              <ul className="team-picker-list">
                {candidates.map((p) => (
                  <li key={p.id}>
                    <Checkbox
                      disabled={busy}
                      checked={selected.includes(p.id)}
                      onChange={(_e, d) => setSelected((previous) => d.checked
                        ? [...previous, p.id]
                        : previous.filter((id) => id !== p.id))}
                      label={{
                        children: <span className="team-picker-row">
                          <Avatar size={32} name={nameOf(p)} color="colorful" aria-hidden="true" />
                          <span className="team-picker-person"><strong>{nameOf(p)}</strong><span className="muted small">{p.email}</span></span>
                          <Badge appearance="tint" color="success">{t(`status.${p.status}`)}</Badge>
                        </span>,
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="team-picker-empty">
                <p>{t(!peopleReady ? 'teams.peopleUnavailable'
                  : eligible.length ? 'teams.noCandidateMatch'
                    : hasApproved ? (kind === 'manager' ? 'teams.allManagersAssigned' : 'teams.allMembersAssigned')
                      : `teams.noApproved.${kind}`)}</p>
                {!eligible.length && !hasApproved && <Button onClick={onOpenPeople}>{t('nav.people')}</Button>}
              </div>
            )}
            <p className="muted small" role="status">{t('teams.picked', { count: toAdd.length })}</p>
          </DialogContent>
          <DialogActions className="team-picker-actions">
            <DialogTrigger disableButtonEnhancement>
              <Button disabled={busy}>{t('teams.cancel')}</Button>
            </DialogTrigger>
            <Button appearance="primary" disabled={busy || !toAdd.length} onClick={submit}>
              {t(busy ? 'app.loading' : `teams.addSelected.${kind}`)}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
