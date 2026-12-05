import { createHash } from 'node:crypto'
import { buildAvailability } from './planningAvailability.js'
import { generateSchedule, proposalFits, scheduleRange } from './smartSchedule.js'
import { RuleError } from './teams.js'

export async function lockOfficer(db, id) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('planning:' || $1::text, 0))", [id])
}

export async function acceptedEntries(db, officerId, { start, end }) {
  const { rows } = await db.query(`
    SELECT e.id, e.assignment_id AS "assignmentId", e.start_at AS "startAt", e.end_at AS "endAt", d.title, e.details
    FROM schedule_entries e
    JOIN duty_assignments a ON a.id = e.assignment_id
    JOIN duties d ON d.id = a.duty_id
    WHERE a.officer_id = $1 AND e.active AND a.cancelled_at IS NULL
      AND e.start_at < $3 AND e.end_at > $2
    ORDER BY e.start_at, e.id
  `, [officerId, start, end])
  return rows.map(({ details, ...row }) => ({ ...details, ...row }))
}

async function draftEntries(db, id) {
  const { rows } = await db.query(`
    SELECT id, details FROM schedule_entries WHERE draft_id = $1 ORDER BY start_at, assignment_id
  `, [id])
  return rows.map(({ id: entryId, details }) => ({ ...details, id: entryId }))
}

async function draftView(db, row) {
  return row ? {
    id: row.id, date: row.date, mode: row.mode, status: row.status, summary: row.summary,
    entries: await draftEntries(db, row.id),
  } : null
}

const DATE_FIELD = 'selected_date::text AS date'

export function createScheduleWorkflow({ transaction, activePlanner, getPreferences, fixedCommitments, readOutlook }) {
  async function snapshot(db, actor, range, auth) {
    const preferences = await getPreferences(db, actor.id)
    const fixed = await fixedCommitments(db, actor.id, range)
    const accepted = await acceptedEntries(db, actor.id, range)
    const { rows: tasks } = await db.query(`
      SELECT a.id, a.revision, d.title, d.duration_minutes AS "durationMinutes", d.deadline,
        d.sla_due AS "slaDue", d.manual_priority AS priority, d.requires_focus AS "requiresFocus", d.priority_factors AS factors,
        lower(a.appointment_window) AS "windowStart", upper(a.appointment_window) AS "windowEnd"
      FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
      WHERE a.officer_id = $1 AND a.type = 'flexible' AND a.cancelled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM schedule_entries e WHERE e.assignment_id = a.id AND e.active)
      ORDER BY a.id
    `, [actor.id])
    const outlook = await readOutlook(actor.id, range, auth)
    const availability = buildAvailability({
      range, preferences, fixed, outlook, accepted: accepted.map(({ startAt: start, endAt: end }) => ({ start, end })),
    })
    const commitments = [...new Set(availability.commitments.map((block) => JSON.stringify(block)))].sort()
    const inputs = createHash('sha256').update(JSON.stringify({
      preferences, tasks, commitments, accepted, outlook: availability.outlookStatus,
    })).digest('hex')
    return { tasks, availability, inputs }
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
        const { rows: [open] } = await db.query("SELECT id FROM schedule_drafts WHERE officer_id = $1 AND status = 'draft'", [actor.id])
        if ((open?.id ?? null) !== range.previousDraftId) {
          throw new RuleError(409, 'draft_changed', 'Your active draft changed in another session. Reopen My Plan before generating again.')
        }
        const { tasks, availability, inputs } = await snapshot(db, actor, range, auth)
        const result = generateSchedule({ tasks, availability, range })
        await db.query("UPDATE schedule_drafts SET status = 'discarded', resolved_at = now() WHERE officer_id = $1 AND status = 'draft'", [actor.id])
        const { rows: [draft] } = await db.query(`
          INSERT INTO schedule_drafts (officer_id, mode, selected_date, inputs, summary)
          VALUES ($1, $2, $3, $4, $5) RETURNING *, ${DATE_FIELD}
        `, [actor.id, range.mode, range.date, inputs, result.summary])
        if (result.entries.length) {
          await db.query(`
            INSERT INTO schedule_entries (draft_id, assignment_id, start_at, end_at, details)
            SELECT $1, (entry->>'assignmentId')::uuid, (entry->>'startAt')::timestamptz,
              (entry->>'endAt')::timestamptz, entry FROM jsonb_array_elements($2::jsonb) entry
          `, [draft.id, JSON.stringify(result.entries)])
        }
        return draftView(db, draft)
      })
    },

    resolveDraft(actor, id, action, auth) {
      return write(actor, async (db) => {
        const { rows: [draft] } = await db.query(
          'SELECT *, ' + DATE_FIELD + ' FROM schedule_drafts WHERE id = $1 AND officer_id = $2', [id, actor.id])
        if (!draft) throw new RuleError(404, 'draft_not_found', 'Schedule draft not found.')
        if (draft.status !== 'draft') throw new RuleError(409, 'draft_resolved', 'This draft was already resolved. Reopen My Plan to see the current schedule.')
        const view = await draftView(db, draft)
        if (action === 'accept') {
          const range = scheduleRange(draft)
          const { tasks, availability, inputs } = await snapshot(db, actor, range, auth)
          if (availability.outlookStatus !== 'confirmed') {
            throw new RuleError(409, 'outlook_unverified', 'Outlook availability could not be verified. Reconnect and regenerate the schedule.')
          }
          if (inputs !== draft.inputs || !proposalFits(view.entries, tasks, availability)) {
            throw new RuleError(409, 'stale_schedule', 'Tasks, preferences, commitments or time have changed. Regenerate before accepting.')
          }
          if (!view.entries.length) throw new RuleError(409, 'empty_schedule', 'This draft has no blocks to accept.')
          await db.query('UPDATE schedule_entries SET active = true WHERE draft_id = $1', [id])
        }
        const status = action === 'accept' ? 'accepted' : 'discarded'
        await db.query('UPDATE schedule_drafts SET status = $2, resolved_at = now() WHERE id = $1', [id, status])
        return { id, status }
      })
    },
  }
}
