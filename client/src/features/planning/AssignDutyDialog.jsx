import { useId, useRef, useState } from 'react'
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, MessageBar, MessageBarBody, Select, Textarea,
} from '@fluentui/react-components'
import { AddCircle24Regular, CheckmarkCircle16Filled, ChevronRight16Regular, Circle16Filled, Link24Regular } from '@fluentui/react-icons'
import { dutyEditPayload, initialDuty } from './planning.js'
import { apiRequest } from '../../lib/api.js'
import DutyCasePicker from './DutyCasePicker.jsx'

const joined = (...values) => values.filter(Boolean).join(' · ')
const dateTime = (value) => value.replace('T', ' ')
const assignmentSources = [
  { value: 'standalone', title: 'Standalone duty', description: 'Create a new operational duty.', Icon: AddCircle24Regular },
  { value: 'case', title: 'Link to a case', description: 'Assign an action for an existing case.', Icon: Link24Regular },
]

function timeRange(start, end) {
  if (!start || !end) return ''
  return `${dateTime(start)}–${start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : dateTime(end)} SGT`
}

function DutySection({ title, summary, children, sectionRef, initiallyOpen = false }) {
  return (
    <details className="assign-duty-section" ref={sectionRef} open={initiallyOpen}>
      <summary>
        <ChevronRight16Regular className="assign-duty-chevron" aria-hidden="true" />
        <span className="assign-duty-section-title">{title}</span>
        {summary && <span className="assign-duty-section-values" title={summary}>{summary}</span>}
      </summary>
      <div className="planning-form assign-duty-section-fields">{children}</div>
    </details>
  )
}

export default function AssignDutyDialog({ options, officers, categories, priorityFactors, getToken, onClose, onSave }) {
  const { duty } = options
  const [form, setForm] = useState(() => initialDuty(options))
  const [source, setSource] = useState(() => duty?.linkedCase ? 'case' : 'standalone')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [examples, setExamples] = useState(null)
  const [loadingExamples, setLoadingExamples] = useState(false)
  const sourceLabel = useId()
  const scheduling = useRef(null)
  const travel = useRef(null)
  const preferences = useRef(null)
  const initiallyFixed = duty ? duty.type === 'fixed' : Boolean(options.start)
  const fixed = form.type === 'fixed'
  const canSplit = !fixed && !form.fieldVisit
  const rebookingRequired = duty?.progress?.reviewRequired && !fixed && form.fieldVisit
  const factorCount = priorityFactors.filter(({ key }) => form.factors[key]?.trim()).length

  const set = (key, value) => {
    setError('')
    setForm((old) => ({
      ...old, [key]: value, ...(['title', 'description', 'category'].includes(key) && old[key] !== value && { aiFixture: null }),
    }))
  }
  const bind = (key) => ({ name: key, value: form[key], onChange: (event) => set(key, event.target.value) })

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
    if (source === 'case' && !form.caseId) {
      setError('Choose a case or select Standalone duty.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const assignment = source === 'case' ? form : { ...form, caseId: null }
      await onSave(duty, dutyEditPayload(assignment, duty))
    } catch (err) {
      setError(err.message)
      const code = err.body?.code
      if (err.dutyField === 'minSegmentMinutes') preferences.current.open = true
      if (err.dutyField === 'windowStart' || err.dutyField === 'startAt' ||
        ['protected_overlap', 'outlook_unverified'].includes(code) || (code === 'rebooking_required' && fixed)) {
        scheduling.current.open = true
      }
      if (code === 'rebooking_required' && !fixed) travel.current.open = true
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_event, data) => { if (!data.open && !busy) onClose() }}>
      <DialogSurface className="planning-dialog assign-duty-dialog">
        <form onSubmit={submit} onInvalid={(event) => {
          const section = event.target.closest('.assign-duty-section')
          if (section) section.open = true
        }}>
          <DialogBody className="assign-duty-body">
            <DialogTitle className="assign-duty-title">{duty ? 'Edit duty assignment' : 'Assign duty'}</DialogTitle>
            <DialogContent className="assign-duty-content">
              <fieldset className="planning-form assign-duty-form" disabled={busy}>
                <div className="planning-form-wide assign-duty-source">
                  <span id={sourceLabel} className="assign-duty-source-label">Assignment source</span>
                  <div className="assign-duty-source-options" role="radiogroup" aria-labelledby={sourceLabel}>
                    {assignmentSources.map(({ value, title, description, Icon }) => {
                      const id = `${sourceLabel}-${value}`
                      return <label className="assign-duty-source-card" key={value}>
                        <input type="radio" name={sourceLabel} value={value} checked={source === value}
                          aria-labelledby={id} aria-describedby={`${id}-description`} onChange={() => {
                            setSource(value)
                            setError('')
                          }} />
                        <Icon className="assign-duty-source-icon" aria-hidden="true" />
                        {source === value
                          ? <CheckmarkCircle16Filled className="assign-duty-source-check" aria-hidden="true" />
                          : <Circle16Filled className="assign-duty-source-dot" aria-hidden="true" />}
                        <span className="assign-duty-source-copy">
                          <span id={id} className="assign-duty-source-title">{title}</span>
                          <span id={`${id}-description`} className="assign-duty-source-description">{description}</span>
                        </span>
                      </label>
                    })}
                  </div>
                  {source === 'case' && <DutyCasePicker linkedCase={duty?.linkedCase} caseId={form.caseId} getToken={getToken}
                    onSelect={(kase, id) => {
                      setError('')
                      setForm((old) => ({
                        ...old, caseId: id || null,
                        officerId: !duty && kase && officers.some(({ id: officerId }) => officerId === kase.ownerId) ? kase.ownerId : old.officerId,
                      }))
                    }} />}
                </div>
                <Field label="Duty title" required hint="Visible to authorised teammates." className="planning-form-wide assign-duty-essential">
                  <Input {...bind('title')} className="assign-duty-rounded-control" placeholder="Enter duty title" required maxLength={160} />
                </Field>
                <Field label="Assigned officer" required className="assign-duty-essential">
                  <Select {...bind('officerId')} className="assign-duty-rounded-control" required>
                    <option value="">Select an officer</option>
                    {officers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </Select>
                </Field>
                <Field label="Duty category" required className="assign-duty-essential">
                  <Select {...bind('category')} className="assign-duty-rounded-control" required>
                    <option value="">Select a category</option>
                    {categories.map((category) => <option key={category}>{category}</option>)}
                  </Select>
                </Field>
                <Field label="Assignment type" required className="assign-duty-essential">
                  <Select name="type" className="assign-duty-rounded-control" value={form.type} onChange={(_, data) => {
                    set('type', data.value)
                    if (data.value === 'fixed') scheduling.current.open = true
                  }}>
                    <option value="flexible">Flexible · Unscheduled</option>
                    <option value="fixed">Fixed time · Protected</option>
                  </Select>
                </Field>
                <Field label="Estimated duration (minutes)" required className="assign-duty-essential">
                  <Input {...bind('durationMinutes')} className="assign-duty-rounded-control" value={String(form.durationMinutes)}
                    type="number" min={1} max={1440} required />
                </Field>
                <Field label="Description" className="planning-form-wide assign-duty-essential">
                  <Textarea {...bind('description')} className="assign-duty-description"
                    placeholder="Describe the action required" maxLength={4000} resize="vertical" rows={2} />
                </Field>
                <div className="planning-form-wide assign-duty-sections">
                  <DutySection title="Scheduling constraints" sectionRef={scheduling} initiallyOpen={initiallyFixed} summary={joined(
                    fixed && (timeRange(form.startAt, form.endAt) || 'Fixed time'),
                    (form.windowStart || form.windowEnd) && (`Window ${timeRange(form.windowStart, form.windowEnd)}`.trim()),
                    form.deadline && `Due ${dateTime(form.deadline)} SGT`,
                    form.slaDue && `SLA ${dateTime(form.slaDue)} SGT`,
                    fixed && form.requiresOutlook && 'Outlook verification',
                  )}>
                    {fixed && (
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
                  </DutySection>
                  <DutySection title="Work location and travel" sectionRef={travel} summary={joined(
                    form.fieldVisit && 'Field visit', form.location.trim(), form.fieldVisit && form.travelMinutes && `${form.travelMinutes} min travel`,
                    form.shareLocation && 'Shared location',
                  )}>
                    <Field label="Work location type">
                      <Select value={form.fieldVisit ? 'field' : 'office'} onChange={(_, data) => set('fieldVisit', data.value === 'field')}>
                        <option value="office">Office-based</option>
                        <option value="field">Field visit</option>
                      </Select>
                    </Field>
                    {form.fieldVisit && <Field label="Travel buffer (minutes)" required hint="Used between field visits at different or unknown locations.">
                      <Input {...bind('travelMinutes')} value={String(form.travelMinutes)} type="number" min={1} max={1440} required />
                    </Field>}
                    {rebookingRequired && (
                      <Checkbox className="planning-form-wide" label="Approve rebooking the unfinished field visit"
                        checked={form.approveRebooking} onChange={(_, data) => set('approveRebooking', data.checked === true)} />
                    )}
                    <Field label={form.fieldVisit ? 'Visit location' : 'Location'}>
                      <Input {...bind('location')} maxLength={250} />
                    </Field>
                    <Checkbox className="planning-form-wide" label="Share location with authorised teammates" checked={form.shareLocation}
                      onChange={(_event, data) => set('shareLocation', data.checked === true)} />
                  </DutySection>
                  <DutySection title="Priority and scheduling preferences" sectionRef={preferences} summary={joined(
                    form.priority && `${form.priority} priority`, !fixed && form.requiresFocus && 'Focus time',
                    canSplit && form.splittable && (form.minSegmentMinutes ? `Split · ${form.minSegmentMinutes} min minimum` : 'Split enabled'),
                  )}>
                    <Field label="Manual priority">
                      <Select {...bind('priority')}>
                        <option value="">None recorded</option>
                        {['Critical', 'High', 'Medium', 'Low'].map((value) => <option key={value}>{value}</option>)}
                      </Select>
                    </Field>
                    {!fixed && <Checkbox label="Prefer focus time" checked={form.requiresFocus}
                      onChange={(_, data) => set('requiresFocus', data.checked === true)} />}
                    {canSplit && (
                      <>
                        <Checkbox className="planning-form-wide" label="Allow scheduling across multiple slots" checked={form.splittable}
                          onChange={(_, data) => set('splittable', data.checked === true)} />
                        {form.splittable && <Field label="Minimum per segment (minutes)" required hint="The full estimated effort must fit before the schedule can be accepted.">
                          <Input {...bind('minSegmentMinutes')} value={String(form.minSegmentMinutes)} type="number"
                            min={1} max={form.durationMinutes} required />
                        </Field>}
                      </>
                    )}
                  </DutySection>
                  <DutySection title="EM Services priority factors" summary={factorCount > 0 ? `${factorCount} of ${priorityFactors.length} recorded` : ''}>
                    {priorityFactors.map(({ key, label }) => (
                      <Field key={key} label={label}>
                        <Textarea value={form.factors[key] || ''} maxLength={500} resize="vertical" rows={2}
                          onChange={(_event, data) => set('factors', { ...form.factors, [key]: data.value })} />
                      </Field>
                    ))}
                  </DutySection>
                  <DutySection title="Additional remarks" summary={form.remarks.trim() ? 'Remarks recorded' : ''}>
                    <Field label="Remarks" className="planning-form-wide">
                      <Textarea {...bind('remarks')} maxLength={2000} resize="vertical" rows={2} />
                    </Field>
                  </DutySection>
                  {import.meta.env.DEV && !duty && <DutySection title="Development examples">
                    {examples ? <Field label="Synthetic AI example" className="planning-form-wide">
                      <Select value={form.aiFixture || ''} onChange={(_, data) => selectExample(data.value)}>
                        <option value="">Choose an example</option>
                        {examples.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                      </Select>
                    </Field> : <Button type="button" size="small" onClick={loadExamples} disabled={loadingExamples}>Load synthetic AI examples</Button>}
                  </DutySection>}
                </div>
              </fieldset>
            </DialogContent>
            <DialogActions className="assign-duty-actions">
              {error && <MessageBar className="assign-duty-error" intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button appearance="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save duty'}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
