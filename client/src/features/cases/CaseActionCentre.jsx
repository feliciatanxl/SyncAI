import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, MessageBar, MessageBarBody, MessageBarTitle, SearchBox, Select, Spinner, Tab, TabList } from '@fluentui/react-components'
import {
  Add20Regular, Board20Regular, BriefcaseSearch24Regular, CheckmarkCircle24Regular, Folder24Regular, PauseCircle24Regular, Alert24Regular, TextBulletListLtr20Regular,
} from '@fluentui/react-icons'
import PageHeader, { HeroStat } from '../../components/PageHeader.jsx'
import { useLocale, useT } from '../../lib/i18n.js'
import { useNow } from '../../lib/time.js'
import { byPriority, canUseCaseCentre, caseStage, shiftCounts, checkTransition, caseSummary, detectFollowUps, STAGES, URGENCIES, visibleCases } from './caseLogic.js'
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

const CARDS = ['open', 'followUps', 'blocked', 'ready']
const CARD_ICONS = { open: <Folder24Regular />, followUps: <Alert24Regular />, blocked: <PauseCircle24Regular />, ready: <CheckmarkCircle24Regular /> }
const CARD_FILTER = {
  open: (c) => !c.archivedAt && caseStage(c) !== 'closed',
  followUps: (c, now) => !c.archivedAt && detectFollowUps(c, now).length > 0,
  blocked: (c) => !c.archivedAt && caseStage(c) === 'pending_external',
  ready: (c) => !c.archivedAt && caseStage(c) === 'ready_for_closure',
}
const EMPTY_FILTERS = { q: '', estate: '', block: '', urgency: '', stage: '', card: '' }

// Category C — Case Action Centre. `service` can be injected (tests); otherwise it's chosen by caseDataMode().
export default function CaseActionCentre({ me, getToken, service: injected, onCasesChanged, deepLink }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const service = useMemo(() => injected ?? createCaseService({ mode: caseDataMode(), me, getToken }), [injected, me, getToken])
  const [data, setData] = useState(null)
  const [activeCasesCache, setActiveCasesCache] = useState(null)
  const [error, setError] = useState(null)
  const [archiveMode, setArchiveMode] = useState('active')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [view, setView] = useState('list')
  const [openId, setOpenId] = useState(null)
  const [tab, setTab] = useState('timeline')
  const [focusTarget, setFocusTarget] = useState(null)
  const [moveId, setMoveId] = useState(null)
  const [moveTarget, setMoveTarget] = useState('')
  const [movingId, setMovingId] = useState(null)
  const [dropError, setDropError] = useState(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)
  const [editId, setEditId] = useState(null)
  const [archivePrompt, setArchivePrompt] = useState(null)

  const load = useCallback((mode = archiveMode) => {
    setError(null)
    const fetchList = mode === 'archived' ? service.list({ archived: 'archived' }) : service.list()
    return fetchList.then(
      (res) => {
        setData(res)
        if (mode === 'active') {
          setActiveCasesCache((res.cases ?? []).filter((c) => !c.archivedAt))
        }
        return res
      },
      (err) => {
        setData(null)
        setError(err)
      },
    )
  }, [service, archiveMode])

  // A new service means a new person or role: drop their predecessor's cases before loading.
  useEffect(() => {
    setData(null)
    setActiveCasesCache(null)
    setArchiveMode('active')
    setOpenId(null)
    setEditId(null)
    setArchivePrompt(null)
    setDropError(null)
  }, [service])
  useEffect(() => { setData(null); load(archiveMode) }, [load, archiveMode])

  // Open deep-linked case/tab triggered from actionable in-app notifications.
  useEffect(() => {
    if (!deepLink?.caseId) return
    setArchiveMode('active')
    setFocusTarget(null)
    setTab(deepLink.tab || 'timeline')
    setOpenId(deepLink.caseId)
  }, [deepLink])

  if (!canUseCaseCentre(me)) return null

  // Every mutating write re-reads the list so cards, radar, dialogs and notifications stay consistent with PostgreSQL.
  const act = (fn, { refreshActive = false } = {}) => fn
    ? (...args) => fn(...args).then(async (r) => {
      await load(archiveMode)
      if (refreshActive && archiveMode === 'archived') {
        service.list().then((res) => setActiveCasesCache((res.cases ?? []).filter((c) => !c.archivedAt))).catch(() => {})
      }
      onCasesChanged?.()
      return r
    })
    : undefined

  const actions = {
    addNote: act(service.addNote),
    logCommunication: act(service.logCommunication),
    decideRequest: act(service.decideRequest),
    requestReassignment: act(service.requestReassignment),
    moveStage: act(service.moveStage),
    update: act(service.update),
    changeAssignee: act(service.changeAssignee),
    archive: act(service.archive),
    restore: act(service.restore, { refreshActive: true }),
    addBlocker: act(service.addBlocker),
    updateBlocker: act(service.updateBlocker),
    resolveBlocker: act(service.resolveBlocker),
    withdrawBlocker: act(service.withdrawBlocker),
    addCheckpoint: act(service.addCheckpoint),
    updateCheckpoint: act(service.updateCheckpoint),
    completeCheckpoint: act(service.completeCheckpoint),
    withdrawCheckpoint: act(service.withdrawCheckpoint),
    addEvidence: act(service.addEvidence),
    uploadEvidenceFile: act(service.uploadEvidenceFile),
    downloadEvidenceFile: service.downloadEvidenceFile,
    updateEvidence: act(service.updateEvidence),
    verifyEvidence: act(service.verifyEvidence),
    withdrawEvidence: act(service.withdrawEvidence),
    generateBrief: service.generateBrief,
    ...(service.create && { create: act(service.create) }),
  }

  const scoped = data ? visibleCases(data.cases, me, data.managedOfficerIds) : []
  const cases = archiveMode === 'archived'
    ? scoped.filter((c) => Boolean(c.archivedAt))
    : scoped.filter((c) => !c.archivedAt)
  const activeSource = archiveMode === 'active'
    ? cases
    : (activeCasesCache ? visibleCases(activeCasesCache, me, data?.managedOfficerIds) : [])
  const shift = shiftCounts(activeSource, now)

  const header = (
    <PageHeader
      icon={<BriefcaseSearch24Regular />}
      eyebrow={t('cases.eyebrow')}
      title={t('nav.cases')}
      description={`${t('cases.lead')} ${t(`cases.scope.${me.role}`)}`}
    >
      <HeroStat value={now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })} label={now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })} />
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
          <Button onClick={() => load(archiveMode)}>{t('app.retry')}</Button>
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

  const q = filters.q.trim().toLowerCase()
  const shown = byPriority(cases, now).filter((c) =>
    (!q || c.number.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || (c.block && c.block.toLowerCase().includes(q))) &&
    (!filters.estate || c.estate === filters.estate) &&
    (!filters.block || c.block === filters.block) &&
    (!filters.urgency || c.urgency === filters.urgency) &&
    (!filters.stage || caseStage(c) === filters.stage) &&
    (!filters.card || CARD_FILTER[filters.card](c, now)))
  const filtered = Object.values(filters).some(Boolean)
  const setFilter = (key) => (_e, d) => setFilters((f) => (key === 'estate' ? { ...f, estate: d.value, block: '' } : { ...f, [key]: d.value }))

  const openCase = (id, startTab = 'timeline', target = null) => {
    setFocusTarget(target)
    setTab(startTab)
    setOpenId(id)
  }
  const actOnFinding = (f) => {
    openCase(f.caseId, outcomeTab(f), { type: f.record?.type, id: f.record?.id, ruleId: f.ruleId, findingId: f.id })
  }

  const allLoaded = [...cases, ...activeSource.filter((a) => !cases.some((c) => c.id === a.id))]
  const opened = allLoaded.find((c) => c.id === openId) ?? null
  const moving = allLoaded.find((c) => c.id === moveId) ?? null
  const editing = allLoaded.find((c) => c.id === editId) ?? null
  const startMove = (id, target = '') => { setDropError(null); setMoveTarget(target); setMoveId(id) }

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

  // Offered only where the server says this person may create cases (teams they lead, or their own team).
  const canCreate = Boolean(actions.create && data.teams?.length)
  const createButton = canCreate && archiveMode === 'active' && (
    <Button className="case-create-btn" appearance="primary" icon={<Add20Regular />} onClick={() => setCreating(true)}>{t('cases.create.button')}</Button>
  )
  const viewProps = { cases: shown, followUpCount, officerName, now, movingId, onOpen: openCase, onMove: startMove, onDrop: dropCase }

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
              setFilters((f) => ({ ...f, card: archiveMode === 'archived' || f.card !== id ? id : '' }))
            }}
          >
            <span className="case-stat-icon" aria-hidden="true">{CARD_ICONS[id]}</span>
            <span className="case-stat-text">
              <strong>{summary[id]}</strong>
              <span>{t(`cases.card.${id}`)}</span>
            </span>
          </button>
        ))}
      </div>

      <NextUp cases={byPriority(activeSource, now)} now={now} officerName={officerName} onStart={openCase} />

      <FollowUpRadar findings={findings} now={now} onOpen={(id) => openCase(id)} onAct={actOnFinding} />

      <section id="operational" className="panel case-list-panel" aria-labelledby="cases-h">
        <div className="panel-head">
          <div>
            <h2 id="cases-h">{t('cases.list.title')}</h2>
            <p className="muted small case-count" aria-live="polite">{t('cases.showing', { n: shown.length, total: cases.length })}</p>
          </div>
          <div className="case-view-controls">
            <TabList
              selectedValue={archiveMode}
              onTabSelect={(_e, d) => { setFilters(EMPTY_FILTERS); setArchiveMode(d.value) }}
              appearance="subtle"
              aria-label={t('cases.viewActive')}
            >
              <Tab value="active">{t('cases.viewActive')}</Tab>
              <Tab value="archived">{t('cases.viewArchived', { n: archivedCount })}</Tab>
            </TabList>
            <TabList selectedValue={view} onTabSelect={(_e, d) => setView(d.value)} appearance="subtle" className="case-view-switch" aria-label={t('cases.viewMode')}>
              <Tab value="list" icon={<TextBulletListLtr20Regular />}>{t('cases.viewList')}</Tab>
              <Tab value="board" icon={<Board20Regular />}>{t('cases.viewBoard')}</Tab>
            </TabList>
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
          <Select value={filters.urgency} onChange={setFilter('urgency')} aria-label={t('cases.col.urgency')}>
            <option value="">{t('cases.allUrgencies')}</option>
            {URGENCIES.map((u) => <option key={u} value={u}>{t(`cases.urgency.${u}`)}</option>)}
          </Select>
          <Select value={filters.stage} onChange={setFilter('stage')} aria-label={t('cases.col.stage')}>
            <option value="">{t('cases.allStages')}</option>
            {STAGES.map((s) => <option key={s} value={s}>{t(`cases.stage.${s}`)}</option>)}
          </Select>
          {filtered && <Button appearance="subtle" onClick={() => setFilters(EMPTY_FILTERS)}>{t('cases.clear')}</Button>}
          {createButton}
        </div>
        {dropError && (
          <MessageBar intent="error" className="case-stage-check">
            <MessageBarBody>{dropError}</MessageBarBody>
          </MessageBar>
        )}
        {cases.length === 0 ? (
          <p className="empty">
            {archiveMode === 'archived' ? t('cases.archivedEmpty') : `${t('cases.empty')} ${!canCreate && actions.create ? t('cases.create.noTeams') : ''}`.trim()}
          </p>
        )
          : shown.length === 0 ? <p className="empty">{t('cases.noMatch')}</p>
            : view === 'list' ? <CaseTable {...viewProps} /> : <CaseBoard {...viewProps} />}
      </section>

      <CaseDetails
        kase={opened}
        tab={tab}
        onTab={(nextTab) => { setFocusTarget(null); setTab(nextTab) }}
        onClose={() => { setOpenId(null); setFocusTarget(null) }}
        me={me}
        now={now}
        officers={data.officers}
        reassignableOfficers={data.reassignableOfficers}
        teams={data.teams ?? []}
        categories={data.categories ?? []}
        integrations={data.integrations}
        officerName={officerName}
        actions={actions}
        onMove={startMove}
        onEdit={actions.update ? (c) => setEditId(c.id) : undefined}
        onArchive={actions.archive ? (c) => setArchivePrompt({ kase: c, mode: 'archive' }) : undefined}
        onRestore={actions.restore ? (c) => setArchivePrompt({ kase: c, mode: 'restore' }) : undefined}
        focusTarget={focusTarget}
        onClearFocus={() => setFocusTarget(null)}
      />
      {canCreate && (
        <CreateCaseDialog
          open={creating} teams={data.teams} categories={data.categories ?? []} onCreate={actions.create}
          onClose={(kase) => { setCreating(false); if (kase) setCreated(kase) }}
        />
      )}
      <CaseCreatedDialog
        kase={created} officerName={officerName}
        onOpen={() => { openCase(created.id); setCreated(null) }} onClose={() => setCreated(null)}
      />
      {editing && actions.update && (
        <EditCaseDialog
          key={`${editing.id}:${editing.version}`}
          kase={editing}
          categories={data.categories ?? []}
          onClose={() => setEditId(null)}
          onSave={actions.update}
          onReload={() => load(archiveMode)}
        />
      )}
      {archivePrompt && (
        <ArchiveCaseDialog
          key={`${archivePrompt.kase.id}:${archivePrompt.mode}:${archivePrompt.kase.version}`}
          kase={archivePrompt.kase}
          mode={archivePrompt.mode}
          onClose={() => setArchivePrompt(null)}
          onConfirm={archivePrompt.mode === 'restore' ? actions.restore : actions.archive}
        />
      )}
      <CaseStageDialog
        key={`${moveId}:${moveTarget}`} kase={moving} initialTarget={moveTarget} me={me} managedOfficerIds={data.managedOfficerIds}
        integrations={data.integrations} onClose={() => setMoveId(null)} onSubmit={actions.moveStage}
      />
    </>
  )
}
