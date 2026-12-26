import { RuleError } from './teams.js'

const MINUTE = 60_000

// Both the backlog and the scheduler use the same parent accounting.
export const progressJoins = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(sum(p.completed_minutes), 0)::int AS done,
      count(*)::int AS recorded,
      COALESCE(bool_or(p.completed_minutes < p.planned_minutes), false) AS unfinished,
      COALESCE(bool_or(p.entry_id IS NULL AND p.assignment_revision = a.revision), false) AS fixed_resolved,
      COALESCE(bool_or(p.assignment_revision = a.revision AND p.completed_minutes < p.planned_minutes), false) AS current_unfinished,
      jsonb_agg(jsonb_build_object(
        'id', p.id, 'entryId', p.entry_id, 'startAt', p.start_at, 'endAt', p.end_at,
        'completedMinutes', p.completed_minutes, 'plannedMinutes', p.planned_minutes, 'recordedAt', p.recorded_at
      ) ORDER BY p.recorded_at DESC, p.id) AS history
    FROM duty_progress p WHERE p.assignment_id = a.id
  ) effort ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(sum(minutes) FILTER (WHERE e.end_at > now()), 0)::int AS future,
      COALESCE(sum(minutes) FILTER (WHERE e.end_at <= now()), 0)::int AS awaiting
    FROM schedule_entries e
    CROSS JOIN LATERAL (SELECT floor(extract(epoch FROM (e.end_at - e.start_at)) / 60)::int AS minutes) length
    WHERE e.assignment_id = a.id AND e.active
      AND NOT EXISTS (SELECT 1 FROM duty_progress p WHERE p.entry_id = e.id)
  ) booked ON true
`

export const progressColumns = `
  jsonb_build_object(
    'required', d.duration_minutes, 'completed', effort.done, 'recorded', effort.recorded,
    'unfinished', effort.unfinished, 'review', CASE WHEN a.type = 'fixed' THEN effort.fixed_resolved
      ELSE d.field_visit AND effort.current_unfinished END,
    'future', CASE WHEN a.type = 'fixed' AND NOT effort.fixed_resolved AND a.end_at > now() THEN d.duration_minutes ELSE booked.future END,
    'awaiting', CASE WHEN a.type = 'fixed' AND NOT effort.fixed_resolved AND a.end_at <= now() THEN d.duration_minutes ELSE booked.awaiting END
  )
`

export function effortBalance({ required, completed, recorded, unfinished, review, future, awaiting }) {
  const remainingMinutes = Math.max(0, required - completed)
  const futureMinutes = Math.min(remainingMinutes, future)
  const awaitingMinutes = Math.min(remainingMinutes - futureMinutes, awaiting)
  const unscheduledMinutes = remainingMinutes - futureMinutes - awaitingMinutes
  const reviewRequired = review && unscheduledMinutes > 0
  return {
    requiredMinutes: required, completedMinutes: completed, remainingMinutes, futureMinutes, awaitingMinutes, unscheduledMinutes,
    recorded, carryOver: unfinished && remainingMinutes > 0, reviewRequired,
    status: remainingMinutes === 0 ? 'completed' : reviewRequired ? 'review' : completed > 0 ? 'in_progress' : 'outstanding',
  }
}

function invalid(message) {
  return new RuleError(400, 'invalid_progress', message)
}

export function progressInput({ completedMinutes, assignmentRevision } = {}) {
  if (!Number.isInteger(completedMinutes) || completedMinutes < 0 || completedMinutes > 1440) {
    throw invalid('Enter the actual completed effort as whole minutes from 0 to 1440.')
  }
  if (assignmentRevision !== undefined && (!Number.isInteger(assignmentRevision) || assignmentRevision < 1)) {
    throw invalid('Provide the current appointment revision.')
  }
  return { completedMinutes, assignmentRevision }
}

export async function recordDutyProgress(db, actor, assignmentId, entryId, { completedMinutes, assignmentRevision }) {
  const { rows: [target] } = await db.query(`
    SELECT a.type, a.revision, a.start_at AS "fixedStart", a.end_at AS "fixedEnd", d.title,
      d.duration_minutes AS required, d.field_visit AS "fieldVisit", e.id AS "entryId", e.active,
      e.start_at AS "entryStart", e.end_at AS "entryEnd"
    FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
    LEFT JOIN schedule_entries e ON e.assignment_id = a.id AND e.id = $3
    WHERE a.id = $1 AND a.officer_id = $2 AND a.cancelled_at IS NULL
  `, [assignmentId, actor.id, entryId])
  if (!target || (entryId ? !target.entryId : target.type !== 'fixed')) {
    throw new RuleError(404, 'progress_target_not_found', 'This scheduled duty was not found in your calendar.')
  }
  if (!entryId && assignmentRevision !== target.revision) {
    throw new RuleError(409, 'assignment_changed', 'This appointment changed. Reopen its details before recording progress.')
  }
  const { rows: [previous] } = await db.query(`
    SELECT id, completed_minutes AS "completedMinutes" FROM duty_progress
    WHERE assignment_id = $1 AND
      (entry_id = $2 OR ($2::uuid IS NULL AND entry_id IS NULL AND assignment_revision = $3))
  `, [assignmentId, entryId, target.revision])
  if (previous) {
    if (previous.completedMinutes === completedMinutes) return previous
    throw new RuleError(409, 'progress_already_recorded', 'Progress was already confirmed for this calendar block.')
  }
  if (entryId && !target.active) throw new RuleError(409, 'progress_not_active', 'This calendar block is no longer active.')
  const { rows: [balance] } = await db.query(`
    SELECT COALESCE(sum(completed_minutes), 0)::int AS completed FROM duty_progress WHERE assignment_id = $1
  `, [assignmentId])
  const start = entryId ? target.entryStart : target.fixedStart
  const end = entryId ? target.entryEnd : target.fixedEnd
  const planned = Math.min(Math.floor((end - start) / MINUTE), target.required - balance.completed)
  if (planned <= 0 || completedMinutes > planned) {
    throw invalid('Completed effort cannot exceed the effort in this block or the duty’s remaining effort.')
  }
  const { rows: [saved] } = await db.query(`
    INSERT INTO duty_progress (assignment_id, entry_id, assignment_revision, actor_id, title, start_at, end_at, planned_minutes, completed_minutes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, completed_minutes AS "completedMinutes"
  `, [assignmentId, entryId, target.revision, actor.id, target.title, start, end, planned, completedMinutes])
  if (entryId && !target.fieldVisit) await db.query('UPDATE schedule_entries SET active = false WHERE id = $1', [entryId])
  return saved
}

// Recorded blocks keep their committed time on the officer's calendar and daily workload, whatever effort was
// confirmed (time-based accounting: an implementation assumption, not a confirmed EM Services policy). They come
// from the progress history itself (who recorded the work and the block's own times), so later edits,
// cancellation or reassignment never move or erase that time. A block that is still one of the officer's current
// commitments (an active field-visit entry, or a fixed booking with the same identity and times) is left out so
// the same time is not listed twice.
export async function completedBlocks(db, officerId, { start, end }, { fixed = [], accepted = [] } = {}) {
  const { rows } = await db.query(`
    SELECT entry_id AS "entryId", assignment_id AS "assignmentId", start_at AS start, end_at AS "end"
    FROM duty_progress WHERE actor_id = $1 AND start_at < $3 AND end_at > $2
    ORDER BY start_at, id
  `, [officerId, start, end])
  const same = (block, startAt, endAt) => +new Date(block.start) === +new Date(startAt) && +new Date(block.end) === +new Date(endAt)
  return rows.filter((block) => !(block.entryId
    ? accepted.some((entry) => entry.id === block.entryId && same(block, entry.startAt, entry.endAt))
    : fixed.some((booking) => booking.id === block.assignmentId && same(block, booking.start, booking.end))))
    .map(({ start: blockStart, end: blockEnd }) => ({ start: blockStart, end: blockEnd }))
}
