import { useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, MessageBar, MessageBarBody, Select,
} from '@fluentui/react-components'

export function EffortDetails({ progress }) {
  if (!progress) return null
  return <>
    <dt>Required effort</dt><dd>{progress.requiredMinutes} min</dd>
    <dt>Confirmed complete</dt><dd>{progress.completedMinutes} min</dd>
    <dt>Remaining effort</dt><dd>{progress.remainingMinutes} min</dd>
    <dt>Future accepted effort</dt><dd>{progress.futureMinutes} min</dd>
    {progress.awaitingMinutes > 0 && <><dt>Awaiting confirmation</dt><dd>{progress.awaitingMinutes} min</dd></>}
    <dt>Unscheduled effort</dt><dd>{progress.unscheduledMinutes} min</dd>
    {progress.reviewRequired && <><dt>Next step</dt><dd>Ask your manager to review and rebook the remaining work.</dd></>}
  </>
}

export function ProgressHistory({ history, formatTime }) {
  if (!history?.length) return null
  return <details>
    <summary>Progress history</summary>
    <ul>{history.map((record) => <li key={record.id}>
      {record.completedMinutes} of {record.plannedMinutes} min confirmed · {formatTime(record.recordedAt)}
    </li>)}</ul>
  </details>
}

export default function DutyProgressDialog({ title, maximum, reviewRequired, onSave, onClose }) {
  const [outcome, setOutcome] = useState('')
  const [minutes, setMinutes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const incomplete = outcome === 'partial' || outcome === 'unfinished'

  async function submit(event) {
    event.preventDefault()
    if (!outcome || busy) return
    setBusy(true)
    setError('')
    try {
      await onSave(outcome === 'complete' ? maximum : outcome === 'unfinished' ? 0 : Number(minutes))
    } catch (cause) {
      setError(cause.message)
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) onClose() }}>
    <DialogSurface className="planning-dialog">
      <form onSubmit={submit}>
        <DialogBody>
          <DialogTitle>Record actual progress</DialogTitle>
          <DialogContent>
            <p>{title} · Up to {maximum} min for this block</p>
            <Field label="Work outcome" required>
              <Select required value={outcome} disabled={busy} onChange={(_, data) => setOutcome(data.value)}>
                <option value="">Choose the outcome</option>
                <option value="complete">Completed this block</option>
                {maximum > 1 && <option value="partial">Partially completed</option>}
                <option value="unfinished">Unfinished</option>
              </Select>
            </Field>
            {outcome === 'partial' && <Field label="Completed effort (minutes)" required>
              <Input type="number" required min={1} max={maximum - 1} value={minutes}
                disabled={busy} onChange={(_, data) => setMinutes(data.value)} />
            </Field>}
            {incomplete && <p>{reviewRequired
              ? 'Your manager needs to review and rebook the unfinished work.'
              : 'Unfinished effort not covered by another accepted block returns to Unscheduled Tasks.'}
              {' '}The block keeps its calendar time, which still counts toward that day’s workload.</p>}
            <p>Confirm the work actually done. This records the outcome for this block.</p>
            {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
          </DialogContent>
          <DialogActions>
            <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" appearance="primary" disabled={busy || !outcome}>{busy ? 'Saving…' : 'Confirm progress'}</Button>
          </DialogActions>
        </DialogBody>
      </form>
    </DialogSurface>
  </Dialog>
}
