import { useState } from 'react'
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, MessageBar, MessageBarBody, Select, Textarea,
} from '@fluentui/react-components'
import { dutyPayload, initialDuty } from './planning.js'
import { apiRequest } from '../../lib/api.js'

export default function AssignDutyDialog({ options, officers, categories, priorityFactors, getToken, onClose, onSave }) {
  const { duty } = options
  const [form, setForm] = useState(() => initialDuty(options))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [examples, setExamples] = useState(null)
  const [loadingExamples, setLoadingExamples] = useState(false)
  const set = (key, value) => setForm((old) => ({
    ...old, [key]: value, ...(['title', 'description', 'category'].includes(key) && old[key] !== value && { aiFixture: null }),
  }))
  const bind = (key) => ({ value: form[key], onChange: (event) => set(key, event.target.value) })

  async function loadExamples() {
    setLoadingExamples(true)
    setError('')
    try {
      const { fixtures } = await apiRequest('/planning/ai/fixtures', { getToken })
      setExamples(fixtures)
    } catch (cause) {
      setError(cause.message)
    } finally {
      setLoadingExamples(false)
    }
  }

  function selectExample(id) {
    const fixture = examples.find((item) => item.id === id)
    if (!fixture) { set('aiFixture', null); return }
    setForm((old) => ({ ...old, aiFixture: id, title: fixture.title, description: fixture.description, category: fixture.category }))
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onSave(duty, dutyPayload(form))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_event, data) => { if (!data.open && !busy) onClose() }}>
      <DialogSurface className="planning-dialog">
        <form onSubmit={submit}>
          <DialogBody>
            <DialogTitle>{duty ? 'Edit duty assignment' : 'Assign duty'}</DialogTitle>
            <DialogContent>
              <fieldset className="planning-form" disabled={busy}>
                {!duty && <div className="planning-form-wide">
                  {examples ? <Field label="Synthetic AI example">
                    <Select value={form.aiFixture || ''} onChange={(_, data) => selectExample(data.value)}>
                      <option value="">Choose an example</option>
                      {examples.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                    </Select>
                  </Field> : <Button type="button" size="small" onClick={loadExamples} disabled={loadingExamples}>Load synthetic AI examples</Button>}
                </div>}
                <Field label="Duty title" required hint="Visible to authorised teammates." className="planning-form-wide">
                  <Input {...bind('title')} required maxLength={160} />
                </Field>
                <Field label="Assigned officer" required>
                  <Select {...bind('officerId')} required>
                    <option value="">Select an officer</option>
                    {officers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </Select>
                </Field>
                <Field label="Duty category" required>
                  <Select {...bind('category')} required>
                    <option value="">Select a category</option>
                    {categories.map((category) => <option key={category}>{category}</option>)}
                  </Select>
                </Field>
                <Field label="Assignment type" required>
                  <Select {...bind('type')}>
                    <option value="flexible">Flexible · Unscheduled</option>
                    <option value="fixed">Fixed time · Protected</option>
                  </Select>
                </Field>
                <Field label="Estimated duration (minutes)" required>
                  <Input {...bind('durationMinutes')} value={String(form.durationMinutes)} type="number" min={1} max={1440} required />
                </Field>
                {form.type === 'fixed' && (
                  <>
                    <Field label="Starts (Singapore time)" required>
                      <Input {...bind('startAt')} type="datetime-local" required />
                    </Field>
                    <Field label="Ends (Singapore time)" required>
                      <Input {...bind('endAt')} type="datetime-local" required />
                    </Field>
                    <Checkbox className="planning-form-wide" label="Booking requires verified Outlook availability"
                      checked={form.requiresOutlook} onChange={(_, data) => set('requiresOutlook', data.checked === true)} />
                  </>
                )}
                <Field label="Appointment window opens (Singapore time)">
                  <Input {...bind('windowStart')} type="datetime-local" required={Boolean(form.windowEnd)} />
                </Field>
                <Field label="Appointment window closes (Singapore time)">
                  <Input {...bind('windowEnd')} type="datetime-local" required={Boolean(form.windowStart)} />
                </Field>
                <Field label="Deadline (Singapore time)">
                  <Input {...bind('deadline')} type="datetime-local" />
                </Field>
                <Field label="SLA deadline (Singapore time)">
                  <Input {...bind('slaDue')} type="datetime-local" />
                </Field>
                <Field label="Manual priority">
                  <Select {...bind('priority')}>
                    <option value="">None recorded</option>
                    {['Critical', 'High', 'Medium', 'Low'].map((value) => <option key={value}>{value}</option>)}
                  </Select>
                </Field>
                {form.type === 'flexible' && <Checkbox label="Prefer focus time" checked={form.requiresFocus}
                  onChange={(_, data) => set('requiresFocus', data.checked === true)} />}
                <Field label="Work location type">
                  <Select value={form.fieldVisit ? 'field' : 'office'} onChange={(_, data) => set('fieldVisit', data.value === 'field')}>
                    <option value="office">Office-based</option>
                    <option value="field">Field visit</option>
                  </Select>
                </Field>
                {form.fieldVisit && <Field label="Travel buffer (minutes)" required hint="Used between field visits at different or unknown locations.">
                  <Input {...bind('travelMinutes')} value={String(form.travelMinutes)} type="number" min={1} max={1440} required />
                </Field>}
                {duty?.progress?.reviewRequired && form.type === 'flexible' && form.fieldVisit && (
                  <Checkbox className="planning-form-wide" label="Approve rebooking the unfinished field visit"
                    checked={form.approveRebooking} onChange={(_, data) => set('approveRebooking', data.checked === true)} />
                )}
                {form.type === 'flexible' && !form.fieldVisit && (
                  <>
                    <Checkbox className="planning-form-wide" label="Allow scheduling across multiple slots" checked={form.splittable}
                      onChange={(_, data) => set('splittable', data.checked === true)} />
                    {form.splittable && <Field label="Minimum per segment (minutes)" required hint="The full estimated effort must fit before the schedule can be accepted.">
                      <Input {...bind('minSegmentMinutes')} value={String(form.minSegmentMinutes)} type="number"
                        min={1} max={form.durationMinutes} required />
                    </Field>}
                  </>
                )}
                <Field label={form.fieldVisit ? 'Visit location' : 'Location'}>
                  <Input {...bind('location')} maxLength={250} />
                </Field>
                <Checkbox className="planning-form-wide" label="Share location with authorised teammates" checked={form.shareLocation}
                  onChange={(_event, data) => set('shareLocation', data.checked === true)} />
                <Field label="Description" className="planning-form-wide">
                  <Textarea {...bind('description')} maxLength={4000} resize="vertical" />
                </Field>
                <fieldset className="planning-form planning-form-wide planning-factors">
                  <legend>EM Services priority factors</legend>
                  {priorityFactors.map(({ key, label }) => (
                    <Field key={key} label={label}>
                      <Textarea value={form.factors[key] || ''} maxLength={500} resize="vertical"
                        onChange={(_event, data) => set('factors', { ...form.factors, [key]: data.value })} />
                    </Field>
                  ))}
                </fieldset>
                <Field label="Additional remarks" className="planning-form-wide">
                  <Textarea {...bind('remarks')} maxLength={2000} resize="vertical" />
                </Field>
              </fieldset>
              {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions>
              <Button onClick={onClose} disabled={busy}>Close</Button>
              <Button appearance="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save duty'}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
