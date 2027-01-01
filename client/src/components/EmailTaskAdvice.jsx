import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, Field, Input, MessageBar, MessageBarBody, Select, Spinner } from '@fluentui/react-components'
import { Sparkle20Regular, Warning16Regular } from '@fluentui/react-icons'
import { GRAPH_SCOPES } from '../auth/msal.js'
import { apiRequest } from '../lib/api.js'
import { getTaskDetails } from '../lib/graph.js'
import { emailTaskDigest } from '../lib/taskEmail.js'

const CATEGORIES = ['Inspection', 'Resident Feedback', 'Cleaning', 'Horticulture', 'Contractor', 'Maintenance', 'Admin', 'Other']
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low', 'unchanged']
const statusMessages = {
  restricted: 'Only approved synthetic email fixtures can be analysed.',
  disabled: 'The AI service is not configured.',
  busy: 'The AI service is busy. Try again shortly.',
  timeout: 'The AI service did not respond in time. Try again.',
  invalid: 'The AI service returned an unsupported recommendation. Try again.',
  unavailable: 'AI analysis is temporarily unavailable.',
}

function sameTask(a, b) {
  return a.id === b.id && a.listId === b.listId && a.title === b.title &&
    +a.modifiedAt === +b.modifiedAt && a.body.content === b.body.content && a.body.contentType === b.body.contentType &&
    a.status === b.status && a.importance === b.importance && +a.due === +b.due
}

function AdviceList({ title, items, empty, collapsed = false, warning = false }) {
  const content = items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>{empty}</p>
  const attention = warning && items.length > 0
  return collapsed ? <details className={'todo-disclosure todo-advice-list' + (attention ? ' todo-advice-warning-row' : '')}>
    <summary>{attention && <Warning16Regular aria-hidden="true" />}{title} ({items.length})</summary>{content}</details>
    : <section className={'todo-advice-list' + (attention ? ' sp-ai-warning-panel' : '')}>
      <h4>{attention && <Warning16Regular aria-hidden="true" />}{title}</h4>{content}</section>
}
function Recommendation({ advice, onReview }) {
  const [values, setValues] = useState(advice)
  const set = (key, value) => { const next = { ...values, [key]: value }; setValues(next); onReview?.(next) }
  return <div className="todo-advice-result">
    <Field label="Suggested duty title">
      <Input value={values.title} maxLength={160} onChange={(_, data) => set('title', data.value)} />
    </Field>
    <div className="todo-advice-cards">
      <Field className="todo-advice-card" label="Priority">
        <Select value={values.priority} onChange={(_, data) => set('priority', data.value)}>
          {PRIORITIES.map((value) => <option key={value} value={value}>{value === 'unchanged' ? 'Requires review' : value}</option>)}
        </Select>
      </Field>
      <Field className="todo-advice-card" label="Estimated initial effort (minutes)">
        <Input type="number" min={1} max={1440} value={String(values.effortMinutes)}
          onChange={(_, data) => set('effortMinutes', data.value)} />
      </Field>
      <Field className="todo-advice-card" label="Category">
        <Select value={values.category} onChange={(_, data) => set('category', data.value)}>
          {CATEGORIES.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
      </Field>
      <Field className="todo-advice-card" label="Duty type">
        <Select value={values.dutyType} onChange={(_, data) => set('dutyType', data.value)}>
          <option value="flexible">Flexible</option><option value="fixed">Fixed · requires confirmed time</option>
        </Select>
      </Field>
    </div>
    <p className="todo-advice-caption">{advice.effortScope} only. Total resolution or repair time requires assessment.</p>
    <Checkbox label="Prefer uninterrupted focus time" checked={values.requiresFocus}
      onChange={(_, data) => set('requiresFocus', data.checked === true)} />
    <AdviceList title="Missing information" items={advice.missingInformation} empty="No additional information identified." warning />
    <AdviceList title="Suggested action steps" items={advice.steps} empty="No additional steps." collapsed />
    <AdviceList title="Operational concerns" items={advice.operationalConcerns} empty="No additional concerns identified." collapsed warning />
    <details className="todo-disclosure">
      <summary>Recommendation explanations</summary>
      <p><strong>Priority</strong> {advice.priorityExplanation}</p>
      <p><strong>Effort estimate</strong> {advice.effortExplanation}</p>
    </details>
    <p className="todo-advice-caption">AI suggestions require human review. Edits are local to this dialog.</p>
  </div>
}

export default function EmailTaskAdvice({ data, parsed, tokenFor, getToken, onTaskChanged, onEligible, onReview, initialAdvice }) {
  const [eligibility, setEligibility] = useState(null)
  const [state, setState] = useState(() => initialAdvice ? { status: 'available', recommendation: initialAdvice } : null)
  const activeRequest = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    if (!getToken) return
    Promise.all([emailTaskDigest(parsed, data.body), apiRequest('/task-intelligence/ai-fixtures', { getToken, signal: controller.signal })])
      .then(([digest, response]) => {
        if (controller.signal.aborted) return
        const approved = Boolean(digest && response.digests?.includes(digest))
        onEligible?.(approved)
        setEligibility({ digest, status: !approved ? 'restricted' : response.configured ? 'ready' : 'disabled' })
      }).catch(() => { if (!controller.signal.aborted) setEligibility({ status: 'unavailable' }) })
    return () => controller.abort()
  }, [data, parsed, getToken, onEligible])

  useEffect(() => () => activeRequest.current?.abort(), [])

  async function analyse() {
    if (activeRequest.current || eligibility?.status !== 'ready') return
    const controller = new AbortController()
    activeRequest.current = controller
    setState({ status: 'loading' })
    onReview?.(null)
    const read = () => getTaskDetails({ getToken: tokenFor(GRAPH_SCOPES.tasks), listId: data.listId, taskId: data.id, signal: controller.signal })
    try {
      const before = await read()
      if (controller.signal.aborted) return
      if (!sameTask(data, before)) { onTaskChanged(before); return }
      const response = await apiRequest('/task-intelligence/ai-review', { method: 'POST', body: { digest: eligibility.digest }, getToken, signal: controller.signal })
      if (controller.signal.aborted) return
      const after = await read()
      if (controller.signal.aborted) return
      if (!sameTask(data, after)) { onTaskChanged(after); return }
      setState(response)
      if (response.status === 'available') onReview?.(response.recommendation)
    } catch (error) {
      if (!controller.signal.aborted) setState({ status: error.status === 429 ? 'busy' : error.body?.status === 'restricted' ? 'restricted' : 'unavailable' })
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null
    }
  }

  const status = eligibility?.status
  return <section className="todo-advice" aria-labelledby="todo-advice-heading">
    <div className="todo-advice-heading">
      <h3 id="todo-advice-heading" className="sp-ai-heading"><span className="sp-ai-icon"><Sparkle20Regular aria-hidden="true" /></span>AI task intelligence</h3>
      <Button appearance="secondary" disabled={status !== 'ready' || state?.status === 'loading'} onClick={analyse}>
        {state?.status === 'available' ? 'Analyse again' : 'Analyse with SyncAI'}
      </Button>
    </div>
    {(!eligibility && getToken) && <p className="todo-advice-caption">Checking synthetic fixture eligibility…</p>}
    {status && status !== 'ready' && <p className="todo-advice-caption">{statusMessages[status]}</p>}
    {status === 'ready' && !state && <p className="todo-advice-caption">Approved synthetic exercise. Recommendations are advisory.</p>}
    {state?.status === 'loading' && <Spinner size="small" label="Analysing the synthetic task…" />}
    {state && !['loading', 'available'].includes(state.status) && <MessageBar intent="warning"><MessageBarBody>{statusMessages[state.status] ?? statusMessages.unavailable}</MessageBarBody></MessageBar>}
    {state?.status === 'available' && <Recommendation key={JSON.stringify(state.recommendation)} advice={state.recommendation} onReview={onReview} />}
  </section>
}
