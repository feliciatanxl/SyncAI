import { Button, MessageBar, MessageBarBody } from '@fluentui/react-components'

// Phase 3D.2 Sub-batch 4B: named conflicts for commitments that later changes left invalid. They are explained, never
// resolved automatically: each one says what an authorised person can do.
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's')

// Inside a block's details: what conflicts with this block, and any guidance on who can change it.
export function BlockConflicts({ conflicts = [], guidance }) {
  if (!conflicts.length && !guidance) return null
  return (
    <MessageBar intent="warning" className="planning-block-conflicts" layout="multiline">
      <MessageBarBody>
        {conflicts.length > 0 && <>
          <strong>{conflicts.length === 1 ? 'Scheduling conflict' : plural(conflicts.length, 'scheduling conflict')}</strong>
          <ul className="planning-conflict-list">
            {conflicts.map((conflict) => (
              <li key={conflict.code + conflict.message}>{conflict.message}{conflict.resolution && <span> {conflict.resolution}</span>}</li>
            ))}
          </ul>
        </>}
        {guidance && <p className="planning-conflict-guidance">{guidance}</p>}
      </MessageBarBody>
    </MessageBar>
  )
}

// Above the calendar: one compact, collapsed warning for every conflict, each with a way to go to it.
export function ConflictSummary({ conflicts, team, onShow }) {
  if (!conflicts.length) return null
  const heading = team ? plural(conflicts.length, 'team booking conflict') + ' with officers’ availability'
    : plural(conflicts.length, 'scheduling conflict') + ' with your availability'
  return (
    <MessageBar intent="warning" className="planning-conflicts" layout="multiline">
      <MessageBarBody>
        <details>
          <summary>{heading}. Nothing has been moved.</summary>
          <ul className="planning-conflict-list">
            {conflicts.map((conflict) => (
              <li key={conflict.code + conflict.message}>
                <span>{conflict.message}{conflict.resolution && <span className="planning-conflict-resolution"> {conflict.resolution}</span>}</span>
                <Button size="small" appearance="subtle" onClick={() => onShow(conflict)}
                  aria-label={'Show in calendar: ' + conflict.message}>Show</Button>
              </li>
            ))}
          </ul>
        </details>
      </MessageBarBody>
    </MessageBar>
  )
}
