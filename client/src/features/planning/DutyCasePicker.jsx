import { useEffect, useState } from 'react'
import { Button, Field, MessageBar, MessageBarBody, Select, Spinner } from '@fluentui/react-components'
import { apiRequest } from '../../lib/api.js'
import { linkableCase, toPlanningInput } from './planning.js'

export default function DutyCasePicker({ linkedCase, caseId, getToken, onSelect }) {
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/cases', { getToken, signal: controller.signal }).then(({ cases }) => {
      if (!controller.signal.aborted) setResult({
        cases: cases.map(({ id, number, title, ownerId, deadline, stage, cancelledAt, archivedAt }) =>
          ({ id, number, title, ownerId, deadline, stage, cancelledAt, archivedAt })),
      })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: error.message })
    })
    return () => controller.abort()
  }, [getToken, retry])

  const cases = result?.cases ?? []
  const selected = cases.find(({ id }) => id === caseId) ?? (linkedCase?.id === caseId ? linkedCase : null)
  const available = cases.filter(linkableCase)

  return (
    <div className="assign-duty-case">
      {!result && <Spinner size="tiny" label="Loading cases" />}
      {result?.error && (
        <>
          <MessageBar intent="warning"><MessageBarBody>{result.error}</MessageBarBody></MessageBar>
          <Button type="button" size="small" onClick={() => { setResult(null); setRetry((count) => count + 1) }}>Retry cases</Button>
        </>
      )}
      {result?.cases && (
        <Field label="Linked case" className="assign-duty-essential" required
          hint={available.length ? undefined : 'No open cases are available to link.'}>
          <Select className="assign-duty-rounded-control" required value={caseId ?? ''}
            onChange={(_, data) => onSelect(cases.find(({ id }) => id === data.value), data.value)}>
            <option value="">Select a case</option>
            {selected && !available.some(({ id }) => id === selected.id) && <option value={selected.id}>{selected.number} · {selected.title}</option>}
            {available.map(({ id, number, title }) => <option key={id} value={id}>{number} · {title}</option>)}
          </Select>
        </Field>
      )}
      {selected && (
        <div className="assign-duty-case-details">
          {!result?.cases && <p>{selected.number} · {selected.title}</p>}
          {selected.deadline && (
            <p><strong>Case deadline</strong> <time dateTime={selected.deadline}>{toPlanningInput(selected.deadline).replace('T', ' ')} SGT</time></p>
          )}
          <p>{selected.stage === 'closed'
            ? 'Closed case. The existing duty remains scheduled separately.'
            : 'Assign this duty to an officer from the case’s team.'}</p>
        </div>
      )}
    </div>
  )
}
