import { useEffect, useRef, useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, MessageBar, MessageBarBody, Select,
} from '@fluentui/react-components'
import { scheduleError, scheduleRequest } from './scheduleApi.js'
import { PLANNING_ZONE, toPlanningInput } from './planning.js'
import { EffortDetails, ProgressHistory } from './DutyProgress.jsx'
import { DraftAdvice, DutyAdvice } from './PlanningAdvice.jsx'
import { groupScheduledDuties } from './draftReview.js'
import { BlockConflicts } from './PlanningConflicts.jsx'
import { DailyWorkloadTable, WorkloadDetails } from './DailyWorkload.jsx'
import { liveDraftWorkload } from './workload.js'

const draftDay = new Intl.DateTimeFormat('en-SG', { timeZone: PLANNING_ZONE, day: 'numeric', month: 'short' })
const draftTime = new Intl.DateTimeFormat('en-SG', { timeZone: PLANNING_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function scheduledTime(entry) {
  const start = new Date(entry.startAt)
  const end = new Date(entry.endAt)
  const day = draftDay.format(start)
  const endDay = draftDay.format(end)
  return `${day}, ${draftTime.format(start)}–${day !== endDay ? endDay + ', ' : ''}${draftTime.format(end)} SGT`
}

function ScheduledDuties({ duties, unscheduled }) {
  const incomplete = new Set(unscheduled.filter((duty) => duty.incomplete).map((duty) => duty.id))
  return <section className="planning-review-section" aria-label="Scheduled duties">
    <h3>Scheduled duties</h3>
    {duties.length ? <ul className="planning-review-duties">
      {duties.map(({ id, title, entries }) => <li key={id}>
        <details className="planning-review-disclosure planning-review-duty">
          <summary>
            <span className="planning-review-duty-name">
              <strong>{title}</strong>
              <span className="planning-review-secondary">{scheduledTime(entries[0])}
                {entries.length > 1 && ` · +${entries.length - 1} ${entries.length === 2 ? 'segment' : 'segments'}`}
              </span>
            </span>
            <span className="planning-review-tag" data-attention={incomplete.has(id) || undefined}>
              {incomplete.has(id) ? 'Incomplete' : 'Proposed'}
            </span>
          </summary>
          <ul className="planning-review-rationale">
            {entries.map((entry) => <li key={entry.segmentIndex ?? entry.startAt}>
              {entries.length > 1 && <strong>Segment {entry.segmentIndex} · {scheduledTime(entry)} </strong>}
              {entry.priorityReason} {entry.placement}
              {entry.splitReason && entry.splitReason !== entry.placement && ' ' + entry.splitReason}
              {entry.travel?.length > 0 && ' ' + entry.travel.reduce((total, block) => total + block.durationMinutes, 0) + ' min of travel reserved for a linked field visit.'}
              {entry.carryOver && ' This proposal uses confirmed outstanding effort.'}
            </li>)}
          </ul>
        </details>
      </li>)}
    </ul> : <p className="planning-review-empty">No duties scheduled in this draft.</p>}
  </section>
}

export default function ScheduleDraftDialog({ draft, now, getToken, onClose, onGenerated, onResolved, workload }) {
  const today = toPlanningInput(now).slice(0, 10)
  const [date, setDate] = useState(draft?.date ?? today)
  const [mode, setMode] = useState(draft?.mode ?? 'day')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const summary = draft?.summary
  const duties = draft ? groupScheduledDuties(draft.entries) : []
  const outlookBlocked = Boolean(summary?.outlookStatus && summary.outlookStatus !== 'confirmed')
  const blockingConflicts = (summary?.incompleteDuties ?? 0) + Number(outlookBlocked)
  // Phase 3D.2 Sub-batch 4D: each day's workload. The calendar's live figures are used when they cover exactly this draft,
  // so progress or other changes since it was made show; otherwise the figures stored with the draft.
  const daily = liveDraftWorkload(workload, draft) ?? (summary?.days && { days: summary.days, period: summary.period })
  const deadlineRisks = summary?.unscheduled.filter(({ deadlineRisk }) => deadlineRisk).length
  const periodFields = <fieldset className="planning-form" disabled={pending} onInvalid={(event) => {
    const disclosure = event.currentTarget.closest('details')
    if (disclosure) disclosure.open = true
  }}>
    <Field label="Planning date (Singapore time)" required>
      <Input type="date" required min={today} value={date} onChange={(_, data) => setDate(data.value)} />
    </Field>
    <Field label="Planning period">
      <Select value={mode} onChange={(_, data) => setMode(data.value)}>
        <option value="day">Day</option><option value="week">Week containing this date</option>
      </Select>
    </Field>
  </fieldset>

  async function save(action) {
    setPending(true)
    setError('')
    try {
      if (action === 'generate') {
        const result = await scheduleRequest({
          getToken, method: 'POST', body: { date, mode, previousDraftId: draft?.id ?? null, revision: draft?.revision },
        })
        setPending(false)
        onGenerated(result.draft)
      } else {
        await scheduleRequest({ id: draft.id, getToken, method: 'PATCH', body: { action, revision: draft.revision } })
        onResolved(action)
      }
    } catch (cause) {
      setError(scheduleError(cause))
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !pending) onClose() }}>
      <DialogSurface className={draft ? 'planning-dialog planning-draft-review' : 'planning-dialog'}>
        <form onSubmit={(event) => { event.preventDefault(); if (!pending) void save('generate') }}>
          <DialogBody>
            <DialogTitle>{draft ? 'Review schedule draft' : 'Generate schedule'}</DialogTitle>
            <DialogContent>
              {!summary && periodFields}
              {summary && <>
                <section className="planning-review-section" aria-label="Schedule summary">
                  <div className="planning-review-heading">
                    <h3>Schedule summary</h3>
                    <span className="planning-review-secondary">{draft.mode === 'week' ? 'Weekly' : 'Daily'} draft · {draft.date}</span>
                  </div>
                  <dl className="planning-review-metrics">
                    <div><dt>Scheduled duties</dt><dd>{duties.length}</dd></div>
                    <div><dt>Planned effort</dt><dd>{summary.scheduledMinutes} <span>min</span></dd></div>
                    <div><dt>Unscheduled duties</dt><dd>{summary.unscheduled.length}</dd></div>
                    <div><dt>Blocking conflicts</dt><dd data-attention={blockingConflicts > 0 || undefined}>{blockingConflicts}</dd></div>
                  </dl>
                  {summary.warnings.length > 0 && <ul className="planning-review-warnings">
                    {summary.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                  </ul>}
                  {summary.incompleteDuties > 0 && <MessageBar intent="warning"><MessageBarBody>
                    Restore the missing duty segments or regenerate before accepting.
                  </MessageBarBody></MessageBar>}
                  {daily && <DailyWorkloadTable days={daily.days} period={daily.period} />}
                  <details className="planning-review-disclosure">
                    <summary>Capacity and workload</summary>
                    {daily ? <WorkloadDetails days={daily.days} period={daily.period}>
                      <dt>Scheduled segments</dt><dd>{draft.entries.length}</dd>
                      {summary.unscheduledMinutes > 0 && <><dt>Unscheduled effort</dt><dd>{summary.unscheduledMinutes} min</dd></>}
                      <dt>Deadline risks</dt><dd>{deadlineRisks}</dd>
                    </WorkloadDetails> : <dl className="planning-details">
                      <dt>Available working capacity</dt><dd>{summary.availableMinutes} min</dd>
                      <dt>Scheduled segments</dt><dd>{draft.entries.length}</dd>
                      <dt>Protected workload</dt><dd>{summary.protectedMinutes} min</dd>
                      {summary.travelMinutes > 0 && <><dt>Additional field-visit travel</dt><dd>{summary.travelMinutes} min</dd></>}
                      <dt>Remaining capacity</dt><dd>{summary.remainingMinutes} min</dd>
                      {summary.unscheduledMinutes > 0 && <><dt>Unscheduled effort</dt><dd>{summary.unscheduledMinutes} min</dd></>}
                      <dt>Deadline risks</dt><dd>{deadlineRisks}</dd>
                    </dl>}
                  </details>
                  {summary.unscheduled.length > 0 && <details className="planning-review-disclosure">
                    <summary>Why duties were left unscheduled</summary>
                    <ul>{summary.unscheduled.map((duty) => <li key={duty.id}><strong>{duty.title}</strong>
                      {duty.unscheduledMinutes > 0 && ' · ' + duty.unscheduledMinutes + ' min unscheduled.'} {duty.reason}</li>)}</ul>
                  </details>}
                  {summary.progress && <details className="planning-review-disclosure">
                    <summary>Officer effort before this draft</summary>
                    <dl className="planning-details">
                      <dt>Confirmed complete in this period</dt><dd>{summary.progress.periodCompletedMinutes} min</dd>
                      <dt>Remaining duty effort</dt><dd>{summary.progress.remainingMinutes} min</dd>
                      <dt>Future accepted effort</dt><dd>{summary.progress.futureMinutes} min</dd>
                      <dt>Awaiting confirmation</dt><dd>{summary.progress.awaitingMinutes} min</dd>
                      <dt>Unscheduled effort before placement</dt><dd>{summary.progress.unscheduledMinutes} min</dd>
                    </dl>
                  </details>}
                  <details className="planning-review-disclosure planning-review-period">
                    <summary>Change planning date or period</summary>
                    {periodFields}
                  </details>
                </section>
                <ScheduledDuties duties={duties} unscheduled={summary.unscheduled} />
                <DraftAdvice key={draft.id + ':' + draft.revision} draft={draft} getToken={getToken} />
              </>}
              {!draft && error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions className="planning-draft-actions" aria-label="Review actions">
              {draft && error && <MessageBar className="planning-review-action-error" intent="error">
                <MessageBarBody>{error}</MessageBarBody>
              </MessageBar>}
              <Button type="button" disabled={pending} onClick={onClose}>Close</Button>
              {draft && <Button type="button" disabled={pending} onClick={() => save('discard')}>Discard draft</Button>}
              <Button type="submit" disabled={pending} appearance={draft ? 'secondary' : 'primary'}>
                {draft ? 'Regenerate schedule' : 'Generate schedule'}
              </Button>
              {draft && <Button type="button" appearance="primary" disabled={pending || !draft.entries.length || draft.summary.incompleteDuties > 0}
                onClick={() => save('accept')}>Accept schedule</Button>}
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}

export function ProposedDutyDialog({ entry, formatTime, priorityFactors, onClose, onEdit, onRecord, advice, conflicts, outlook, onRelease }) {
  const [releasing, setReleasing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [releaseError, setReleaseError] = useState('')
  // The button that asked to return the block is replaced by the question, so focus moves to the question.
  const confirmation = useRef(null)
  useEffect(() => { if (releasing) confirmation.current?.focus() }, [releasing])
  const status = entry.progress ? entry.progress.completedMinutes === entry.progress.plannedMinutes
    ? 'Work confirmed' : 'Unfinished block' : entry.accepted ? 'Accepted' : 'Proposed'

  // Phase 3D.2 Sub-batch 4B: the officer returns this block to Unscheduled Tasks; the server checks eligibility again.
  async function release() {
    setBusy(true)
    setReleaseError('')
    try {
      await onRelease()
    } catch (error) {
      setReleaseError(error.message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) onClose() }}>
      <DialogSurface className="planning-dialog">
        <DialogBody>
          <DialogTitle>{entry.title}</DialogTitle>
          <DialogContent>
            <dl className="planning-details">
              <dt>Status</dt><dd>{status}</dd>
              <dt>Starts</dt><dd>{formatTime(entry.startAt)}</dd>
              <dt>Ends</dt><dd>{formatTime(entry.endAt)}</dd>
              {entry.segmentCount > 1 ? <>
                <dt>Segment</dt><dd>{entry.segmentIndex}/{entry.segmentCount} · {entry.durationMinutes} min</dd>
                <dt>Required effort</dt><dd>{entry.requiredMinutes} min</dd>
                <dt>Scheduled effort</dt><dd>{entry.scheduledEffort} min</dd>
                {entry.linkedCase && <><dt>Linked case</dt><dd>{entry.linkedCase.number} · {entry.linkedCase.title}{entry.linkedCase.stage === 'closed' ? ' · Closed' : ''}</dd></>}
                {entry.scheduledEffort < entry.requiredMinutes && <><dt>Unscheduled effort</dt><dd>{entry.requiredMinutes - entry.scheduledEffort} min</dd></>}
                <dt>Why this duty was split</dt><dd>{entry.splitReason}</dd>
              </> : <><dt>Estimated effort</dt><dd>{entry.durationMinutes} min</dd></>}
              {entry.fieldVisit && <><dt>Work location type</dt><dd>Field visit{entry.location && ' · ' + entry.location}</dd></>}
              {entry.fieldVisit && entry.travelMinutes > 0 && <><dt>Configured travel buffer</dt><dd>{entry.travelMinutes} min between different field locations</dd></>}
              {entry.travel?.length > 0 && <><dt>Linked travel</dt><dd>{entry.travel.reduce((sum, item) => sum + item.durationMinutes, 0)} min</dd></>}
              <dt>Priority and order</dt><dd>{entry.priority && entry.priority + '. '}{entry.priorityReason}</dd>
              {priorityFactors.filter(({ key }) => entry.factors?.[key]).map(({ key, label }) => (
                <div className="planning-detail-pair" key={key}><dt>{label}</dt><dd>{entry.factors[key]}</dd></div>
              ))}
              {entry.placement !== entry.splitReason && <><dt>Why this time</dt><dd>{entry.placement}</dd></>}
              {entry.progress && <><dt>Confirmed in this block</dt><dd>{entry.progress.completedMinutes} of {entry.progress.plannedMinutes} min</dd></>}
              <EffortDetails progress={entry.dutyProgress} />
              {entry.deadline && <><dt>Deadline</dt><dd>{formatTime(entry.deadline)}</dd></>}
              {entry.slaDue && <><dt>SLA deadline</dt><dd>{formatTime(entry.slaDue)}</dd></>}
              {entry.windowStart && <><dt>Appointment window</dt><dd>{formatTime(entry.windowStart)} to {formatTime(entry.windowEnd)}</dd></>}
              {outlook && <><dt>Outlook</dt><dd>{outlook}</dd></>}
            </dl>
            <BlockConflicts conflicts={conflicts} />
            <ProgressHistory history={entry.progressHistory} formatTime={formatTime} />
            {advice && <DutyAdvice id={entry.assignmentId} {...advice} />}
            {releasing && <p className="planning-release-confirm" ref={confirmation} tabIndex={-1}>
              Return this block to Unscheduled Tasks? The duty stays assigned to you and its {entry.durationMinutes} minutes go back to
              your backlog to plan again.{entry.segmentCount > 1 && ' Other segments stay in your plan.'}{entry.travel?.length > 0 && ' Its linked travel is released too.'}
            </p>}
            {releaseError && <MessageBar intent="error"><MessageBarBody>{releaseError}</MessageBarBody></MessageBar>}
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={releasing ? () => setReleasing(false) : onClose}>{releasing ? 'Keep block' : 'Close'}</Button>
            {!releasing && onRelease && <Button appearance="secondary" onClick={() => { setReleaseError(''); setReleasing(true) }}>Return to Unscheduled Tasks</Button>}
            {!releasing && !entry.accepted && <Button appearance="primary" onClick={onEdit}>Edit proposal</Button>}
            {!releasing && onRecord && <Button appearance="primary" onClick={onRecord}>Record progress</Button>}
            {releasing && <Button appearance="primary" disabled={busy} onClick={release}>{busy ? 'Returning…' : 'Confirm return'}</Button>}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}

export function TravelDetailsDialog({ entry, formatTime, onClose }) {
  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open) onClose() }}>
      <DialogSurface className="planning-dialog">
        <DialogBody>
          <DialogTitle>Field-visit travel</DialogTitle>
          <DialogContent>
            <dl className="planning-details">
              <dt>Destination visit</dt><dd>{entry.title}</dd>
              <dt>Status</dt><dd>{entry.status}</dd>
              {entry.status === 'Recorded' && <><dt>Recorded work</dt><dd>Travel for a field visit with recorded progress. It stays in your calendar and daily workload and can’t be moved or returned.</dd></>}
              <dt>Travel buffer</dt><dd>{entry.durationMinutes} min</dd>
              <dt>Starts</dt><dd>{formatTime(entry.startAt)}</dd>
              <dt>Ends</dt><dd>{formatTime(entry.endAt)}</dd>
            </dl>
          </DialogContent>
          <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
