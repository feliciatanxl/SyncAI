import { useEffect, useId, useState } from 'react'
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface,
  DialogTitle, Field, Input, MessageBar, MessageBarBody, Spinner,
} from '@fluentui/react-components'
import {
  Add16Regular, CalendarLtr20Regular, ChevronRight16Regular, Clock20Regular, Food20Regular, Target20Regular,
} from '@fluentui/react-icons'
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

function PreferenceCard({ title, icon, wide, children }) {
  const label = useId()
  return (
    <section className={wide ? 'planning-preference-card planning-form-wide' : 'planning-preference-card'} aria-labelledby={label}>
      <h3 id={label} className="planning-preference-heading">
        <span aria-hidden="true">{icon}</span>{title}
      </h3>
      {children}
    </section>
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
      const saved = await apiRequest(PATH, { getToken, method: 'PUT', body: { ...form, maxMinutes: Number(form.maxMinutes) } })
      onSaved(saved)
    } catch (cause) {
      setError(cause.message)
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !saving) onClose() }}>
      <DialogSurface className="planning-dialog planning-preferences-dialog">
        <form onSubmit={submit}>
          <DialogBody className="planning-preferences-body">
            <DialogTitle className="planning-preferences-title">Schedule preferences</DialogTitle>
            <DialogContent className="planning-preferences-content">
              {!form && !error && <Spinner label="Loading preferences" />}
              {form && (
                <fieldset className="planning-form planning-preferences-form" disabled={saving}>
                  <p className="planning-form-wide planning-preference-time-zone">All times are in Singapore time.</p>
                  <PreferenceCard title="Working days" icon={<CalendarLtr20Regular />} wide>
                    <div className="planning-preference-days">
                      {WEEKDAYS.map((name, index) => {
                        const day = index + 1
                        return <Checkbox className="planning-preference-day" key={day} label={name.slice(0, 3)}
                          aria-label={name} checked={form.days.includes(day)}
                          onChange={(_, data) => set('days', data.checked ? [...form.days, day] : form.days.filter((value) => value !== day))} />
                      })}
                    </div>
                  </PreferenceCard>
                  <PreferenceCard title="Working hours and workload" icon={<Clock20Regular />}>
                    <div className="planning-form planning-preference-fields">
                      <Field label="Work starts" required><Input type="time" required {...bind('workStart')} /></Field>
                      <Field label="Work ends" required><Input type="time" required {...bind('workEnd')} /></Field>
                      <Field label="Maximum daily workload (minutes)" required className="planning-form-wide">
                        <Input type="number" min={1} max={1440} step={1} required {...bind('maxMinutes')} />
                      </Field>
                    </div>
                  </PreferenceCard>
                  <PreferenceCard title="Lunch breaks" icon={<Food20Regular />}>
                    <div className="planning-form planning-preference-fields">
                      <PeriodFields label="Default lunch" period={{ start: form.lunchStart, end: form.lunchEnd }}
                        onChange={({ start, end }) => setForm((current) => ({ ...current, lunchStart: start, lunchEnd: end }))} />
                    </div>
                    <details className="planning-preference-overrides">
                      <summary><ChevronRight16Regular aria-hidden="true" />Lunch by weekday</summary>
                      <p>Leave both fields blank to use the default lunch for that day.</p>
                      <div className="planning-form planning-preference-fields">
                        {WEEKDAYS.map((name, index) => {
                          const day = index + 1
                          return form.days.includes(day) && <PeriodFields key={day} label={name + ' lunch'}
                            period={form.lunchByDay[day] ?? EMPTY_PERIOD}
                            onChange={(period) => set('lunchByDay', { ...form.lunchByDay, [day]: period })} />
                        })}
                      </div>
                    </details>
                  </PreferenceCard>
                  <PreferenceCard title="Preferred focus periods" icon={<Target20Regular />} wide>
                    {form.focus.map((period, index) => (
                      <div key={index} className="planning-form planning-preference-fields planning-preference-focus">
                        <PeriodFields label={'Focus period ' + (index + 1)} period={period}
                          onChange={(value) => set('focus', form.focus.map((slot, position) => position === index ? value : slot))} />
                        <Button type="button" className="planning-form-wide" appearance="subtle"
                          onClick={() => set('focus', form.focus.filter((_, position) => position !== index))}>Remove focus period {index + 1}</Button>
                      </div>
                    ))}
                    <Button type="button" icon={<Add16Regular />} onClick={() => set('focus', [...form.focus, EMPTY_PERIOD])}>Add focus period</Button>
                  </PreferenceCard>
                </fieldset>
              )}
            </DialogContent>
            <DialogActions className="planning-preferences-actions">
              {error && <MessageBar className="planning-preferences-error" intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              <Button type="button" onClick={onClose} disabled={saving}>Close</Button>
              <Button type="button" onClick={onManageExceptions} disabled={saving}>Availability exceptions</Button>
              <Button type="submit" appearance="primary" disabled={!form || saving}>{saving ? 'Saving…' : 'Save preferences'}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
