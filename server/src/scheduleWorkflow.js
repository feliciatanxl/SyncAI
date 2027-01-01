import { createHash } from 'node:crypto'
import { buildAvailability } from './planningAvailability.js'
import { outlookAvailabilityMessage } from './planningOutlook.js'
import { editProposal, generateSchedule, proposalFits, scheduleRange } from './smartSchedule.js'
import { listExceptions } from './planningExceptions.js'
import { RuleError } from './teams.js'
import { actualByDay, completedBlocks, effortBalance, historicalVisits, progressColumns, progressJoins } from './dutyProgress.js'

export async function lockOfficer(db, id) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('planning:' || $1::text, 0))", [id])
}

export async function acceptedEntries(db, officerId, { start, end }, includeHistory = false) {
  const { rows } = await db.query(`
    SELECT e.id, e.assignment_id AS "assignmentId", e.segment_index AS "segmentIndex", a.revision AS "assignmentRevision",
      e.start_at AS "startAt", e.end_at AS "endAt", COALESCE(p.title, d.title) AS title,
      CASE WHEN p.id IS NULL THEN d.field_visit ELSE COALESCE((e.details->>'fieldVisit')::boolean, false) END AS "fieldVisit",
      CASE WHEN p.id IS NULL THEN d.travel_minutes ELSE COALESCE((e.details->>'travelMinutes')::int, 0) END AS "travelMinutes",
      CASE WHEN p.id IS NULL THEN d.location ELSE e.details->>'location' END AS location, e.details, holds.travel,
      CASE WHEN p.id IS NOT NULL THEN jsonb_build_object(
        'completedMinutes', p.completed_minutes, 'plannedMinutes', p.planned_minutes, 'recordedAt', p.recorded_at
      ) END AS progress, p.travel AS "progressTravel"
    FROM schedule_entries e
    JOIN duty_assignments a ON a.id = e.assignment_id
    JOIN duties d ON d.id = a.duty_id
    LEFT JOIN duty_progress p ON p.entry_id = e.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(block) AS travel
      FROM jsonb_array_elements(COALESCE(e.details->'travel', '[]'::jsonb)) block
      LEFT JOIN duty_assignments origin ON origin.id = (block->>'originId')::uuid
      JOIN duty_assignments destination ON destination.id = (block->>'destinationId')::uuid
      LEFT JOIN schedule_entries previous ON previous.assignment_id = origin.id AND previous.active
      LEFT JOIN schedule_entries next ON next.assignment_id = destination.id AND next.active
      WHERE destination.officer_id = a.officer_id AND destination.cancelled_at IS NULL
        AND destination.revision = COALESCE((block->>'destinationRevision')::integer, destination.revision)
        AND COALESCE(destination.start_at, next.start_at) = (block->>'endAt')::timestamptz
        -- A recorded visit whose progress captured its travel keeps exactly that (Sub-batch 4C.1). The legs stored into it
        -- that were held when it was recorded are part of it, so they are not held again beside it.
        AND NOT EXISTS (
          SELECT 1 FROM duty_progress captured WHERE captured.assignment_id = destination.id AND captured.actor_id = a.officer_id
            AND captured.travel IS NOT NULL AND captured.start_at = (block->>'endAt')::timestamptz)
        -- A leg before the day's first visit has no origin (Phase 3D.2 Batch 4A); any other leg needs its origin unchanged,
        -- unless the work at this visit is recorded: its travel is then history, kept as reserved (Sub-batch 4C).
        AND (block->>'originId' IS NULL OR p.id IS NOT NULL OR (
          origin.officer_id = a.officer_id AND origin.cancelled_at IS NULL
          AND origin.revision = COALESCE((block->>'originRevision')::integer, origin.revision)
          AND COALESCE(origin.end_at, previous.end_at) = (block->>'originEndAt')::timestamptz)
          -- Or a recorded visit of this officer no longer in the plan, with its travel kept (Sub-batch 4C): the next visit
          -- keeps the leg it holds from that site. Since migration 14 its progress record shows it (Sub-batch 4C.1); before
          -- that, the copy a change kept in its history row.
          OR EXISTS (
            SELECT 1 FROM duty_progress kept WHERE kept.assignment_id = (block->>'originId')::uuid AND kept.actor_id = a.officer_id
              AND (kept.travel->>'fieldVisit')::boolean AND kept.end_at = (block->>'originEndAt')::timestamptz)
          OR EXISTS (
            SELECT 1 FROM duty_assignment_history h CROSS JOIN LATERAL jsonb_array_elements(h.details->'recordedVisits') kept
            WHERE h.assignment_id = (block->>'originId')::uuid AND h.details ? 'recordedVisits'
              AND kept->>'officerId' = a.officer_id::text AND (kept->>'endAt')::timestamptz = (block->>'originEndAt')::timestamptz))
    ) holds ON e.active
    WHERE ((a.officer_id = $1 AND e.active AND a.cancelled_at IS NULL) OR ($4 AND p.actor_id = $1))
      AND ((e.start_at < $3 AND e.end_at > $2) OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(holds.travel) block
        WHERE (block->>'startAt')::timestamptz < $3 AND (block->>'endAt')::timestamptz > $2
      ))
    ORDER BY e.start_at, e.id
  `, [officerId, start, end, includeHistory])
  return rows.map(({ details, travel, ...row }) => ({ ...details, ...row, travel: travel ?? [] }))
}

export const acceptedCommitments = (entries) => entries.map((entry) => ({
  ...entry, id: entry.assignmentId, entryId: entry.id, start: entry.startAt, end: entry.endAt,
}))

async function draftEntries(db, id) {
  const { rows } = await db.query(`
    SELECT id, assignment_id, segment_index, start_at, end_at, details, omitted
    FROM schedule_entries WHERE draft_id = $1 ORDER BY start_at, assignment_id, segment_index
  `, [id])
  const entries = []
  const omittedSegments = []
  for (const { id, assignment_id, segment_index, start_at, end_at, details, omitted } of rows) {
    const entry = { ...details, id, assignmentId: assignment_id, segmentIndex: segment_index,
      startAt: start_at.toISOString(), endAt: end_at.toISOString() }
    if (omitted) omittedSegments.push(entry)
    else entries.push(entry)
  }
  return { entries, omittedSegments }
}

// The officer's open draft and the blocks it proposes, or null (Phase 3D.2 Sub-batch 4D: the workload view shows them as
// proposed, apart from what is committed).
export async function openDraftEntries(db, officerId) {
  const { rows: [draft] } = await db.query(
    "SELECT id, mode, selected_date::text AS date, edit_revision FROM schedule_drafts WHERE officer_id = $1 AND status = 'draft'", [officerId])
  return draft ? { id: draft.id, mode: draft.mode, date: draft.date, revision: draft.edit_revision, entries: (await draftEntries(db, draft.id)).entries } : null
}

async function draftView(db, row) {
  return row ? {
    id: row.id, date: row.date, mode: row.mode, status: row.status, summary: row.summary, revision: row.edit_revision,
    ...await draftEntries(db, row.id),
  } : null
}

async function persistEntries(db, id, entries) {
  if (!entries.length) return
  await db.query(`
    INSERT INTO schedule_entries (draft_id, assignment_id, segment_index, start_at, end_at, details)
    SELECT $1, (entry->>'assignmentId')::uuid, COALESCE((entry->>'segmentIndex')::integer, 1),
      (entry->>'startAt')::timestamptz, (entry->>'endAt')::timestamptz, entry - 'id'
    FROM jsonb_array_elements($2::jsonb) entry
    ON CONFLICT (draft_id, assignment_id, segment_index) DO UPDATE
    SET start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at, details = EXCLUDED.details, omitted = false
  `, [id, JSON.stringify(entries)])
}

const DATE_FIELD = 'selected_date::text AS date'

export function createScheduleWorkflow({ transaction, activePlanner, getPreferences, fixedCommitments, readOutlook }) {
  async function snapshot(db, actor, range, auth) {
    const preferences = await getPreferences(db, actor.id)
    const fixed = await fixedCommitments(db, actor.id, range)
    const accepted = await acceptedEntries(db, actor.id, range)
    const completed = await completedBlocks(db, actor.id, range, { fixed, accepted })
    const historical = await historicalVisits(db, actor.id, range, { fixed, accepted })
    const exceptions = await listExceptions(db, actor.id, range)
    const { rows } = await db.query(`
      SELECT a.id, a.revision, a.type, d.title, d.deadline, ${progressColumns} AS effort,
        d.sla_due AS "slaDue", d.manual_priority AS priority, d.requires_focus AS "requiresFocus", d.priority_factors AS factors,
        d.field_visit AS "fieldVisit", d.travel_minutes AS "travelMinutes", d.location, d.min_segment_minutes AS "minSegmentMinutes",
        lower(a.appointment_window) AS "windowStart", upper(a.appointment_window) AS "windowEnd"
      FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
      ${progressJoins}
      WHERE a.officer_id = $1 AND a.cancelled_at IS NULL
      ORDER BY a.id
    `, [actor.id])
    const balances = rows.map(({ effort, ...task }) => ({ ...task, ...effortBalance(effort) }))
    const tasks = balances.filter(({ type, reviewRequired, unscheduledMinutes }) =>
      type === 'flexible' && !reviewRequired && unscheduledMinutes > 0)
      .map((task) => ({ ...task, durationMinutes: task.unscheduledMinutes }))
    const fields = ['completedMinutes', 'remainingMinutes', 'futureMinutes', 'awaitingMinutes', 'unscheduledMinutes']
    const progress = Object.fromEntries(fields.map((key) => [key, balances.reduce((sum, duty) => sum + duty[key], 0)]))
    const actual = await actualByDay(db, actor.id, range)
    const period = { periodCompletedMinutes: Object.values(actual).reduce((sum, minutes) => sum + minutes, 0) }
    const outlook = await readOutlook(actor.id, range, auth)
    const availability = { ...buildAvailability({
      range, preferences, fixed, outlook, exceptions, accepted: acceptedCommitments(accepted), completed, historical,
      travel: accepted.flatMap(({ travel }) => travel),
    }), progress: { ...progress, ...period }, actual }
    const commitments = [...new Set(availability.commitments.map((block) => JSON.stringify(block)))].sort()
    const inputs = createHash('sha256').update(JSON.stringify({
      preferences, tasks, commitments, accepted, visits: availability.visits, balances,
      ...(exceptions.length && { exceptions }), outlook: availability.outlookStatus,
    })).digest('hex')
    return { tasks, availability, inputs }
  }

  async function openDraft(db, actor, id, revision) {
    const { rows: [draft] } = await db.query(
      'SELECT *, ' + DATE_FIELD + ' FROM schedule_drafts WHERE id = $1 AND officer_id = $2', [id, actor.id])
    if (!draft) throw new RuleError(404, 'draft_not_found', 'Schedule draft not found.')
    if (draft.status !== 'draft') throw new RuleError(409, 'draft_resolved', 'This draft was already resolved. Reopen My Plan to see the current schedule.')
    if ((revision ?? 1) !== draft.edit_revision) throw new RuleError(409, 'draft_changed', 'This draft changed in another session. Reopen My Plan to review the latest version.')
    return draft
  }

  function write(actor, operation) {
    return transaction(async (db) => {
      await activePlanner(db, actor.id, true)
      await lockOfficer(db, actor.id)
      return operation(db)
    })
  }

  return {
    activeDraft(actor) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id)
        const { rows: [draft] } = await db.query(
          'SELECT *, ' + DATE_FIELD + " FROM schedule_drafts WHERE officer_id = $1 AND status = 'draft'", [actor.id])
        return draftView(db, draft)
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },

    generateDraft(actor, range, auth) {
      return write(actor, async (db) => {
        if (Date.parse(range.end) <= Date.now()) throw new RuleError(400, 'past_schedule', 'Choose today or a future planning period.')
        const { rows: [open] } = await db.query("SELECT id, edit_revision FROM schedule_drafts WHERE officer_id = $1 AND status = 'draft'", [actor.id])
        if ((open?.id ?? null) !== range.previousDraftId || (open && open.edit_revision !== (range.revision ?? 1))) {
          throw new RuleError(409, 'draft_changed', 'Your active draft changed in another session. Reopen My Plan before generating again.')
        }
        const { tasks, availability, inputs } = await snapshot(db, actor, range, auth)
        const result = generateSchedule({ tasks, availability, range })
        await db.query("UPDATE schedule_drafts SET status = 'discarded', resolved_at = now() WHERE officer_id = $1 AND status = 'draft'", [actor.id])
        const { rows: [draft] } = await db.query(`
          INSERT INTO schedule_drafts (officer_id, mode, selected_date, inputs, summary)
          VALUES ($1, $2, $3, $4, $5) RETURNING *, ${DATE_FIELD}
        `, [actor.id, range.mode, range.date, inputs, result.summary])
        await persistEntries(db, draft.id, result.entries)
        return draftView(db, draft)
      })
    },

    editDraft(actor, id, revision, assignmentId, startAt, auth, segmentIndex = 1) {
      return write(actor, async (db) => {
        const draft = await openDraft(db, actor, id, revision)
        const range = scheduleRange(draft)
        const { tasks, availability, inputs } = await snapshot(db, actor, range, auth)
        if (availability.outlookStatus !== 'confirmed') {
          throw new RuleError(409, 'outlook_unverified', outlookAvailabilityMessage(availability.outlookIssue))
        }
        if (inputs !== draft.inputs) throw new RuleError(409, 'stale_schedule', 'Availability, duty progress, tasks or preferences have changed. Regenerate before editing.')
        const existing = await draftEntries(db, id)
        const { entries, summary } = editProposal({
          entries: existing.entries, omitted: existing.omittedSegments,
          tasks, availability, range, assignmentId, segmentIndex, startAt,
        })
        await persistEntries(db, id, entries)
        if (!startAt) {
          await db.query('UPDATE schedule_entries SET omitted = true WHERE draft_id = $1 AND assignment_id = $2 AND segment_index = $3',
            [id, assignmentId, segmentIndex])
        }
        const { rows: [updated] } = await db.query(`
          UPDATE schedule_drafts SET summary = $2, edit_revision = edit_revision + 1 WHERE id = $1 RETURNING *, ${DATE_FIELD}
        `, [id, summary])
        return draftView(db, updated)
      })
    },

    resolveDraft(actor, id, action, auth, revision) {
      return write(actor, async (db) => {
        const draft = await openDraft(db, actor, id, revision)
        const view = await draftView(db, draft)
        if (action === 'accept') {
          const range = scheduleRange(draft)
          const { tasks, availability, inputs } = await snapshot(db, actor, range, auth)
          if (availability.outlookStatus !== 'confirmed') {
            throw new RuleError(409, 'outlook_unverified', outlookAvailabilityMessage(availability.outlookIssue))
          }
          if (inputs !== draft.inputs) {
            throw new RuleError(409, 'stale_schedule', 'Duty progress, tasks, preferences, commitments or time have changed. Regenerate before accepting.')
          }
          if (view.summary.incompleteDuties > 0) {
            throw new RuleError(409, 'incomplete_schedule', 'Restore the missing duty segments or regenerate the draft before accepting.')
          }
          if (!proposalFits(view.entries, tasks, availability)) {
            throw new RuleError(409, 'stale_schedule', 'Tasks, preferences, commitments or time have changed. Regenerate before accepting.')
          }
          if (!view.entries.length) throw new RuleError(409, 'empty_schedule', 'This draft has no blocks to accept.')
          await db.query('UPDATE schedule_entries SET active = true WHERE draft_id = $1 AND NOT omitted', [id])
        }
        const status = action === 'accept' ? 'accepted' : 'discarded'
        await db.query('UPDATE schedule_drafts SET status = $2, resolved_at = now() WHERE id = $1', [id, status])
        return { id, status }
      })
    },
  }
}
