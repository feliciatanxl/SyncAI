import { useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, MessageBar, MessageBarBody, Select,
} from '@fluentui/react-components'
import { apiRequest } from '../../lib/api.js'
import { toPlanningInput } from './planning.js'

const PATH = '/planning/drafts'

export default function ScheduleDraftDialog({ draft, now, getToken, onClose, onGenerated, onResolved }) {
  const today = toPlanningInput(now).slice(0, 10)
  const [date, setDate] = useState(draft?.date ?? today)
  const [mode, setMode] = useState(draft?.mode ?? 'day')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const summary = draft?.summary

  async function save(action) {
    setPending(true)
    setError('')
    try {
      if (action === 'generate') {
        const result = await apiRequest(PATH, {
          getToken, method: 'POST', body: { date, mode, previousDraftId: draft?.id ?? null },
        })
        onGenerated(result.draft)
      } else {
        await apiRequest(PATH + '/' + draft.id, { getToken, method: 'PATCH', body: { action } })
        onResolved(action)
      }
    } catch (cause) {
      setError(cause.message)
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !pending) onClose() }}>
      <DialogSurface className="planning-dialog">
        <form onSubmit={(event) => { event.preventDefault(); if (!pending) void save('generate') }}>
          <DialogBody>
            <DialogTitle>{draft ? 'Review schedule draft' : 'Generate schedule'}</DialogTitle>
            <DialogContent>
              <fieldset className="planning-form" disabled={pending}>
                <Field label="Planning date (Singapore time)" required>
                  <Input type="date" required min={today} value={date} onChange={(_, data) => setDate(data.value)} />
                </Field>
                <Field label="Planning period">
                  <Select value={mode} onChange={(_, data) => setMode(data.value)}>
                    <option value="day">Day</option><option value="week">Week containing this date</option>
                  </Select>
                </Field>
              </fieldset>
              {summary && <>
                <p>Draft for {draft.date} · {draft.mode === 'week' ? 'Weekly' : 'Daily'}</p>
                <dl className="planning-details">
                  <dt>Available working capacity</dt><dd>{summary.availableMinutes} min</dd>
                  <dt>Proposed workload</dt><dd>{summary.scheduledMinutes} min</dd>
                  <dt>Protected workload</dt><dd>{summary.protectedMinutes} min</dd>
                  <dt>Remaining capacity</dt><dd>{summary.remainingMinutes} min</dd>
                  <dt>Unscheduled duties</dt><dd>{summary.unscheduled.length}</dd>
                  <dt>Deadline risks</dt><dd>{summary.unscheduled.filter(({ deadlineRisk }) => deadlineRisk).length}</dd>
                </dl>
                {summary.warnings.length > 0 && <ul>{summary.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                {summary.unscheduled.length > 0 && <details>
                  <summary>Why duties were left unscheduled</summary>
                  <ul>{summary.unscheduled.map((duty) => <li key={duty.id}><strong>{duty.title}</strong> {duty.reason}</li>)}</ul>
                </details>}
              </>}
              {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions className="planning-draft-actions">
              <Button type="button" disabled={pending} onClick={onClose}>Close</Button>
              {draft && <Button type="button" disabled={pending} onClick={() => save('discard')}>Discard draft</Button>}
              <Button type="submit" disabled={pending} appearance={draft ? 'secondary' : 'primary'}>
                {draft ? 'Regenerate schedule' : 'Generate schedule'}
              </Button>
              {draft && <Button type="button" appearance="primary" disabled={pending || !draft.entries.length}
                onClick={() => save('accept')}>Accept schedule</Button>}
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}

export function ProposedDutyDialog({ entry, formatTime, priorityFactors, onClose }) {
  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open) onClose() }}>
      <DialogSurface className="planning-dialog">
        <DialogBody>
          <DialogTitle>{entry.title}</DialogTitle>
          <DialogContent>
            <dl className="planning-details">
              <dt>Status</dt><dd>{entry.accepted ? 'Accepted' : 'Proposed'}</dd>
              <dt>Starts</dt><dd>{formatTime(entry.startAt)}</dd>
              <dt>Ends</dt><dd>{formatTime(entry.endAt)}</dd>
              <dt>Estimated effort</dt><dd>{entry.durationMinutes} min</dd>
              <dt>Priority and order</dt><dd>{entry.priority && entry.priority + '. '}{entry.priorityReason}</dd>
              {priorityFactors.filter(({ key }) => entry.factors?.[key]).map(({ key, label }) => (
                <div className="planning-detail-pair" key={key}><dt>{label}</dt><dd>{entry.factors[key]}</dd></div>
              ))}
              <dt>Why this time</dt><dd>{entry.placement}</dd>
              {entry.deadline && <><dt>Deadline</dt><dd>{formatTime(entry.deadline)}</dd></>}
              {entry.slaDue && <><dt>SLA deadline</dt><dd>{formatTime(entry.slaDue)}</dd></>}
              {entry.windowStart && <><dt>Appointment window</dt><dd>{formatTime(entry.windowStart)} to {formatTime(entry.windowEnd)}</dd></>}
            </dl>
          </DialogContent>
          <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
