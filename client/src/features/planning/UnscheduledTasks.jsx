import { useEffect, useId, useRef, useState } from 'react'
import { Draggable } from '@fullcalendar/react/interaction'
import { Button, DrawerBody, DrawerHeader, DrawerHeaderTitle, OverlayDrawer, Select, Spinner } from '@fluentui/react-components'
import { Dismiss20Regular } from '@fluentui/react-icons'

export default function UnscheduledTasks({ wide, open, onClose, tasks, loading, error, accessDenied, filtered, viewDuty,
  mine, priorityFactors, deadlineLabel, now, canDrag }) {
  const list = useRef(null)
  // Phase 5A (A001): tasks linked to the same case can be listed together. The filter lists only the cases the backlog's
  // tasks already show, so it reveals nothing new.
  const [caseFilter, setCaseFilter] = useState('')
  const filterId = useId()
  const cases = [...new Map(tasks.filter(({ linkedCase }) => linkedCase).map(({ linkedCase }) => [linkedCase.id, linkedCase])).values()]
    .sort((a, b) => a.number.localeCompare(b.number))
  const chosen = cases.some(({ id }) => id === caseFilter) ? caseFilter : ''
  const listed = chosen ? tasks.filter(({ linkedCase }) => linkedCase?.id === chosen) : tasks
  useEffect(() => {
    if (!wide || !open || !canDrag || !list.current) return
    const draggable = new Draggable(list.current, {
      itemSelector: '[data-drag-duty]',
      eventData: { create: false },
      minDistance: 8,
    })
    return () => draggable.destroy()
  }, [wide, open, canDrag, chosen])
  const contents = (
    <div className="planning-task-contents" aria-busy={loading}>
      {loading && <Spinner size="tiny" label="Loading tasks" />}
      {error && <p>{accessDenied ? 'You don’t have access to these tasks.' : 'Tasks are temporarily unavailable.'}</p>}
      {!loading && !error && tasks.length === 0 && (
        <p>{filtered ? 'No tasks match your filters.' : 'Flexible duties appear here until they’re scheduled.'}</p>
      )}
      {cases.length > 0 && (
        <div className="planning-backlog-filter">
          <label htmlFor={filterId}>Case</label>
          <Select id={filterId} size="small" value={chosen} onChange={(_, data) => setCaseFilter(data.value)}>
            <option value="">All tasks</option>
            {cases.map(({ id, number, title }) => <option key={id} value={id}>{number} · {title}</option>)}
          </Select>
        </div>
      )}
      {listed.length > 0 && (
        <ul ref={list} className="planning-backlog-list">
          {listed.map((duty) => {
            const priorities = priorityFactors.filter(({ key }) => duty.factors?.[key]).map(({ label }) => label)
            const due = [duty.deadline, duty.slaDue].filter(Boolean).sort()[0]
            const overdue = due && Date.parse(due) <= +now
            const sla = due && due === duty.slaDue
            return (
              <li key={duty.id}>
                <button type="button" className="planning-task"
                  data-drag-duty={canDrag && wide && duty.status === 'unscheduled' ? duty.id : undefined}
                  onClick={() => viewDuty(duty)}>
                  <strong>{duty.title}</strong>
                  <span>{duty.category}{!mine ? ' · ' + duty.officerName : ''}</span>
                  {duty.linkedCase && <span className="planning-task-case">Case {duty.linkedCase.number}</span>}
                  {duty.addedByOfficer && <span className="planning-task-added">{duty.ownTask ? 'Added by you' : 'Added by officer'}</span>}
                  {duty.fieldVisit && duty.travelMinutes > 0 && <span>Field visit · {duty.travelMinutes} min configured travel</span>}
                  {priorities.length > 0 && <span className="planning-task-priority">Priority: {priorities.join(' · ')}</span>}
                  <span className="planning-task-timing">
                    <span data-overdue={Boolean(overdue)}>{due
                      ? (overdue ? (sla ? 'SLA overdue · ' : 'Overdue · ') : sla ? 'SLA due ' : 'Due ') + deadlineLabel(due)
                      : 'No deadline'}</span>
                    <span>{duty.missingEffort > 0 ? duty.missingEffort + ' min unscheduled'
                      : (duty.progress?.unscheduledMinutes ?? duty.durationMinutes) + ' min'}</span>
                  </span>
                  {(duty.progress?.reviewRequired || duty.progress?.carryOver) && <span>
                    {duty.progress.reviewRequired ? 'Rebooking required' : 'Carry-over'}
                  </span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
  const close = <Button size="small" appearance="subtle" aria-label="Close unscheduled tasks" icon={<Dismiss20Regular />} onClick={onClose} />

  if (wide) {
    return (
      <aside id="planning-backlog" className="planning-backlog" hidden={!open} aria-labelledby="planning-backlog-title">
        <div className="planning-backlog-header">
          <h2 id="planning-backlog-title">Unscheduled Tasks</h2>
          {close}
        </div>
        {contents}
      </aside>
    )
  }

  return (
    <OverlayDrawer id="planning-backlog" className="planning-task-drawer" position="end" size="small"
      open={open} onOpenChange={(_event, data) => { if (!data.open) onClose() }} aria-labelledby="planning-backlog-title">
      <DrawerHeader>
        <DrawerHeaderTitle action={close} heading={{ id: 'planning-backlog-title' }}>Unscheduled Tasks</DrawerHeaderTitle>
      </DrawerHeader>
      <DrawerBody>{contents}</DrawerBody>
    </OverlayDrawer>
  )
}
