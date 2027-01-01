import { useEffect, useId, useState } from 'react'
import { Button, Combobox, Field, MessageBar, MessageBarBody, Option, Spinner } from '@fluentui/react-components'
import { apiRequest } from '../../lib/api.js'
import { linkableCase, toPlanningInput } from './planning.js'
import { caseStage } from './ownTasks.js'

// Phase 5A (A001): a searchable list of the cases the officer may link a task to. It reads the existing Case Action Centre
// list, which for an officer holds only their own active cases on their team; closed, cancelled and archived ones are
// left out (linkableCase). The server checks the case again when the tasks are saved, so this list grants nothing.
export default function TaskCasePicker({ caseId, linkedCase, getToken, onSelect }) {
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState(null)
  const [query, setQuery] = useState(null)
  const hint = useId()

  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/cases', { getToken, signal: controller.signal }).then(({ cases }) => {
      if (!controller.signal.aborted) setResult({ cases: cases.filter(linkableCase)
        .map(({ id, number, title, stage, deadline }) => ({ id, number, title, stage, deadline })) })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: error.message })
    })
    return () => controller.abort()
  }, [getToken, retry])

  const cases = result?.cases ?? []
  const selected = cases.find(({ id }) => id === caseId) ?? (linkedCase?.id === caseId ? linkedCase : null)
  const label = (kase) => `${kase.number} · ${kase.title}`
  const text = query ?? (selected ? label(selected) : '')
  const search = (query ?? '').trim().toLowerCase()
  const shown = search ? cases.filter((kase) => label(kase).toLowerCase().includes(search)) : cases

  if (!result) return <Spinner size="tiny" label="Loading your cases" />
  if (result.error) {
    return (
      <div className="assign-duty-case">
        <MessageBar intent="warning"><MessageBarBody>{result.error}</MessageBarBody></MessageBar>
        <Button type="button" size="small" onClick={() => { setResult(null); setRetry((count) => count + 1) }}>Retry cases</Button>
      </div>
    )
  }
  return (
    <div className="assign-duty-case">
      <Field label="Case" required className="assign-duty-essential"
        hint={cases.length ? 'Search by case number or title. Only your own open cases are listed.' : 'You have no open cases to link. Add a standalone task instead.'}>
        <Combobox className="assign-duty-rounded-control add-task-case-search" placeholder="Search your cases" value={text}
          selectedOptions={selected ? [selected.id] : []} aria-describedby={selected ? hint : undefined} required
          onInput={(event) => setQuery(event.target.value)}
          onOptionSelect={(_event, data) => {
            setQuery(null)
            onSelect(cases.find(({ id }) => id === data.optionValue) ?? null)
          }}
          onOpenChange={(_event, data) => { if (!data.open) setQuery(null) }}>
          {shown.map((kase) => (
            <Option key={kase.id} value={kase.id} text={label(kase)}>
              <span className="add-task-case-option">
                <span>{label(kase)}</span>
                <span className="add-task-case-stage">{caseStage(kase.stage)}</span>
              </span>
            </Option>
          ))}
          {shown.length === 0 && cases.length > 0 && <Option disabled value="" text="">No cases match your search</Option>}
        </Combobox>
      </Field>
      {selected && (
        <p id={hint} className="assign-duty-case-details add-task-case-details">
          <span><strong>{selected.number}</strong>{selected.title}</span>
          <span>{caseStage(selected.stage)}{selected.deadline
            && <> · Case deadline <time dateTime={selected.deadline}>{toPlanningInput(selected.deadline).replace('T', ' ')} SGT</time></>}</span>
        </p>
      )}
    </div>
  )
}
