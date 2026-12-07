import { useEffect, useState } from 'react'
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface,
  DialogTitle, Field, Input, MessageBar, MessageBarBody, Spinner,
} from '@fluentui/react-components'
import { apiRequest } from '../../lib/api.js'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const EMPTY_PERIOD = { start: '', end: '' }
const PATH = '/planning/preferences'

function validate(form) {
  if (!form.days.length) throw new Error('Select at least one working day.')
  if (form.workStart >= form.workEnd) throw new Error('Working hours must end after they start.')
  const lunch = { start: form.lunchStart, end: form.lunchEnd }
  const lunches = form.days.map((day) => {
    const override = form.lunchByDay[day]
    return override && (override.start || override.end) ? override : lunch
  })
  const focus = form.focus.filter(({ start, end }) => start || end)
  for (const { start, end } of [...lunches, lunch, ...focus]) {
    if ((start || end) && (!start || !end || start >= end || start < form.workStart || end > form.workEnd)) {
      throw new Error('Lunch and focus periods must start and end within working hours.')
    }
  }
  const overlaps = (first, second) => second.start && first.start < second.end && second.start < first.end
  if (focus.some((slot, index) => [...focus.slice(0, index), ...lunches].some((other) => overlaps(slot, other)))) {
    throw new Error('Focus periods must be separate from each other and from lunch on working days.')
  }
}

function PeriodFields({ label, period, onChange }) {
  return (
    <>
      <Field label={label + ' start'}>
        <Input type="time" value={period.start} onChange={(_, data) => onChange({ ...period, start: data.value })} />
      </Field>
      <Field label={label + ' end'}>
        <Input type="time" value={period.end} onChange={(_, data) => onChange({ ...period, end: data.value })} />
      </Field>
    </>
  )
}

export default function SchedulePreferencesDialog({ getToken, onClose, onSaved, onManageExceptions }) {
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const bind = (key) => ({ value: String(form[key]), onChange: (_, data) => set(key, data.value) })

  useEffect(() => {
    const controller = new AbortController()
    apiRequest(PATH, { getToken, signal: controller.signal }).then(
      (preferences) => { if (!controller.signal.aborted) setForm(preferences) },
      (cause) => { if (!controller.signal.aborted) setError(cause.message) },
    )
    return () => controller.abort()
  }, [getToken])

  async function submit(event) {
    event.preventDefault()
    if (!form || saving) return
    setError('')
    setSaving(true)
    try {
      validate(form)
      await apiRequest(PATH, { getToken, method: 'PUT', body: { ...form, maxMinutes: Number(form.maxMinutes) } })
      onSaved()
    } catch (cause) {
      setError(cause.message)
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !saving) onClose() }}>
      <DialogSurface className="planning-dialog">
        <form onSubmit={submit}>
          <DialogBody>
            <DialogTitle>Schedule preferences</DialogTitle>
            <DialogContent>
              {!form && !error && <Spinner label="Loading preferences" />}
              {form && (
                <fieldset className="planning-form" disabled={saving}>
                  <p className="planning-form-wide small muted">All times are in Singapore time.</p>
                  <fieldset className="planning-form-wide planning-preference-days">
                    <legend>Working days</legend>
                    {WEEKDAYS.map((name, index) => {
                      const day = index + 1
                      return <Checkbox key={day} label={name} checked={form.days.includes(day)}
                        onChange={(_, data) => set('days', data.checked ? [...form.days, day] : form.days.filter((value) => value !== day))} />
                    })}
                  </fieldset>
                  <Field label="Work starts" required><Input type="time" required {...bind('workStart')} /></Field>
                  <Field label="Work ends" required><Input type="time" required {...bind('workEnd')} /></Field>
                  <PeriodFields label="Default lunch" period={{ start: form.lunchStart, end: form.lunchEnd }}
                    onChange={({ start, end }) => setForm((current) => ({ ...current, lunchStart: start, lunchEnd: end }))} />
                  <details className="planning-form-wide">
                    <summary>Lunch by weekday</summary>
                    <p className="small muted">Leave both fields blank to use the default lunch for that day.</p>
                    <div className="planning-form">
                      {WEEKDAYS.map((name, index) => {
                        const day = index + 1
                        return form.days.includes(day) && <PeriodFields key={day} label={name + ' lunch'}
                          period={form.lunchByDay[day] ?? EMPTY_PERIOD}
                          onChange={(period) => set('lunchByDay', { ...form.lunchByDay, [day]: period })} />
                      })}
                    </div>
                  </details>
                  <Field label="Maximum daily workload (minutes)" required className="planning-form-wide">
                    <Input type="number" min={1} max={1440} step={1} required {...bind('maxMinutes')} />
                  </Field>
                  <fieldset className="planning-form planning-form-wide planning-factors">
                    <legend>Preferred focus periods</legend>
                    {form.focus.map((period, index) => (
                      <div key={index} className="planning-form planning-form-wide">
                        <PeriodFields label={'Focus period ' + (index + 1)} period={period}
                          onChange={(value) => set('focus', form.focus.map((slot, position) => position === index ? value : slot))} />
                        <Button type="button" className="planning-form-wide" appearance="subtle"
                          onClick={() => set('focus', form.focus.filter((_, position) => position !== index))}>Remove focus period {index + 1}</Button>
                      </div>
                    ))}
                    <Button type="button" className="planning-form-wide" onClick={() => set('focus', [...form.focus, EMPTY_PERIOD])}>Add focus period</Button>
                  </fieldset>
                </fieldset>
              )}
              {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions>
              <Button onClick={onClose} disabled={saving}>Close</Button>
              <Button type="button" onClick={onManageExceptions} disabled={saving}>Availability exceptions</Button>
              <Button type="submit" appearance="primary" disabled={!form || saving}>{saving ? 'Saving…' : 'Save preferences'}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
