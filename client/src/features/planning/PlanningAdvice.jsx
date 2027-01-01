import { useId, useState } from 'react'
import { Button, Checkbox, Field, Input, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { ArrowRight16Regular, Flag16Regular, Sparkle20Regular, SplitHorizontal16Regular, Target16Regular } from '@fluentui/react-icons'
import { apiRequest } from '../../lib/api.js'
import { actionableDraftInsights } from './draftReview.js'

const STATUS = {
  restricted: 'AI review is limited to approved synthetic examples. The scheduler’s explanations are available.',
  disabled: 'AI review is unavailable because its service is not configured. The scheduler’s explanations are available.',
  timeout: 'AI review timed out. The scheduler’s explanations are available.',
  busy: 'AI review is busy. Try again later. The scheduler’s explanations are available.',
  invalid: 'AI review returned an invalid result. The scheduler’s explanations are available.',
  unavailable: 'AI review is temporarily unavailable. The scheduler’s explanations are available.',
}
const FACTOR = { service: 'Service impact', safety: 'Safety', residents: 'Residents’ well-being',
  concern: 'Reported concern', deadline: 'Deadline', sla: 'SLA' }
const RATIONALE = {
  safety: 'The description may warrant a closer look at safety before deciding priority.',
  service: 'The description suggests service impact deserves a closer look.',
  residents: 'The description suggests a potential effect on residents.',
  concern: 'The reported concern may affect how the duty should be prioritised.',
  unclear: 'The description provides limited evidence for interpreting priority.',
}
const RISK = { safety: 'Potential safety concern', service: 'Potential service disruption', residents: 'Potential resident impact',
  information_gap: 'Potential information gap' }

function Status({ status }) {
  if (!status || !STATUS[status]) return null
  return <p role="status">{STATUS[status]}</p>
}

export function DutyAdvice({ id, getToken, onApproved }) {
  const recommendationId = useId()
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState({})
  const [minimum, setMinimum] = useState('')
  const [error, setError] = useState('')
  const path = '/planning/assignments/' + id
  const advice = result?.recommendation
  const current = result?.current

  async function review() {
    setBusy(true)
    setError('')
    setChecked({})
    setMinimum('')
    try {
      setResult(await apiRequest(path + '/ai-review', { getToken, method: 'POST', body: {} }))
    } catch (cause) {
      setResult({ status: cause.status === 429 ? 'busy' : 'unavailable' })
    } finally {
      setBusy(false)
    }
  }

  async function approve() {
    setBusy(true)
    setError('')
    try {
      await apiRequest(path + '/ai-approval', { getToken, method: 'POST',
        body: { recommendationId: advice.id, changes: Object.keys(checked).filter((key) => checked[key]),
          ...(checked.split && { minSegmentMinutes: Number(minimum) }) },
      })
      onApproved()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  const changes = advice ? [
    advice.priority !== 'unchanged' && advice.priority !== current.priority &&
      { key: 'priority', label: 'Manual priority', before: current.priority || 'None recorded', after: advice.priority, Icon: Flag16Regular },
    advice.focus === 'suggest' && { key: 'focus', label: 'Preferred focus work', before: 'Off', after: 'On', Icon: Target16Regular },
    advice.split === 'suggest' && { key: 'split', label: 'Allow splitting', before: 'Off', after: 'On with a segment minimum', Icon: SplitHorizontal16Regular },
  ].filter(Boolean) : []

  return <details className="planning-review-disclosure planning-duty-review">
    <summary><span className="sp-ai-heading"><span className="sp-ai-icon"><Sparkle20Regular aria-hidden="true" /></span>AI duty review</span></summary>
    <div className="planning-review-heading">
      <span className="planning-review-secondary">Approved synthetic duties only</span>
      <Button size="small" appearance="secondary" type="button" onClick={review} disabled={busy}>
        {busy ? 'Reviewing…' : advice ? 'Refresh AI review' : 'Get AI recommendation'}
      </Button>
    </div>
    <Status status={result?.status} />
    {advice && <>
      <p className="planning-review-copy"><strong>AI interpretation</strong> {RATIONALE[advice.rationale]}</p>
      {advice.risks.length > 0 && <ul className="planning-review-labels" aria-label="Potential concerns">
        {advice.risks.map((key) => <li key={key} className="planning-review-tag">{RISK[key]}</li>)}
      </ul>}
      {changes.length ? <ul className="planning-review-cards" aria-label="Recommended changes">
        {changes.map(({ key, label, before, after, Icon }) => <li key={key} className="planning-review-card">
          <Icon aria-hidden="true" />
          <div>
            <strong>{label}</strong>
            <div className="planning-review-change" id={recommendationId + key}>
              <span>Current <b>{before}</b></span><ArrowRight16Regular aria-hidden="true" />
              <span>Suggested <b>{after}</b></span>
            </div>
          </div>
          {result.canApprove && <Checkbox label="Approve" aria-label={'Approve ' + label.toLowerCase()}
            aria-describedby={recommendationId + key} checked={Boolean(checked[key])} disabled={busy}
            onChange={(_, data) => setChecked((value) => ({ ...value, [key]: data.checked === true }))} />}
          {key === 'split' && checked.split && <Field className="planning-review-segment" label="Minimum per segment (minutes)">
            <Input type="number" min={1} value={minimum} onChange={(_, data) => setMinimum(data.value)} disabled={busy} />
          </Field>}
        </li>)}
      </ul> : <p className="planning-review-secondary">No attribute changes suggested.</p>}
      {advice.missing.length > 0 && <p className="planning-review-copy sp-ai-warning-panel">
        <strong>Information to check</strong> {advice.missing.map((key) => FACTOR[key]).join(', ')}
      </p>}
      <details className="planning-review-disclosure">
        <summary>Reasoning and uncertainty</summary>
        {advice.factors.length > 0 && <p><strong>Considered</strong> {advice.factors.map((key) => FACTOR[key]).join(', ')}</p>}
        <p>{advice.uncertainty === 'limited_information' ? 'Limited information. Verify the duty details.' : 'Check the suggestion against recorded facts.'}</p>
      </details>
      {result.canApprove && changes.length > 0 && <>
        <Button className="planning-review-apply" type="button" appearance="primary" onClick={approve}
          disabled={busy || !Object.values(checked).some(Boolean) || (checked.split && !(Number(minimum) >= 1))}>
          Apply selected recommendations
        </Button>
      </>}
    </>}
    {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
  </details>
}

export function DraftAdvice({ draft, getToken }) {
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const insights = actionableDraftInsights(result?.highlights ?? [], draft.summary.unscheduled)

  async function review() {
    setBusy(true)
    try {
      setResult(await apiRequest('/planning/drafts/' + draft.id + '/ai-review',
        { getToken, method: 'POST', body: { revision: draft.revision } }))
    } catch (cause) {
      setResult({ status: cause.status === 429 ? 'busy' : 'unavailable' })
    } finally {
      setBusy(false)
    }
  }

  return <section className="planning-review-section planning-ai-review" aria-label="AI insights">
    <div className="planning-review-heading">
      <h3 className="sp-ai-heading"><span className="sp-ai-icon"><Sparkle20Regular aria-hidden="true" /></span>AI insights</h3>
      <Button size="small" appearance="secondary" type="button" onClick={review} disabled={busy}>{busy ? 'Reviewing…' : 'Get AI draft highlights'}</Button>
    </div>
    <p className="planning-review-secondary">AI selects what to review for approved synthetic duties. Scheduling facts come from the planner.</p>
    <Status status={result?.status} />
    {result?.status === 'available' && (insights.length > 0 ? <ul className="planning-review-insights" aria-label="AI-selected follow-ups">
      {insights.map(({ id, title, deadlineRisk }) => <li key={id} className={deadlineRisk ? 'sp-ai-warning-panel' : undefined}>
        <strong>{title}</strong>
        <p>{deadlineRisk ? 'Check the recorded deadline or SLA and decide how to handle the remaining effort.'
          : 'Review why this duty is unscheduled before accepting the draft.'}</p>
      </li>)}
    </ul> : <p role="status" className="planning-review-empty">No noteworthy AI insights for this draft.</p>)}
  </section>
}
