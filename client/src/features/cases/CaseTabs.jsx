// Case dialog section tabs backed by real PostgreSQL API actions (with demo mode compatibility).
import { useEffect, useRef, useState } from 'react'
import './caseTabs.css'
import { Badge, Button, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components'
import {
  Add12Regular, ArrowCounterclockwise16Regular, ArrowDownload16Regular, ArrowRight16Regular, ArrowUpload16Regular, Chat12Regular, Chat16Regular,
  Checkmark12Regular, Checkmark16Regular, Clock12Regular, Clock16Regular, Copy16Regular, Delete16Regular, Edit16Regular, Eye16Regular,
  Folder16Regular, Info16Regular, People16Regular, PersonAdd16Regular, Send16Regular, Sparkle12Regular, Sparkle16Regular, TableSimple16Regular,
  TargetArrow16Regular, TextBulletListLtr16Regular, Warning12Regular, Warning16Regular,
} from '@fluentui/react-icons'
import { useLocale, useT } from '../../lib/i18n.js'
import { SINGAPORE } from '../../lib/time.js'
import {
  activeBlockers, activeCheckpoints, activeEvidence, caseBrief, caseDeterministicSummary, casePriorityAssessment,
  caseRecommendations, caseRiskSignals, caseStage, closureReadiness, deadlineCountdown,
  detectFollowUps, extractTaskDraft, wouldCreateCheckpointCycle, wouldCreateTaskCycle,
} from './caseLogic.js'
import { Countdown, StageBadge, UrgencyBadge } from './CaseViews.jsx'
import { explainFinding } from './followUpExplain.js'

const randomRequestId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`)

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export const ErrorBar = ({ error }) => error && <MessageBar intent="error" className="case-form-error"><MessageBarBody>{error}</MessageBarBody></MessageBar>
const byNewest = (list) => [...(list ?? [])].sort((a, b) => new Date(b.at) - new Date(a.at))
const copy = (text) => navigator.clipboard?.writeText(text).catch(() => {})
const fmtSgDate = (iso, locale) => (iso ? new Date(iso).toLocaleString(locale, { timeZone: SINGAPORE, dateStyle: 'medium', timeStyle: 'short' }) : '')
const toLocalInput = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const toIso = (local) => (local ? new Date(local).toISOString() : null)

const NOTE_CATEGORIES = ['Inspection Update', 'Resident Contact', 'Contractor Follow-up', 'Site Observation', 'Repair Progress']
const PARTY_TYPES = ['resident', 'contractor', 'agency', 'internal']
const CHECKPOINT_KINDS = ['inspection', 'resident', 'contractor', 'appointment', 'other']
const EVIDENCE_TYPES = ['Photo', 'Document', 'Report', 'Inspection Report', 'Completion Record', 'Resident Acknowledgement']
const COMM_CHANNELS = ['Phone', 'Email', 'SMS', 'In person', 'WhatsApp (manual)', 'Teams (manual)', 'Telegram (manual)']
const COMM_OUTCOMES = ['', 'Connected', 'No answer', 'Left message', 'Confirmed', 'Pending reply', 'Escalated']
const EVIDENCE_TYPE = { Photo: 'Inspection Photo', Document: 'Document', Report: 'Inspection Report' }

export function OverviewTab({ kase, now, teams, officerName, whatsappStatus, onTab, onMove }) {
  const t = useT()
  const locale = useLocale()
  const stage = caseStage(kase)
  const blockers = activeBlockers(kase)
  const checkpoints = activeCheckpoints(kase)
  const doneCheckpoints = checkpoints.filter((cp) => cp.completed)
  const evidence = activeEvidence(kase)
  const readiness = closureReadiness(kase)
  const findings = detectFollowUps(kase, now)
  const topFinding = findings[0] ?? null
  const latestNote = byNewest(kase.timeline)[0] ?? null
  const latestComm = byNewest(kase.communications)[0] ?? null
  const teamName = (teams ?? []).find((tm) => tm.id === kase.teamId)?.name || '—'
  const waTotal = kase.whatsappTotalCount ?? 0
  const waUnread = kase.whatsappUnreadCount ?? 0
  const waAlert = kase.whatsappAlertCount ?? 0
  const manualComms = kase.communications?.length ?? kase.communicationsCount ?? 0
  const totalComms = manualComms + waTotal
  const deadlineTone = deadlineCountdown(kase.deadline, now).tone
  const location = [kase.estate, kase.block, kase.unit].filter(Boolean).join(' · ') || '—'

  let recommendedTitle = t('cases.overview.recDefaultTitle')
  let recommendedWhy = t('cases.overview.recDefaultWhy')
  let recommendedTab = 'timeline'
  let recommendedCta = t('cases.overview.openTimeline')
  if (blockers.length > 0) {
    recommendedTitle = t('cases.overview.recBlockerTitle', { n: blockers.length })
    recommendedWhy = blockers[0].title
    recommendedTab = 'blockers'
    recommendedCta = t('cases.overview.openBlockers')
  } else if (waAlert > 0 || waUnread > 0) {
    recommendedTitle = waAlert > 0 ? t('cases.overview.recWaAlertTitle', { n: waAlert }) : t('cases.overview.recWaUnreadTitle', { n: waUnread })
    recommendedWhy = t('cases.overview.recWaWhy')
    recommendedTab = 'comms'
    recommendedCta = t('cases.openComms')
  } else if (topFinding) {
    recommendedTitle = topFinding.title
    recommendedWhy = topFinding.nextStep
    recommendedTab = topFinding.ruleId === 'resident_callback' ? 'comms' : 'followUps'
    recommendedCta = topFinding.ruleId === 'resident_callback' ? t('cases.openComms') : t('cases.overview.openFollowUps')
  } else if (!readiness.ready && stage !== 'closed') {
    recommendedTitle = t('cases.overview.recClosureTitle', { n: readiness.items.length })
    recommendedWhy = readiness.items[0]?.label || t('cases.closure.notReadySub')
    recommendedTab = 'closure'
    recommendedCta = t('cases.overview.openClosure')
  } else if (stage === 'ready_for_closure') {
    recommendedTitle = t('cases.overview.recReadyTitle')
    recommendedWhy = t('cases.closure.ready')
    recommendedTab = 'closure'
    recommendedCta = t('cases.overview.openClosure')
  }

  return (
    <div className="pt-stack">
      <section className="pt-section pt-ov-rec">
        <div className="pt-row pt-start">
          <div className="pt-ov-rec-copy">
            <span className="pt-ai-meta-label">{t('cases.overview.nextActionLabel')}</span>
            <h4 className="pt-h4 pt-mt2">{recommendedTitle}</h4>
            <p className="pt-fs14 pt-fg2 pt-mt4 pt-m0">{recommendedWhy}</p>
          </div>
          <div className="pt-inline8">
            <Button appearance="primary" size="small" icon={<ArrowRight16Regular />} iconPosition="after" onClick={() => onTab(recommendedTab)}>
              {recommendedCta}
            </Button>
            {stage === 'open' && !kase.archivedAt && onMove && (
              <Button appearance="secondary" size="small" onClick={() => onMove(kase.id, 'in_progress')}>
                {t('cases.ws.startProgress')}
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="pt-section">
        <h4 className="pt-h4 pt-mb12"><Info16Regular /> {t('cases.overview.summaryTitle')}</h4>
        <div className="pt-ov-meta">
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.col.officer')} &amp; {t('cases.create.f.team')}</span>
            <span className="pt-ai-meta-val">{officerName(kase.ownerId)} · {teamName}</span>
          </div>
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.col.location')}</span>
            <span className="pt-ai-meta-val">{location}</span>
          </div>
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.col.status')}</span>
            <span className="pt-inline8 pt-mt2"><StageBadge stage={stage} /><UrgencyBadge urgency={kase.urgency} /></span>
          </div>
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.create.f.deadline')}</span>
            <span className={`pt-ai-meta-val ${deadlineTone === 'overdue' ? 'pt-ai-meta-overdue' : ''}`}>
              <Countdown due={kase.deadline} now={now} />
              {kase.deadline && <span className="muted small"> · {fmtSgDate(kase.deadline, locale)}</span>}
            </span>
          </div>
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.create.f.followUp')}</span>
            <span className="pt-ai-meta-val">{kase.followUpDue ? fmtSgDate(kase.followUpDue, locale) : t('cases.noDeadline')}</span>
          </div>
          <div className="pt-ai-meta-cell">
            <span className="pt-ai-meta-label">{t('cases.create.f.category')}</span>
            <span className="pt-ai-meta-val">{kase.category || '—'}</span>
          </div>
        </div>
        <div className="pt-box pt-mt8">
          <span className="pt-ai-meta-label">{t('cases.create.f.description')}</span>
          <p className="pt-fs14 pt-mt4 pt-m0">{kase.description || t('cases.overview.noDescription')}</p>
        </div>
      </section>

      <div className="pt-ai-tiles">
        <button type="button" className={`pt-ai-tile${blockers.length ? ' is-alert' : ''}`} onClick={() => onTab('blockers')}>
          <span className="pt-ai-tile-label">{t('cases.d.blockers')}</span>
          <strong className="pt-ai-tile-val">{blockers.length}</strong>
        </button>
        <button type="button" className={`pt-ai-tile${!readiness.ready ? ' is-alert' : ''}`} onClick={() => onTab('closure')}>
          <span className="pt-ai-tile-label">{t('cases.overview.checkpoints')}</span>
          <strong className="pt-ai-tile-val">{checkpoints.length ? `${doneCheckpoints.length}/${checkpoints.length}` : t('cases.overview.noneSet')}</strong>
        </button>
        <button type="button" className={`pt-ai-tile${findings.length ? ' is-alert' : ''}`} onClick={() => onTab('followUps')}>
          <span className="pt-ai-tile-label">{t('cases.d.followUps')}</span>
          <strong className="pt-ai-tile-val">{findings.length}</strong>
        </button>
        <button type="button" className={`pt-ai-tile${(waUnread > 0 || waAlert > 0) ? ' is-alert' : ''}`} onClick={() => onTab('comms')}>
          <span className="pt-ai-tile-label">{t('cases.d.comms')}</span>
          <strong className="pt-ai-tile-val">
            {totalComms}
            {waUnread > 0 && <Badge appearance="tint" color="brand" size="small" className="pt-ml6">{t('cases.wa.unreadCount', { n: waUnread })}</Badge>}
            {waAlert > 0 && <Badge appearance="tint" color="danger" size="small" className="pt-ml6">{t('cases.wa.alertCount', { n: waAlert })}</Badge>}
          </strong>
        </button>
      </div>

      <div className="pt-grid2">
        <section className="pt-section">
          <div className="pt-row pt-mb8">
            <h4 className="pt-h4"><TextBulletListLtr16Regular /> {t('cases.overview.latestUpdate')}</h4>
            <Button appearance="subtle" size="small" onClick={() => onTab('timeline')}>{t('cases.d.timeline')}</Button>
          </div>
          {latestNote ? (
            <div>
              <strong className="pt-fs14">{latestNote.title}</strong>
              <p className="pt-fs14 pt-fg2 pt-mt4 pt-m0">{latestNote.summary}</p>
              <span className="small muted">{latestNote.actor || latestNote.source} · {fmtSgDate(latestNote.at, locale)}</span>
            </div>
          ) : (
            <p className="small muted pt-m0">{t('cases.overview.noUpdates')}</p>
          )}
        </section>

        <section className="pt-section">
          <div className="pt-row pt-mb8">
            <h4 className="pt-h4"><Chat16Regular /> {t('cases.overview.recentComms')}</h4>
            <Button appearance="subtle" size="small" onClick={() => onTab('comms')}>{t('cases.openComms')}</Button>
          </div>
          <div className="pt-list6">
            <div className="pt-inline8 small">
              <Badge appearance="tint" color={whatsappStatus?.outboundConfigured ? 'success' : 'subtle'}>
                {whatsappStatus?.outboundConfigured ? t('cases.wa.outboundReady') : t('cases.wa.outboundNotConfigured')}
              </Badge>
              <span className="muted">{t('cases.overview.evidenceSummary', { n: evidence.length })}</span>
            </div>
            {latestComm ? (
              <div>
                <strong className="pt-fs13">{latestComm.channel} · {latestComm.party}</strong>
                <p className="pt-fs13 pt-fg2 pt-mt2 pt-m0">{latestComm.summary}</p>
                <span className="small muted">{fmtSgDate(latestComm.at, locale)}</span>
              </div>
            ) : waTotal > 0 ? (
              <p className="small pt-fg2 pt-m0">
                {t('cases.overview.waActivity', { total: waTotal, unread: waUnread })}
                {kase.lastWhatsappAt ? ` · ${fmtSgDate(kase.lastWhatsappAt, locale)}` : ''}
              </p>
            ) : (
              <p className="small muted pt-m0">{t('cases.noComms')}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

export function TimelineTab({ kase, actions, integrations }) {
  const t = useT()
  const locale = useLocale()
  const [category, setCategory] = useState(NOTE_CATEGORIES[0])
  const [text, setText] = useState('')
  const { busy, error, run } = useAction()
  const events = byNewest(kase.timeline)
  const locked = Boolean(kase.archivedAt)
  const cps = activeCheckpoints(kase)
  const cpTitle = (id) => cps.find((c) => c.id === id)?.title
  const cpDeps = cps.filter((cp) => cp.dependsOnId || cps.some((other) => other.dependsOnId === cp.id))
  const tasks = kase.taskRefs ?? []
  const tasksApiReady = integrations?.tasksApi === true

  const submit = async (e) => {
    e.preventDefault()
    if (!actions?.addNote) return
    if (await run(() => actions.addNote(kase.id, `${category}: ${text.trim()}`))) setText('')
  }

  return (
    <div className="pt-stack">
      {!locked && (
        <div className="pt-box">
          <div className="pt-row pt-mb8">
            <strong className="pt-title-sm"><Edit16Regular /> {t('cases.tab.notesTitle')}</strong>
            <span className="small muted">{t('cases.tab.notesSub')}</span>
          </div>
          <form className="pt-form" onSubmit={submit}>
            <select className="pt-input pt-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('cases.tab.notesCategory')}>
              {NOTE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <textarea
              className="pt-input"
              rows={2}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Progress note"
              placeholder={t('cases.tab.notesPlaceholder')}
            />
            <div className="pt-actions-end">
              <button type="submit" className="pt-btn pt-primary" disabled={busy || !text.trim()}>
                <Add12Regular /> {t('cases.tab.notesSubmit')}
              </button>
            </div>
            <ErrorBar error={error} />
          </form>
        </div>
      )}

      <div className="pt-section">
        <div className="pt-row pt-mb8">
          <div>
            <h4 className="pt-h4">{t('cases.tab.tasksTitle')}</h4>
            <p className="small muted pt-mt2">{t('cases.tab.tasksSub')}</p>
          </div>
          <span className="pt-tag pt-tag-neutral">{tasks.length}</span>
        </div>
        {cpDeps.length > 0 && (
          <ul className="pt-ul pt-mb10">
            {cpDeps.map((cp) => {
              const downstream = cps.filter((d) => d.dependsOnId === cp.id).map((d) => d.title)
              return (
                <li key={cp.id} className="pt-cp pt-cp-sm">
                  <div className="pt-fs13">
                    <strong>{cp.title}</strong>
                    {cp.dependsOnId && <div className="small muted">↑ {t('cases.tab.cpDependsLabel', { title: cpTitle(cp.dependsOnId) || cp.dependsOnId })}</div>}
                    {downstream.length > 0 && <div className="small muted">↓ Unblocks: {downstream.join(', ')}</div>}
                  </div>
                  <span className={`pt-tag ${cp.completed ? 'pt-tag-ok' : 'pt-tag-warn'}`}>{cp.completed ? t('cases.done') : t('cases.notDone')}</span>
                </li>
              )
            })}
          </ul>
        )}
        {tasks.length === 0 ? (
          <p className="small muted pt-m0">
            {t('cases.tab.tasksNone')}{!tasksApiReady ? ` ${t('cases.tasksUnavailable')}` : ''}
          </p>
        ) : (
          <ul className="pt-ul">
            {tasks.map((task) => {
              const upstream = (task.dependsOn ?? []).map((id) => tasks.find((x) => x.id === id)?.title || id)
              const downstream = tasks.filter((x) => (x.dependsOn ?? []).includes(task.id)).map((x) => x.title)
              const hasCycle = (task.dependsOn ?? []).some((d) => wouldCreateTaskCycle(tasks, task.id, d))
              return (
                <li key={task.id} className="pt-cp pt-cp-sm">
                  <div>
                    <strong className="pt-fs13">{task.title}</strong>
                    {upstream.length > 0 && <div className="small muted">↑ Upstream: {upstream.join(', ')}</div>}
                    {downstream.length > 0 && <div className="small muted">↓ Downstream: {downstream.join(', ')}</div>}
                    {hasCycle && <span className="pt-tag pt-tag-bad">Circular dependency</span>}
                  </div>
                  <span className="pt-tag pt-tag-neutral">{task.status}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="pt-row">
        <p className="small muted pt-m0">{t('cases.tab.notesLead')}</p>
        <span className="small muted">{t('cases.tab.notesCount', { n: events.length })}</span>
      </div>
      {events.length === 0 ? (
        <div className="pt-empty-dashed"><p className="muted pt-m0">{t('cases.tab.notesEmpty')}</p></div>
      ) : (
        <div className="pt-timeline">
          {events.map((ev) => (
            <div key={ev.id} className="pt-event">
              <span className="pt-dot" aria-hidden="true" />
              <div className="pt-row pt-baseline">
                <strong className="pt-fs14">{ev.title}</strong>
                <span className="small muted">{fmtSgDate(ev.at, locale)}</span>
              </div>
              {ev.summary && <p className="small pt-fg2 pt-mt4">{ev.summary}</p>}
              <span className="small muted pt-fs12">{t('cases.source', { source: ev.source || 'SyncAI' })} · {ev.actor}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function BlockersTab({ kase, actions, focusTarget, onClearFocus }) {
  const t = useT()
  const locale = useLocale()
  const all = kase.blockers ?? []
  const blockers = all.filter((b) => !b.withdrawnAt)
  const withdrawn = all.filter((b) => b.withdrawnAt)
  const locked = Boolean(kase.archivedAt) || caseStage(kase) === 'closed'
  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState({ title: '', responsibleParty: '', partyType: 'contractor', due: '', suggestedAction: '' })
  const [editId, setEditId] = useState(null)
  const [editForm, setEditForm] = useState({ title: '', responsibleParty: '', partyType: 'contractor', due: '', suggestedAction: '', reason: '' })
  const [resolveId, setResolveId] = useState(focusTarget?.type === 'blocker' ? focusTarget.id : null)
  const [resolveNote, setResolveNote] = useState('')
  const [withdrawId, setWithdrawId] = useState(null)
  const [withdrawReason, setWithdrawReason] = useState('')
  const { busy, error, run } = useAction()

  const addSubmit = async (e) => {
    e.preventDefault()
    if (!actions?.addBlocker) return
    const ok = await run(() => actions.addBlocker(kase.id, { ...addForm, due: toIso(addForm.due) }))
    if (ok) { setAddForm({ title: '', responsibleParty: '', partyType: 'contractor', due: '', suggestedAction: '' }); setShowAdd(false) }
  }

  const startEdit = (b) => {
    setEditId(b.id)
    setResolveId(null)
    setWithdrawId(null)
    setEditForm({ title: b.title, responsibleParty: b.responsibleParty || '', partyType: b.partyType || 'internal', due: toLocalInput(b.due), suggestedAction: b.suggestedAction || '', reason: '' })
  }

  const editSubmit = async (e, id) => {
    e.preventDefault()
    if (!actions?.updateBlocker) return
    if (await run(() => actions.updateBlocker(kase.id, id, { ...editForm, due: toIso(editForm.due) }))) setEditId(null)
  }

  const resolveSubmit = async (e, id) => {
    e.preventDefault()
    if (!actions?.resolveBlocker) return
    if (await run(() => actions.resolveBlocker(kase.id, id, resolveNote))) {
      setResolveId(null); setResolveNote(''); onClearFocus?.()
    }
  }

  const withdrawSubmit = async (e, id) => {
    e.preventDefault()
    if (!actions?.withdrawBlocker) return
    if (await run(() => actions.withdrawBlocker(kase.id, id, withdrawReason))) {
      setWithdrawId(null); setWithdrawReason('')
    }
  }

  return (
    <div className="pt-stack">
      <div className="pt-row">
        <div>
          <p className="small muted pt-m0">{t('cases.tab.blockersLead')}</p>
          <span className="small muted">{t('cases.tab.blockersCount', { n: activeBlockers(kase).length })}</span>
        </div>
        {!locked && actions?.addBlocker && (
          <button type="button" className="pt-btn pt-primary" onClick={() => setShowAdd((v) => !v)}>
            <Add12Regular /> {t('cases.tab.blockerAdd')}
          </button>
        )}
      </div>

      {showAdd && (
        <form className="pt-box pt-form" onSubmit={addSubmit}>
          <div className="pt-grid2">
            <label className="pt-field"><span className="small muted">{t('cases.tab.blockerTitle')}</span>
              <input className="pt-input" value={addForm.title} onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))} maxLength={200} required />
            </label>
            <label className="pt-field"><span className="small muted">{t('cases.tab.blockerParty')}</span>
              <input className="pt-input" value={addForm.responsibleParty} onChange={(e) => setAddForm((f) => ({ ...f, responsibleParty: e.target.value }))} maxLength={120} />
            </label>
            <label className="pt-field"><span className="small muted">{t('cases.tab.blockerType')}</span>
              <select className="pt-input" value={addForm.partyType} onChange={(e) => setAddForm((f) => ({ ...f, partyType: e.target.value }))}>
                {PARTY_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="pt-field"><span className="small muted">{t('cases.tab.blockerDue')}</span>
              <input type="datetime-local" className="pt-input" value={addForm.due} onChange={(e) => setAddForm((f) => ({ ...f, due: e.target.value }))} />
            </label>
          </div>
          <label className="pt-field"><span className="small muted">{t('cases.tab.blockerNext')}</span>
            <input className="pt-input" value={addForm.suggestedAction} onChange={(e) => setAddForm((f) => ({ ...f, suggestedAction: e.target.value }))} maxLength={500} />
          </label>
          <div className="pt-actions-end">
            <button type="button" className="pt-btn pt-subtle" onClick={() => setShowAdd(false)}>{t('cases.common.cancel')}</button>
            <button type="submit" className="pt-btn pt-primary" disabled={busy || !addForm.title.trim()}>{t('cases.tab.blockerAdd')}</button>
          </div>
          <ErrorBar error={error} />
        </form>
      )}

      {blockers.length === 0 ? (
        <div className="pt-callout-ok">
          <strong>{t('cases.noBlockers')}</strong>
        </div>
      ) : blockers.map((b) => (
        <div key={b.id} className={`pt-card pt-edge ${b.resolved ? 'pt-edge-ok' : 'pt-edge-bad'}`}>
          <div className="pt-row">
            <strong className="pt-fs15">{b.title}</strong>
            <span className={`pt-tag ${b.resolved ? 'pt-tag-ok' : 'pt-tag-bad'}`}>{b.resolved ? t('cases.resolved') : t('cases.active')}</span>
          </div>
          <div className="small muted">
            <strong>{t('cases.tab.blockerParty')}:</strong> {b.responsibleParty || b.partyType || '—'}
            {b.recordedAt ? ` · ${fmtSgDate(b.recordedAt, locale)}` : ''}
            {b.due ? ` · ${t('cases.due')}: ${fmtSgDate(b.due, locale)}` : ''}
          </div>
          {b.suggestedAction && <p className="small pt-m0"><strong>{t('cases.tab.blockerNext')}:</strong> {b.suggestedAction}</p>}
          {b.resolved && b.resolutionNote && <p className="small pt-ok pt-m0"><strong>{t('cases.tab.blockerResolveNote')}:</strong> {b.resolutionNote}</p>}

          {!locked && !b.resolved && (
            <div className="pt-inline8 pt-mt4">
              {actions?.resolveBlocker && (
                <button type="button" className="pt-btn pt-primary" onClick={() => { setResolveId(resolveId === b.id ? null : b.id); setEditId(null); setWithdrawId(null) }}>
                  <Checkmark12Regular /> {t('cases.tab.blockerResolve')}
                </button>
              )}
              {actions?.updateBlocker && (
                <button type="button" className="pt-btn pt-secondary" onClick={() => (editId === b.id ? setEditId(null) : startEdit(b))}>
                  <Edit16Regular /> {t('cases.common.edit')}
                </button>
              )}
              {actions?.withdrawBlocker && (
                <button type="button" className="pt-btn pt-secondary" onClick={() => { setWithdrawId(withdrawId === b.id ? null : b.id); setEditId(null); setResolveId(null) }}>
                  <Delete16Regular /> {t('cases.common.withdraw')}
                </button>
              )}
            </div>
          )}

          {resolveId === b.id && (
            <form className="pt-box pt-form pt-mt8" onSubmit={(e) => resolveSubmit(e, b.id)}>
              <label className="pt-field"><span className="small muted">{t('cases.tab.blockerResolveNote')}</span>
                <textarea className="pt-input" rows={2} required value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} maxLength={500} />
              </label>
              <div className="pt-actions-end">
                <button type="button" className="pt-btn pt-subtle" onClick={() => setResolveId(null)}>{t('cases.common.cancel')}</button>
                <button type="submit" className="pt-btn pt-primary" disabled={busy || !resolveNote.trim()}>{t('cases.tab.blockerResolve')}</button>
              </div>
              <ErrorBar error={error} />
            </form>
          )}

          {editId === b.id && (
            <form className="pt-box pt-form pt-mt8" onSubmit={(e) => editSubmit(e, b.id)}>
              <div className="pt-grid2">
                <label className="pt-field"><span className="small muted">{t('cases.tab.blockerTitle')}</span>
                  <input className="pt-input" value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} required />
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.tab.blockerParty')}</span>
                  <input className="pt-input" value={editForm.responsibleParty} onChange={(e) => setEditForm((f) => ({ ...f, responsibleParty: e.target.value }))} />
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.tab.blockerType')}</span>
                  <select className="pt-input" value={editForm.partyType} onChange={(e) => setEditForm((f) => ({ ...f, partyType: e.target.value }))}>
                    {PARTY_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.tab.blockerDue')}</span>
                  <input type="datetime-local" className="pt-input" value={editForm.due} onChange={(e) => setEditForm((f) => ({ ...f, due: e.target.value }))} />
                </label>
              </div>
              <div className="pt-actions-end">
                <button type="button" className="pt-btn pt-subtle" onClick={() => setEditId(null)}>{t('cases.common.cancel')}</button>
                <button type="submit" className="pt-btn pt-primary" disabled={busy || !editForm.title.trim()}>{t('cases.common.save')}</button>
              </div>
              <ErrorBar error={error} />
            </form>
          )}

          {withdrawId === b.id && (
            <form className="pt-box pt-form pt-mt8" onSubmit={(e) => withdrawSubmit(e, b.id)}>
              <label className="pt-field"><span className="small muted">{t('cases.common.reason')}</span>
                <input className="pt-input" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} required maxLength={500} />
              </label>
              <div className="pt-actions-end">
                <button type="button" className="pt-btn pt-subtle" onClick={() => setWithdrawId(null)}>{t('cases.common.cancel')}</button>
                <button type="submit" className="pt-btn pt-primary" disabled={busy || !withdrawReason.trim()}>{t('cases.common.withdraw')}</button>
              </div>
              <ErrorBar error={error} />
            </form>
          )}
        </div>
      ))}

      {withdrawn.length > 0 && (
        <details className="pt-box">
          <summary className="small muted">{t('cases.tab.blockerWithdrawn', { n: withdrawn.length })}</summary>
          <ul className="pt-ul pt-mt8">
            {withdrawn.map((b) => (
              <li key={b.id} className="small muted">{b.title} — {b.withdrawReason}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function readinessRow(item) {
  if (item.startsWith('Resolve blocker: ')) return { type: 'Active Blocker', tone: 'bad', Icon: Warning12Regular, text: item.slice(17), tab: 'blockers', go: 'Resolve in Blockers' }
  if (item.startsWith('Upload required evidence: ')) return { type: 'Missing Evidence', tone: 'bad', Icon: Folder16Regular, text: item.slice(26), tab: 'evidence', go: 'Upload in Evidence' }
  if (item.startsWith('Verify evidence: ')) return { type: 'Evidence Review', tone: 'warn', Icon: Folder16Regular, text: item.slice(17), tab: 'evidence', go: 'Review in Evidence' }
  return { type: 'Prerequisite', tone: 'warn', Icon: Checkmark12Regular, text: item.replace(/^Complete: /, '') }
}

export function ReadinessTab({ kase, me, onTab, actions, focusTarget, onClearFocus }) {
  const t = useT()
  const locale = useLocale()
  const r = closureReadiness(kase)
  const allCheckpoints = kase.checkpoints ?? []
  const checkpoints = allCheckpoints.filter((cp) => !cp.withdrawnAt)
  const withdrawn = allCheckpoints.filter((cp) => cp.withdrawnAt)
  const evidence = activeEvidence(kase)
  const isManager = me?.role === 'manager'
  const locked = Boolean(kase.archivedAt) || caseStage(kase) === 'closed'
  const pendingClosure = kase.pendingRequest?.type === 'closure'

  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState({ kind: 'inspection', title: '', due: '', requiredForClosure: true, requiresManager: false, dependsOnId: '' })
  const [activeCpId, setActiveCpId] = useState(focusTarget?.type === 'checkpoint' ? focusTarget.id : null)
  const [cpMode, setCpMode] = useState(focusTarget?.type === 'checkpoint' ? 'complete' : null)
  const [cpNote, setCpNote] = useState('')
  const [editForm, setEditForm] = useState({ kind: 'other', title: '', due: '', requiredForClosure: true, requiresManager: false, dependsOnId: '', reason: '' })
  const { busy, error, run } = useAction()

  const cpTitle = (id) => checkpoints.find((c) => c.id === id)?.title

  const addSubmit = async (e) => {
    e.preventDefault()
    if (!actions?.addCheckpoint) return
    const ok = await run(() => actions.addCheckpoint(kase.id, {
      ...addForm, due: toIso(addForm.due), dependsOnId: addForm.dependsOnId || null,
    }))
    if (ok) { setAddForm({ kind: 'inspection', title: '', due: '', requiredForClosure: true, requiresManager: false, dependsOnId: '' }); setShowAdd(false) }
  }

  const completeSubmit = async (e, cp) => {
    e.preventDefault()
    if (!actions?.completeCheckpoint) return
    const nextCompleted = !cp.completed
    const ok = await run(() => actions.completeCheckpoint(kase.id, cp.id, {
      completed: nextCompleted, notes: nextCompleted ? cpNote : '', reason: nextCompleted ? '' : cpNote,
    }))
    if (ok) { setActiveCpId(null); setCpMode(null); setCpNote(''); onClearFocus?.() }
  }

  const editSubmit = async (e, cp) => {
    e.preventDefault()
    if (!actions?.updateCheckpoint) return
    const ok = await run(() => actions.updateCheckpoint(kase.id, cp.id, {
      ...editForm, due: toIso(editForm.due), dependsOnId: editForm.dependsOnId || null,
    }))
    if (ok) { setActiveCpId(null); setCpMode(null) }
  }

  const withdrawSubmit = async (e, cp) => {
    e.preventDefault()
    if (!actions?.withdrawCheckpoint) return
    const ok = await run(() => actions.withdrawCheckpoint(kase.id, cp.id, cpNote))
    if (ok) { setActiveCpId(null); setCpMode(null); setCpNote('') }
  }

  const openMode = (cp, mode) => {
    if (activeCpId === cp.id && cpMode === mode) { setActiveCpId(null); setCpMode(null); return }
    setActiveCpId(cp.id)
    setCpMode(mode)
    setCpNote('')
    if (mode === 'edit') {
      setEditForm({
        kind: cp.kind || 'other', title: cp.title, due: toLocalInput(cp.due),
        requiredForClosure: Boolean(cp.requiredForClosure), requiresManager: Boolean(cp.requiresManager),
        dependsOnId: cp.dependsOnId || '', reason: '',
      })
    }
  }

  return (
    <div className="pt-stack pt-gap16">
      {pendingClosure && (
        <div className="pt-callout-warn"><Clock16Regular /> <span><strong>{t('cases.req.closure')}</strong></span></div>
      )}
      <div className={`pt-ready ${r.ready ? 'is-ready' : ''}`}>
        <div className="pt-ready-head">
          <div className="pt-ready-summary">
            <span className={`pt-ready-icon ${r.ready ? 'is-ready' : ''}`} aria-hidden="true">
              {r.ready ? <Checkmark16Regular /> : <Warning16Regular />}
            </span>
            <div>
              <strong className="pt-ready-title">
                {r.ready
                  ? t('cases.closure.ready')
                  : r.items.length === 1
                    ? t('cases.closure.notReadyOne')
                    : t('cases.closure.notReady', { n: r.items.length })}
              </strong>
              <p className="small muted pt-ready-sub">
                {r.ready ? t('cases.closure.human') : t('cases.closure.notReadySub')}
              </p>
            </div>
          </div>
          <span className={`pt-tag pt-pill ${r.ready ? 'pt-tag-ok' : 'pt-tag-warn'} pt-bold6`}>
            {r.ready ? t('cases.ws.ready') : t('cases.closure.remaining', { n: r.items.length })}
          </span>
        </div>
        {!r.ready && (
          <div className="pt-req-list">
            {r.items.map((item) => {
              const row = readinessRow(item)
              return (
                <div key={item} className="pt-req">
                  <div className="pt-req-main">
                    <span className={`pt-tag pt-pill pt-tag-${row.tone}`}><row.Icon /> {row.type}</span>
                    <span className="pt-req-text">{row.text}</span>
                  </div>
                  {row.tab && (
                    <button type="button" className="pt-btn pt-secondary pt-req-go" onClick={() => onTab(row.tab)}>
                      {row.go} <ArrowRight16Regular />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div>
        <div className="pt-row pt-mb12">
          <h3 className="pt-h3">{t('cases.tab.cpTitle')}</h3>
          <div className="pt-inline8">
            <span className="pt-tag pt-tag-neutral pt-pill">{checkpoints.filter((cp) => cp.completed).length} / {checkpoints.length}</span>
            {!locked && actions?.addCheckpoint && (
              <button type="button" className="pt-btn pt-primary" onClick={() => setShowAdd((v) => !v)}>
                <Add12Regular /> {t('cases.tab.cpAdd')}
              </button>
            )}
          </div>
        </div>

        {showAdd && (
          <form className="pt-box pt-form pt-mb12" onSubmit={addSubmit}>
            <div className="pt-grid2">
              <label className="pt-field"><span className="small muted">{t('cases.tab.cpDesc')}</span>
                <input className="pt-input" value={addForm.title} onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))} maxLength={200} required />
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.tab.cpKind')}</span>
                <select className="pt-input" value={addForm.kind} onChange={(e) => setAddForm((f) => ({ ...f, kind: e.target.value }))}>
                  {CHECKPOINT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.tab.cpDue')}</span>
                <input type="datetime-local" className="pt-input" value={addForm.due} onChange={(e) => setAddForm((f) => ({ ...f, due: e.target.value }))} />
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.tab.cpDependsOn')}</span>
                <select className="pt-input" value={addForm.dependsOnId} onChange={(e) => setAddForm((f) => ({ ...f, dependsOnId: e.target.value }))}>
                  <option value="">{t('cases.tab.cpNoDep')}</option>
                  {checkpoints.map((cp) => <option key={cp.id} value={cp.id}>{cp.title}</option>)}
                </select>
              </label>
            </div>
            <div className="pt-inline8">
              <label className="small"><input type="checkbox" checked={addForm.requiredForClosure} onChange={(e) => setAddForm((f) => ({ ...f, requiredForClosure: e.target.checked }))} /> {t('cases.tab.cpReqClosure')}</label>
              <label className="small"><input type="checkbox" checked={addForm.requiresManager} onChange={(e) => setAddForm((f) => ({ ...f, requiresManager: e.target.checked }))} /> {t('cases.tab.cpReqMgr')}</label>
            </div>
            <div className="pt-actions-end">
              <button type="button" className="pt-btn pt-subtle" onClick={() => setShowAdd(false)}>{t('cases.common.cancel')}</button>
              <button type="submit" className="pt-btn pt-primary" disabled={busy || !addForm.title.trim()}>{t('cases.tab.cpAdd')}</button>
            </div>
            <ErrorBar error={error} />
          </form>
        )}

        <ul className="pt-ul">
          {checkpoints.map((cp) => {
            const prereq = cp.dependsOnId ? checkpoints.find((x) => x.id === cp.dependsOnId) : null
            const blockedByDep = prereq && !prereq.completed
            const needsMgrBlock = cp.requiresManager && !isManager
            const canWithdraw = !cp.requiredForClosure || isManager
            const active = activeCpId === cp.id
            return (
              <li key={cp.id} className="pt-section">
                <div className="pt-row">
                  <div>
                    <span className={cp.completed ? 'pt-done' : 'pt-bold6'}>{cp.title}</span>
                    <div className="small muted">
                      {cp.kind}{cp.due ? ` · ${fmtSgDate(cp.due, locale)}` : ''}
                      {cp.requiredForClosure ? ` · ★ ${t('cases.ev.required')}` : ''}
                      {cp.requiresManager ? ` · ${t('cases.tab.cpReqMgr')}` : ''}
                    </div>
                    {prereq && <div className="small muted">{t('cases.tab.cpDependsLabel', { title: prereq.title })}</div>}
                    {cp.completed && cp.completionNotes && <div className="small pt-ok">{cp.completionNotes}</div>}
                  </div>
                  <span className={`pt-tag ${cp.completed ? 'pt-tag-ok' : 'pt-tag-neutral'}`}>{cp.completed ? t('cases.done') : t('cases.notDone')}</span>
                </div>

                {!locked && actions?.completeCheckpoint && (
                  <div className="pt-inline8 pt-mt8">
                    {!cp.completed ? (
                      <button type="button" className="pt-btn pt-primary" disabled={blockedByDep || needsMgrBlock} onClick={() => openMode(cp, 'complete')}>
                        <Checkmark12Regular /> {t('cases.tab.cpComplete')}
                      </button>
                    ) : (
                      <button type="button" className="pt-btn pt-secondary" disabled={needsMgrBlock} onClick={() => openMode(cp, 'complete')}>
                        {t('cases.tab.cpReopen')}
                      </button>
                    )}
                    {actions?.updateCheckpoint && (
                      <button type="button" className="pt-btn pt-secondary" onClick={() => openMode(cp, 'edit')}><Edit16Regular /> {t('cases.common.edit')}</button>
                    )}
                    {actions?.withdrawCheckpoint && canWithdraw && (
                      <button type="button" className="pt-btn pt-secondary" onClick={() => openMode(cp, 'withdraw')}><Delete16Regular /> {t('cases.common.withdraw')}</button>
                    )}
                  </div>
                )}

                {active && cpMode === 'complete' && (
                  <form className="pt-box pt-form pt-mt8" onSubmit={(e) => completeSubmit(e, cp)}>
                    <label className="pt-field">
                      <span className="small muted">{cp.completed ? t('cases.common.reason') : t('cases.tab.cpNotes')}</span>
                      <input
                        className="pt-input"
                        value={cpNote}
                        onChange={(e) => setCpNote(e.target.value)}
                        required={cp.completed || cp.kind === 'inspection' || cp.requiresManager}
                        maxLength={500}
                      />
                    </label>
                    <div className="pt-actions-end">
                      <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveCpId(null)}>{t('cases.common.cancel')}</button>
                      <button type="submit" className="pt-btn pt-primary" disabled={busy}>{cp.completed ? t('cases.tab.cpReopen') : t('cases.tab.cpComplete')}</button>
                    </div>
                    <ErrorBar error={error} />
                  </form>
                )}

                {active && cpMode === 'edit' && (
                  <form className="pt-box pt-form pt-mt8" onSubmit={(e) => editSubmit(e, cp)}>
                    <div className="pt-grid2">
                      <label className="pt-field"><span className="small muted">{t('cases.tab.cpDesc')}</span>
                        <input className="pt-input" value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} required />
                      </label>
                      <label className="pt-field"><span className="small muted">{t('cases.tab.cpDue')}</span>
                        <input type="datetime-local" className="pt-input" value={editForm.due} onChange={(e) => setEditForm((f) => ({ ...f, due: e.target.value }))} />
                      </label>
                      <label className="pt-field"><span className="small muted">{t('cases.tab.cpDependsOn')}</span>
                        <select className="pt-input" value={editForm.dependsOnId} onChange={(e) => setEditForm((f) => ({ ...f, dependsOnId: e.target.value }))}>
                          <option value="">{t('cases.tab.cpNoDep')}</option>
                          {checkpoints.filter((x) => x.id !== cp.id && !wouldCreateCheckpointCycle(checkpoints, cp.id, x.id)).map((x) => (
                            <option key={x.id} value={x.id}>{cpTitle(x.id)}</option>
                          ))}
                        </select>
                      </label>
                      {isManager && (
                        <label className="pt-field"><span className="small muted">{t('cases.common.reason')}</span>
                          <input className="pt-input" value={editForm.reason} onChange={(e) => setEditForm((f) => ({ ...f, reason: e.target.value }))} />
                        </label>
                      )}
                    </div>
                    {isManager && (
                      <div className="pt-inline8">
                        <label className="small"><input type="checkbox" checked={editForm.requiredForClosure} onChange={(e) => setEditForm((f) => ({ ...f, requiredForClosure: e.target.checked }))} /> {t('cases.tab.cpReqClosure')}</label>
                        <label className="small"><input type="checkbox" checked={editForm.requiresManager} onChange={(e) => setEditForm((f) => ({ ...f, requiresManager: e.target.checked }))} /> {t('cases.tab.cpReqMgr')}</label>
                      </div>
                    )}
                    <div className="pt-actions-end">
                      <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveCpId(null)}>{t('cases.common.cancel')}</button>
                      <button type="submit" className="pt-btn pt-primary" disabled={busy || !editForm.title.trim()}>{t('cases.common.save')}</button>
                    </div>
                    <ErrorBar error={error} />
                  </form>
                )}

                {active && cpMode === 'withdraw' && (
                  <form className="pt-box pt-form pt-mt8" onSubmit={(e) => withdrawSubmit(e, cp)}>
                    <label className="pt-field"><span className="small muted">{t('cases.common.reason')}</span>
                      <input className="pt-input" value={cpNote} onChange={(e) => setCpNote(e.target.value)} required maxLength={500} />
                    </label>
                    <div className="pt-actions-end">
                      <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveCpId(null)}>{t('cases.common.cancel')}</button>
                      <button type="submit" className="pt-btn pt-primary" disabled={busy || !cpNote.trim()}>{t('cases.common.withdraw')}</button>
                    </div>
                    <ErrorBar error={error} />
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      {withdrawn.length > 0 && (
        <details className="pt-box">
          <summary className="small muted">{t('cases.tab.cpWithdrawn', { n: withdrawn.length })}</summary>
          <ul className="pt-ul pt-mt8">{withdrawn.map((cp) => <li key={cp.id} className="small muted">{cp.title} — {cp.withdrawReason}</li>)}</ul>
        </details>
      )}

      {evidence.length > 0 && (
        <div>
          <div className="pt-row pt-mb12">
            <h3 className="pt-h3">{t('cases.d.evidence')}</h3>
            <div className="pt-inline8">
              <span className="pt-tag pt-tag-neutral pt-pill">{evidence.filter((e) => e.status === 'verified').length} / {evidence.length}</span>
              <button type="button" className="pt-btn pt-secondary" onClick={() => onTab('evidence')}>
                {t('cases.ws.view')} <ArrowRight16Regular />
              </button>
            </div>
          </div>
          <ul className="pt-ul">
            {evidence.map((e) => {
              const ok = e.status === 'verified'
              const pending = e.status === 'pending_review'
              const tone = ok ? 'ok' : pending ? 'warn' : 'bad'
              const meta = [e.type || 'Document', e.fileName, e.requiredForClosure ? t('cases.ev.required') : null].filter(Boolean).join(' · ')
              return (
                <li key={e.id} className={`pt-ev-summary pt-ev-summary-${tone}`}>
                  <div className="pt-ev-summary-main">
                    <span className={`pt-ev-summary-icon pt-ev-summary-icon-${tone}`} aria-hidden="true">
                      {ok ? <Checkmark16Regular /> : <Warning16Regular />}
                    </span>
                    <div className="pt-ev-summary-text">
                      <strong className="pt-fs14">{e.title}</strong>
                      {meta && <div className="small muted">{meta}</div>}
                    </div>
                  </div>
                  <span className={`pt-tag pt-pill pt-tag-${tone} pt-bold6`}>{t(`cases.ev.${e.status}`)}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`)

function FileDropzone({ file, onFile, accept, compact = false, required = false, label }) {
  const t = useT()
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const clear = () => {
    if (inputRef.current) inputRef.current.value = ''
    onFile(null)
  }
  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const dropped = e.dataTransfer?.files?.[0]
    if (dropped) onFile(dropped)
  }
  return (
    <div className="pt-field">
      {label && <span className="small muted">{label}</span>}
      <div
        className={`pt-dropzone${compact ? ' is-compact' : ''}${dragging ? ' is-dragging' : ''}${file ? ' has-file' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
        onDrop={onDrop}
      >
        <label className="pt-dropzone-pick">
          <input
            ref={inputRef}
            type="file"
            className="pt-file-hidden"
            accept={accept}
            required={required}
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />
          <span className="pt-dropzone-icon" aria-hidden="true">
            {file ? <Folder16Regular /> : <ArrowUpload16Regular />}
          </span>
          <span className="pt-dropzone-text">
            {file ? (
              <>
                <strong>{file.name}</strong>
                <span className="small muted">{fmtBytes(file.size)}</span>
              </>
            ) : (
              <>
                <strong>{t('cases.tab.evDropPrompt')}</strong>
                {!compact && <span className="small muted">{t('cases.tab.evDropHint')}</span>}
              </>
            )}
          </span>
          {!file && <span className="pt-btn pt-secondary pt-nowrap">{t('cases.tab.evBrowse')}</span>}
        </label>
        {file && (
          <button type="button" className="pt-btn pt-secondary pt-nowrap" onClick={clear}>
            {t('cases.tab.evClearFile')}
          </button>
        )}
      </div>
    </div>
  )
}

export function EvidenceTab({ kase, me, actions, focusTarget, onClearFocus }) {
  const t = useT()
  const locale = useLocale()
  const all = kase.evidence ?? []
  const evidence = all.filter((e) => !e.withdrawnAt)
  const withdrawn = all.filter((e) => e.withdrawnAt)
  const locked = Boolean(kase.archivedAt)
  const isManager = me?.role === 'manager'
  const verified = evidence.filter((e) => e.status === 'verified').length
  const pending = evidence.filter((e) => e.status !== 'verified' && e.status !== 'rejected').length

  const [form, setForm] = useState({ title: '', type: 'Photo', description: '', requiredForClosure: true, missingSlot: false })
  const [selectedFile, setSelectedFile] = useState(null)
  const [fileKey, setFileKey] = useState(0)
  const [activeId, setActiveId] = useState(focusTarget?.type === 'evidence' ? focusTarget.id : null)
  const [mode, setMode] = useState(focusTarget?.type === 'evidence' ? 'upload' : null)
  const [slotFile, setSlotFile] = useState(null)
  const [editForm, setEditForm] = useState({ title: '', description: '', type: 'Document', requiredForClosure: true, reason: '' })
  const [reasonText, setReasonText] = useState('')
  const { busy, error, run } = useAction()

  const addSubmit = async (e) => {
    e.preventDefault()
    if (!actions?.addEvidence) return
    let ok
    if (selectedFile) {
      const fd = new FormData()
      fd.append('title', form.title.trim())
      fd.append('description', form.description.trim())
      fd.append('type', form.type)
      fd.append('requiredForClosure', String(form.requiredForClosure))
      fd.append('file', selectedFile)
      ok = await run(() => actions.addEvidence(kase.id, fd))
    } else {
      ok = await run(() => actions.addEvidence(kase.id, {
        title: form.title.trim(), description: form.description.trim(), type: form.type,
        requiredForClosure: form.requiredForClosure, status: form.missingSlot ? 'missing' : undefined,
      }))
    }
    if (ok) {
      setForm({ title: '', type: 'Photo', description: '', requiredForClosure: true, missingSlot: false })
      setSelectedFile(null)
      setFileKey((k) => k + 1)
    }
  }

  const uploadSlotSubmit = async (e, evId) => {
    e.preventDefault()
    if (!actions?.uploadEvidenceFile || !slotFile) return
    const fd = new FormData()
    fd.append('file', slotFile)
    if (await run(() => actions.uploadEvidenceFile(kase.id, evId, fd))) {
      setActiveId(null); setMode(null); setSlotFile(null); onClearFocus?.()
    }
  }

  const downloadFile = async (ev) => {
    if (!actions?.downloadEvidenceFile) return
    await run(async () => {
      const { blob, fileName } = await actions.downloadEvidenceFile(kase.id, ev.id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName || ev.fileName || 'evidence'
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  const openCardMode = (ev, nextMode) => {
    if (activeId === ev.id && mode === nextMode) { setActiveId(null); setMode(null); return }
    setActiveId(ev.id)
    setMode(nextMode)
    setReasonText('')
    setSlotFile(null)
    if (nextMode === 'edit') {
      setEditForm({ title: ev.title, description: ev.description || '', type: ev.type || 'Document', requiredForClosure: Boolean(ev.requiredForClosure), reason: '' })
    }
  }

  return (
    <div className="pt-stack pt-gap18">
      <div className="pt-box pt-row">
        <div>
          <strong className="pt-fs15">{t('cases.tab.evTitle')}</strong>
          <p className="small muted pt-mt2">{t('cases.tab.evSub')}</p>
        </div>
        <div className="pt-inline8">
          <span className="pt-tag pt-tag-ok">{verified} {t('cases.ev.verified')}</span>
          <span className={`pt-tag ${pending > 0 ? 'pt-tag-warn' : 'pt-tag-neutral'}`}>{pending} {t('cases.ev.pending_review')}</span>
        </div>
      </div>

      {!locked && actions?.addEvidence && (
        <form className="pt-box pt-form" onSubmit={addSubmit}>
          <strong className="pt-title-sm"><ArrowUpload16Regular /> {t('cases.tab.evAdd')}</strong>
          <div className="pt-grid2">
            <label className="pt-field"><span className="small muted">{t('cases.tab.evTitleField')}</span>
              <input className="pt-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={200} required />
            </label>
            <label className="pt-field"><span className="small muted">{t('cases.tab.evTypeField')}</span>
              <select className="pt-input" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
                {EVIDENCE_TYPES.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
              </select>
            </label>
          </div>
          <label className="pt-field"><span className="small muted">{t('cases.tab.evDescField')}</span>
            <textarea className="pt-input" rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={1000} />
          </label>
          <FileDropzone
            key={fileKey}
            label={t('cases.tab.evFileField')}
            accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,image/jpeg,image/png,image/webp,application/pdf,text/plain"
            file={selectedFile}
            onFile={setSelectedFile}
          />
          <div className="pt-ev-options">
            <label className="pt-check-card">
              <input type="checkbox" checked={form.requiredForClosure} onChange={(e) => setForm((f) => ({ ...f, requiredForClosure: e.target.checked }))} />
              <span>{t('cases.ev.required')}</span>
            </label>
            {!selectedFile && (
              <label className="pt-check-card">
                <input type="checkbox" checked={form.missingSlot} onChange={(e) => setForm((f) => ({ ...f, missingSlot: e.target.checked }))} />
                <span>{t('cases.tab.evMissingSlot')}</span>
              </label>
            )}
          </div>
          <div className="pt-ev-form-footer">
            <span className="small muted">
              {selectedFile
                ? `${selectedFile.name} (${fmtBytes(selectedFile.size)})`
                : form.missingSlot
                  ? t('cases.tab.evMissingSlot')
                  : t('cases.tab.evNeedFileOrSlot')}
            </span>
            <button type="submit" className="pt-btn pt-primary" disabled={busy || !form.title.trim() || (!selectedFile && !form.missingSlot)}>
              <Add12Regular /> {t('cases.tab.evAdd')}
            </button>
          </div>
          <ErrorBar error={error} />
        </form>
      )}

      <div>
        <div className="pt-row pt-baseline pt-mb12">
          <h4 className="pt-h4"><Folder16Regular /> {t('cases.d.evidence')} ({evidence.length})</h4>
        </div>
        {evidence.length === 0 ? (
          <div className="pt-empty"><p className="muted small pt-m0">{t('cases.noEvidence')}</p></div>
        ) : (
          <div className="pt-evidence-grid">
            {evidence.map((e) => {
              const ok = e.status === 'verified'
              const rejected = e.status === 'rejected'
              const state = ok ? 'ok' : rejected ? 'bad' : 'warn'
              const active = activeId === e.id
              const canWithdraw = isManager || (!ok && !e.requiredForClosure)
              return (
                <div key={e.id} className={`pt-ev-card pt-ev-${state}`}>
                  <div>
                    <div className="pt-row pt-mb10">
                      <span className={`pt-tag pt-tag-${state} pt-bold6`}>{t(`cases.ev.${e.status}`)}</span>
                      <span className="pt-tag pt-tag-neutral pt-pill">{EVIDENCE_TYPE[e.type] ?? e.type ?? 'Document'}</span>
                    </div>
                    <h5 className="pt-ev-title" title={e.title}>{e.title}</h5>
                    {e.description && <p className="small pt-fg2 pt-mb8">{e.description}</p>}
                    <p className="small muted pt-fs12 pt-mb8">{e.fileName ? `${e.fileName}${e.size ? ` · ${e.size}` : ''}` : t('cases.ev.notUploaded')}</p>
                  </div>
                  <div className="pt-ev-foot">
                    <div className="small muted pt-fs11">
                      <div>
                        {e.uploadedBy || '—'} {e.uploadedAt ? `· ${fmtSgDate(e.uploadedAt, locale)}` : ''}
                      </div>
                      {ok && e.verifiedBy && <div className="pt-ok pt-mt2">{t('cases.ev.verifiedBy', { name: e.verifiedBy })}</div>}
                      {rejected && e.rejectionReason && <div className="pt-bad pt-mt2">{e.rejectedBy}: {e.rejectionReason}</div>}
                      {e.requiredForClosure && <div className="pt-brand pt-bold6 pt-mt2">★ {t('cases.ev.required')}</div>}
                    </div>

                    <div className="pt-inline8 pt-ev-actions">
                      {e.hasFile && actions?.downloadEvidenceFile && (
                        <button type="button" className="pt-btn pt-secondary" onClick={() => downloadFile(e)}>
                          <ArrowDownload16Regular /> {t('cases.tab.evDownload')}
                        </button>
                      )}
                      {!locked && (e.status === 'missing' || rejected) && actions?.uploadEvidenceFile && (
                        <button type="button" className="pt-btn pt-primary" onClick={() => openCardMode(e, 'upload')}>
                          <ArrowUpload16Regular /> {t('cases.tab.evUploadFile')}
                        </button>
                      )}
                      {!locked && actions?.updateEvidence && (
                        <button type="button" className="pt-btn pt-secondary" onClick={() => openCardMode(e, 'edit')}>
                          <Edit16Regular /> {t('cases.common.edit')}
                        </button>
                      )}
                      {!locked && isManager && e.hasFile && !ok && actions?.verifyEvidence && (
                        <>
                          <button type="button" className="pt-btn pt-primary" disabled={busy} onClick={() => run(() => actions.verifyEvidence(kase.id, e.id, 'verify', ''))}>
                            <Checkmark12Regular /> {t('cases.tab.evVerify')}
                          </button>
                          <button type="button" className="pt-btn pt-secondary" onClick={() => openCardMode(e, 'reject')}>
                            {t('cases.tab.evReject')}
                          </button>
                        </>
                      )}
                      {!locked && canWithdraw && actions?.withdrawEvidence && (
                        <button type="button" className="pt-btn pt-secondary" onClick={() => openCardMode(e, 'withdraw')}>
                          <Delete16Regular /> {t('cases.common.withdraw')}
                        </button>
                      )}
                    </div>

                    {active && mode === 'upload' && (
                      <form className="pt-box pt-form" onSubmit={(ev) => uploadSlotSubmit(ev, e.id)}>
                        <FileDropzone
                          compact
                          required
                          accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,image/jpeg,image/png,image/webp,application/pdf,text/plain"
                          file={slotFile}
                          onFile={setSlotFile}
                        />
                        <div className="pt-actions-end">
                          <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveId(null)}>{t('cases.common.cancel')}</button>
                          <button type="submit" className="pt-btn pt-primary" disabled={busy || !slotFile}>{t('cases.tab.evUploadFile')}</button>
                        </div>
                        <ErrorBar error={error} />
                      </form>
                    )}

                    {active && mode === 'edit' && (
                      <form className="pt-box pt-form" onSubmit={async (ev) => { ev.preventDefault(); if (await run(() => actions.updateEvidence(kase.id, e.id, editForm))) setActiveId(null) }}>
                        <input className="pt-input" value={editForm.title} onChange={(ev) => setEditForm((f) => ({ ...f, title: ev.target.value }))} required />
                        <textarea className="pt-input" rows={2} value={editForm.description} onChange={(ev) => setEditForm((f) => ({ ...f, description: ev.target.value }))} />
                        {isManager && (
                          <label className="small"><input type="checkbox" checked={editForm.requiredForClosure} onChange={(ev) => setEditForm((f) => ({ ...f, requiredForClosure: ev.target.checked }))} /> {t('cases.ev.required')}</label>
                        )}
                        <div className="pt-actions-end">
                          <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveId(null)}>{t('cases.common.cancel')}</button>
                          <button type="submit" className="pt-btn pt-primary" disabled={busy || !editForm.title.trim()}>{t('cases.common.save')}</button>
                        </div>
                        <ErrorBar error={error} />
                      </form>
                    )}

                    {active && mode === 'reject' && (
                      <form className="pt-box pt-form" onSubmit={async (ev) => { ev.preventDefault(); if (await run(() => actions.verifyEvidence(kase.id, e.id, 'reject', reasonText))) setActiveId(null) }}>
                        <input className="pt-input" value={reasonText} onChange={(ev) => setReasonText(ev.target.value)} placeholder={t('cases.tab.evRejectReason')} required />
                        <div className="pt-actions-end">
                          <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveId(null)}>{t('cases.common.cancel')}</button>
                          <button type="submit" className="pt-btn pt-primary" disabled={busy || !reasonText.trim()}>{t('cases.tab.evReject')}</button>
                        </div>
                        <ErrorBar error={error} />
                      </form>
                    )}

                    {active && mode === 'withdraw' && (
                      <form className="pt-box pt-form" onSubmit={async (ev) => { ev.preventDefault(); if (await run(() => actions.withdrawEvidence(kase.id, e.id, reasonText))) setActiveId(null) }}>
                        <input className="pt-input" value={reasonText} onChange={(ev) => setReasonText(ev.target.value)} placeholder={t('cases.common.reason')} required />
                        <div className="pt-actions-end">
                          <button type="button" className="pt-btn pt-subtle" onClick={() => setActiveId(null)}>{t('cases.common.cancel')}</button>
                          <button type="submit" className="pt-btn pt-primary" disabled={busy || !reasonText.trim()}>{t('cases.common.withdraw')}</button>
                        </div>
                        <ErrorBar error={error} />
                      </form>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {withdrawn.length > 0 && (
        <details className="pt-box">
          <summary className="small muted">{t('cases.tab.evWithdrawn', { n: withdrawn.length })}</summary>
          <ul className="pt-ul pt-mt8">{withdrawn.map((e) => <li key={e.id} className="small muted">{e.title} — {e.withdrawReason}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

const isAssignment = (h) => /assign|officer|owner/i.test(h.field)

export function HistoryTab({ kase, me, officers, reassignableOfficers, teams, actions, integrations }) {
  const t = useT()
  const locale = useLocale()
  const history = byNewest(kase.history)
  const assignee = history.filter(isAssignment)
  const changes = history.filter((h) => !isAssignment(h))
  const [showForm, setShowForm] = useState(false)
  const isManager = me?.role === 'manager'
  const approvalsReady = integrations?.approvalsApi !== false
  const canReassign = !kase.archivedAt && caseStage(kase) !== 'closed' && !kase.pendingRequest && (isManager || approvalsReady)

  return (
    <div className="pt-stack pt-gap20">
      <div className="pt-section">
        <div className="pt-row pt-mb12">
          <div>
            <h4 className="pt-h4"><People16Regular /> {t('cases.tab.histAssignee')}</h4>
            <p className="small muted pt-mt2">{t('cases.tab.histAssigneeSub')}</p>
          </div>
          {caseStage(kase) !== 'closed' && !kase.archivedAt && !kase.pendingRequest && (
            <button type="button" className="pt-btn pt-secondary" disabled={!canReassign} title={!canReassign ? t('cases.approvalsUnavailable') : undefined} onClick={() => setShowForm((v) => !v)}>
              <PersonAdd16Regular /> {isManager ? t('cases.reassign') : t('cases.requestReassign')}
            </button>
          )}
        </div>
        {!isManager && !approvalsReady && (
          <p className="small muted pt-mb10">{t('cases.approvalsUnavailable')}</p>
        )}
        {showForm && (
          <ReassignForm
            kase={kase}
            me={me}
            officers={officers}
            reassignableOfficers={reassignableOfficers}
            teams={teams}
            actions={actions}
            onDone={() => setShowForm(false)}
          />
        )}
        {assignee.length === 0 ? (
          <div className="pt-empty"><p className="muted small pt-m0">{t('cases.noHistory')}</p></div>
        ) : (
          <div className="pt-list10">
            {assignee.map((h) => (
              <div key={h.id} className="pt-hcard pt-hcard-ok">
                <div className="pt-row">
                  <div>
                    <span className="pt-fs14 pt-bold6">{h.before || '—'} → <strong>{h.after || '—'}</strong></span>
                    <div className="small muted pt-mt2">{h.actor} · {fmtSgDate(h.at, locale)}</div>
                  </div>
                </div>
                {h.reason && <p className="small pt-fg2 pt-mt8"><strong>{t('cases.common.reason')}:</strong> {h.reason}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pt-section">
        <div className="pt-mb12">
          <h4 className="pt-h4"><TableSimple16Regular /> {t('cases.tab.histChanges')}</h4>
          <p className="small muted pt-mt2">{t('cases.tab.histChangesSub')}</p>
        </div>
        {changes.length === 0 ? (
          <div className="pt-empty"><p className="muted small pt-m0">{t('cases.noHistory')}</p></div>
        ) : (
          <div className="pt-list14">
            {changes.map((h) => (
              <div key={h.id} className="pt-change">
                <div className="pt-row pt-mb8">
                  <span className="pt-tag pt-tag-neutral pt-bold6">{h.field}</span>
                  <span className="small muted">{fmtSgDate(h.at, locale)} · {h.actor}</span>
                </div>
                <div className="pt-before-after">
                  <div className="pt-state"><strong className="muted pt-state-label">Before</strong><div>{h.before || '—'}</div></div>
                  <div className="pt-arrow">→</div>
                  <div className="pt-state pt-state-after"><strong className="pt-state-label">After</strong><div>{h.after || '—'}</div></div>
                </div>
                {h.reason && <div className="small pt-fg2 pt-mt8"><strong>{t('cases.common.reason')}:</strong> {h.reason}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ReassignForm({ kase, me, officers, reassignableOfficers, teams, actions, onDone }) {
  const t = useT()
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const { busy, error, run } = useAction()
  const teamPool = Array.isArray(reassignableOfficers)
    ? reassignableOfficers.filter((o) => !kase.teamId || o.teamId === kase.teamId)
    : ((teams?.find((tm) => tm.id === kase.teamId)?.officers) ?? officers ?? [])
  const others = teamPool.filter((o) => o.id !== kase.ownerId && o.id !== me?.id)
  const noneAvailable = others.length === 0
  const submit = async (e) => {
    e.preventDefault()
    if (noneAvailable) return
    const fn = me.role === 'manager' && actions?.changeAssignee
      ? () => actions.changeAssignee(kase.id, to, reason, kase.version)
      : () => actions.requestReassignment(kase.id, to, reason)
    if (await run(fn)) onDone()
  }
  return (
    <form className="pt-box pt-form pt-mb12" onSubmit={submit}>
      <div className="pt-grid2">
        <label className="pt-field"><span className="small muted">{t('cases.reassignTo')}</span>
          <select className="pt-input" value={to} onChange={(e) => setTo(e.target.value)} disabled={noneAvailable} required>
            <option value="">{noneAvailable ? t('cases.reassignEmpty') : t('cases.choose')}</option>
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className="pt-field"><span className="small muted">{t('cases.common.reason')}</span>
          <input className="pt-input" value={reason} onChange={(e) => setReason(e.target.value)} disabled={noneAvailable} required />
        </label>
      </div>
      {noneAvailable && <p className="small muted pt-m0">{t('cases.reassignEmpty')}.</p>}
      <div className="pt-actions-end">
        <button type="button" className="pt-btn pt-subtle" onClick={onDone}>{t('cases.common.cancel')}</button>
        <button type="submit" className="pt-btn pt-primary" disabled={busy || noneAvailable || !to || !reason.trim()}>
          {me.role === 'manager' ? t('cases.reassign') : t('cases.sendRequest')}
        </button>
      </div>
      <ErrorBar error={error} />
    </form>
  )
}

const channelKey = (ch) => String(ch || '').replace(/\s*\((simulated|manual)\)$/i, '')

const WA_STATUS_BADGE = {
  sending: { color: 'informative', key: 'cases.wa.status.sending' },
  accepted: { color: 'informative', key: 'cases.wa.status.accepted' },
  sent: { color: 'informative', key: 'cases.wa.status.sent' },
  delivered: { color: 'success', key: 'cases.wa.status.delivered' },
  read: { color: 'success', key: 'cases.wa.status.read' },
  received: { color: 'brand', key: 'cases.wa.status.received' },
  failed: { color: 'danger', key: 'cases.wa.status.failed' },
  delivery_unknown: { color: 'warning', key: 'cases.wa.status.delivery_unknown' },
}

function safeIsoOrNull(local) {
  if (!local) return null
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function CommunicationsTab({ kase, me, teams, actions, integrations, whatsappStatus, focusTarget }) {
  const t = useT()
  const locale = useLocale()
  const comms = byNewest(kase.communications)
  const channels = [...new Set(comms.map((m) => channelKey(m.channel)))]
  const [filter, setFilter] = useState('all')
  const [showLog, setShowLog] = useState(focusTarget?.ruleId === 'resident_callback')
  const [draft, setDraft] = useState('')
  const pendingCps = activeCheckpoints(kase).filter((cp) => !cp.completed && (cp.kind === 'resident' || cp.kind === 'appointment'))
  const blank = { channel: 'Phone', direction: 'outbound', party: kase.resident?.name || '', summary: '', outcome: '', followUpCommitment: '', followUpDue: '', createFollowUpCheckpoint: false, resolveCheckpointId: '' }
  const [form, setForm] = useState(blank)
  const [taskInput, setTaskInput] = useState('')
  const [taskDraft, setTaskDraft] = useState(null)
  const [draftSavedNote, setDraftSavedNote] = useState('')
  const { busy, error, run } = useAction()

  // WhatsApp authorised contacts & thread state
  const [contacts, setContacts] = useState([])
  const [selectedContactId, setSelectedContactId] = useState('')
  const [contactsLoading, setContactsLoading] = useState(false)
  const [contactsError, setContactsError] = useState(null)
  const [revealedPhones, setRevealedPhones] = useState({})
  const [showContactForm, setShowContactForm] = useState(false)
  const [editingContactId, setEditingContactId] = useState(null)
  const blankContact = { name: '', contactType: 'resident', phone: '', consentStatus: 'unknown', consentNote: '', optOutReason: '', whatsappEligible: false }
  const [contactForm, setContactForm] = useState(blankContact)

  const [waMessages, setWaMessages] = useState([])
  const [waHasMore, setWaHasMore] = useState(false)
  const [waNextBefore, setWaNextBefore] = useState(null)
  const [waLoading, setWaLoading] = useState(false)
  const [waError, setWaError] = useState(null)
  const [waLiveStatus, setWaLiveStatus] = useState(whatsappStatus ?? null)
  const [templates, setTemplates] = useState([])
  const [templatesConfigured, setTemplatesConfigured] = useState(false)

  // Selected message IDs for AI Reply Drafting & Communication Intelligence
  const [selectedWaIds, setSelectedWaIds] = useState([])
  const [selectedLogIds, setSelectedLogIds] = useState([])

  // Composer + Groq drafting + 2-step send confirmation gate
  const [tone, setTone] = useState('professional')
  const [draftLang, setDraftLang] = useState('en')
  const [instruction, setInstruction] = useState('')
  const [draftBusy, setDraftBusy] = useState(false)
  const [draftError, setDraftError] = useState(null)
  const [draftMeta, setDraftMeta] = useState(null)
  const [privacyPreview, setPrivacyPreview] = useState(null)
  const [showPreview, setShowPreview] = useState(false)

  const [sendMode, setSendMode] = useState('freeform')
  const [templateName, setTemplateName] = useState('')
  const [templateVars, setTemplateVars] = useState(['', '', ''])
  const [reviewOpen, setReviewOpen] = useState(false)
  const [sendConfirmed, setSendConfirmed] = useState(false)
  const [sendBusy, setSendBusy] = useState(false)
  const [sendError, setSendError] = useState(null)
  const [sendNotice, setSendNotice] = useState(null)
  const requestIdRef = useRef(randomRequestId())

  // Reconciliation & Inbound Acknowledgement state
  const [reconcileId, setReconcileId] = useState(null)
  const [reconcileOutcome, setReconcileOutcome] = useState('confirmed_sent')
  const [reconcileNote, setReconcileNote] = useState('')
  const [ackId, setAckId] = useState(null)
  const [ackNote, setAckNote] = useState('')

  // Communication Intelligence AI proposals
  const [intelBusy, setIntelBusy] = useState(false)
  const [intelError, setIntelError] = useState(null)
  const [intelMeta, setIntelMeta] = useState(null)
  const [intelActions, setIntelActions] = useState([])
  const [intelSavedNote, setIntelSavedNote] = useState('')

  const threadSeqRef = useRef(0)

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const shown = filter === 'all' ? comms : comms.filter((m) => channelKey(m.channel) === filter)
  const locked = Boolean(kase.archivedAt)
  const tasksApiReady = integrations?.tasksApi === true
  const selectedTeam = (teams ?? []).find((x) => x.id === taskDraft?.teamId) ?? (teams ?? [])[0]
  const selectedContact = contacts.find((c) => c.id === selectedContactId) ?? contacts[0] ?? null
  const activeTemplate = templates.find((tp) => tp.name === templateName) ?? null

  // Reset per-case state cleanly whenever user switches cases or logs in under a different account.
  useEffect(() => {
    threadSeqRef.current += 1
    setRevealedPhones({})
    setSelectedWaIds([])
    setSelectedLogIds([])
    setDraft('')
    setDraftMeta(null)
    setPrivacyPreview(null)
    setReviewOpen(false)
    setSendConfirmed(false)
    setSendNotice(null)
    setSendError(null)
    setIntelActions([])
    setIntelMeta(null)
    setIntelSavedNote('')
    requestIdRef.current = randomRequestId()
  }, [kase.id, me?.id])

  // Clear human confirmation & regenerate idempotency UUID whenever message content or recipient changes.
  useEffect(() => {
    setSendConfirmed(false)
    requestIdRef.current = randomRequestId()
  }, [draft, selectedContact?.id, sendMode, templateName, templateVars.join('|')])

  const loadContactsAndTemplates = async () => {
    if (!actions?.listContacts) return
    setContactsLoading(true)
    setContactsError(null)
    try {
      const res = await actions.listContacts(kase.id)
      const list = res?.contacts ?? []
      setContacts(list)
      setSelectedContactId((prev) => (prev && list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? '')))
    } catch (err) {
      setContactsError(err.message)
    } finally {
      setContactsLoading(false)
    }
    if (actions?.listWhatsAppTemplates) {
      actions.listWhatsAppTemplates(kase.id).then((res) => {
        setTemplatesConfigured(Boolean(res?.configured))
        const list = res?.templates ?? []
        setTemplates(list)
        if (list.length && !templateName) setTemplateName(list[0].name)
      }).catch(() => {})
    }
  }

  useEffect(() => { loadContactsAndTemplates() }, [kase.id])

  const loadThread = async (contactId, { before = null, append = false } = {}) => {
    if (!actions?.listWhatsAppMessages || !contactId) {
      setWaMessages([])
      setWaHasMore(false)
      return
    }
    const seq = ++threadSeqRef.current
    setWaLoading(true)
    setWaError(null)
    try {
      const res = await actions.listWhatsAppMessages(kase.id, {
        contactId,
        limit: 20,
        markRead: !append,
        ...(before ? { before } : {}),
      })
      if (seq !== threadSeqRef.current) return
      const rows = res?.messages ?? []
      setWaMessages((prev) => (append ? [...rows, ...prev] : rows))
      setWaHasMore(Boolean(res?.hasMore))
      setWaNextBefore(res?.nextBefore ?? null)
      if (res?.contacts) setContacts(res.contacts)
      if (res?.whatsappStatus) setWaLiveStatus(res.whatsappStatus)
    } catch (err) {
      if (seq === threadSeqRef.current) setWaError(err.message)
    } finally {
      if (seq === threadSeqRef.current) setWaLoading(false)
    }
  }

  useEffect(() => {
    if (selectedContact?.id) {
      loadThread(selectedContact.id)
    } else {
      setWaMessages([])
      setWaHasMore(false)
    }
  }, [kase.id, selectedContact?.id])

  // Auto-select template mode if the 24-hour customer-service window is closed/unknown.
  useEffect(() => {
    if (selectedContact && !selectedContact.windowOpen && templates.length > 0) {
      setSendMode('template')
    }
  }, [selectedContact?.id, selectedContact?.windowOpen, templates.length])

  const toggleSelection = (setter, id) => {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : [...prev.slice(1), id]))
  }

  const submitManualLog = async (e) => {
    e.preventDefault()
    if (!actions?.logCommunication) return
    const payload = {
      channel: form.channel,
      direction: form.direction,
      party: form.party,
      summary: form.summary,
      ...(form.outcome && { outcome: form.outcome }),
      ...(form.followUpCommitment && { followUpCommitment: form.followUpCommitment }),
      ...(form.followUpDue && { followUpDue: toIso(form.followUpDue) }),
      ...(form.resolveCheckpointId && { resolveCheckpointId: form.resolveCheckpointId }),
      ...(form.createFollowUpCheckpoint && { createFollowUpCheckpoint: true }),
    }
    if (await run(() => actions.logCommunication(kase.id, payload))) { setForm(blank); setShowLog(false) }
  }

  const startContactEdit = (c) => {
    setEditingContactId(c?.id ?? null)
    setContactForm(c ? {
      name: c.name,
      contactType: c.contactType || 'resident',
      phone: '',
      consentStatus: c.consentStatus || 'unknown',
      consentNote: c.consentNote || '',
      optOutReason: c.optOutReason || '',
      whatsappEligible: Boolean(c.whatsappEligible),
    } : blankContact)
    setShowContactForm(true)
  }

  const saveContact = async (e) => {
    e.preventDefault()
    if (!actions?.createContact && !actions?.updateContact) return
    setContactsLoading(true)
    setContactsError(null)
    try {
      const payload = {
        name: contactForm.name.trim(),
        contactType: contactForm.contactType,
        consentStatus: contactForm.consentStatus,
        consentNote: contactForm.consentNote.trim(),
        optOutReason: contactForm.optOutReason.trim(),
        whatsappEligible: contactForm.whatsappEligible,
        ...(contactForm.phone.trim() ? { phone: contactForm.phone.trim() } : {}),
      }
      const saved = editingContactId && actions.updateContact
        ? await actions.updateContact(kase.id, editingContactId, payload)
        : await actions.createContact(kase.id, payload)
      await loadContactsAndTemplates()
      const savedId = saved?.contact?.id ?? saved?.id
      if (savedId) setSelectedContactId(savedId)
      setShowContactForm(false)
      setEditingContactId(null)
    } catch (err) {
      setContactsError(err.message)
    } finally {
      setContactsLoading(false)
    }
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

  const loadPrivacyPreview = async () => {
    if (privacyPreview) {
      setShowPreview((v) => !v)
      return
    }
    if (!actions?.getWhatsAppDraftContext) return
    try {
      const res = await actions.getWhatsAppDraftContext(kase.id, {
        contactId: selectedContact?.id || null,
        selectedMessageIds: selectedWaIds,
        selectedEventIds: selectedLogIds,
        instruction,
        existingDraft: draft,
      })
      if (res?.preview) setPrivacyPreview(res.preview)
      setShowPreview(true)
    } catch (err) {
      setDraftError(err.message)
    }
  }

  const runAiDraft = async (mode) => {
    if (!actions?.draftWhatsAppReply) return
    setDraftBusy(true)
    setDraftError(null)
    try {
      const res = await actions.draftWhatsAppReply(kase.id, {
        contactId: selectedContact?.id || null,
        selectedMessageIds: selectedWaIds,
        selectedEventIds: selectedLogIds,
        language: draftLang,
        tone,
        mode,
        existingDraft: draft,
        instruction,
      })
      if (res?.draft) setDraft(res.draft)
      setDraftMeta({ aiSource: res?.aiSource, model: res?.model, cautions: res?.cautions ?? [], fallbackReason: res?.fallbackReason })
      if (res?.preview) setPrivacyPreview(res.preview)
    } catch (err) {
      setDraftError(err.message)
    } finally {
      setDraftBusy(false)
    }
  }

  const effectiveBody = sendMode === 'template' && activeTemplate
    ? activeTemplate.bodyText.replace(/\{\{(\d+)\}\}/g, (_, idx) => templateVars[Number(idx) - 1]?.trim() || `[#${idx}]`)
    : draft

  const sendViaWhatsApp = async () => {
    if (!actions?.sendWhatsAppMessage || !selectedContact || !sendConfirmed) return
    setSendBusy(true)
    setSendError(null)
    setSendNotice(null)
    try {
      const vars = activeTemplate
        ? Array.from({ length: activeTemplate.variableCount || 0 }, (_, i) => templateVars[i]?.trim() || '')
        : []
      const res = await actions.sendWhatsAppMessage(kase.id, {
        contactId: selectedContact.id,
        requestId: requestIdRef.current,
        confirmed: true,
        mode: sendMode,
        body: effectiveBody,
        ...(sendMode === 'template' && activeTemplate ? {
          templateName: activeTemplate.name,
          templateLanguage: activeTemplate.language,
          templateVariables: vars,
        } : {}),
      })
      if (res?.outcome === 'failed' || res?.outcome === 'delivery_unknown') {
        setSendError(res.message?.errorMessage || t(`cases.wa.status.${res.outcome}`))
      } else {
        setSendNotice(res?.deduplicated ? t('cases.wa.dedupNotice') : t('cases.wa.acceptedNotice'))
        if (sendMode === 'freeform') setDraft('')
      }
      setReviewOpen(false)
      setSendConfirmed(false)
      requestIdRef.current = randomRequestId()
      await loadThread(selectedContact.id)
    } catch (err) {
      setSendError(err.message)
    } finally {
      setSendBusy(false)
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

  const runIntelligence = async () => {
    if (!actions?.analyzeCommunications) return
    setIntelBusy(true)
    setIntelError(null)
    setIntelSavedNote('')
    try {
      const res = await actions.analyzeCommunications(kase.id, {
        selectedMessageIds: selectedWaIds,
        selectedEventIds: selectedLogIds,
        language: draftLang,
      })
      setIntelActions((res?.actions ?? []).map((a, idx) => ({
        ...a,
        _key: `${idx}-${a.title}`,
        dueLocal: a.proposedDue ? toLocalInput(a.proposedDue) : '',
      })))
      setIntelMeta({ aiSource: res?.aiSource, model: res?.model, fallbackReason: res?.fallbackReason })
    } catch (err) {
      setIntelError(err.message)
    } finally {
      setIntelBusy(false)
    }
  }

  const saveIntelAsCheckpoint = async (item) => {
    if (!item?.title?.trim()) return
    const fn = actions?.createCommunicationAction ?? ((id, payload) => actions.addCheckpoint(id, { ...payload, requiredForClosure: false }))
    if (await run(() => fn(kase.id, { kind: item.kind || 'other', title: item.title.trim(), due: safeIsoOrNull(item.dueLocal) }))) {
      setIntelActions((list) => list.filter((x) => x._key !== item._key))
      setIntelSavedNote(t('cases.tab.commsSaveCheckpoint'))
    }
  }

  const startTaskDraft = (sourceText) => {
    setTaskDraft(extractTaskDraft(sourceText, kase, teams ?? []))
    setDraftSavedNote('')
  }

  const saveDraftAsCheckpoint = async () => {
    if (!actions?.addCheckpoint || !taskDraft?.title?.trim()) return
    const ok = await run(() => actions.addCheckpoint(kase.id, {
      kind: 'other',
      title: taskDraft.title.trim(),
      due: toIso(taskDraft.deadlineLocal),
      requiredForClosure: false,
    }))
    if (ok) {
      setDraftSavedNote(t('cases.tab.commsSaveCheckpoint'))
      setTaskDraft(null)
    }
  }

  const statusReady = Boolean(waLiveStatus?.outboundConfigured)
  const webhookLive = Boolean(waLiveStatus?.webhookReceiving)
  const canSendNow = Boolean(
    !locked &&
    statusReady &&
    selectedContact?.whatsappEligible &&
    selectedContact?.consentStatus === 'granted' &&
    !selectedContact?.optedOutAt &&
    (sendMode === 'template' ? Boolean(activeTemplate) : Boolean(selectedContact?.windowOpen)) &&
    effectiveBody.trim().length > 0,
  )

  return (
    <div className="pt-stack pt-gap16">
      {/* 1. Authorised Contacts & WhatsApp Cloud API Conversation */}
      <section className="pt-section">
        <div className="pt-row pt-mb12">
          <div>
            <h3 className="pt-h3"><Chat16Regular /> {t('cases.wa.title')}</h3>
            <p className="small muted pt-mt2">{t('cases.wa.sub')}</p>
          </div>
          <div className="pt-inline8">
            <Badge appearance="tint" color={statusReady ? 'success' : 'subtle'}>
              {statusReady ? t('cases.wa.outboundReady') : t('cases.wa.outboundNotConfigured')}
            </Badge>
            <Badge appearance="tint" color={webhookLive ? 'brand' : waLiveStatus?.webhookConfigured ? 'warning' : 'subtle'}>
              {webhookLive ? t('cases.wa.webhookLive') : waLiveStatus?.webhookConfigured ? t('cases.wa.webhookConfiguredOnly') : t('cases.wa.webhookOffline')}
            </Badge>
            {!locked && actions?.createContact && (
              <Button size="small" appearance="secondary" onClick={() => startContactEdit(null)}>
                + {t('cases.wa.addContact')}
              </Button>
            )}
          </div>
        </div>

        {!statusReady && (
          <MessageBar intent="info" className="pt-mb12">
            <MessageBarBody>{t('cases.wa.setupBanner')}</MessageBarBody>
          </MessageBar>
        )}

        {contactsError && <ErrorBar error={contactsError} />}
        {contactsLoading && <Spinner size="tiny" label={t('cases.loading')} />}

        {contacts.length > 0 && (
          <div className="pt-wa-contacts" role="tablist" aria-label={t('cases.wa.contacts')}>
            {contacts.map((c) => {
              const active = selectedContact?.id === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pt-wa-contact-pill${active ? ' is-active' : ''}`}
                  onClick={() => setSelectedContactId(c.id)}
                >
                  <strong>{c.name}</strong>
                  <span className="pt-tag pt-tag-xs pt-tag-neutral">{t(`cases.wa.contactType.${c.contactType || 'resident'}`)}</span>
                  {c.unreadCount > 0 && <span className="pt-count">{c.unreadCount}</span>}
                </button>
              )
            })}
          </div>
        )}

        {selectedContact ? (
          <div className="pt-box pt-mt8 pt-mb12">
            <div className="pt-row">
              <div className="pt-inline8">
                <strong className="pt-fs14">{selectedContact.name}</strong>
                <span className="pt-tag pt-tag-neutral">{revealedPhones[selectedContact.id] || selectedContact.maskedPhone || t('cases.wa.noPhone')}</span>
                {selectedContact.hasPhone && actions?.revealContactPhone && (
                  <button type="button" className="pt-btn pt-ghost" onClick={() => revealPhone(selectedContact.id)}>
                    <Eye16Regular /> {revealedPhones[selectedContact.id] ? t('cases.wa.hidePhone') : t('cases.wa.showPhone')}
                  </button>
                )}
              </div>
              <div className="pt-inline8">
                <Badge appearance="tint" color={selectedContact.consentStatus === 'granted' ? 'success' : selectedContact.consentStatus === 'opted_out' ? 'danger' : 'warning'}>
                  {t(`cases.wa.consent.${selectedContact.consentStatus || 'unknown'}`)}
                </Badge>
                <Badge appearance="tint" color={selectedContact.windowOpen ? 'success' : 'warning'}>
                  {selectedContact.windowOpen ? t('cases.wa.windowOpen') : t('cases.wa.windowClosed')}
                </Badge>
                {!locked && actions?.updateContact && (
                  <button type="button" className="pt-btn pt-ghost" onClick={() => startContactEdit(selectedContact)}>
                    <Edit16Regular /> {t('cases.ws.edit')}
                  </button>
                )}
              </div>
            </div>
            {selectedContact.windowOpenUntil && (
              <p className="small muted pt-mt4 pt-m0">{t('cases.wa.windowUntil', { time: fmtSgDate(selectedContact.windowOpenUntil, locale) })}</p>
            )}
          </div>
        ) : (
          <p className="small muted pt-mb12">{t('cases.wa.noContacts')}</p>
        )}

        {showContactForm && !locked && (
          <form className="pt-box pt-form pt-mb12" onSubmit={saveContact}>
            <h4 className="pt-h4">{editingContactId ? t('cases.wa.editContact') : t('cases.wa.addContact')}</h4>
            <div className="pt-grid2">
              <label className="pt-field"><span className="small muted">{t('cases.wa.contactName')}</span>
                <input className="pt-input" required value={contactForm.name} onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))} />
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.wa.contactTypeLabel')}</span>
                <select className="pt-input" value={contactForm.contactType} onChange={(e) => setContactForm((f) => ({ ...f, contactType: e.target.value }))}>
                  <option value="resident">{t('cases.wa.contactType.resident')}</option>
                  <option value="contractor">{t('cases.wa.contactType.contractor')}</option>
                  <option value="operational">{t('cases.wa.contactType.operational')}</option>
                </select>
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.wa.phoneE164')}</span>
                <input className="pt-input" placeholder="+6591234567" value={contactForm.phone} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))} />
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.wa.consentLabel')}</span>
                <select className="pt-input" value={contactForm.consentStatus} onChange={(e) => setContactForm((f) => ({ ...f, consentStatus: e.target.value }))}>
                  <option value="unknown">{t('cases.wa.consent.unknown')}</option>
                  <option value="granted">{t('cases.wa.consent.granted')}</option>
                  <option value="declined">{t('cases.wa.consent.declined')}</option>
                  <option value="opted_out">{t('cases.wa.consent.opted_out')}</option>
                </select>
              </label>
            </div>
            <label className="small pt-inline8">
              <input type="checkbox" checked={contactForm.whatsappEligible} onChange={(e) => setContactForm((f) => ({ ...f, whatsappEligible: e.target.checked }))} />
              {t('cases.wa.eligibleCheck')}
            </label>
            <div className="pt-actions-end">
              <button type="button" className="pt-btn pt-subtle" onClick={() => setShowContactForm(false)}>{t('cases.common.cancel')}</button>
              <button type="submit" className="pt-btn pt-primary" disabled={contactsLoading || !contactForm.name.trim()}>{t('cases.edit.save')}</button>
            </div>
          </form>
        )}

        {/* Paginated WhatsApp Conversation */}
        {waError && <ErrorBar error={waError} />}
        {waHasMore && (
          <div className="pt-center">
            <Button size="small" appearance="subtle" disabled={waLoading} onClick={() => loadThread(selectedContact.id, { before: waNextBefore, append: true })}>
              {t('cases.wa.loadOlder')}
            </Button>
          </div>
        )}
        <div className="pt-wa-thread" role="log" aria-label={t('cases.wa.thread')}>
          {waLoading && !waMessages.length && <Spinner size="small" label={t('cases.loading')} />}
          {!waLoading && waMessages.length === 0 ? (
            <p className="muted small pt-center pt-m0">{t('cases.wa.noMessages')}</p>
          ) : waMessages.map((m) => {
            const st = WA_STATUS_BADGE[m.status] ?? { color: 'subtle', key: 'cases.wa.status.sent' }
            const selected = selectedWaIds.includes(m.id)
            return (
              <article key={m.id} className={`pt-wa-msg ${m.direction === 'inbound' ? 'is-in' : 'is-out'}`}>
                <div className="pt-row pt-mb4">
                  <label className="small pt-inline8">
                    <input type="checkbox" checked={selected} onChange={() => toggleSelection(setSelectedWaIds, m.id)} />
                    <strong>{m.direction === 'inbound' ? (selectedContact?.name || t('cases.comms.inbound')) : (m.senderLabel || t('cases.comms.outbound'))}</strong>
                  </label>
                  <div className="pt-inline8">
                    <Badge appearance="tint" color={st.color} size="small">{t(st.key)}</Badge>
                    <span className="small muted">{fmtSgDate(m.createdAt, locale)}</span>
                  </div>
                </div>
                <p className="pt-fs14 pt-m0 pt-wa-body">{m.body}</p>
                {m.templateName && <span className="small muted">{t('cases.wa.templateTag', { name: m.templateName })}</span>}
                {m.errorMessage && <p className="small pt-bad pt-mt4 pt-m0">{m.errorMessage}</p>}

                <div className="pt-row pt-mt8">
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
                    <button
                      type="button"
                      className="pt-btn pt-secondary"
                      onClick={() => {
                        if (m.messageMode === 'template' && m.templateName) {
                          setSendMode('template')
                          setTemplateName(m.templateName)
                        } else {
                          setSendMode('freeform')
                          setDraft(m.body || '')
                        }
                        setSendConfirmed(false)
                        setReviewOpen(false)
                        requestIdRef.current = randomRequestId()
                      }}
                    >
                      {t('cases.wa.retryDraft')}
                    </button>
                  )}
                  {m.direction === 'inbound' && !m.acknowledgedAt && !locked && (
                    ackId === m.id ? (
                      <div className="pt-inline8">
                        <input className="pt-input" placeholder={t('cases.wa.ackPlaceholder')} value={ackNote} onChange={(e) => setAckNote(e.target.value)} />
                        <button type="button" className="pt-btn pt-primary" onClick={() => submitAck(m.id)}>{t('cases.wa.ackConfirm')}</button>
                        <button type="button" className="pt-btn pt-subtle" onClick={() => setAckId(null)}>{t('cases.common.cancel')}</button>
                      </div>
                    ) : (
                      <button type="button" className="pt-btn pt-secondary" onClick={() => setAckId(m.id)}>
                        <Checkmark12Regular /> {t('cases.wa.ackBtn')}
                      </button>
                    )
                  )}
                  {m.acknowledgedAt && (
                    <span className="small pt-ok"><Checkmark12Regular /> {t('cases.wa.ackedAt', { time: fmtSgDate(m.acknowledgedAt, locale) })}</span>
                  )}
                </div>
              </article>
            )
          })}
        </div>

        {/* AI-Assisted Reply Composer + Human Confirmation */}
        {!locked && (
          <div className="pt-box pt-mt12 pt-form">
            <div className="pt-row">
              <h4 className="pt-h4"><Sparkle16Regular /> {t('cases.tab.commsDraftTitle')}</h4>
              <div className="pt-inline8">
                <select className="pt-input pt-w-auto" aria-label={t('cases.wa.mode')} value={sendMode} onChange={(e) => setSendMode(e.target.value)}>
                  <option value="freeform" disabled={selectedContact ? !selectedContact.windowOpen : false}>{t('cases.wa.modeFreeform')}</option>
                  <option value="template">{t('cases.wa.modeTemplate')}</option>
                </select>
                <select className="pt-input pt-w-auto" aria-label={t('cases.wa.tone')} value={tone} onChange={(e) => setTone(e.target.value)}>
                  <option value="professional">{t('cases.wa.tone.professional')}</option>
                  <option value="friendly">{t('cases.wa.tone.friendly')}</option>
                  <option value="concise">{t('cases.wa.tone.concise')}</option>
                  <option value="empathetic">{t('cases.wa.tone.empathetic')}</option>
                </select>
                <select className="pt-input pt-w-auto" aria-label={t('cases.wa.lang')} value={draftLang} onChange={(e) => setDraftLang(e.target.value)}>
                  <option value="en">English</option>
                  <option value="zh">中文</option>
                  <option value="ms">Bahasa Melayu</option>
                  <option value="ta">தமிழ்</option>
                </select>
              </div>
            </div>

            {selectedContact && !selectedContact.windowOpen && sendMode === 'freeform' && (
              <MessageBar intent="warning">
                <MessageBarBody>{t('cases.wa.windowClosedHint')}</MessageBarBody>
              </MessageBar>
            )}

            {sendMode === 'template' ? (
              <div className="pt-form">
                {templatesConfigured && templates.length > 0 ? (
                  <>
                    <label className="pt-field"><span className="small muted">{t('cases.wa.templatePick')}</span>
                      <select className="pt-input" value={templateName} onChange={(e) => setTemplateName(e.target.value)}>
                        {templates.map((tp) => <option key={`${tp.name}-${tp.language}`} value={tp.name}>{tp.name} ({tp.language})</option>)}
                      </select>
                    </label>
                    {activeTemplate && Array.from({ length: activeTemplate.variableCount || 0 }, (_, idx) => (
                      <label key={idx} className="pt-field"><span className="small muted">{`{{${idx + 1}}}`}</span>
                        <input className="pt-input" value={templateVars[idx] ?? ''} onChange={(e) => setTemplateVars((v) => { const n = [...v]; n[idx] = e.target.value; return n })} />
                      </label>
                    ))}
                    {activeTemplate && <div className="pt-section small">{effectiveBody}</div>}
                  </>
                ) : (
                  <p className="small muted pt-m0">{t('cases.wa.noTemplates')}</p>
                )}
              </div>
            ) : (
              <>
                <div className="pt-inline8">
                  <input
                    className="pt-input"
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    placeholder={t('cases.wa.instructionPlaceholder')}
                    aria-label={t('cases.wa.instructionPlaceholder')}
                  />
                  {actions?.draftWhatsAppReply && (
                    <>
                      <button type="button" className="pt-btn pt-secondary" disabled={draftBusy} onClick={() => runAiDraft('generate')}>
                        <Sparkle12Regular /> {draftBusy ? t('cases.wa.drafting') : t('cases.wa.generateReply')}
                      </button>
                      <button type="button" className="pt-btn pt-subtle" disabled={draftBusy || !draft.trim()} onClick={() => runAiDraft('rewrite')}>
                        {t('cases.wa.rewrite')}
                      </button>
                      <button type="button" className="pt-btn pt-subtle" disabled={draftBusy || !draft.trim()} onClick={() => runAiDraft('translate')}>
                        {t('cases.wa.translate')}
                      </button>
                    </>
                  )}
                </div>
                <textarea
                  className="pt-input"
                  rows={4}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={t('cases.wa.draftLabel')}
                  placeholder={t('cases.wa.draftPlaceholder')}
                />
              </>
            )}

            {draftError && <ErrorBar error={draftError} />}
            {draftMeta && (
              <div className="pt-box small">
                <div className="pt-row">
                  <Badge appearance="tint" color={draftMeta.aiSource === 'groq' ? 'brand' : 'subtle'}>
                    {draftMeta.aiSource === 'groq' ? `${t('cases.tab.briefSourceAi')} (${draftMeta.model || 'Groq'})` : t('cases.tab.briefSourceRule')}
                  </Badge>
                  {(privacyPreview || actions?.getWhatsAppDraftContext) && (
                    <button type="button" className="pt-btn pt-ghost" onClick={loadPrivacyPreview}>
                      {showPreview ? t('cases.wa.hidePreview') : t('cases.wa.showPreview')}
                    </button>
                  )}
                </div>
                {draftMeta.fallbackReason && <p className="muted pt-mt4 pt-m0">{draftMeta.fallbackReason}</p>}
                {(draftMeta.cautions ?? []).map((c, i) => <p key={i} className="pt-warn pt-mt4 pt-m0">• {c}</p>)}
                {showPreview && privacyPreview && (
                  <div className="pt-mt8">
                    <strong>{t('cases.wa.previewIncluded')}:</strong>
                    <ul className="pt-ul pt-mt2">{privacyPreview.fieldsIncluded.map((x) => <li key={x}>{x}</li>)}</ul>
                    <strong>{t('cases.wa.previewExcluded')}:</strong>
                    <ul className="pt-ul pt-mt2">{privacyPreview.exclusionsEnforced.map((x) => <li key={x}>{x}</li>)}</ul>
                  </div>
                )}
              </div>
            )}

            {sendError && <ErrorBar error={sendError} />}
            {sendNotice && <MessageBar intent="success"><MessageBarBody>{sendNotice}</MessageBarBody></MessageBar>}

            <div className="pt-row">
              <div className="pt-inline8">
                <button type="button" className="pt-btn pt-subtle" disabled={!effectiveBody} onClick={() => copy(effectiveBody)}>
                  <Copy16Regular /> {t('cases.wa.copy')}
                </button>
                {actions?.getWhatsAppDraftContext && !draftMeta && (
                  <button type="button" className="pt-btn pt-ghost" onClick={loadPrivacyPreview}>
                    {t('cases.wa.showPreview')}
                  </button>
                )}
              </div>
              {actions?.sendWhatsAppMessage && (
                <button type="button" className="pt-btn pt-primary" disabled={!canSendNow || sendBusy} onClick={() => setReviewOpen(true)}>
                  <Send16Regular /> {t('cases.wa.reviewSend')}
                </button>
              )}
            </div>

            {reviewOpen && selectedContact && (
              <div className="pt-section pt-section-warn pt-form">
                <strong>{t('cases.wa.confirmTitle')}</strong>
                <p className="small pt-m0">
                  {t('cases.wa.confirmRecipient')}: <strong>{selectedContact.name}</strong> ({selectedContact.maskedPhone || '—'}) · {sendMode === 'template' ? templateName : t('cases.wa.modeFreeform')}
                </p>
                <div className="pt-box small">{effectiveBody}</div>
                <label className="small pt-inline8">
                  <input type="checkbox" checked={sendConfirmed} onChange={(e) => setSendConfirmed(e.target.checked)} />
                  {t('cases.wa.confirmCheck')}
                </label>
                <div className="pt-actions-end">
                  <button type="button" className="pt-btn pt-subtle" onClick={() => setReviewOpen(false)}>{t('cases.common.cancel')}</button>
                  <button type="button" className="pt-btn pt-primary" disabled={!sendConfirmed || sendBusy} onClick={sendViaWhatsApp}>
                    <Send16Regular /> {sendBusy ? t('cases.wa.sendingNow') : t('cases.wa.confirmSendNow')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Communication Intelligence & Message-to-Action Extraction */}
      <section className="pt-section">
        <div className="pt-row pt-mb8">
          <div>
            <h4 className="pt-h4"><Sparkle16Regular /> {t('cases.tab.commsDraftTask')}</h4>
            <p className="small muted pt-mt2">{t('cases.tab.commsDraftTaskSub')}</p>
          </div>
          {actions?.analyzeCommunications && (
            <button
              type="button"
              className="pt-btn pt-secondary"
              disabled={intelBusy || (selectedWaIds.length === 0 && selectedLogIds.length === 0)}
              onClick={runIntelligence}
            >
              <Sparkle12Regular /> {intelBusy ? t('cases.wa.analyzing') : t('cases.wa.analyzeSelected', { n: selectedWaIds.length + selectedLogIds.length })}
            </button>
          )}
        </div>
        {intelError && <ErrorBar error={intelError} />}
        {intelSavedNote && <p className="small pt-ok pt-mb8">{intelSavedNote}</p>}
        {intelActions.length > 0 && (
          <div className="pt-list10 pt-mb12">
            {intelMeta?.fallbackReason && <p className="small muted pt-m0">{intelMeta.fallbackReason}</p>}
            {intelActions.map((item) => (
              <div key={item._key} className="pt-box pt-form">
                <div className="pt-row">
                  <strong>{item.title}</strong>
                  <Badge appearance="tint" color="informative" size="small">{item.kind}</Badge>
                </div>
                {item.commitment && <p className="small pt-m0">{item.commitment}</p>}
                <div className="pt-grid2 small muted">
                  <span><strong>{t('cases.wa.intelParty')}:</strong> {item.responsibleParty || '—'}</span>
                  <span><strong>{t('cases.wa.intelRefs')}:</strong> {(item.sourceRefs ?? []).join(', ') || '—'}</span>
                </div>
                {item.uncertainty && <p className="small pt-warn pt-m0">{t('cases.wa.intelUncertainty')}: {item.uncertainty}</p>}
                <div className="pt-grid2">
                  <label className="pt-field"><span className="small muted">{t('cases.create.f.title')}</span>
                    <input className="pt-input" value={item.title} onChange={(e) => setIntelActions((xs) => xs.map((x) => (x._key === item._key ? { ...x, title: e.target.value } : x)))} />
                  </label>
                  <label className="pt-field"><span className="small muted">{t('cases.create.f.deadline')}</span>
                    <input type="datetime-local" className="pt-input" value={item.dueLocal} onChange={(e) => setIntelActions((xs) => xs.map((x) => (x._key === item._key ? { ...x, dueLocal: e.target.value } : x)))} />
                  </label>
                </div>
                <div className="pt-actions-end">
                  <button type="button" className="pt-btn pt-subtle" onClick={() => setIntelActions((xs) => xs.filter((x) => x._key !== item._key))}>{t('cases.common.cancel')}</button>
                  {!locked && (actions?.createCommunicationAction || actions?.addCheckpoint) && (
                    <button type="button" className="pt-btn pt-primary" disabled={busy || !item.title.trim()} onClick={() => saveIntelAsCheckpoint(item)}>
                      {t('cases.tab.commsSaveCheckpoint')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <textarea className="pt-input" rows={2} value={taskInput} onChange={(e) => setTaskInput(e.target.value)} aria-label={t('cases.tab.commsDraftTask')} placeholder={t('cases.wa.taskExtractPlaceholder')} />
        <div className="pt-actions-end pt-mt8">
          <button type="button" className="pt-btn pt-secondary" disabled={!taskInput.trim() && comms.length === 0 && waMessages.length === 0} onClick={() => startTaskDraft(taskInput || comms[0]?.summary || waMessages.at(-1)?.body || '')}>
            {t('cases.tab.commsExtract')}
          </button>
        </div>
        {draftSavedNote && <p className="small pt-ok pt-mt8">{draftSavedNote}</p>}
        {taskDraft && (
          <div className="pt-box pt-mt8 pt-form">
            <div className="pt-grid2">
              <label className="pt-field"><span className="small muted">{t('cases.create.f.title')}</span>
                <input className="pt-input" value={taskDraft.title} onChange={(e) => setTaskDraft((d) => ({ ...d, title: e.target.value }))} />
              </label>
              <label className="pt-field"><span className="small muted">{t('cases.create.f.deadline')}</span>
                <input type="datetime-local" className="pt-input" value={taskDraft.deadlineLocal} onChange={(e) => setTaskDraft((d) => ({ ...d, deadlineLocal: e.target.value }))} />
              </label>
              {(teams ?? []).length > 0 && (
                <>
                  <label className="pt-field"><span className="small muted">{t('cases.create.f.team')}</span>
                    <select className="pt-input" value={taskDraft.teamId} onChange={(e) => {
                      const nextTeam = teams.find((x) => x.id === e.target.value)
                      setTaskDraft((d) => ({ ...d, teamId: e.target.value, ownerId: nextTeam?.officers?.[0]?.id ?? '' }))
                    }}>
                      {teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                    </select>
                  </label>
                  <label className="pt-field"><span className="small muted">{t('cases.create.f.officer')}</span>
                    <select className="pt-input" value={taskDraft.ownerId} onChange={(e) => setTaskDraft((d) => ({ ...d, ownerId: e.target.value }))}>
                      {(selectedTeam?.officers ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </label>
                </>
              )}
            </div>
            {!tasksApiReady && <p className="small muted pt-m0">{t('cases.tasksUnavailable')}</p>}
            <div className="pt-actions-end">
              <button type="button" className="pt-btn pt-subtle" onClick={() => setTaskDraft(null)}>{t('cases.common.cancel')}</button>
              {!locked && actions?.addCheckpoint && (
                <button type="button" className="pt-btn pt-secondary" disabled={busy || !taskDraft.title.trim()} onClick={saveDraftAsCheckpoint}>
                  {t('cases.tab.commsSaveCheckpoint')}
                </button>
              )}
              <button type="button" className="pt-btn pt-primary" disabled={!tasksApiReady} title={!tasksApiReady ? t('cases.tasksUnavailable') : undefined}>
                {t('cases.tab.commsSavePlanner')}
              </button>
            </div>
            <ErrorBar error={error} />
          </div>
        )}
      </section>

      {/* 3. Manual Communication Records & Outstanding Commitments */}
      <section className="pt-section">
        <div className="pt-row pt-mb12">
          <div>
            <h3 className="pt-h3">{t('cases.tab.commsTitle')}</h3>
            <p className="small muted pt-mt2">{t('cases.tab.commsSub')}</p>
          </div>
          {!locked && (
            <button type="button" className="pt-btn pt-primary" onClick={() => setShowLog((v) => !v)}>
              <Add12Regular /> {t('cases.comms.log')}
            </button>
          )}
        </div>

        <div className="pt-filter-tabs pt-mb12" role="group" aria-label={t('cases.comms.filterByChannel')}>
          {[['all', t('cases.comms.allChannels'), comms.length], ...channels.map((ch) => [ch, ch, comms.filter((m) => channelKey(m.channel) === ch).length])].map(([key, label, n]) => (
            <button key={key} type="button" className={`pt-filter-tab ${filter === key ? 'is-active' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <span className="pt-count">{n}</span>
            </button>
          ))}
        </div>

        {showLog && !locked && (
          <div className="pt-box pt-mb12">
            <h4 className="pt-h4 pt-mb10">{t('cases.comms.log')}</h4>
            <form className="pt-form" onSubmit={submitManualLog}>
              <div className="pt-grid2">
                <label className="pt-field"><span className="small muted">{t('cases.comms.channel')}</span>
                  <select className="pt-input" value={form.channel} onChange={set('channel')}>{COMM_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.comms.direction')}</span>
                  <select className="pt-input" value={form.direction} onChange={set('direction')}>
                    <option value="outbound">{t('cases.comms.outbound')}</option><option value="inbound">{t('cases.comms.inbound')}</option>
                  </select>
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.comms.party')}</span>
                  <input className="pt-input" value={form.party} onChange={set('party')} required />
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.tab.commsOutcome')}</span>
                  <select className="pt-input" value={form.outcome} onChange={set('outcome')}>
                    {COMM_OUTCOMES.map((o) => <option key={o} value={o}>{o || '—'}</option>)}
                  </select>
                </label>
              </div>
              <label className="pt-field"><span className="small muted">{t('cases.comms.summary')}</span>
                <textarea className="pt-input" rows={2} required value={form.summary} onChange={set('summary')} />
              </label>
              <div className="pt-grid2">
                <label className="pt-field"><span className="small muted">{t('cases.tab.commsCommitment')}</span>
                  <input className="pt-input" value={form.followUpCommitment} onChange={set('followUpCommitment')} maxLength={200} />
                </label>
                <label className="pt-field"><span className="small muted">{t('cases.tab.commsCommitDue')}</span>
                  <input type="datetime-local" className="pt-input" value={form.followUpDue} onChange={set('followUpDue')} />
                </label>
              </div>
              {form.followUpCommitment.trim() && (
                <label className="small"><input type="checkbox" checked={form.createFollowUpCheckpoint} onChange={set('createFollowUpCheckpoint')} /> {t('cases.tab.commsAddCp')}</label>
              )}
              {pendingCps.length > 0 && (
                <label className="pt-field"><span className="small muted">{t('cases.tab.commsResolveCp')}</span>
                  <select className="pt-input" value={form.resolveCheckpointId} onChange={set('resolveCheckpointId')}>
                    <option value="">—</option>
                    {pendingCps.map((cp) => <option key={cp.id} value={cp.id}>{cp.title}</option>)}
                  </select>
                </label>
              )}
              <div className="pt-actions-end">
                <button type="button" className="pt-btn pt-subtle" onClick={() => setShowLog(false)}>{t('cases.common.cancel')}</button>
                <button type="submit" className="pt-btn pt-primary" disabled={busy || !form.party.trim() || !form.summary.trim()}>{t('cases.comms.save')}</button>
              </div>
              <ErrorBar error={error} />
            </form>
          </div>
        )}

        <div className="pt-list10">
          {shown.length === 0 ? <p className="muted small pt-center">{t('cases.noComms')}</p> : shown.map((m) => (
            <div key={m.id} className="pt-comm">
              <div className="pt-row">
                <div className="pt-inline8">
                  <input type="checkbox" checked={selectedLogIds.includes(String(m.id))} onChange={() => toggleSelection(setSelectedLogIds, String(m.id))} aria-label={t('cases.wa.selectLog')} />
                  <span className="pt-tag pt-tag-neutral pt-bold6">{m.channel}</span>
                  <strong className="pt-fs13">{m.party}</strong>
                  {m.outcome && <span className="pt-tag pt-tag-brand">{m.outcome}</span>}
                </div>
                <span className="small muted pt-fs12">{fmtSgDate(m.at, locale)}</span>
              </div>
              <p className="pt-fs13 pt-m0">{m.summary}</p>
              {m.followUpCommitment && (
                <p className="small muted pt-m0"><strong>{t('cases.tab.commsCommitment')}:</strong> {m.followUpCommitment}{m.followUpDue ? ` (${fmtSgDate(m.followUpDue, locale)})` : ''}</p>
              )}
              <div className="pt-comm-foot muted">
                <span>{t('cases.comms.direction')}: <em>{m.direction === 'inbound' ? t('cases.comms.inbound') : t('cases.comms.outbound')}</em></span>
                {!locked && (
                  <button type="button" className="pt-btn pt-ghost" onClick={() => startTaskDraft(m.summary)}>
                    <Sparkle12Regular /> {t('cases.tab.commsExtract')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function briefText(kase, b, summaryText, priorityAssessment, risks, recs) {
  return [
    `${kase.number} — ${kase.title}`, '',
    ...(summaryText ? ['AI Operational Summary:', summaryText, ''] : []),
    ...(priorityAssessment?.rationale ? [`Priority (${priorityAssessment.level}): ${priorityAssessment.rationale}`, ''] : []),
    ...(risks.length ? ['Risk & Bottleneck Watch:', ...risks.map((x) => `- ${x}`), ''] : []),
    b.summary, '',
    'Explainable Recommended Actions:',
    ...recs.map((r) => `- ${r.action}${r.why ? ` | Why: ${r.why}` : ''}${r.basedOn ? ` | Based on: ${r.basedOn}` : ''}${r.impact ? ` | Unlocks: ${r.impact}` : ''}`),
    '',
    'Work completed:', ...b.completed.map((x) => `- ${x}`), '',
    'Outstanding:', ...b.outstanding.map((x) => `- ${x}`),
  ].join('\n')
}

export function BriefTab({ kase, now, officerName, onTab, onInspect, actions }) {
  const t = useT()
  const locale = useLocale()
  const language = locale.slice(0, 2)
  const b = caseBrief(kase, now)
  const r = closureReadiness(kase)
  const findings = detectFollowUps(kase, now)
  const blockers = activeBlockers(kase)
  const allCheckpoints = activeCheckpoints(kase)
  const done = allCheckpoints.filter((cp) => cp.completed)
  const openCpCount = allCheckpoints.length - done.length
  const evs = activeEvidence(kase)
  const evGapCount = evs.filter((e) => e.status !== 'verified').length
  const stage = caseStage(kase)
  const fallbackSummary = caseDeterministicSummary(kase, now)
  const localRecs = caseRecommendations(kase, now)

  const [refreshTick, setRefreshTick] = useState(0)
  const [aiState, setAiState] = useState(null)
  const briefKey = `${kase.id}:${kase.version ?? 1}:${language}:${refreshTick}`

  useEffect(() => {
    if (!actions?.generateBrief) return
    let active = true
    actions.generateBrief(kase.id, language).then(
      (res) => { if (active) setAiState({ key: briefKey, res, err: null }) },
      (err) => { if (active) setAiState({ key: briefKey, res: null, err }) },
    )
    return () => { active = false }
  }, [actions, briefKey, kase.id, language])

  const currentAi = aiState?.key === briefKey ? aiState : null
  const loadingAi = Boolean(actions?.generateBrief) && !currentAi
  const aiBrief = currentAi?.res ?? null
  const apiError = currentAi?.err ?? null
  const isGroq = aiBrief?.aiSource === 'groq'
  const summaryText = aiBrief?.aiSummary || aiBrief?.deterministicSummary || fallbackSummary
  const priorityAssessment = aiBrief?.aiPriority || aiBrief?.deterministicPriority || casePriorityAssessment(kase, now)
  const risks = aiBrief?.aiRisks?.length ? aiBrief.aiRisks : (aiBrief?.deterministicRisks?.length ? aiBrief.deterministicRisks : caseRiskSignals(kase, now))

  const hasAiRecs = isGroq && Array.isArray(aiBrief?.aiRecommendations) && aiBrief.aiRecommendations.length > 0
  const normalizeRec = (item, fallbackSource = 'rule') => {
    if (!item) return null
    if (typeof item === 'string') {
      const text = item.trim()
      return text ? { action: text, why: 'Derived from case rules & closure readiness.', basedOn: null, impact: null, priority: 'normal', tab: null, source: fallbackSource } : null
    }
    const action = String(item.action || '').trim()
    if (!action) return null
    return {
      action,
      why: String(item.why || item.reason || '').trim(),
      basedOn: String(item.basedOn || '').trim() || null,
      impact: String(item.impact || '').trim() || null,
      priority: item.priority || 'normal',
      tab: item.tab || null,
      source: item.source || fallbackSource,
    }
  }

  const mergedRecs = []
  const seenActions = new Set()
  const pushUniqueRec = (rec) => {
    if (!rec) return
    const key = rec.action.slice(0, 28).toLowerCase()
    if (seenActions.has(key)) return
    seenActions.add(key)
    mergedRecs.push(rec)
  }

  if (hasAiRecs) {
    for (const item of aiBrief.aiRecommendations) pushUniqueRec(normalizeRec(item, 'groq'))
    const coveredTabs = new Set(mergedRecs.map((x) => x.tab).filter(Boolean))
    for (const item of localRecs) {
      if (mergedRecs.length >= 6) break
      if (!item.tab || !coveredTabs.has(item.tab)) pushUniqueRec(normalizeRec(item, 'rule'))
    }
  } else {
    for (const item of localRecs) pushUniqueRec(normalizeRec(item, 'rule'))
    if (Array.isArray(aiBrief?.recommendations)) {
      for (const item of aiBrief.recommendations) pushUniqueRec(normalizeRec(item, 'rule'))
    }
  }

  const tabLabel = (tab) => ({
    timeline: t('cases.d.timeline'),
    followUps: t('cases.d.followUps'),
    blockers: t('cases.d.blockers'),
    closure: t('cases.d.closure'),
    evidence: t('cases.d.evidence'),
    history: t('cases.d.history'),
    comms: t('cases.d.comms'),
  }[tab] || tab)

  const priorityTag = {
    immediate: { label: t('cases.tab.briefPriorityImmediate'), cls: 'pt-tag-bad', box: 'pt-ai-priority-immediate' },
    high: { label: t('cases.tab.briefPriorityHigh'), cls: 'pt-tag-warn', box: 'pt-ai-priority-high' },
    moderate: { label: t('cases.tab.briefPriorityModerate'), cls: 'pt-tag-brand', box: 'pt-ai-priority-moderate' },
    low: { label: t('cases.tab.briefPriorityLow'), cls: 'pt-tag-ok', box: '' },
  }[priorityAssessment?.level] ?? { label: t('cases.tab.briefPriorityModerate'), cls: 'pt-tag-brand', box: 'pt-ai-priority-moderate' }

  const recBadgeCls = (p) => (p === 'critical' ? 'pt-tag-bad' : p === 'high' ? 'pt-tag-warn' : 'pt-tag-neutral')
  const missingList = [...new Set([...(b.missing ?? []), ...(aiBrief?.missingInfo ?? [])])]
  const isOverdue = Boolean(kase.deadline && new Date(kase.deadline) < now && stage !== 'closed')

  return (
    <div className="pt-stack pt-gap16">
      <div className="pt-row pt-brief-bar">
        <div className="pt-inline8">
          <span className={`pt-tag ${isGroq ? 'pt-tag-brand' : 'pt-tag-neutral'}`}>
            <Sparkle12Regular /> {isGroq ? t('cases.tab.briefAiTitle') : t('cases.tab.briefFallback')}
          </span>
          {loadingAi && <Spinner size="tiny" label={t('cases.tab.briefLoading')} />}
        </div>
        <div className="pt-inline8">
          {actions?.generateBrief && (
            <button type="button" className="pt-btn pt-secondary" disabled={loadingAi} onClick={() => setRefreshTick((x) => x + 1)}>
              <ArrowCounterclockwise16Regular /> {t('cases.tab.briefRefresh')}
            </button>
          )}
          <button type="button" className="pt-btn pt-secondary" onClick={() => copy(briefText(kase, b, summaryText, priorityAssessment, risks, mergedRecs))}><Copy16Regular /> Copy</button>
        </div>
      </div>

      <div className="pt-ai-hero">
        <div className="pt-ai-case-strip">
          <div>
            <div className="pt-inline8 pt-mb4">
              <span className="pt-case-no">{kase.number}</span>
              <StageBadge stage={stage} />
              <UrgencyBadge urgency={kase.urgency} />
              <Countdown due={kase.deadline} now={now} />
            </div>
            <h3 className="pt-brief-title">{kase.title}</h3>
            <p className="small muted pt-m0">{[kase.category, [kase.estate, kase.block, kase.unit].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="pt-ai-meta-grid">
            <div className="pt-ai-meta-cell">
              <span className="pt-ai-meta-label">{t('cases.ws.assigned')}</span>
              <span className="pt-ai-meta-val">{officerName(kase.ownerId)}{kase.estate ? ` · ${kase.estate}` : ''}</span>
            </div>
            <div className="pt-ai-meta-cell">
              <span className="pt-ai-meta-label">{t('cases.responseDueLabel')}</span>
              <span className={`pt-ai-meta-val${isOverdue ? ' pt-ai-meta-overdue' : ''}`}>{kase.deadline ? fmtSgDate(kase.deadline, locale) : t('cases.brief.none')}</span>
            </div>
            <div className="pt-ai-meta-cell">
              <span className="pt-ai-meta-label">{t('cases.followUpDueLabel')}</span>
              <span className="pt-ai-meta-val">{kase.followUpDue ? fmtSgDate(kase.followUpDue, locale) : t('cases.brief.none')}</span>
            </div>
            <div className="pt-ai-meta-cell">
              <span className="pt-ai-meta-label">{t('cases.d.closure')}</span>
              <span className="pt-ai-meta-val">{r.ready ? t('cases.ws.ready') : `${r.items.length} open`}</span>
            </div>
          </div>
        </div>

        <div className={`pt-ai-triage ${priorityTag.box}`}>
          <div className="pt-row">
            <div className="pt-inline8">
              <span className={`pt-tag ${priorityTag.cls} pt-bold`}>{priorityTag.label}</span>
              <strong className="pt-fs13">{t('cases.tab.briefPriorityTitle')}</strong>
            </div>
          </div>
          <p className="pt-fs14 pt-fg2 pt-m0">{summaryText}</p>
          {priorityAssessment?.rationale && priorityAssessment.rationale.toLowerCase().slice(0, 24) !== summaryText.toLowerCase().slice(0, 24) && (
            <p className="small muted pt-m0">{priorityAssessment.rationale}</p>
          )}
          {!loadingAi && !aiBrief?.aiSummary && (apiError || aiBrief?.fallbackReason) && (
            <p className="small muted pt-m0">{aiBrief?.fallbackReason || t('cases.tab.briefApiFallback')}</p>
          )}
        </div>

        <div className="pt-ai-tiles">
          <button type="button" className={`pt-ai-tile${blockers.length ? ' is-alert' : ''}`} onClick={() => onTab('blockers')}>
            <span className="pt-ai-tile-label">{t('cases.d.blockers')}</span>
            <span className="pt-ai-tile-val">{blockers.length}</span>
          </button>
          <button type="button" className={`pt-ai-tile${openCpCount ? ' is-alert' : ''}`} onClick={() => onTab('closure')}>
            <span className="pt-ai-tile-label">{t('cases.d.closure')}</span>
            <span className="pt-ai-tile-val">{done.length} / {allCheckpoints.length}</span>
          </button>
          <button type="button" className={`pt-ai-tile${evGapCount ? ' is-alert' : ''}`} onClick={() => onTab('evidence')}>
            <span className="pt-ai-tile-label">{t('cases.d.evidence')}</span>
            <span className="pt-ai-tile-val">{evGapCount ? `${evGapCount} pending` : `${evs.length} OK`}</span>
          </button>
          <button type="button" className={`pt-ai-tile${findings.length ? ' is-alert' : ''}`} onClick={() => onTab('followUps')}>
            <span className="pt-ai-tile-label">{t('cases.d.followUps')}</span>
            <span className="pt-ai-tile-val">{findings.length}</span>
          </button>
        </div>
      </div>

      <div className="pt-section">
        <div className="pt-row pt-mb4">
          <h4 className="pt-h4">
            <Sparkle12Regular /> {t('cases.tab.briefRecs')}
            <span className="pt-tag pt-tag-brand pt-bold">{mergedRecs.length}</span>
            <span className={`pt-tag ${hasAiRecs ? 'pt-tag-brand' : 'pt-tag-neutral'}`}>
              {hasAiRecs ? t('cases.tab.briefSourceAi') : t('cases.tab.briefSourceRule')}
            </span>
          </h4>
        </div>
        <p className="small muted pt-m0 pt-mb12">{t('cases.tab.briefRecsSub')}</p>
        {mergedRecs.length === 0 ? <p className="small muted pt-m0">{t('cases.brief.none')}</p> : (
          <div className="pt-list10">
            {mergedRecs.map((rec, i) => (
              <div key={`${rec.action}:${i}`} className={`pt-ai-rec ${rec.priority === 'critical' ? 'pt-ai-rec-critical' : rec.priority === 'high' ? 'pt-ai-rec-high' : ''}`}>
                <div className="pt-ai-rec-head">
                  <div className="pt-ai-rec-main">
                    <span className="pt-num">{i + 1}</span>
                    <div className="pt-ai-rec-title-row">
                      <span className="pt-ai-rec-title">{rec.action}</span>
                      <span className={`pt-tag pt-tag-cap ${recBadgeCls(rec.priority)}`}>{rec.priority}</span>
                      {hasAiRecs && rec.source !== 'groq' && (
                        <span className="pt-tag pt-tag-neutral">{t('cases.tab.briefSourceRule')}</span>
                      )}
                    </div>
                  </div>
                  {rec.tab && (
                    <button type="button" className="pt-btn pt-secondary pt-nowrap" onClick={() => onTab(rec.tab)}>
                      {t('cases.tab.briefOpenAction', { tab: tabLabel(rec.tab) })} <ArrowRight16Regular />
                    </button>
                  )}
                </div>
                {(rec.why || rec.basedOn || rec.impact) && (
                  <div className="pt-ai-explain">
                    {rec.why && (
                      <div className="pt-ai-explain-row">
                        <span className="pt-ai-explain-label">{t('cases.tab.briefWhy')}</span>
                        <span className="pt-ai-explain-val">{rec.why}</span>
                      </div>
                    )}
                    {rec.basedOn && (
                      <div className="pt-ai-explain-row">
                        <span className="pt-ai-explain-label">{t('cases.tab.briefBasedOn')}</span>
                        <span className="pt-ai-explain-val">{rec.basedOn}</span>
                      </div>
                    )}
                    {rec.impact && (
                      <div className="pt-ai-explain-row">
                        <span className="pt-ai-explain-label">{t('cases.tab.briefImpact')}</span>
                        <span className="pt-ai-explain-val">{rec.impact}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pt-ai-ground">
        <div className="pt-row">
          <div>
            <h4 className="pt-h4">{t('cases.tab.briefSignalsTitle')}</h4>
            <p className="small muted pt-mt4 pt-m0">{t('cases.tab.briefSignalsSub')}</p>
          </div>
          {findings.length > 0 ? (
            <button type="button" className="pt-btn pt-secondary pt-nowrap" onClick={() => onTab('followUps')}>
              <TargetArrow16Regular /> {findings.length} {t('cases.d.followUps')} →
            </button>
          ) : (
            <span className="pt-tag pt-tag-ok">0 {t('cases.d.followUps')}</span>
          )}
        </div>

        <div className="pt-ai-ground-grid">
          <div className={`pt-section ${risks.length || missingList.length ? 'pt-section-warn' : ''}`}>
            <div className="pt-row pt-mb8">
              <h4 className="pt-h4"><Warning16Regular /> {t('cases.tab.briefRisks')}</h4>
              {risks.length + missingList.length > 0 && <span className="pt-tag pt-tag-warn pt-bold">{risks.length + missingList.length}</span>}
            </div>
            {risks.length === 0 && missingList.length === 0 ? <p className="small muted pt-m0">{t('cases.tab.briefRisksEmpty')}</p> : (
              <ul className="case-bullets small pt-m0">
                {risks.map((x) => <li key={`r:${x}`}>{x}</li>)}
                {missingList.map((m) => <li key={`m:${m}`}>{m}</li>)}
              </ul>
            )}
          </div>

          <div className="pt-section">
            <div className="pt-row pt-mb8">
              <h4 className="pt-h4"><Info16Regular /> {t('cases.tab.briefFacts')}</h4>
              <span className={`pt-tag ${r.ready ? 'pt-tag-ok' : 'pt-tag-warn'} pt-bold`}>{r.ready ? t('cases.ws.ready') : `${r.items.length} left`}</span>
            </div>
            <p className="pt-fs13 pt-fg2 pt-m0">{b.summary}</p>
            {aiBrief?.recordedFacts?.length > 0 && (
              <ul className="case-bullets small pt-mt8">{aiBrief.recordedFacts.map((f) => <li key={f}>{f}</li>)}</ul>
            )}
            <div className="pt-mt8">
              <strong className="pt-fs12">{t('cases.brief.done')} ({done.length})</strong>
              {done.length === 0 ? <p className="small muted pt-m0">{t('cases.brief.none')}</p> : (
                <ul className="pt-ul pt-mt4">
                  {done.map((cp) => (
                    <li key={cp.id} className="pt-work">
                      <div className="pt-inline8"><span className="pt-ok"><Checkmark16Regular /></span><strong>{cp.title}</strong></div>
                      <span className="pt-tag pt-tag-ok">{cp.completedAt ? fmtSgDate(cp.completedAt, locale) : t('cases.done')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {findings.length > 0 && (
          <div className="pt-section pt-section-warn">
            <div className="pt-row pt-mb10">
              <h4 className="pt-h4"><TargetArrow16Regular /> {t('cases.tab.briefCalc')} ({findings.length})</h4>
              <button type="button" className="pt-btn pt-ghost" onClick={() => onTab('followUps')}>{t('cases.d.followUps')} →</button>
            </div>
            <ul className="pt-ul">
              {findings.map((f) => {
                const x = explainFinding(kase, f)
                return (
                  <li key={f.id} className="pt-loose">
                    <div className="pt-row"><strong className="pt-fs13">{x.ruleName}</strong><span className="pt-tag pt-tag-bad pt-bold6">{x.ruleCode}</span></div>
                    <p className="small pt-fg2 pt-loose-why">{x.explanation}</p>
                    <div className="pt-row pt-loose-foot">
                      <span className="muted">{x.suggestedAction}</span>
                      <button type="button" className="pt-btn pt-secondary pt-nowrap" onClick={() => onInspect(f.id)}>{t('cases.fu.why')}</button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="pt-box pt-row">
        <div className="pt-inline8">
          <button type="button" className="pt-btn pt-secondary" onClick={() => onTab('evidence')}><Folder16Regular /> {t('cases.d.evidence')} ({evs.length})</button>
          <button type="button" className="pt-btn pt-secondary" onClick={() => onTab('history')}><Clock12Regular /> {t('cases.d.history')}</button>
          <button type="button" className="pt-btn pt-secondary" onClick={() => onTab('comms')}><Chat12Regular /> {t('cases.d.comms')}</button>
          <button type="button" className="pt-btn pt-secondary" onClick={() => onTab('timeline')}><TextBulletListLtr16Regular /> {t('cases.d.timeline')}</button>
        </div>
      </div>

      <div className="pt-disclaimer">{t('cases.brief.notice')}</div>
    </div>
  )
}
