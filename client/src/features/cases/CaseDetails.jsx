import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Badge, Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Input,
  Menu, MenuDivider, MenuItem, MenuList, MenuPopover, MenuTrigger,
  MessageBar, MessageBarBody, Spinner, Tab, TabList,
} from '@fluentui/react-components'
import {
  Archive16Regular, ArrowCounterclockwise16Regular, ArrowTrending16Regular, Chat16Regular,
  Checkmark16Regular, Clock16Regular, Dismiss20Regular, DismissCircle16Regular, Edit16Regular, Folder16Regular, History16Regular,
  Info16Regular, Location16Regular, MoreHorizontal16Regular, PanelLeftContract16Regular, PanelLeftExpand16Regular,
  People16Regular, PersonAdd16Regular, Shield16Regular, Sparkle16Regular, TargetArrow16Regular, Warning16Regular,
} from '@fluentui/react-icons'
import { useLocale, useT } from '../../lib/i18n.js'
import { activeBlockers, activeEvidence, caseStage, checkArchive, checkCancel, checkReinstate, closureReadiness, detectFollowUps } from './caseLogic.js'
import { Countdown, StageBadge, UrgencyBadge, fmtDate } from './CaseViews.jsx'
import { explainFinding } from './followUpExplain.js'
import {
  BlockersTab, BriefTab, CommunicationsTab, ErrorBar, EvidenceTab, HistoryTab, OverviewTab, ReadinessTab, TimelineTab, useAction,
} from './CaseTabs.jsx'

export const DETAIL_TABS = ['overview', 'timeline', 'followUps', 'blockers', 'closure', 'evidence', 'history', 'comms', 'brief']
const TAB_GROUPS = [
  { key: 'overview', tabs: ['overview'] },
  { key: 'ops', tabs: ['timeline', 'followUps', 'blockers', 'closure'] },
  { key: 'records', tabs: ['evidence', 'history'] },
  { key: 'comms', tabs: ['comms'] },
  { key: 'ai', tabs: ['brief'] },
]
const TAB_ICONS = {
  overview: Info16Regular,
  timeline: History16Regular,
  followUps: TargetArrow16Regular,
  blockers: Warning16Regular,
  closure: Checkmark16Regular,
  evidence: Folder16Regular,
  history: Clock16Regular,
  comms: Chat16Regular,
  brief: Sparkle16Regular,
}

// Restored large enterprise case overlay workspace: dimmed backdrop, fixed header + actions,
// compact internal navigation, single scrollable workspace, nested-dialog guard & unsaved-changes check.
export default function CaseDetails({ kase, tab, onTab, onClose, ...rest }) {
  const t = useT()
  const [discardForId, setDiscardForId] = useState(null)
  const editedRef = useRef(false)
  const wsBodyRef = useRef(null)
  const kaseId = kase?.id ?? null
  const discardOpen = Boolean(kaseId) && discardForId === kaseId

  useEffect(() => {
    editedRef.current = false
  }, [kaseId])

  const hasUnsavedWork = useCallback(() => {
    if (!editedRef.current || !wsBodyRef.current) return false
    const fields = [...wsBodyRef.current.querySelectorAll('.case-ws-content textarea, .case-ws-content input[type="file"]')]
    return fields.some((el) => {
      if (el.disabled || el.readOnly) return false
      if (el.closest('.fui-SearchBox, .comm-thread-toolbar, [data-ignore-dirty="true"]')) return false
      if (el.type === 'file') return Boolean(el.files?.length)
      return typeof el.value === 'string' && el.value.trim().length > 0
    })
  }, [])

  const requestClose = useCallback(() => {
    if (hasUnsavedWork()) {
      setDiscardForId(kaseId)
      return
    }
    editedRef.current = false
    setDiscardForId(null)
    onClose?.()
  }, [hasUnsavedWork, kaseId, onClose])

  const confirmDiscard = () => {
    editedRef.current = false
    setDiscardForId(null)
    onClose?.()
  }

  const handleDialogChange = (_e, d) => {
    if (d.open) return
    // Guard against nested child dialogs (Edit, Stage, Archive, Cancel, Evidence preview, Contacts) closing CaseDetails.
    if (document.querySelectorAll('[role="dialog"]').length > 1) return
    requestClose()
  }

  return (
    <>
      <Dialog modalType="modal" open={Boolean(kase)} onOpenChange={handleDialogChange}>
        <DialogSurface
          className={`case-details-dialog case-details-workspace${tab === 'comms' ? ' is-comms' : ''}`}
          aria-labelledby="case-ws-title"
        >
          {kase && (
            <CaseDetailsBody
              ref={wsBodyRef}
              kase={kase}
              tab={tab}
              onTab={(nextTab) => {
                editedRef.current = false
                onTab(nextTab)
              }}
              onClose={requestClose}
              onUserInput={(e) => {
                if (!e.target?.closest?.('.fui-SearchBox, .comm-thread-toolbar, [data-ignore-dirty="true"]')) {
                  editedRef.current = true
                }
              }}
              onUserSubmit={() => { editedRef.current = false }}
              {...rest}
            />
          )}
        </DialogSurface>
      </Dialog>

      <Dialog open={discardOpen} onOpenChange={(_e, d) => !d.open && setDiscardForId(null)}>
        <DialogSurface className="comm-modal-sm" aria-labelledby="case-discard-title">
          <DialogBody>
            <DialogTitle id="case-discard-title">{t('cases.ws.unsavedTitle')}</DialogTitle>
            <DialogContent>
              <p className="small muted pt-m0">{t('cases.ws.unsavedBody')}</p>
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={() => setDiscardForId(null)}>{t('cases.ws.keepEditing')}</Button>
              <Button appearance="primary" onClick={confirmDiscard}>{t('cases.ws.discardClose')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  )
}

export function CaseDetailsBody({
  ref: bodyRef, kase, tab, onTab, onClose, onUserInput, onUserSubmit, now, officerName, onMove, onEdit, onArchive, onRestore, onCancel, onReinstate,
  focusTarget, onClearFocus, detailLoading, ...rest
}) {
  const t = useT()
  const locale = useLocale()
  const [navCollapsed, setNavCollapsed] = useState(false)
  const stage = caseStage(kase)
  const closed = stage === 'closed'
  const cancelled = stage === 'cancelled'
  const archived = Boolean(kase.archivedAt)
  const locked = closed || cancelled || archived
  const isManager = rest.me?.role === 'manager'
  const approvalsReady = rest.integrations?.approvalsApi !== false
  const readiness = closureReadiness(kase)
  const archiveCheck = checkArchive(kase, rest.me)
  const cancelCheck = checkCancel(kase, rest.me)
  const reinstateCheck = checkReinstate(kase, rest.me)
  const pending = readiness.items.length
  const blockersCount = activeBlockers(kase).length
  const waTotal = (kase.whatsappUnreadCount || 0) + (kase.whatsappAlertCount || 0)
  const counts = {
    followUps: detectFollowUps(kase, now).length,
    blockers: blockersCount,
    evidence: activeEvidence(kase).length,
    history: kase.history?.length ?? 0,
    comms: (kase.communications?.filter((c) => !c.withdrawnAt).length ?? kase.communicationsCount ?? 0) + (kase.whatsappTotalCount ?? 0),
  }
  const location = [kase.estate, kase.block, kase.unit].filter(Boolean).join(' · ')
  const readyLabel = readiness.ready
    ? (stage === 'ready_for_closure' ? t('cases.ws.ready') : t('cases.ws.checksClear'))
    : t('cases.ws.pending', { n: pending })
  const closeDisabled = locked || (!isManager && !approvalsReady)

  let primaryAction = null
  if (archived) {
    if (isManager && onRestore) {
      primaryAction = { label: t('cases.ws.restore'), onClick: () => onRestore(kase), disabled: false }
    }
  } else if (cancelled) {
    if (isManager && onReinstate) {
      primaryAction = { label: t('cases.ws.reinstateCase'), onClick: () => onReinstate(kase), disabled: !reinstateCheck.allowed, title: reinstateCheck.message || undefined }
    }
  } else if (closed) {
    primaryAction = { label: t('cases.stage.closed'), onClick: () => {}, disabled: true }
  } else if (stage === 'open') {
    primaryAction = { label: t('cases.ws.startProgress'), onClick: () => onMove(kase.id, 'in_progress'), disabled: false }
  } else if (stage === 'pending_external') {
    primaryAction = { label: t('cases.ws.reviewBlockers'), onClick: () => onTab('blockers'), disabled: false }
  } else if (stage === 'ready_for_closure') {
    primaryAction = {
      label: !isManager && approvalsReady ? t('cases.requestClosure') : t('cases.ws.closeCase'),
      onClick: () => onMove(kase.id, 'closed'),
      disabled: closeDisabled,
      title: !isManager && !approvalsReady ? t('cases.approvalsUnavailable') : undefined,
    }
  } else if (readiness.ready) {
    primaryAction = { label: t('cases.ws.markReady'), onClick: () => onMove(kase.id, 'ready_for_closure'), disabled: false }
  } else {
    primaryAction = { label: t('cases.ws.checklist', { n: pending }), onClick: () => onTab('closure'), disabled: false }
  }

  return (
    <div ref={bodyRef} className="case-ws" onInputCapture={onUserInput} onChangeCapture={onUserInput} onSubmitCapture={onUserSubmit}>
      <div className="case-ws-topbar">
        <div className="case-ws-top-id">
          <span className="case-id">{kase.number}</span>
          <StageBadge stage={stage} />
          <UrgencyBadge urgency={kase.urgency} />
          {archived && <Badge appearance="tint" color="subtle">{t('cases.archivedBadge')}</Badge>}
          {kase.category && <Badge appearance="tint" color="subtle" className="case-ws-category">{kase.category}</Badge>}
        </div>
        <div className="case-ws-top-actions">
          {isManager && !locked && onEdit && (
            <Button size="small" appearance="secondary" icon={<Edit16Regular />} onClick={() => onEdit(kase)}>{t('cases.ws.edit')}</Button>
          )}
          {!locked && <Button size="small" appearance="secondary" icon={<ArrowTrending16Regular />} onClick={() => onMove(kase.id)}>{t('cases.move')}</Button>}
          {primaryAction && (
            <Button
              size="small"
              appearance="primary"
              disabled={primaryAction.disabled}
              title={primaryAction.title}
              onClick={primaryAction.onClick}
            >
              {primaryAction.label}
            </Button>
          )}
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button size="small" appearance="subtle" icon={<MoreHorizontal16Regular />} aria-label={t('cases.ws.more')}>
                {t('cases.ws.more')}
              </Button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                {!locked && (isManager || approvalsReady) && <MenuItem icon={<PersonAdd16Regular />} onClick={() => onTab('history')}>{t('cases.ws.reassign')}</MenuItem>}
                <MenuItem icon={<Chat16Regular />} onClick={() => onTab('comms')}>{t('cases.openComms')}</MenuItem>
                {!locked && stage !== 'ready_for_closure' && (
                  <MenuItem icon={<Checkmark16Regular />} disabled={closeDisabled} onClick={() => onMove(kase.id, 'closed')}>
                    {!isManager && approvalsReady ? t('cases.requestClosure') : t('cases.ws.closeCase')}
                  </MenuItem>
                )}
                {(isManager && (onArchive || onRestore || onCancel || onReinstate)) && <MenuDivider />}
                {isManager && archived && onRestore && (
                  <MenuItem icon={<ArrowCounterclockwise16Regular />} onClick={() => onRestore(kase)}>
                    {t('cases.ws.restore')}
                  </MenuItem>
                )}
                {isManager && cancelled && !archived && onReinstate && (
                  <MenuItem icon={<ArrowCounterclockwise16Regular />} disabled={!reinstateCheck.allowed} onClick={() => onReinstate(kase)}>
                    {t('cases.ws.reinstateCase')}
                  </MenuItem>
                )}
                {isManager && !archived && !cancelled && onArchive && (
                  <MenuItem icon={<Archive16Regular />} disabled={!archiveCheck.allowed} onClick={() => onArchive(kase)} title={archiveCheck.allowed ? t('cases.archive.button') : archiveCheck.message}>
                    {t('cases.ws.archive')}
                  </MenuItem>
                )}
                {isManager && !locked && onCancel && (
                  <MenuItem icon={<DismissCircle16Regular />} disabled={!cancelCheck.allowed} onClick={() => onCancel(kase)} title={cancelCheck.allowed ? t('cases.cancel.button') : cancelCheck.message}>
                    {t('cases.ws.cancelCase')}
                  </MenuItem>
                )}
              </MenuList>
            </MenuPopover>
          </Menu>
          <Button
            size="small"
            appearance="subtle"
            className="case-ws-close"
            icon={<Dismiss20Regular />}
            onClick={onClose}
            aria-label={t('cases.closeDetails')}
          >
            <span className="case-ws-close-label">{t('cases.ws.closeBtn')}</span>
          </Button>
        </div>
      </div>

      <header className={`case-ws-header${tab === 'comms' ? ' is-comms' : ''}`}>
        <div className="case-ws-heading">
          <h2 id="case-ws-title" className="case-ws-title">{kase.title}</h2>
          <div className="case-ws-owner">
            <Button appearance="subtle" size="small" icon={<People16Regular />} onClick={() => onTab('history')}>
              {t('cases.ws.assigned')}&nbsp;<strong>{officerName(kase.ownerId)}</strong>
            </Button>
            {location && <span className="small muted case-ws-location"><Location16Regular /> {location}</span>}
            {!closed && !cancelled && <span className="case-ws-due"><Countdown due={kase.deadline} now={now} /></span>}
            {!closed && !cancelled && kase.followUpDue && (
              <span className="small muted">{t('cases.followUpDueLabel')}: {fmtDate(kase.followUpDue, locale)}</span>
            )}
            {!closed && !cancelled && (
              <span className={`case-ws-readiness ${readiness.ready ? 'is-ready' : ''}`}>
                {readiness.ready ? <Checkmark16Regular /> : <Clock16Regular />} {readyLabel}
              </span>
            )}
            {detailLoading && <Spinner size="extra-tiny" label={t('cases.loadingDetail')} />}
          </div>
        </div>
      </header>

      {archived && (
        <MessageBar intent="info" className="case-request">
          <MessageBarBody>
            <strong>{t('cases.archivedBadge')}</strong>
            {kase.archiveReason ? ` — ${kase.archiveReason}` : ''}
            {kase.archivedAt ? ` (${fmtDate(kase.archivedAt, locale)})` : ''}
          </MessageBarBody>
        </MessageBar>
      )}

      {cancelled && !archived && (
        <MessageBar intent="warning" className="case-request">
          <MessageBarBody>
            <strong>{t('cases.cancelledBadge')}</strong> — {t('cases.cancelledBanner', {
              at: fmtDate(kase.cancelledAt, locale) || '—',
              who: kase.cancelledByName || 'Manager',
            })}
            {kase.cancelReason ? ` (${kase.cancelReason})` : ''}
          </MessageBarBody>
        </MessageBar>
      )}

      <div className={`case-ws-main${tab === 'comms' ? ' is-comms' : ''}${navCollapsed ? ' is-nav-collapsed' : ''}`}>
        <div className="case-ws-nav-col">
          <div className="case-ws-nav-head">
            <Button
              size="small"
              appearance="subtle"
              className="case-ws-nav-toggle"
              icon={navCollapsed ? <PanelLeftExpand16Regular /> : <PanelLeftContract16Regular />}
              aria-expanded={!navCollapsed}
              aria-label={navCollapsed ? t('cases.ws.expandNav') : t('cases.ws.collapseNav')}
              title={navCollapsed ? t('cases.ws.expandNav') : t('cases.ws.collapseNav')}
              onClick={() => setNavCollapsed((v) => !v)}
            >
              {!navCollapsed && <span>{t('cases.ws.collapseNav')}</span>}
            </Button>
          </div>
          <TabList vertical selectedValue={tab} onTabSelect={(_e, d) => { onClearFocus?.(); onTab(d.value) }} className="case-ws-nav" aria-label={t('cases.ws.sections')}>
            {TAB_GROUPS.flatMap((grp) => [
              <div key={`g-${grp.key}`} className="case-ws-nav-group" role="presentation">{t(`cases.nav.${grp.key}`)}</div>,
              ...grp.tabs.map((id) => {
                const Icon = TAB_ICONS[id]
                const n = counts[id]
                const hasWaAlert = id === 'comms' && waTotal > 0
                return (
                  <Tab key={id} value={id} icon={<Icon />} title={t(`cases.d.${id}`)}>
                    <span className="case-ws-tab">
                      <span className="case-ws-tab-label">{t(`cases.d.${id}`)}</span>
                      {id === 'closure'
                        ? <span className={`case-ws-count ${readiness.ready ? 'is-ok' : 'is-alert'}`} aria-label={readyLabel}>{readiness.ready ? '✓' : '!'}</span>
                        : n != null && (
                          <span className={`case-ws-count ${(n > 0 && (id === 'followUps' || id === 'blockers')) || hasWaAlert ? 'is-warn' : ''}`}>
                            {n}
                          </span>
                        )}
                    </span>
                  </Tab>
                )
              }),
            ])}
          </TabList>
        </div>
        <div className={`case-ws-content${tab === 'comms' ? ' is-comms' : ''}`}>
          <TabPanel
            kase={kase}
            tab={tab}
            onTab={onTab}
            now={now}
            officerName={officerName}
            focusTarget={focusTarget}
            onClearFocus={onClearFocus}
            onMove={onMove}
            {...rest}
          />
        </div>
      </div>
    </div>
  )
}

function TabPanel({ kase, tab, onTab, me, now, officers, reassignableOfficers, teams, integrations, whatsappStatus, officerName, actions, focusTarget, onClearFocus, onMove, onOpenPlan }) {
  const [explainId, setExplainId] = useState(null)
  const [outcomeFocus, setOutcomeFocus] = useState(null)
  const activeFocus = focusTarget ?? outcomeFocus
  const clearFocus = () => { setOutcomeFocus(null); onClearFocus?.() }
  const inspect = (id) => { setExplainId(id); onTab('followUps') }
  const openOutcome = (f) => {
    setOutcomeFocus({ type: f.record?.type, id: f.record?.id, ruleId: f.ruleId, findingId: f.id })
    onTab(outcomeTab(f))
  }
  return (
    <>
      <PendingRequest kase={kase} me={me} officerName={officerName} actions={actions} />
      <div className="case-tab-panel" role="tabpanel">
        {tab === 'overview' && (
          <OverviewTab
            kase={kase}
            now={now}
            teams={teams}
            officerName={officerName}
            whatsappStatus={whatsappStatus}
            onTab={(nextTab) => { clearFocus(); onTab(nextTab) }}
            onMove={onMove}
          />
        )}
        {tab === 'timeline' && <TimelineTab key={kase.id} kase={kase} me={me} actions={actions} integrations={integrations} focusTarget={activeFocus} onOpenPlan={onOpenPlan} />}
        {tab === 'followUps' && <FollowUps kase={kase} findings={detectFollowUps(kase, now)} onTab={(nextTab) => { clearFocus(); onTab(nextTab) }} onOutcome={openOutcome} openId={explainId} setOpenId={setExplainId} />}
        {tab === 'blockers' && <BlockersTab key={kase.id} kase={kase} actions={actions} focusTarget={activeFocus} onClearFocus={clearFocus} />}
        {tab === 'closure' && <ReadinessTab key={kase.id} kase={kase} me={me} onTab={(nextTab) => { clearFocus(); onTab(nextTab) }} actions={actions} focusTarget={activeFocus} onClearFocus={clearFocus} />}
        {tab === 'evidence' && <EvidenceTab key={kase.id} kase={kase} me={me} actions={actions} focusTarget={activeFocus} onClearFocus={clearFocus} />}
        {tab === 'history' && <HistoryTab kase={kase} me={me} officers={officers} reassignableOfficers={reassignableOfficers} teams={teams} actions={actions} integrations={integrations} />}
        {tab === 'comms' && <CommunicationsTab key={kase.id} kase={kase} me={me} teams={teams} actions={actions} integrations={integrations} whatsappStatus={whatsappStatus} focusTarget={activeFocus} />}
        {tab === 'brief' && <BriefTab kase={kase} now={now} officerName={officerName} onTab={(nextTab) => { clearFocus(); onTab(nextTab) }} onInspect={inspect} actions={actions} />}
      </div>
    </>
  )
}

function PendingRequest({ kase, me, officerName, actions }) {
  const t = useT()
  const { busy, error, run } = useAction()
  const [note, setNote] = useState('')
  const req = kase.pendingRequest
  if (!req) return null
  const what = req.type === 'closure' ? t('cases.req.closure') : t('cases.req.reassign', { name: officerName(req.toOfficerId) })
  return (
    <MessageBar intent="warning" layout="multiline" className="case-request">
      <MessageBarBody>
        <strong>{what}</strong> — {t('cases.req.by', { name: req.by })}. {req.reason}
        {me.role === 'manager' ? (
          <div className="case-request-decide">
            <Input value={note} onChange={(_e, d) => setNote(d.value)} placeholder={t('cases.req.note')} aria-label={t('cases.req.note')} />
            <Button size="small" appearance="primary" disabled={busy} onClick={() => run(() => actions.decideRequest(kase.id, true, note))}>{t('cases.req.approve')}</Button>
            <Button size="small" disabled={busy} onClick={() => run(() => actions.decideRequest(kase.id, false, note))}>{t('cases.req.reject')}</Button>
          </div>
        ) : <p className="small">{t('cases.req.waiting')}</p>}
        <ErrorBar error={error} />
      </MessageBarBody>
    </MessageBar>
  )
}

const RECORD_TAB = { blocker: 'blockers', evidence: 'evidence', timeline: 'timeline', checkpoint: 'closure' }
export const outcomeTab = (f) => (f.ruleId === 'resident_callback' ? 'comms' : f.record.type === 'blocker' ? 'blockers' : f.record.type === 'evidence' ? 'evidence' : f.record.type === 'checkpoint' ? 'closure' : 'timeline')

function FollowUps({ kase, findings, onTab, onOutcome, openId, setOpenId }) {
  const t = useT()
  const open = findings.find((f) => f.id === openId)
  if (open) return <FollowUpExplanation f={open} x={explainFinding(kase, open)} onBack={() => setOpenId(null)} onTab={onTab} onOutcome={onOutcome} />
  return (
    <div className="fu-list">
      <div className="fu-head">
        <div>
          <h3>{t('cases.d.followUps')}</h3>
          <p className="muted small">{t('cases.fu.lead')}</p>
        </div>
        <Badge appearance="tint" color="warning">{t('cases.fu.attention', { n: findings.length })}</Badge>
      </div>
      {!findings.length ? (
        <div className="fu-empty"><strong>{t('cases.fu.emptyTitle')}</strong><p className="small">{t('cases.radar.empty')}</p></div>
      ) : findings.map((f) => {
        const x = explainFinding(kase, f)
        return (
          <article key={f.id} className={`fu-card fu-${f.severity}`}>
            <div className="fu-card-top">
              <span className="fu-card-title"><strong>{x.title}</strong><span className="fu-code">{x.ruleCode}</span></span>
              <span className={`fu-sev fu-sev-${f.severity}`}>{t(`cases.fu.sev.${f.severity}`)}</span>
            </div>
            <p className="small muted">{x.explanation}</p>
            <p className="fu-record"><strong>{t('cases.fu.supporting')}</strong> {f.record.label}</p>
            <p className="fu-next small">💡 <strong>{t('cases.fu.nextStep')}</strong> {x.suggestedAction}</p>
            <div className="fu-actions">
              <div>
                <Button size="small" appearance="primary" icon={<Sparkle16Regular />} onClick={() => setOpenId(f.id)}>{t('cases.fu.why')}</Button>
                <Button size="small" className="fu-resolve" icon={<Checkmark16Regular />} onClick={() => onOutcome(f)}>{t('cases.fu.outcome')}</Button>
              </div>
              <Button size="small" appearance="subtle" icon={<Chat16Regular />} onClick={() => onTab('comms')}>{t('cases.fu.hub')}</Button>
            </div>
          </article>
        )
      })}
    </div>
  )
}

// The prototype's evidence-linked explanation (#117): disclosure, finding, four-part breakdown, source record.
function FollowUpExplanation({ f, x, onBack, onTab, onOutcome }) {
  const t = useT()
  return (
    <div className="fu-list">
      <div className="fu-head">
        <Button appearance="transparent" className="fu-back" onClick={onBack}>← {t('cases.fu.back')}</Button>
        <span className="fu-badge">{t('cases.fu.badge')}</span>
      </div>
      <div className="fu-disclosure">
        <strong><Shield16Regular /> {t('cases.fu.disclosureTitle')}</strong>
        <p>{t('cases.fu.disclosure1')} <strong>{x.ruleCode} ({x.ruleName})</strong> {t('cases.fu.disclosure2')}</p>
      </div>
      <div className="fu-finding">
        <div className="fu-card-top">
          <h3>{x.title}</h3>
          <span className={`fu-sev fu-sev-${f.severity}`}>{t(`cases.fu.sev.${f.severity}`)}</span>
        </div>
        <p>{x.whyDetected}</p>
        <p className="fu-threshold"><strong>{t('cases.fu.threshold')}</strong> {x.ruleThreshold}</p>
      </div>
      <section className="fu-part fu-facts"><h4><Checkmark16Regular /> {t('cases.fu.facts')}</h4><ul>{x.verifiedFacts.map((v) => <li key={v}>{v}</li>)}</ul></section>
      <section className="fu-part fu-rules"><h4><Sparkle16Regular /> {t('cases.fu.rules')}</h4><ul>{x.ruleDeductions.map((v) => <li key={v}>{v}</li>)}</ul></section>
      <section className="fu-part fu-missing"><h4><Warning16Regular /> {t('cases.fu.missing')}</h4><p>{x.missingInfo}</p></section>
      <section className="fu-part fu-recs"><h4><Shield16Regular /> {t('cases.fu.recs')}</h4><p>{x.suggestedAction}</p></section>
      <div className="fu-source">
        <div>
          <span className="fu-source-label">{t('cases.fu.source')}</span>
          <strong>{x.sourceRecordRef}</strong>
        </div>
        <div className="fu-source-actions">
          <Button size="small" className="fu-resolve" icon={<Checkmark16Regular />} onClick={() => onOutcome(f)}>{t('cases.fu.resolve')}</Button>
          <Button size="small" appearance="primary" onClick={() => onTab(RECORD_TAB[f.record.type] ?? 'timeline')}>{t('cases.fu.view')} →</Button>
        </div>
      </div>
    </div>
  )
}
