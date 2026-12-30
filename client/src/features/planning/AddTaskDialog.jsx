import { useId, useRef, useState } from 'react'
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, MessageBar, MessageBarBody,
  Select, Textarea,
} from '@fluentui/react-components'
import { Add16Regular, AddCircle24Regular, CheckmarkCircle16Filled, ChevronRight16Regular, Circle16Filled, Delete16Regular, Link24Regular } from '@fluentui/react-icons'
import { effortLabel, initialTask, OWN_TASK_LIMIT, ownTaskPayload, totalMinutes } from './ownTasks.js'
import TaskCasePicker from './TaskCasePicker.jsx'

const SOURCES = [
  { value: 'standalone', title: 'Standalone task', description: 'A task of your own.', Icon: AddCircle24Regular },
  { value: 'case', title: 'Linked to case', description: 'Break one of your cases into tasks.', Icon: Link24Regular },
]
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low']
const joined = (...values) => values.filter(Boolean).join(' · ')
const sgt = (value) => value.replace('T', ' ')
// Draft cards only need keys that differ from each other.
let nextDraftKey = 0
const draft = (values) => ({ ...initialTask(values), key: nextDraftKey++ })

function Options({ summary, children }) {
  return (
    <details className="assign-duty-section">
      <summary>
        <ChevronRight16Regular className="assign-duty-chevron" aria-hidden="true" />
        <span className="assign-duty-section-title">More options</span>
        {summary && <span className="assign-duty-section-values" title={summary}>{summary}</span>}
      </summary>
      <div className="planning-form assign-duty-section-fields">{children}</div>
    </details>
  )
}

function TaskFields({ form, set, categories }) {
  const bind = (key) => ({ name: key, value: form[key], onChange: (event) => set(key, event.target.value) })
  const office = !form.fieldVisit
  return (
    <>
      <Field label="Task title" required className="planning-form-wide assign-duty-essential">
        <Input {...bind('title')} className="assign-duty-rounded-control" placeholder="What needs to be done?" required maxLength={160} />
      </Field>
      <Field label="Category" required className="assign-duty-essential">
        <Select {...bind('category')} className="assign-duty-rounded-control" required>
          <option value="">Select a category</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </Select>
      </Field>
      <Field label="Estimated effort (minutes)" required className="assign-duty-essential">
        <Input {...bind('durationMinutes')} value={String(form.durationMinutes)} className="assign-duty-rounded-control" type="number"
          min={1} max={1440} required />
      </Field>
      <Field label="Priority" hint="Optional" className="assign-duty-essential">
        <Select {...bind('priority')} className="assign-duty-rounded-control">
          <option value="">No priority</option>
          {PRIORITIES.map((value) => <option key={value}>{value}</option>)}
        </Select>
      </Field>
      <Field label="Deadline (Singapore time)" hint="Optional" className="assign-duty-essential">
        <Input {...bind('deadline')} className="assign-duty-rounded-control" type="datetime-local" />
      </Field>
      <Field label="Description" className="planning-form-wide assign-duty-essential">
        <Textarea {...bind('description')} className="assign-duty-description" placeholder="Add any details" maxLength={4000} resize="vertical" rows={2} />
      </Field>
      <div className="planning-form-wide assign-duty-sections">
        <Options summary={joined(
          (form.windowStart || form.windowEnd) && `Window ${sgt(form.windowStart)}–${sgt(form.windowEnd)} SGT`,
          form.requiresFocus && 'Focus time', office && form.splittable && 'Split',
          form.fieldVisit && `Field visit${form.travelMinutes ? ` · ${form.travelMinutes} min travel` : ''}`, form.location.trim(),
          form.remarks.trim() && 'Remarks',
        )}>
          <Field label="Appointment window opens (Singapore time)">
            <Input {...bind('windowStart')} type="datetime-local" required={Boolean(form.windowEnd)} />
          </Field>
          <Field label="Appointment window closes (Singapore time)">
            <Input {...bind('windowEnd')} type="datetime-local" required={Boolean(form.windowStart)} />
          </Field>
          <Checkbox label="Prefer focus time" checked={form.requiresFocus} onChange={(_, data) => set('requiresFocus', data.checked === true)} />
          {office && <Checkbox label="Allow scheduling across multiple slots" checked={form.splittable}
            onChange={(_, data) => set('splittable', data.checked === true)} />}
          {office && form.splittable && <Field label="Minimum per segment (minutes)" required className="planning-form-wide"
            hint="The whole effort must fit before the schedule can be accepted.">
            <Input {...bind('minSegmentMinutes')} value={String(form.minSegmentMinutes)} type="number" min={1} max={form.durationMinutes} required />
          </Field>}
          <Field label="Work location type">
            <Select name="workType" value={form.fieldVisit ? 'field' : 'office'} onChange={(_, data) => set('fieldVisit', data.value === 'field')}>
              <option value="office">Office work</option>
              <option value="field">Field visit</option>
            </Select>
          </Field>
          {form.fieldVisit && <Field label="Travel buffer (minutes)" required
            hint="Reserved before the visit, unless your previous visit that day is at the same location.">
            <Input {...bind('travelMinutes')} value={String(form.travelMinutes)} type="number" min={1} max={1440} required />
          </Field>}
          <Field label={form.fieldVisit ? 'Visit location' : 'Location'} className="planning-form-wide">
            <Input {...bind('location')} maxLength={250} />
          </Field>
          <Field label="Remarks" className="planning-form-wide">
            <Textarea {...bind('remarks')} maxLength={2000} resize="vertical" rows={2} />
          </Field>
        </Options>
      </div>
    </>
  )
}

// Phase 5A (A001 Quick Task Capture): an officer adds their own flexible tasks to their Unscheduled Tasks, standalone or
// linked to one of their own cases, where several tasks can be drafted and saved together (a manual case breakdown). With
// `task` it edits that one task. `prefill` ({ mode, caseId, drafts }) opens it with editable drafts; a later reviewed AI
// suggestion can use it, but nothing here calls AI, and only the fields the officer may set are taken.
export default function AddTaskDialog({ categories, getToken, task, prefill, onClose, onSave }) {
  const editing = Boolean(task)
  const original = task?.linkedCase?.id ?? null
  const [source, setSource] = useState(() => (editing ? original : prefill?.caseId || prefill?.mode === 'case') ? 'case' : 'standalone')
  const [caseId, setCaseId] = useState(() => (editing ? original : prefill?.caseId) ?? null)
  const [drafts, setDrafts] = useState(() => (editing ? [task] : prefill?.drafts?.length ? prefill.drafts.slice(0, OWN_TASK_LIMIT) : [{}]).map(draft))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useRef(null)
  const sourceLabel = useId()
  const linked = source === 'case'
  const many = drafts.length > 1
  const minutes = totalMinutes(drafts)

  const setter = (index) => (key, value) => {
    setError('')
    setDrafts((old) => old.map((item, at) => at === index ? { ...item, [key]: value } : item))
  }
  const openOptions = (index) => {
    const card = form.current?.querySelector(`[data-draft="${index}"] .assign-duty-section`)
    if (card) card.open = true
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (linked && !caseId) {
      setError('Choose one of your cases, or select Standalone task.')
      return
    }
    let payloads
    try {
      payloads = drafts.map((item, index) => {
        try {
          return ownTaskPayload(item)
        } catch (cause) {
          throw Object.assign(new Error(many ? `Task ${index + 1}: ${cause.message}` : cause.message), { draftIndex: index })
        }
      })
    } catch (cause) {
      setError(cause.message)
      openOptions(cause.draftIndex)
      return
    }
    setBusy(true)
    setError('')
    try {
      const chosen = linked ? caseId : null
      await onSave(editing ? { ...payloads[0], ...(chosen !== original && { caseId: chosen }) } : { caseId: chosen, tasks: payloads })
    } catch (cause) {
      setError(cause.message)
      if (Number.isInteger(cause.body?.taskIndex)) openOptions(cause.body.taskIndex)
    } finally {
      setBusy(false)
    }
  }

  const action = editing ? 'Save task' : many ? `Add ${drafts.length} tasks` : 'Add task'
  return (
    <Dialog open onOpenChange={(_event, data) => { if (!data.open && !busy) onClose() }}>
      <DialogSurface className="planning-dialog assign-duty-dialog add-task-dialog">
        <form ref={form} onSubmit={submit} onInvalid={(event) => {
          const section = event.target.closest('.assign-duty-section')
          if (section) section.open = true
        }}>
          <DialogBody className="assign-duty-body">
            <DialogTitle className="assign-duty-title">{editing ? 'Edit task' : 'Add task'}</DialogTitle>
            <DialogContent className="assign-duty-content">
              <fieldset className="planning-form assign-duty-form" disabled={busy}>
                <div className="planning-form-wide assign-duty-source">
                  <span id={sourceLabel} className="assign-duty-source-label">Task type</span>
                  <div className="assign-duty-source-options" role="radiogroup" aria-labelledby={sourceLabel}>
                    {SOURCES.map(({ value, title, description, Icon }) => {
                      const id = `${sourceLabel}-${value}`
                      return <label className="assign-duty-source-card" key={value}>
                        <input type="radio" name={sourceLabel} value={value} checked={source === value} aria-labelledby={id}
                          aria-describedby={`${id}-description`} onChange={() => { setSource(value); setError('') }} />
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
                  {linked && <TaskCasePicker caseId={caseId} linkedCase={task?.linkedCase} getToken={getToken}
                    onSelect={(kase) => { setError(''); setCaseId(kase?.id ?? null) }} />}
                </div>
                {many ? drafts.map((item, index) => (
                  <section key={item.key} className="planning-form-wide add-task-card" data-draft={index} aria-label={`Task ${index + 1}`}>
                    <header className="add-task-card-header">
                      <h3>Task {index + 1}</h3>
                      <span>{effortLabel(Number(item.durationMinutes) || 0)}</span>
                      <Button type="button" size="small" appearance="subtle" icon={<Delete16Regular />}
                        aria-label={`Remove task ${index + 1}`} onClick={() => setDrafts((old) => old.filter((_, at) => at !== index))} />
                    </header>
                    <div className="planning-form">
                      <TaskFields form={item} set={setter(index)} categories={categories} />
                    </div>
                  </section>
                )) : <div className="planning-form-wide planning-form" data-draft={0}>
                  <TaskFields form={drafts[0]} set={setter(0)} categories={categories} />
                </div>}
                {linked && !editing && (
                  <div className="planning-form-wide add-task-more">
                    <Button type="button" size="small" appearance="secondary" icon={<Add16Regular />} disabled={drafts.length >= OWN_TASK_LIMIT}
                      onClick={() => setDrafts((old) => [...old, draft()])}>Add another task for this case</Button>
                    {many && <span className="add-task-total" aria-live="polite">{drafts.length} tasks · {effortLabel(minutes)} estimated in total</span>}
                  </div>
                )}
                <p className="planning-form-wide assign-duty-note">
                  {editing ? 'Changes apply to your Unscheduled Tasks. Regenerate an open draft to use them.'
                    : 'Added to your Unscheduled Tasks. Nothing is scheduled until you generate and accept a schedule.'}
                </p>
              </fieldset>
            </DialogContent>
            <DialogActions className="assign-duty-actions">
              {error && <MessageBar className="assign-duty-error" intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button appearance="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : action}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
