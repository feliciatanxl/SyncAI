import { useEffect, useRef, useState } from 'react'
import {
  Badge, Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, MessageBar, MessageBarBody,
} from '@fluentui/react-components'
import { EffortDetails, ProgressHistory } from './DutyProgress.jsx'
import { DutyAdvice } from './PlanningAdvice.jsx'
import { BlockConflicts } from './PlanningConflicts.jsx'
import { ownTaskState } from './ownTasks.js'

export default function DutyDetails({ duty, priorityFactors, formatTime, onClose, onEdit, onCancel, onPlace, onRecord, advice, conflicts, outlook, guidance,
  onEditTask, onDeleteTask }) {
  const [confirmation, setConfirmation] = useState(false)
  // The Cancel duty or Delete task button is replaced by the question, so focus moves to the question (PR review,
  // 1 Jan 2027), as it does when a block is returned from a draft.
  const question = useRef(null)
  useEffect(() => { if (confirmation) question.current?.focus() }, [confirmation])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const manageable = duty.canManage && duty.status !== 'cancelled'
  // Phase 5A (A001): a task the officer added themselves, which they may edit or delete while it is unscheduled.
  const own = onEditTask && onDeleteTask ? ownTaskState(duty) : null
  const editable = own?.editable === true

  async function cancel() {
    setBusy(true)
    setError('')
    try {
      await (editable ? onDeleteTask : onCancel)(duty)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_event, data) => { if (!data.open && !busy) onClose() }}>
      <DialogSurface className="planning-dialog">
        <DialogBody>
          <DialogTitle>{duty.title}</DialogTitle>
          <DialogContent>
            <Badge appearance="tint" color={duty.status === 'protected' ? 'informative' : 'subtle'}>
              {duty.blockProgress
                ? duty.blockProgress.completedMinutes === duty.blockProgress.plannedMinutes ? 'Work confirmed' : 'Unfinished block'
                : { protected: 'Protected duty', scheduled: 'Scheduled', unscheduled: 'Unscheduled', cancelled: 'Cancelled',
                  review: 'Rebooking required', completed: 'Completed' }[duty.status]}
            </Badge>
            {duty.addedByOfficer && <Badge appearance="outline" color="informative" className="planning-added-by">
              {duty.ownTask ? 'Added by you' : 'Added by officer'}</Badge>}
            <dl className="planning-details">
              <dt>Assigned officer</dt><dd>{duty.officerName}</dd>
              <dt>Category</dt><dd>{duty.category}</dd>
              {duty.linkedCase && <><dt>Linked case</dt><dd>{duty.linkedCase.number} · {duty.linkedCase.title}{duty.linkedCase.stage === 'closed' ? ' · Closed' : ''}</dd></>}
              {duty.startAt && <><dt>Starts</dt><dd>{formatTime(duty.startAt)}</dd><dt>Ends</dt><dd>{formatTime(duty.endAt)}</dd></>}
              {duty.windowStart && <><dt>Appointment window</dt><dd>{formatTime(duty.windowStart)} to {formatTime(duty.windowEnd)}</dd></>}
              {duty.durationMinutes && <><dt>Duration</dt><dd>{duty.durationMinutes} min</dd></>}
              {duty.splittable && <><dt>Minimum per segment</dt><dd>{duty.minSegmentMinutes} min</dd></>}
              {duty.missingEffort > 0 && <><dt>Unplaced in this draft</dt><dd>{duty.missingEffort} min</dd></>}
              {duty.blockProgress && <><dt>Confirmed in this block</dt>
                <dd>{duty.blockProgress.completedMinutes} of {duty.blockProgress.plannedMinutes} min</dd></>}
              <EffortDetails progress={duty.progress} />
              {duty.fieldVisit && <><dt>Work location type</dt><dd>Field visit · {duty.travelMinutes} min configured travel</dd></>}
              {duty.deadline && <><dt>Deadline</dt><dd>{formatTime(duty.deadline)}</dd></>}
              {duty.slaDue && <><dt>SLA deadline</dt><dd>{formatTime(duty.slaDue)}</dd></>}
              {duty.priority && <><dt>Manual priority</dt><dd>{duty.priority}</dd></>}
              {duty.location && <><dt>Location</dt><dd>{duty.location}</dd></>}
              {duty.description && <><dt>Description</dt><dd>{duty.description}</dd></>}
              {priorityFactors.filter(({ key }) => duty.factors?.[key]).map(({ key, label }) => (
                <div className="planning-detail-pair" key={key}><dt>{label}</dt><dd>{duty.factors[key]}</dd></div>
              ))}
              {duty.remarks && <><dt>Remarks</dt><dd>{duty.remarks}</dd></>}
              {outlook && <><dt>Outlook</dt><dd>{outlook}</dd></>}
            </dl>
            <BlockConflicts conflicts={conflicts} guidance={guidance} />
            <ProgressHistory history={duty.progressHistory} formatTime={formatTime} />
            {advice && <DutyAdvice id={duty.id} {...advice} />}
            {own && !own.editable && <p className="assign-duty-note">{own.reason}</p>}
            {confirmation && <p className="planning-duty-confirm" ref={question} tabIndex={-1}>{editable ? 'Delete this task? It is removed from your Unscheduled Tasks. Its record is kept, and a linked case is not changed.'
              : 'Cancel this assignment? It will be removed from the active calendar or backlog.'}</p>}
            {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={confirmation ? () => setConfirmation(false) : onClose}>{confirmation ? (editable ? 'Keep task' : 'Keep duty') : 'Close'}</Button>
            {manageable && !confirmation && <Button appearance="secondary" className="planning-cancel-duty" onClick={() => setConfirmation(true)}>Cancel duty</Button>}
            {manageable && !confirmation && <Button appearance="secondary" onClick={() => onEdit(duty)}>Edit duty</Button>}
            {editable && !confirmation && <Button appearance="secondary" className="planning-cancel-duty" onClick={() => setConfirmation(true)}>Delete task</Button>}
            {editable && !confirmation && <Button appearance="secondary" onClick={() => onEditTask(duty)}>Edit task</Button>}
            {!confirmation && onPlace && <Button appearance="primary" onClick={onPlace}>Place in draft</Button>}
            {!confirmation && onRecord && <Button appearance="primary" onClick={onRecord}>Record progress</Button>}
            {confirmation && <Button appearance="primary" disabled={busy} onClick={cancel}>{busy ? (editable ? 'Deleting…' : 'Cancelling…')
              : editable ? 'Delete task' : 'Confirm cancellation'}</Button>}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
