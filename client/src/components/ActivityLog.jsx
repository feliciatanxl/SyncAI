import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Input, MessageBar, MessageBarBody, MessageBarTitle, Select, Spinner } from '@fluentui/react-components'
import {
  Add20Regular, Chat20Regular, Document20Regular, ArrowClockwise20Regular, ArrowEnterLeft20Regular, Calendar20Regular, History24Regular, Checkmark20Regular, DismissCircle20Regular, History20Regular, LockClosed20Regular,
  LockOpen20Regular, Open20Regular, PeopleTeam20Regular, PeopleTeamAdd20Regular, PersonAdd20Regular, PersonDelete20Regular, PersonEdit20Regular, ShieldTask20Regular, SignOut20Regular, ThumbDislike20Regular, ThumbLike20Regular,
} from '@fluentui/react-icons'
import { apiRequest } from '../lib/api.js'
import PageHeader, { HeroStat } from './PageHeader.jsx'
import { useLocale, useT } from '../lib/i18n.js'
import { SINGAPORE, singaporeDayKey, useNow } from '../lib/time.js'

const CATEGORIES = {
  auth: ['signed_up', 'signed_in', 'opened', 'signed_out', 'account_switched'],
  people: ['approved', 'declined', 'role_changed', 'access_off', 'access_on', 'status_changed'],
  teams: ['team_created', 'team_renamed', 'team_deleted', 'team_member_added', 'team_member_removed'],
  cases: [
    'case_created', 'case_updated', 'case_assignee_changed', 'case_archived', 'case_restored',
    'case_cancelled', 'case_reinstated',
    'case_note_added', 'case_note_updated', 'case_note_withdrawn',
    'case_communication_logged', 'case_communication_updated', 'case_communication_voided',
    'case_stage_changed',
    'case_blocker_added', 'case_blocker_updated', 'case_blocker_resolved', 'case_blocker_withdrawn', 'case_blocker_reopened', 'case_blocker_reinstated',
    'case_checkpoint_added', 'case_checkpoint_updated', 'case_checkpoint_completed', 'case_checkpoint_reopened', 'case_checkpoint_withdrawn', 'case_checkpoint_reinstated',
    'case_evidence_added', 'case_evidence_updated', 'case_evidence_verified', 'case_evidence_rejected', 'case_evidence_withdrawn', 'case_evidence_replaced', 'case_evidence_reinstated',
    'case_contact_saved', 'case_contact_deactivated', 'case_contact_reactivated', 'case_contact_phone_revealed',
    'case_whatsapp_submitted', 'case_whatsapp_retried', 'case_whatsapp_failed', 'case_whatsapp_uncertain',
    'case_whatsapp_reconciled', 'case_whatsapp_acknowledged', 'case_whatsapp_unmatched_assigned', 'case_whatsapp_unmatched_dismissed',
    'case_whatsapp_draft_saved', 'case_whatsapp_draft_discarded',
    'case_communication_action_created',
  ],
  ai: ['assistant_helpful', 'assistant_not_helpful', 'assistant_blocked', 'assistant_masked'],
}
const ICON = {
  signed_up: <PersonAdd20Regular />,
  signed_in: <ArrowEnterLeft20Regular />,
  opened: <Open20Regular />,
  signed_out: <SignOut20Regular />,
  account_switched: <PersonEdit20Regular />,
  case_created: <Add20Regular />,
  case_updated: <Document20Regular />,
  case_assignee_changed: <PersonEdit20Regular />,
  case_archived: <LockClosed20Regular />,
  case_restored: <LockOpen20Regular />,
  case_cancelled: <DismissCircle20Regular />,
  case_reinstated: <ArrowClockwise20Regular />,
  case_note_added: <Document20Regular />,
  case_note_updated: <Document20Regular />,
  case_note_withdrawn: <DismissCircle20Regular />,
  case_communication_logged: <Chat20Regular />,
  case_communication_updated: <Chat20Regular />,
  case_communication_voided: <DismissCircle20Regular />,
  case_stage_changed: <Checkmark20Regular />,
  case_blocker_added: <ShieldTask20Regular />,
  case_blocker_updated: <Document20Regular />,
  case_blocker_resolved: <Checkmark20Regular />,
  case_blocker_withdrawn: <DismissCircle20Regular />,
  case_blocker_reopened: <ArrowClockwise20Regular />,
  case_blocker_reinstated: <ArrowClockwise20Regular />,
  case_checkpoint_added: <Add20Regular />,
  case_checkpoint_updated: <Document20Regular />,
  case_checkpoint_completed: <Checkmark20Regular />,
  case_checkpoint_reopened: <ArrowClockwise20Regular />,
  case_checkpoint_withdrawn: <DismissCircle20Regular />,
  case_checkpoint_reinstated: <ArrowClockwise20Regular />,
  case_evidence_added: <Add20Regular />,
  case_evidence_updated: <Document20Regular />,
  case_evidence_verified: <Checkmark20Regular />,
  case_evidence_rejected: <DismissCircle20Regular />,
  case_evidence_withdrawn: <DismissCircle20Regular />,
  case_evidence_replaced: <Document20Regular />,
  case_evidence_reinstated: <ArrowClockwise20Regular />,
  case_contact_saved: <Chat20Regular />,
  case_contact_deactivated: <PersonDelete20Regular />,
  case_contact_reactivated: <PersonAdd20Regular />,
  case_contact_phone_revealed: <ShieldTask20Regular />,
  case_whatsapp_submitted: <Chat20Regular />,
  case_whatsapp_retried: <ArrowClockwise20Regular />,
  case_whatsapp_failed: <DismissCircle20Regular />,
  case_whatsapp_uncertain: <DismissCircle20Regular />,
  case_whatsapp_reconciled: <Checkmark20Regular />,
  case_whatsapp_acknowledged: <Checkmark20Regular />,
  case_whatsapp_unmatched_assigned: <Chat20Regular />,
  case_whatsapp_unmatched_dismissed: <DismissCircle20Regular />,
  case_whatsapp_draft_saved: <Document20Regular />,
  case_whatsapp_draft_discarded: <DismissCircle20Regular />,
  case_communication_action_created: <Add20Regular />,
  approved: <Checkmark20Regular />,
  declined: <DismissCircle20Regular />,
  role_changed: <PersonEdit20Regular />,
  access_off: <LockClosed20Regular />,
  access_on: <LockOpen20Regular />,
  status_changed: <ShieldTask20Regular />,
  team_created: <PeopleTeamAdd20Regular />,
  team_renamed: <PeopleTeam20Regular />,
  team_deleted: <PeopleTeam20Regular />,
  team_member_added: <PersonAdd20Regular />,
  team_member_removed: <PersonDelete20Regular />,
  assistant_helpful: <ThumbLike20Regular />,
  assistant_not_helpful: <ThumbDislike20Regular />,
  assistant_blocked: <ShieldTask20Regular />,
  assistant_masked: <LockClosed20Regular />,
}
const TONE = {
  approved: 'tone-good', access_on: 'tone-good', declined: 'tone-bad', access_off: 'tone-bad',
  role_changed: 'tone-info', status_changed: 'tone-info', team_created: 'tone-info',
  team_member_added: 'tone-good', team_member_removed: 'tone-bad', team_deleted: 'tone-bad',
  case_created: 'tone-info', case_updated: 'tone-info', case_assignee_changed: 'tone-info',
  case_archived: 'tone-bad', case_restored: 'tone-good', case_cancelled: 'tone-bad', case_reinstated: 'tone-good',
  case_stage_changed: 'tone-info',
  case_blocker_resolved: 'tone-good', case_checkpoint_completed: 'tone-good',
  case_evidence_verified: 'tone-good', case_evidence_rejected: 'tone-bad',
  case_contact_saved: 'tone-info', case_contact_deactivated: 'tone-bad', case_contact_reactivated: 'tone-good',
  case_whatsapp_submitted: 'tone-good', case_whatsapp_retried: 'tone-info',
  case_whatsapp_failed: 'tone-bad', case_whatsapp_uncertain: 'tone-bad',
  case_whatsapp_reconciled: 'tone-info', case_whatsapp_acknowledged: 'tone-good',
  case_whatsapp_unmatched_assigned: 'tone-info', case_communication_action_created: 'tone-info',
}
const PAGE = 50

// The audit trail for admins: who signed in and who changed whose access, newest first, grouped by day.
export default function ActivityLog({ getToken, people, nameOf }) {
  const t = useT()
  const locale = useLocale()
  const [person, setPerson] = useState('')
  const [action, setAction] = useState('')
  const [date, setDate] = useState('')
  const [result, setResult] = useState(null)
  const [moreError, setMoreError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [reload, setReload] = useState(0)
  const now = useNow()
  const day = singaporeDayKey(now)

  const fetchPage = useCallback((before, signal) => {
    const query = new URLSearchParams({ limit: String(PAGE) })
    if (person) query.set('person', person)
    if (action) query.set('action', action)
    if (date) query.set('date', date)
    if (before) query.set('before', before)
    return apiRequest(`/activity?${query}`, { getToken, signal })
  }, [getToken, person, action, date])

  // Key results to the request so an older response never displays under new filters.
  const key = JSON.stringify([person, action, date, day, reload])
  const current = result?.key === key ? result : null
  const { items, nextBefore, summary, error } = current ?? {}
  useEffect(() => {
    const controller = new AbortController()
    fetchPage(null, controller.signal).then(
      (page) => { if (!controller.signal.aborted) setResult({ ...page, key }) },
      (err) => { if (!controller.signal.aborted) setResult({ key, error: err }) },
    )
    return () => controller.abort()
  }, [fetchPage, key])

  function changeFilter(setter, value) {
    setter(value)
    setReload((n) => n + 1)
  }

  async function more() {
    setLoading(true)
    setMoreError(null)
    try {
      const page = await fetchPage(nextBefore)
      setResult((previous) => previous?.key === key
        ? { ...page, key, items: [...previous.items, ...page.items] }
        : previous)
    } catch (err) {
      setMoreError({ key, error: err })
    } finally {
      setLoading(false)
    }
  }

  const who = useCallback((e, side) => e[`${side}Name`] || e[`${side}Email`] || t('activity.unknown'), [t])
  const sentence = (e) =>
    t(`activity.${e.action}`, {
      actor: who(e, 'actor'),
      target: who(e, 'target'),
      role: e.details?.role ? t(`role.${e.details.role}`) : '',
      // Role and status names are translated; team names (in renames) are shown as they were typed.
      from: e.details?.from ? (e.action === 'team_renamed' ? e.details.from : t(e.action === 'role_changed' ? `role.${e.details.from}` : `status.${e.details.from}`)) : '',
      to: e.details?.to ? (e.action === 'team_renamed' ? e.details.to : t(e.action === 'role_changed' ? `role.${e.details.to}` : `status.${e.details.to}`)) : '',
      team: e.details?.team ?? '',
      kind: e.details?.kind ? t(`teams.kind.${e.details.kind}`) : '',
    })

  // Day headings: "Today", "Yesterday", then the full date.
  const groups = useMemo(() => {
    const yesterday = singaporeDayKey(now.getTime() - 86_400_000)
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    const capital = (s) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
    const label = (d) =>
      singaporeDayKey(d) === day ? capital(rtf.format(0, 'day'))
        : singaporeDayKey(d) === yesterday ? capital(rtf.format(-1, 'day'))
          : d.toLocaleDateString(locale, { timeZone: SINGAPORE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    const out = []
    for (const e of items ?? []) {
      const d = new Date(e.at)
      if (out.at(-1)?.key !== singaporeDayKey(d)) out.push({ key: singaporeDayKey(d), label: label(d), entries: [] })
      out.at(-1).entries.push(e)
    }
    return out
  }, [items, locale, now, day])

  return (
    <>
      <PageHeader icon={<History24Regular />} title={t('nav.activity')} description={t('activity.lead')}>
        <HeroStat value={summary?.total ?? '–'} label={t('activity.stat.today')} />
        <HeroStat value={summary?.signIns ?? '–'} label={t('activity.stat.signIns')} />
        <HeroStat value={summary?.signedInUsers ?? '–'} label={t('activity.stat.people')} />
      </PageHeader>

      <p className="muted small">{t('activity.summaryScope')}</p>
      <div className="activity-tools">
        <label className="activity-filter">
          <span>{t('activity.filterPerson')}</span>
          <Select value={person} onChange={(_e, d) => changeFilter(setPerson, d.value)}>
            <option value="">{t('activity.allPeople')}</option>
            {(people ?? []).map((u) => <option key={u.id} value={u.id}>{nameOf(u)}</option>)}
          </Select>
        </label>
        <label className="activity-filter">
          <span>{t('activity.filterType')}</span>
          <Select value={action} onChange={(_e, d) => changeFilter(setAction, d.value)}>
            <option value="">{t('activity.allTypes')}</option>
            {Object.entries(CATEGORIES).map(([category, actions]) => (
              <optgroup key={category} label={t(`activity.category.${category}`)}>
                {actions.map((a) => <option key={a} value={a}>{t(`activity.type.${a}`)}</option>)}
              </optgroup>
            ))}
          </Select>
        </label>
        <label className="activity-filter">
          <span>{t('activity.filterDate')}</span>
          <Input
            type="date"
            value={date}
            onChange={(_e, d) => changeFilter(setDate, d.value)}
            contentBefore={<Calendar20Regular />}
          />
        </label>
        <div className="activity-tool-actions">
          <Button disabled={!person && !action && !date} onClick={() => { setPerson(''); setAction(''); changeFilter(setDate, '') }}>{t('activity.clearFilters')}</Button>
          <Button icon={<ArrowClockwise20Regular />} onClick={() => setReload((n) => n + 1)}>{t('btn.refresh')}</Button>
        </div>
      </div>

      {(error || moreError?.key === key) && (
        <MessageBar intent="error" className="portal-error">
          <MessageBarBody><MessageBarTitle>{t('err.loadActivity')}</MessageBarTitle>{t('activity.retryError')}</MessageBarBody>
          <Button size="small" onClick={() => setReload((n) => n + 1)}>{t('app.retry')}</Button>
        </MessageBar>
      )}

      {items == null && !error ? (
        <div className="panel"><Spinner size="small" label={t('app.loading')} /></div>
      ) : items?.length === 0 ? (
        <div className="panel empty">
          <History20Regular />
          <p>{t('activity.empty')}</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="activity-day" aria-labelledby={`day-${g.key}`}>
            <h2 id={`day-${g.key}`}>{g.label}</h2>
            <ol className="activity-list panel">
              {g.entries.map((e) => {
                const at = new Date(e.at)
                return (
                  <li key={e.id} className={`activity-item ${TONE[e.action] ?? ''}`}>
                    <span className="activity-icon" aria-hidden="true">{ICON[e.action] ?? <History20Regular />}</span>
                    <span className="activity-text">
                      {sentence(e)}
                      {typeof e.details?.caseId === 'string' && (
                        <small className="activity-case-reference muted" title={e.details.caseId}>
                          {t('activity.caseReference', { reference: e.details.caseId.slice(0, 8) })}
                        </small>
                      )}
                    </span>
                    <time dateTime={at.toISOString()} title={at.toLocaleString(locale, { timeZone: SINGAPORE, timeZoneName: 'short' })}>
                      {at.toLocaleTimeString(locale, { timeZone: SINGAPORE, hour: 'numeric', minute: '2-digit', second: '2-digit' })}
                    </time>
                  </li>
                )
              })}
            </ol>
          </section>
        ))
      )}

      {nextBefore && (
        <div className="activity-more">
          <Button disabled={loading} onClick={more}>{t(loading ? 'app.loading' : 'activity.loadMore')}</Button>
        </div>
      )}
    </>
  )
}
