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

// Phase 3D.2 Sub-batch 4C.1: `capture` returns what this record keeps of the travel reserved before the visit, read in the
// same transaction and under the same officer planning lock as the record itself (see the duty store). It is written with
// the record, once: confirming the same progress again returns the record as it is, and nothing ever changes it later.
export async function recordDutyProgress(db, actor, assignmentId, entryId, { completedMinutes, assignmentRevision }, capture = async () => null) {
  const { rows: [target] } = await db.query(`
    SELECT a.type, a.revision, a.start_at AS "fixedStart", a.end_at AS "fixedEnd", d.title,
      d.duration_minutes AS required, d.field_visit AS "fieldVisit", e.id AS "entryId", e.active,
      e.start_at AS "entryStart", e.end_at AS "entryEnd",
      -- The visit as it was planned: an accepted block's own copy, or the booking's (as acceptedEntries reads them).
      CASE WHEN e.id IS NULL THEN d.field_visit ELSE COALESCE((e.details->>'fieldVisit')::boolean, false) END AS "plannedVisit",
      CASE WHEN e.id IS NULL THEN d.travel_minutes ELSE COALESCE((e.details->>'travelMinutes')::int, 0) END AS "travelMinutes",
      CASE WHEN e.id IS NULL THEN d.location ELSE e.details->>'location' END AS location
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
  const travel = await capture({ assignmentId, start, end, fieldVisit: target.plannedVisit, travelMinutes: target.travelMinutes, location: target.location })
  const { rows: [saved] } = await db.query(`
    INSERT INTO duty_progress (assignment_id, entry_id, assignment_revision, actor_id, title, start_at, end_at, planned_minutes, completed_minutes, travel)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, completed_minutes AS "completedMinutes"
  `, [assignmentId, entryId, target.revision, actor.id, target.title, start, end, planned, completedMinutes, travel])
  if (entryId && !target.fieldVisit) await db.query('UPDATE schedule_entries SET active = false WHERE id = $1', [entryId])
  return saved
}

// Recorded blocks keep their committed time on the officer's calendar and daily workload, whatever effort was
// confirmed (time-based accounting: an implementation assumption, not a confirmed EM Services policy). They come
// from the progress history itself (who recorded the work and the block's own times), so later edits,
// cancellation or reassignment never move or erase that time. A block that is still one of the officer's current
// commitments (an active field-visit entry, or a fixed booking with the same identity and times) is left out so
// the same time is not listed twice.
// Actual effort recorded by the officer for blocks that start on each Singapore day in [start, end), keyed by date (Phase 3D.2
// Sub-batch 4D, F-47). It is shown beside the recorded calendar time, which is what counts toward the daily limit.
export async function actualByDay(db, officerId, { start, end }) {
  const { rows } = await db.query(`
    SELECT to_char(start_at AT TIME ZONE 'Asia/Singapore', 'YYYY-MM-DD') AS date, sum(completed_minutes)::int AS minutes
    FROM duty_progress WHERE actor_id = $1 AND start_at >= $2 AND start_at < $3 GROUP BY 1
  `, [officerId, start, end])
  return Object.fromEntries(rows.map(({ date, minutes }) => [date, minutes]))
}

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

// A recorded field visit in the form availability reads a visit (Phase 3D.2 Sub-batches 4C and 4C.1): its recorded time, the
// site and travel buffer it was planned with, and the travel reserved before it (`reserved`, possibly none). That travel is
// kept as reserved travel, marked recorded: nothing is laid out before the visit again, while the next visit still needs
// travel from its site.
export function recordedVisit({ assignmentId, entryId = null, title, startAt, endAt, travelMinutes, location, reserved }) {
  const start = new Date(startAt).toISOString()
  return {
    id: assignmentId, assignmentId, entryId, title, start, end: new Date(endAt).toISOString(), fieldVisit: true, travelMinutes, location,
    historical: true, keptTravel: reserved.map((leg, index) => ({ ...leg, id: 'recorded:' + (entryId ?? assignmentId) + ':' + start
      + (index ? ':' + index : ''), destinationId: assignmentId, title, recorded: true })),
  }
}

// A recorded visit as a change kept it in its history row (Sub-batch 4C): `travel` is the one interval it kept, or null.
export const keptVisit = (assignmentId, kept) => recordedVisit({ ...kept, assignmentId, reserved: kept.travel ? [kept.travel] : [] })

// A booking or accepted block still in the plan whose progress captured its travel (Sub-batch 4C.1): it keeps exactly that
// travel, with the site and buffer it was recorded with, whatever changes around it later.
export function capturedVisit(visit) {
  const { progressTravel: snapshot } = visit
  return { ...visit, ...recordedVisit({ assignmentId: visit.id, entryId: visit.entryId ?? null, title: visit.title, startAt: visit.start,
    endAt: visit.end, travelMinutes: snapshot.travelMinutes ?? 0, location: snapshot.location ?? null, reserved: snapshot.reserved }),
    fieldVisit: snapshot.fieldVisit === true }
}

// Recorded field visits no longer in the officer's plan, each with the travel reserved before it (Sub-batches 4C and 4C.1),
// so later edits, cancellation, reassignment or changes to other visits cannot move, shorten, remove or invent that travel.
// They stay in the day's visit sequence for the officer who recorded the work, so a later visit elsewhere still needs travel
// from their site. Their own time is kept by completedBlocks; like it, a visit that is again one of the officer's current
// commitments is left out. Each visit's travel has one source, in this order:
//   1. the travel its progress captured when it was recorded (since migration 14), which is never recomputed;
//   2. for progress recorded before migration 14, the copy a manager's change kept in its history row (Sub-batch 4C).
// A history copy of a visit whose progress captured its travel is the same travel, taken from it, so it is not counted again.
export async function historicalVisits(db, officerId, { start, end }, { fixed = [], accepted = [] } = {}) {
  const { rows: captured } = await db.query(`
    SELECT p.assignment_id AS "assignmentId", p.entry_id AS "entryId", p.title, p.start_at AS "startAt", p.end_at AS "endAt", p.travel
    FROM duty_progress p
    WHERE p.actor_id = $1 AND (p.travel->>'fieldVisit')::boolean AND p.end_at > $2
      AND LEAST(p.start_at, (SELECT min((leg->>'startAt')::timestamptz) FROM jsonb_array_elements(p.travel->'reserved') leg)) < $3
    ORDER BY p.start_at, p.assignment_id, p.recorded_at, p.id
  `, [officerId, start, end])
  const { rows: copies } = await db.query(`
    SELECT h.assignment_id AS "assignmentId", kept
    FROM duty_assignment_history h CROSS JOIN LATERAL jsonb_array_elements(h.details->'recordedVisits') kept
    WHERE h.details ? 'recordedVisits' AND kept->>'officerId' = $1
      AND COALESCE(kept->'travel'->>'startAt', kept->>'startAt')::timestamptz < $3 AND (kept->>'endAt')::timestamptz > $2
    ORDER BY (kept->>'startAt')::timestamptz, h.assignment_id, h.id
  `, [officerId, start, end])
  const visits = [
    ...captured.map(({ travel, ...visit }) => recordedVisit({ ...visit, travelMinutes: travel.travelMinutes ?? 0,
      location: travel.location ?? null, reserved: travel.reserved })),
    ...copies.map(({ assignmentId, kept }) => keptVisit(assignmentId, kept)),
  ]
  const same = (visit, startAt, endAt) => Date.parse(visit.start) === +new Date(startAt) && Date.parse(visit.end) === +new Date(endAt)
  const seen = new Set()
  return visits.filter((visit) => {
    const key = visit.assignmentId + ':' + (visit.entryId ?? '') + ':' + Date.parse(visit.start)
    if (seen.has(key)) return false
    seen.add(key)
    return !(visit.entryId ? accepted.some((entry) => entry.id === visit.entryId && same(visit, entry.startAt, entry.endAt))
      : fixed.some((booking) => booking.id === visit.assignmentId && same(visit, booking.start, booking.end)))
  })
}
