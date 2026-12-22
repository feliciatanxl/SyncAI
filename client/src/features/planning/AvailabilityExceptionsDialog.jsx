import { useEffect, useState } from 'react'
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, MessageBar, MessageBarBody, Select, Spinner } from '@fluentui/react-components'
import { apiRequest } from '../../lib/api.js'
import { fromPlanningInput, toPlanningInput } from './planning.js'

const PATH = '/planning/exceptions'
const EMPTY = { kind: 'unavailable', start: '', end: '' }

export default function AvailabilityExceptionsDialog({ getToken, formatTime, onClose, onChanged }) {
  const [items, setItems] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  useEffect(() => {
    const controller = new AbortController()
    apiRequest(PATH, { getToken, signal: controller.signal }).then(
      ({ exceptions }) => { if (!controller.signal.aborted) setItems(exceptions) },
      (cause) => { if (!controller.signal.aborted) setError(cause.message) },
    )
    return () => controller.abort()
  }, [getToken])

  async function save(remove = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const path = form.id ? PATH + '/' + form.id + '?revision=' + form.revision : PATH
      const saved = await apiRequest(path, {
        getToken, method: remove ? 'DELETE' : form.id ? 'PATCH' : 'POST',
        body: remove ? undefined : { kind: form.kind, startAt: fromPlanningInput(form.start), endAt: fromPlanningInput(form.end) },
      })
      setItems((current) => [...current.filter(({ id }) => id !== form.id), ...(saved ? [saved] : [])]
        .sort((a, b) => a.start.localeCompare(b.start)))
      setForm(EMPTY)
      onChanged()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) onClose() }}>
    <DialogSurface className="planning-dialog">
      <form onSubmit={(event) => { event.preventDefault(); void save() }}>
        <DialogBody>
          <DialogTitle>Availability exceptions</DialogTitle>
          <DialogContent>
            <p>Use unavailable periods for leave, training, or other time off. Temporary hours replace your usual hours for one date. Exception details stay in My Calendar.</p>
            {!items && !error && <Spinner label="Loading availability exceptions" />}
            {items?.length === 0 && <p>No availability exceptions.</p>}
            {items?.length > 0 && <ul className="planning-exception-list">
              {items.map((item) => (
                <li key={item.id}>
                  <span>{item.kind === 'hours' ? 'Temporary hours' : 'Unavailable'} · {formatTime(item.start)} to {formatTime(item.end)}</span>
                  <Button size="small" type="button" disabled={busy} onClick={() => {
                    setError('')
                    setForm({ ...item, start: toPlanningInput(item.start), end: toPlanningInput(item.end) })
                  }}>Edit</Button>
                </li>
              ))}
            </ul>}
            {items && <fieldset className="planning-form" disabled={busy}>
              <Field label="Exception type" className="planning-form-wide">
                <Select value={form.kind} onChange={(_, data) => set('kind', data.value)}>
                  <option value="unavailable">Unavailable</option><option value="hours">Temporary working hours</option>
                </Select>
              </Field>
              <Field label="Starts (Singapore time)" required>
                <Input type="datetime-local" required value={form.start} onChange={(_, data) => set('start', data.value)} />
              </Field>
              <Field label="Ends (Singapore time)" required>
                <Input type="datetime-local" required value={form.end} min={form.start || undefined} onChange={(_, data) => set('end', data.value)} />
              </Field>
            </fieldset>}
            {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
          </DialogContent>
          <DialogActions className="planning-draft-actions">
            <Button type="button" onClick={onClose} disabled={busy}>Close</Button>
            {form.id && <>
              <Button type="button" disabled={busy} onClick={() => { setForm(EMPTY); setError('') }}>Cancel edit</Button>
              <Button type="button" disabled={busy} onClick={() => save(true)}>Remove exception</Button>
            </>}
            <Button type="submit" appearance="primary" disabled={!items || busy}>{form.id ? 'Save exception' : 'Add exception'}</Button>
          </DialogActions>
        </DialogBody>
      </form>
    </DialogSurface>
  </Dialog>
}
