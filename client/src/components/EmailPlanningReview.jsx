import { useEffect, useId, useRef, useState } from 'react'
import {
  Badge, Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, MessageBar, MessageBarBody, Radio, RadioGroup, Spinner, Textarea,
} from '@fluentui/react-components'
import { Warning24Regular } from '@fluentui/react-icons'
import { apiRequest } from '../lib/api.js'
import { GRAPH_SCOPES } from '../auth/msal.js'
import AssignDutyDialog from '../features/planning/AssignDutyDialog.jsx'
import { initialDuty } from '../features/planning/planning.js'
import { REJECTION_REASON_LIMIT, emailReviewPrefill, importDecisionOutcome, rejectionReasonProblem } from '../lib/emailPlanning.js'
import { formatDuplicateSlot } from '../lib/duplicateReview.js'
import '../features/planning/planning.css'

const categories = ['Inspection', 'Resident Feedback', 'Cleaning', 'Horticulture', 'Contractor', 'Maintenance', 'Admin', 'Other']
const priorityFactors = [{ key: 'service', label: 'Service impact' }, { key: 'safety', label: 'Safety' }, { key: 'residents', label: 'Residents’ well-being' }, { key: 'concern', label: 'Actual concern' }]

const labels = { scheduled: 'Scheduled', unscheduled: 'Unscheduled', 'pending review': 'Pending review', completed: 'Completed', protected: 'Protected', cancelled: 'Cancelled' }

function DutyMatch({ match, assessment, getToken }) {
  const [details, setDetails] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const slots = match.startAt ? [{ startAt: match.startAt, endAt: match.endAt }] : match.slots ?? []
  async function open() {
    setLoading(true)
    setError('')
    try { setDetails((await apiRequest('/planning/duplicate-duties/' + match.id, { getToken })).duty) }
    catch (cause) { setError(cause.message) }
    finally { setLoading(false) }
  }
  return <article className="todo-duplicate-card">
    <div className="todo-duplicate-title"><strong>{match.title}</strong><Badge appearance="tint" color={match.status === 'completed' ? 'success' : match.status === 'scheduled' ? 'informative' : 'subtle'}>{labels[match.status] || match.status}</Badge></div>
    <p className="todo-duplicate-meta">{match.location || 'Location unavailable'}{match.historical && ' · Historical report'}</p>
    {slots.slice(0, 1).map((slot) => <p key={slot.startAt} className="todo-duplicate-meta">{formatDuplicateSlot(slot.startAt, slot.endAt)}{slots.length > 1 && ` · +${slots.length - 1} blocks`}</p>)}
    <div className="todo-duplicate-signals" aria-label="Deterministic matching signals">{match.reasons.map((reason) => <span key={reason}>{reason}</span>)}</div>
    {assessment && <p className="todo-duplicate-ai">AI-assisted assessment · {assessment}</p>}
    <div className="todo-duplicate-actions">
      <details><summary>Matching explanation</summary><p>Rule-based finding from the reported asset, location and category. A related report may concern a separate incident.</p><ul>{match.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>{slots.slice(1).map((slot) => <p key={slot.startAt}>{formatDuplicateSlot(slot.startAt, slot.endAt)}</p>)}</details>
      {match.kind === 'duty' && <Button type="button" size="small" appearance="secondary" disabled={loading} onClick={details ? () => setDetails(null) : open}>{loading ? 'Opening…' : details ? 'Back to review' : 'Open duty'}</Button>}
    </div>
    {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
    {details && <section className="todo-duplicate-details" aria-label="Existing duty details"><strong>{details.title}</strong><dl className="planning-details">
      <dt>Assigned officer</dt><dd>{details.officerName}</dd><dt>Status</dt><dd>{labels[details.status]}</dd><dt>Category</dt><dd>{details.category}</dd>
      {details.location && <><dt>Location</dt><dd>{details.location}</dd></>}{details.durationMinutes && <><dt>Effort</dt><dd>{details.durationMinutes} min</dd></>}
      {details.description && <><dt>Description</dt><dd>{details.description}</dd></>}
      {(details.startAt ? [{ startAt: details.startAt, endAt: details.endAt }] : details.slots ?? []).map((slot) => <div className="planning-detail-pair" key={slot.startAt}><dt>Scheduled</dt><dd>{formatDuplicateSlot(slot.startAt, slot.endAt)}</dd></div>)}
    </dl></section>}
  </article>
}

function DuplicateReview({ result, justification, onChange, officer, manager, dirty, getToken }) {
  const heading = useRef(null)
  useEffect(() => { if (result?.matches.length) heading.current?.focus() }, [result])
  if (!result && !officer && !dirty) return null
  return <section className="todo-duplicates" aria-label="Potential related duties">
    {officer?.decision === 'continue_as_new' && <p className="todo-duplicate-officer"><strong>Officer's justification</strong><br />{officer.justification} ({officer.candidates.length} potential matches reviewed)</p>}
    {dirty && <p role="status">Issue details changed. Potential matches will be checked again when you continue.</p>}
    {result && (result.matches.length ? <>
      <h3 ref={heading} tabIndex={-1}><Warning24Regular /> Potential related duties ({result.matches.length})</h3>
      {result.matches.map((match) => <DutyMatch key={match.kind + match.id} match={match} getToken={getToken} assessment={result.ai?.find((item) => item.id === match.id && item.status === 'available')?.recommendation?.assessment} />)}
      <Field label={manager ? "Manager's decision rationale" : "Why continue as a new duty?"} required><Textarea value={justification} onChange={(_, data) => onChange(data.value)} maxLength={500} rows={2} required /></Field>
    </> : <p>No potential related duties found in the current review.</p>)}
  </section>
}

function useDuplicateReview() {
  const [result, setResult] = useState(null)
  const [justification, setJustification] = useState('')
  const [dirty, setDirty] = useState(false)
  const generation = useRef(0)
  return { result, setResult, justification, setJustification, dirty, generation,
    payload: result ? { reviewToken: result.reviewToken, justification } : undefined,
    capture(cause) { if (cause.body?.code === 'duplicate_review_required') { setResult(cause.body); setDirty(false); setJustification('') } },
    apply(result) { setResult(result); setDirty(false); setJustification('') },
    invalidate() { generation.current++; setResult(null); setJustification(''); setDirty(true) },
    reset() { generation.current++; setResult(null); setJustification(''); setDirty(false) } }
}

export function EmailImportReview({ data, extracted, advice, me, getToken, tokenFor, onClose, onSubmitted }) {
  const { facts, prefill } = emailReviewPrefill(extracted, advice, me.id)
  const duplicate = useDuplicateReview()
  return <AssignDutyDialog options={{ officerId: me.id, importReview: {
    title: 'Add to My Plan', action: duplicate.result?.matches.length ? 'Continue as new' : 'Submit for manager approval',
    onMatchFieldsChange: duplicate.invalidate,
    duplicateReview: <DuplicateReview result={duplicate.result} justification={duplicate.justification} onChange={duplicate.setJustification} dirty={duplicate.dirty} getToken={getToken} />,
    notice: advice ? 'Source-reported details and editable AI suggestions. Confirm the initial effort, work location and travel requirements before submitting.' :
      'Source-reported details. Choose the category, initial effort, location and travel requirements for manager review.',
    facts, prefill,
  } }} officers={[{ id: me.id, name: me.displayName || 'Me' }]} categories={categories} priorityFactors={priorityFactors} getToken={getToken} onClose={onClose}
    onSave={async (_duty, duty) => {
      const graphToken = await tokenFor([...GRAPH_SCOPES.profile, ...GRAPH_SCOPES.tasks], true)()
      try {
        const result = await apiRequest('/planning/email-imports', { method: 'POST', getToken,
          body: { source: { graphToken, listId: data.listId, taskId: data.id, version: data.modifiedAt?.toISOString() }, duty, duplicateReview: duplicate.payload } })
        onSubmitted(result)
      } catch (cause) { duplicate.capture(cause); throw cause }
    }} />
}

// Rejecting is one decision with two kinds: an operational reason, always available for a pending
// request, or a duplicate of a related duty, offered only while the duplicate review is current and
// the duty details are valid (the server checks the review again).
function RejectRequestDialog({ duplicateAvailable, duplicateNote, reason, onReasonChange, onClose, onReject }) {
  const [choice, setChoice] = useState('general')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const pending = useRef(false)
  const note = useId()
  const kind = duplicateAvailable && choice === 'duplicate' ? 'duplicate' : 'general'
  const problem = rejectionReasonProblem(reason)
  async function confirm() {
    if (pending.current || problem) return
    pending.current = true
    setBusy(true)
    setError('')
    setWarning('')
    try {
      await onReject(kind, reason)
    } catch (cause) {
      if (importDecisionOutcome(cause) === 'stale') setWarning('Related duties changed. Check the updated list before rejecting as a duplicate.')
      else setError(cause.message || 'The request could not be rejected. Try again.')
      pending.current = false
      setBusy(false)
    }
  }
  return <Dialog open onOpenChange={(_event, data) => { if (!data.open && !pending.current) onClose() }}>
    <DialogSurface className="planning-dialog todo-reject-dialog" aria-describedby={note}>
      <DialogBody>
        <DialogTitle>Reject email duty request</DialogTitle>
        <DialogContent className="todo-reject-content">
          <p id={note}>The officer will see this reason. The Microsoft To Do task and email are not changed.</p>
          {duplicateAvailable ? <RadioGroup aria-label="Rejection type" value={kind} disabled={busy} onChange={(_event, data) => setChoice(data.value)}>
            <Radio value="general" label="Operational reason" />
            <Radio value="duplicate" label="Duplicate of a related duty" />
          </RadioGroup> : duplicateNote && <p>{duplicateNote}</p>}
          <Field label={kind === 'duplicate' ? 'Duplicate rationale' : 'Reason'} required hint={`${reason.length}/${REJECTION_REASON_LIMIT} characters`}
            validationMessage={reason && problem ? problem : undefined}>
            <Textarea value={reason} onChange={(_event, data) => onReasonChange(data.value)} maxLength={REJECTION_REASON_LIMIT} rows={3} readOnly={busy} />
          </Field>
          {warning && <MessageBar intent="warning" layout="multiline"><MessageBarBody>{warning}</MessageBarBody></MessageBar>}
          {error && <MessageBar intent="error" layout="multiline"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={onClose}>Back</Button>
          <Button className="planning-cancel-duty" disabled={busy || Boolean(problem)} onClick={confirm}>{busy ? 'Rejecting…' : 'Reject request'}</Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  </Dialog>
}

const closedMessage = (cause) => cause?.status === 404
  ? 'This request is no longer available to you, so it was removed from the queue.'
  : 'A decision was already recorded for this request, so it was removed from the queue.'

export function EmailImportQueue({ getToken }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // Open rejection dialog: the Reject… button to return focus to, and the duty details for a duplicate rejection.
  const [rejecting, setRejecting] = useState(null)
  // The reason is kept while the same request is open, including after Back or a failed attempt.
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState(null)
  const [focusTarget, setFocusTarget] = useState(null)
  const heading = useRef(null)
  const duplicate = useDuplicateReview()
  const setDuplicateResult = duplicate.setResult
  const generation = duplicate.generation
  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    const version = generation.current
    apiRequest('/planning/email-imports/' + selected.id + '/duplicates', { getToken, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted && generation.current === version) setDuplicateResult(result) },
      (cause) => { if (!controller.signal.aborted) setError(cause.message) },
    )
    return () => controller.abort()
  }, [selected, getToken, setDuplicateResult, generation])
  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/planning/email-imports', { getToken, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) { setRows(result.imports); setError('') } },
      (cause) => { if (!controller.signal.aborted) setError(cause.message) },
    )
    return () => controller.abort()
  }, [getToken, attempt])
  // Fluent restores focus when a dialog closes; this runs afterwards so focus lands on a control that still exists.
  useEffect(() => {
    if (!focusTarget) return
    const timer = setTimeout(() => (focusTarget === 'heading' ? heading.current : focusTarget)?.focus())
    return () => clearTimeout(timer)
  }, [focusTarget])
  // The request has left the queue: decided here, decided elsewhere, or no longer available.
  function finish(id, text, intent) {
    setRows((previous) => previous.filter((row) => row.id !== id))
    setSelected(null)
    setRejecting(null)
    setReason('')
    setNotice({ text, intent })
    setFocusTarget('heading')
  }
  async function reject(kind, text) {
    const body = kind === 'duplicate'
      ? { ...rejecting.payload, duplicateReview: { reviewToken: duplicate.result.reviewToken, justification: text } }
      : { rejection: { type: 'general', reason: text } }
    try {
      await apiRequest('/planning/email-imports/' + selected.id + '/reject', { getToken, method: 'POST', body })
    } catch (cause) {
      const outcome = importDecisionOutcome(cause)
      if (outcome === 'closed') return finish(selected.id, closedMessage(cause), 'warning')
      if (outcome === 'stale') duplicate.capture(cause)
      throw cause
    }
    finish(selected.id, kind === 'duplicate' ? 'Request rejected as a duplicate. The officer can see your rationale.' : 'Request rejected. The officer can see your reason.', 'success')
  }
  const duplicateAvailable = Boolean(duplicate.result?.matches.length && !duplicate.dirty && rejecting?.payload)
  const duplicateNote = duplicate.dirty ? 'The issue details changed. Check for related duties again to reject as a duplicate.'
    : duplicate.result?.matches.length && !duplicateAvailable ? 'To reject as a duplicate, complete the required duty details first.' : ''
  return <section className="panel cal-panel todo-import-queue">
    <div className="todo-advice-heading"><h2 ref={heading} tabIndex={-1}>Email duty requests</h2><Button size="small" onClick={() => { setNotice(null); setAttempt((value) => value + 1) }}>Refresh</Button></div>
    <p className="muted">Review and approve email duties submitted by officers on your team.</p>
    {notice && <MessageBar intent={notice.intent} politeness="polite" layout="multiline"><MessageBarBody>{notice.text}</MessageBarBody></MessageBar>}
    {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
    {!error && !rows && <Spinner size="small" label="Loading requests…" />}
    {rows?.length === 0 && <p>No pending email duty requests.</p>}
    {rows?.map((row) => <div key={row.id} className="todo-import-row"><div><strong>{row.reviewed.title}</strong><p>{row.officerName} · {row.reviewed.durationMinutes} min · {row.reviewed.category}</p></div>
      <Button onClick={() => {
        duplicate.reset()
        setNotice(null)
        setReason('')
        setRejecting(null)
        setSelected(row)
      }}>Review</Button></div>)}
    {selected && <AssignDutyDialog options={{ importReview: {
      title: 'Review email duty', action: duplicate.dirty ? 'Check for related duties' : duplicate.result?.matches.length ? 'Approve as new duty' : 'Approve and create duty', facts: selected.facts,
      onMatchFieldsChange: duplicate.invalidate,
      duplicateReview: <DuplicateReview result={duplicate.result} justification={duplicate.justification} onChange={duplicate.setJustification} officer={selected.duplicateReview?.officer} manager dirty={duplicate.dirty} getToken={getToken} />,
      onReject: setRejecting,
      notice: 'Officer-reviewed details below. Confirm the task scope, priority, effort and scheduling constraints before creating the duty.',
      prefill: initialDuty({ duty: selected.reviewed }),
    } }} officers={[{ id: selected.reviewed.officerId, name: selected.officerName }]} categories={categories} priorityFactors={priorityFactors}
      getToken={getToken} onClose={() => setSelected(null)} onSave={async (_duty, duty) => {
        if (duplicate.dirty) {
          duplicate.apply(await apiRequest('/planning/email-imports/' + selected.id + '/duplicates', { getToken, method: 'POST', body: duty }))
          return
        }
        try { await apiRequest('/planning/email-imports/' + selected.id + '/approve', { getToken, method: 'POST', body: { ...duty, duplicateReview: duplicate.payload } }) }
        catch (cause) {
          if (importDecisionOutcome(cause) === 'closed') return finish(selected.id, closedMessage(cause), 'warning')
          duplicate.capture(cause)
          throw cause
        }
        setRows((previous) => previous.filter((row) => row.id !== selected.id))
        setSelected(null)
      }} />}
    {selected && rejecting && <RejectRequestDialog duplicateAvailable={duplicateAvailable} duplicateNote={duplicateNote} reason={reason} onReasonChange={setReason}
      onClose={() => { setFocusTarget(rejecting.trigger); setRejecting(null) }} onReject={reject} />}
  </section>
}
