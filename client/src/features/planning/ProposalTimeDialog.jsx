import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { fromPlanningInput, toPlanningInput } from './planning.js'
import { scheduleError } from './scheduleApi.js'

export default function ProposalTimeDialog({ entry, draftDate, requestedStart, conflict, formatTime, onClose, onSave }) {
  const [start, setStart] = useState(toPlanningInput(requestedStart ?? entry.startAt) || draftDate + 'T08:30')
  const [error, setError] = useState(conflict ? scheduleError(conflict) : '')
  const [suggestions, setSuggestions] = useState(conflict?.body?.suggestions ?? [])
  const [busy, setBusy] = useState(false)

  async function save(value) {
    if (busy) return
    setBusy(true)
    setError('')
    setSuggestions([])
    try {
      await onSave(value)
      onClose()
    } catch (cause) {
      setError(scheduleError(cause))
      setSuggestions(cause.body?.suggestions ?? [])
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) onClose() }}>
    <DialogSurface className="planning-dialog">
      <form onSubmit={(event) => { event.preventDefault(); void save(fromPlanningInput(start)) }}>
        <DialogBody>
          <DialogTitle>{entry.startAt ? 'Edit proposal' : entry.segmentCount > 1 ? 'Place segment in draft' : 'Place duty in draft'}</DialogTitle>
          <DialogContent>
            <p>{entry.title} · {entry.durationMinutes} min</p>
            {entry.segmentCount > 1 && <p>Part {entry.segmentIndex}/{entry.segmentCount} · {entry.requiredMinutes} min total</p>}
            <Field label="Proposed start (Singapore time)" required>
              <Input required type="datetime-local" value={start} disabled={busy} onChange={(_, data) => setStart(data.value)} />
            </Field>
            {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            {suggestions.length > 0 && <>
              <p>Suggested available starts</p>
              <ul className="planning-exception-list">
                {suggestions.map((value) => <li key={value}>
                  <Button size="small" type="button" disabled={busy} onClick={() => setStart(toPlanningInput(value))}>{formatTime(value)}</Button>
                </li>)}
              </ul>
            </>}
          </DialogContent>
          <DialogActions className="planning-draft-actions">
            <Button type="button" disabled={busy} onClick={onClose}>Cancel</Button>
            {entry.startAt && <Button type="button" disabled={busy} onClick={() => save(null)}>
              {entry.segmentCount > 1 ? 'Remove segment' : 'Return to backlog'}
            </Button>}
            <Button type="submit" appearance="primary" disabled={busy || !start}>Save proposed time</Button>
          </DialogActions>
        </DialogBody>
      </form>
    </DialogSurface>
  </Dialog>
}
