import { useState } from 'react'
import { Avatar, Badge, Button, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, Spinner, Tooltip } from '@fluentui/react-components'
import { ArrowSort16Regular, ArrowTrending16Regular, Chat16Regular, MoreHorizontal16Regular, Open16Regular } from '@fluentui/react-icons'
import { useLocale, useT } from '../../lib/i18n.js'
import { caseStage, deadlineCountdown, formatDuration, WORKFLOW_STAGES } from './caseLogic.js'

const URGENCY_COLOR = { critical: 'danger', high: 'warning', medium: 'informative', low: 'subtle' }
const STAGE_COLOR = { open: 'important', in_progress: 'brand', pending_external: 'warning', ready_for_closure: 'informative', closed: 'success', cancelled: 'subtle' }

export const UrgencyBadge = ({ urgency }) => {
  const t = useT()
  return <Badge className="case-badge" appearance="tint" color={URGENCY_COLOR[urgency] ?? 'subtle'}>{t(`cases.urgency.${urgency}`)}</Badge>
}

export const StageBadge = ({ stage }) => {
  const t = useT()
  return <Badge className={`case-badge case-stage-${stage}`} appearance="outline" color={STAGE_COLOR[stage] ?? 'important'}>{t(`cases.stage.${stage}`)}</Badge>
}

// "5 h left" / "Overdue by 2 h", coloured by urgency; the date itself is in the title for exactness.
export function Countdown({ due, now }) {
  const t = useT()
  const locale = useLocale()
  const { tone, minutes } = deadlineCountdown(due, now)
  if (tone === 'none') return <span className="muted">{t('cases.noDeadline')}</span>
  const text = tone === 'overdue' ? t('cases.overdue', { time: formatDuration(minutes) }) : t('cases.left', { time: formatDuration(minutes) })
  return <time className={`case-due case-due-${tone}`} dateTime={due} title={fmtDate(due, locale)}>{text}</time>
}

function DueDate({ due }) {
  const locale = useLocale()
  return due ? <span className="muted small">{new Date(due).toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span> : null
}

// Number in a circle on a collapsed panel heading, so people know what is inside before opening it.
export function CountBadge({ n, urgent }) {
  const t = useT()
  return <span className={`case-count-badge${urgent && n ? ' is-urgent' : ''}`} aria-label={t('cases.items', { n })}>{n}</span>
}

const openOnClick = (open) => (e) => {
  if (!e.target.closest('button, a, input, select, textarea, [role="menuitem"], [role="menu"]')) open()
}

export const fmtDate = (iso, locale) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '')

function SortHead({ id, label, sortBy, sortDir, onSort }) {
  if (!onSort) return label
  const active = sortBy === id
  return (
    <button
      type="button"
      className={`case-sort-btn${active ? ' is-active' : ''}`}
      onClick={() => onSort(id)}
      aria-label={`${label} (${active ? sortDir : 'sort'})`}
    >
      <span>{label}</span>
      <ArrowSort16Regular aria-hidden="true" />
    </button>
  )
}

// List view: a compact 7-column operational table on wide screens, stacked cards on phones.
export function CaseTable({ cases, followUpCount, officerName, now, onOpen, onMove, sortBy, sortDir, onSort }) {
  const t = useT()
  return (
    <div className="case-table-wrap">
      <table className="case-table">
        <thead>
          <tr>
            <th scope="col" aria-sort={sortBy === 'number' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortHead id="number" label={t('cases.col.case')} sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
            </th>
            <th scope="col">{t('cases.col.location')}</th>
            <th scope="col">{t('cases.col.officer')}</th>
            <th scope="col" aria-sort={sortBy === 'urgency' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortHead id="urgency" label={t('cases.col.status')} sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
            </th>
            <th scope="col" aria-sort={sortBy === 'deadline' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortHead id="deadline" label={t('cases.col.deadline')} sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
            </th>
            <th scope="col" aria-sort={sortBy === 'followUps' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortHead id="followUps" label={t('cases.col.followUps')} sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
            </th>
            <th scope="col" className="case-col-actions">{t('cases.col.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => {
            const stage = caseStage(c)
            const name = officerName(c.ownerId) || t('cases.unassigned')
            const waUnread = c.whatsappUnreadCount || 0
            const waAlerts = c.whatsappAlertCount || 0
            const fuCount = followUpCount(c)
            return (
              <tr
                key={c.id}
                className={`case-clickable urgency-${c.urgency}`}
                onClick={openOnClick(() => onOpen(c.id))}
                tabIndex={0}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(c.id) } }}
              >
                <td data-label={t('cases.col.case')}>
                  <div className="case-cell-main">
                    <span className="case-id-row">
                      <span className="case-id">{c.number}</span>
                      {c.archivedAt && <Badge appearance="tint" color="subtle" size="small">{t('cases.archivedBadge')}</Badge>}
                      {(waUnread > 0 || waAlerts > 0) && (
                        <Badge
                          appearance="tint"
                          color={waAlerts > 0 ? 'danger' : 'brand'}
                          size="small"
                          title={waAlerts > 0 ? t('cases.wa.alertCount', { n: waAlerts }) : t('cases.wa.unreadCount', { n: waUnread })}
                        >
                          <Chat16Regular /> {waAlerts > 0 ? waAlerts : waUnread}
                        </Badge>
                      )}
                    </span>
                    <strong className="case-title">{c.title}</strong>
                    <span className="muted small">{c.category}</span>
                  </div>
                </td>
                <td data-label={t('cases.col.location')}>
                  <div>{[c.block, c.unit].filter(Boolean).join(' · ') || '—'}<br /><span className="muted small">{c.estate}</span></div>
                </td>
                <td data-label={t('cases.col.officer')}>
                  <Tooltip content={name} relationship="label">
                    <span className="case-officer-cell">
                      <Avatar size={24} name={name} color="colorful" role="img" />
                      <span className="case-officer-name">{name}</span>
                    </span>
                  </Tooltip>
                </td>
                <td data-label={t('cases.col.status')}>
                  <div className="case-status-cell">
                    <StageBadge stage={stage} />
                    <UrgencyBadge urgency={c.urgency} />
                  </div>
                </td>
                <td data-label={t('cases.col.deadline')}>
                  <div className="case-cell-main">
                    <Countdown due={c.deadline} now={now} />
                    <DueDate due={c.deadline} />
                    {c.followUpDue && <span className="muted small">{t('cases.followUpDueLabel')}: <DueDate due={c.followUpDue} /></span>}
                  </div>
                </td>
                <td data-label={t('cases.col.followUps')}>
                  <span className={`case-fu-pill${fuCount ? ' has' : ''}`}>{fuCount}</span>
                </td>
                <td data-label={t('cases.col.actions')} className="case-actions">
                  <Button size="small" appearance="subtle" onClick={() => onOpen(c.id)} aria-label={t('cases.viewNamed', { case: c.number })}>
                    {t('cases.ws.view')}
                  </Button>
                  <Menu>
                    <MenuTrigger disableButtonEnhancement>
                      <Button
                        size="small"
                        appearance="subtle"
                        icon={<MoreHorizontal16Regular />}
                        aria-label={t('cases.moreActions', { case: c.number })}
                      />
                    </MenuTrigger>
                    <MenuPopover>
                      <MenuList>
                        <MenuItem icon={<Open16Regular />} onClick={() => onOpen(c.id, 'overview')}>
                          {t('cases.view')}
                        </MenuItem>
                        <MenuItem icon={<Chat16Regular />} onClick={() => onOpen(c.id, 'comms')}>
                          {t('cases.openComms')}
                        </MenuItem>
                        {!c.archivedAt && stage !== 'closed' && stage !== 'cancelled' && onMove && (
                          <MenuItem icon={<ArrowTrending16Regular />} onClick={() => onMove(c.id)}>
                            {t('cases.ws.move')}
                          </MenuItem>
                        )}
                      </MenuList>
                    </MenuPopover>
                  </Menu>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Kanban: five workflow columns, each active case in exactly one (caseStage).
// Cards can be dragged onto another column; onDrop(caseId, stage) runs the same checks as the Move button,
// and every non-closed card also provides a keyboard- and mobile-accessible Move button.
export function CaseBoard({ cases, followUpCount, officerName, now, movingId, onOpen, onMove, onDrop }) {
  const t = useT()
  const [dragId, setDragId] = useState(null)
  const [over, setOver] = useState(null)
  const fromStage = dragId ? caseStage(cases.find((c) => c.id === dragId) ?? {}) : null
  const end = () => { setDragId(null); setOver(null) }
  return (
    <div className="case-board" role="list" aria-label={t('cases.viewBoard')}>
      {WORKFLOW_STAGES.map((stage) => {
        const column = cases.filter((c) => caseStage(c) === stage)
        return (
          <section
            key={stage}
            className={`case-column case-column-${stage}${over === stage && stage !== fromStage ? ' is-drop-target' : ''}`}
            role="listitem"
            aria-labelledby={`col-${stage}`}
            onDragOver={(e) => { if (dragId && stage !== fromStage) { e.preventDefault(); setOver(stage) } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null) }}
            onDrop={(e) => { e.preventDefault(); const id = dragId; end(); if (id && stage !== fromStage) onDrop(id, stage) }}
          >
            <h3 id={`col-${stage}`}>{t(`cases.stage.${stage}`)} <span className="case-column-count">{column.length}</span></h3>
            {column.length === 0 ? <p className="case-column-empty muted small">{t('cases.columnEmpty')}</p> : (
              <ul>
                {column.map((c) => {
                  const isMoving = movingId === c.id
                  const waUnread = c.whatsappUnreadCount || 0
                  const waAlerts = c.whatsappAlertCount || 0
                  return (
                    <li
                      key={c.id}
                      className={`case-card case-clickable urgency-${c.urgency}${dragId === c.id ? ' is-dragging' : ''}${isMoving ? ' is-moving' : ''}`}
                      draggable={!c.archivedAt && !isMoving}
                      aria-busy={isMoving || undefined}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.number); setDragId(c.id) }}
                      onDragEnd={end}
                      onClick={openOnClick(() => onOpen(c.id))}
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(c.id) } }}
                      title={t('cases.dragHint')}
                    >
                      <div className="case-card-top">
                        <span className="case-id">{c.number}</span>
                        <span className="case-card-badges">
                          {(waUnread > 0 || waAlerts > 0) && (
                            <Badge appearance="tint" color={waAlerts > 0 ? 'danger' : 'brand'} size="small">
                              <Chat16Regular /> {waAlerts > 0 ? waAlerts : waUnread}
                            </Badge>
                          )}
                          <UrgencyBadge urgency={c.urgency} />
                        </span>
                      </div>
                      <strong className="case-title">{c.title}</strong>
                      <span className="muted small">{[c.estate, c.block].filter(Boolean).join(' ') || '—'} · {officerName(c.ownerId)}</span>
                      <div className="case-card-meta small">
                        <Countdown due={c.deadline} now={now} />
                        {followUpCount(c) > 0 && <span>{t('cases.followUpCount', { n: followUpCount(c) })}</span>}
                      </div>
                      {isMoving && (
                        <div className="case-card-meta small"><Spinner size="tiny" label={t('cases.moving')} /></div>
                      )}
                      {c.pendingRequest && <Badge appearance="tint" color="warning">{t('cases.awaitingDecision')}</Badge>}
                      {!c.archivedAt && (
                        <div className="case-card-actions">
                          <Button size="small" appearance="subtle" onClick={() => onOpen(c.id)} aria-label={t('cases.viewNamed', { case: c.number })}>
                            {t('cases.ws.view')}
                          </Button>
                          {stage !== 'closed' && onMove && (
                            <Button size="small" appearance="subtle" disabled={isMoving} icon={<ArrowTrending16Regular />} onClick={() => onMove(c.id)} aria-label={t('cases.moveNamed', { case: c.number })}>
                              {t('cases.ws.move')}
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
