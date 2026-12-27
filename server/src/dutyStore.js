import { isDeepStrictEqual } from 'node:util'
import { CATEGORIES, PRIORITY_FACTORS } from './duties.js'
import { buildAvailability, DEFAULT_PREFERENCES, validateFixedAvailability } from './planningAvailability.js'
import { createScheduleWorkflow, acceptedCommitments, acceptedEntries, lockOfficer } from './scheduleWorkflow.js'
import { createPlanningExceptions, listExceptions } from './planningExceptions.js'
import { RuleError } from './teams.js'
import { effortBalance, progressColumns, progressJoins, recordDutyProgress } from './dutyProgress.js'

const officerName = "COALESCE(NULLIF(o.display_name, ''), 'Officer')"
const fields = `
  a.id, a.officer_id AS "officerId", ${officerName} AS "officerName",
  a.type, a.start_at AS "startAt", a.end_at AS "endAt",
  d.title, d.category, a.cancelled_at AS "cancelledAt",
  CASE WHEN a.cancelled_at IS NOT NULL THEN 'cancelled'
       WHEN a.type = 'fixed' THEN 'protected'
       WHEN EXISTS (SELECT 1 FROM schedule_entries scheduled WHERE scheduled.assignment_id = a.id AND scheduled.active)
         THEN 'scheduled' ELSE 'unscheduled' END AS status,
  CASE WHEN access.full_details OR d.share_location THEN d.location END AS location,
  CASE WHEN access.full_details THEN d.description END AS description,
  CASE WHEN access.full_details THEN d.deadline END AS deadline,
  CASE WHEN access.full_details THEN d.duration_minutes END AS "durationMinutes",
  CASE WHEN access.full_details THEN d.share_location END AS "shareLocation",
  CASE WHEN access.full_details THEN d.priority_factors END AS factors,
  CASE WHEN access.full_details THEN d.remarks END AS remarks,
  CASE WHEN access.full_details THEN lower(a.appointment_window) END AS "windowStart",
  CASE WHEN access.full_details THEN upper(a.appointment_window) END AS "windowEnd",
  CASE WHEN access.full_details THEN a.requires_outlook END AS "requiresOutlook",
  CASE WHEN access.full_details THEN d.sla_due END AS "slaDue",
  CASE WHEN access.full_details THEN d.manual_priority END AS priority,
  CASE WHEN access.full_details THEN d.requires_focus END AS "requiresFocus",
  CASE WHEN access.full_details THEN d.field_visit END AS "fieldVisit",
  CASE WHEN access.full_details THEN d.travel_minutes END AS "travelMinutes",
  CASE WHEN access.full_details THEN d.min_segment_minutes IS NOT NULL END AS splittable,
  CASE WHEN access.full_details THEN d.min_segment_minutes END AS "minSegmentMinutes",
  CASE WHEN access.full_details THEN d.ai_fixture END AS "aiFixture",
  CASE WHEN c.id IS NOT NULL AND (access.can_manage OR (
      $2 = 'member' AND a.officer_id = $1 AND c.owner_id = $1 AND scope.team_access
    )) THEN jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'deadline', c.deadline, 'stage', c.stage) END AS "linkedCase",
  CASE WHEN access.full_details THEN ${progressColumns} END AS effort,
  CASE WHEN access.full_details THEN effort.history END AS "progressHistory",
  CASE WHEN a.officer_id = $1 AND a.type = 'fixed' THEN a.revision END AS "progressRevision",
  CASE WHEN access.can_manage THEN a.team_id END AS "teamId",
  CASE WHEN access.can_manage THEN a.revision END AS revision,
  access.can_manage AS "canManage"
`

function notFound() {
  return new RuleError(404, 'assignment_not_found', 'Duty assignment not found.')
}

async function authorisedTeam(db, managerId, officerId, requiredTeam = null) {
  const { rows } = await db.query(`
    SELECT lead.team_id
    FROM team_memberships lead
    JOIN team_memberships member ON member.team_id = lead.team_id AND member.kind = 'member'
    JOIN users manager ON manager.id = lead.user_id AND manager.role = 'manager' AND manager.status = 'active'
    JOIN users officer ON officer.id = member.user_id AND officer.role = 'member' AND officer.status = 'active'
    WHERE lead.user_id = $1 AND lead.kind = 'manager' AND member.user_id = $2
      AND ($3::uuid IS NULL OR lead.team_id = $3)
    FOR SHARE OF lead, member, manager, officer
  `, [managerId, officerId, requiredTeam])
  return rows[0]?.team_id
}

function requireTeam(team) {
  if (!team) throw new RuleError(403, 'officer_out_of_scope', 'Choose an active officer on a team you manage.')
  return team
}

async function verifyCaseLink(db, caseId, teamId) {
  if (!caseId) return
  const { rows: [kase] } = await db.query('SELECT stage FROM cases WHERE id = $1 AND team_id = $2 FOR SHARE', [caseId, teamId])
  if (!kase) throw new RuleError(404, 'duty_case_unavailable', 'Choose a case from the assigned officer’s team.')
  if (kase.stage === 'closed') throw new RuleError(409, 'duty_case_closed', 'Choose an open case to link to this duty.')
}

function dutyValues(input) {
  return [input.title, input.description, input.category, input.durationMinutes, input.deadline,
    input.location, input.shareLocation, input.factors, input.remarks, input.slaDue, input.priority, input.requiresFocus,
    input.fieldVisit, input.travelMinutes, input.minSegmentMinutes, input.aiFixture, input.caseId ?? null]
}

function sameDuty(input, saved, assignment) {
  const iso = (value) => value?.toISOString() ?? null
  const factors = Object.fromEntries(PRIORITY_FACTORS.map(({ key }) => [key, saved.priority_factors[key] ?? '']))
  return input.officerId === assignment.officer_id && input.type === assignment.type
    && input.startAt === iso(assignment.start_at) && input.endAt === iso(assignment.end_at)
    && input.windowStart === iso(saved.window_start) && input.windowEnd === iso(saved.window_end)
    && input.requiresOutlook === assignment.requires_outlook && !input.approveRebooking
    && isDeepStrictEqual(dutyValues(input).slice(0, -1), [
      saved.title, saved.description, saved.category, saved.duration_minutes, iso(saved.deadline),
      saved.location, saved.share_location, factors, saved.remarks, iso(saved.sla_due), saved.manual_priority,
      saved.requires_focus, saved.field_visit, saved.travel_minutes, saved.min_segment_minutes, saved.ai_fixture,
    ])
}

async function record(db, assignment, actorId, action, previousOfficerId = null, details = {}) {
  await db.query(`
    INSERT INTO duty_assignment_history (assignment_id, actor_id, officer_id, previous_officer_id, action, revision, details)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [assignment.id, actorId, assignment.officer_id, previousOfficerId, action, assignment.revision, details])
  return { id: assignment.id, revision: assignment.revision }
}

async function activePlanner(db, officerId, lock = false) {
  const { rowCount } = await db.query(
    "SELECT id FROM users WHERE id = $1 AND status = 'active' AND role IN ('member', 'manager')" + (lock ? ' FOR SHARE' : ''),
    [officerId],
  )
  if (!rowCount) throw new RuleError(403, 'planning_forbidden', 'You do not have access to planning.')
}

async function getPreferences(db, officerId) {
  const { rows: [row] } = await db.query('SELECT preferences FROM schedule_preferences WHERE officer_id = $1', [officerId])
  return row?.preferences ?? DEFAULT_PREFERENCES
}

async function fixedCommitments(db, officerId, { start, end }, exclude = null) {
  const { rows } = await db.query(`
    SELECT a.id, a.revision AS "assignmentRevision", a.start_at AS start, a.end_at AS "end", d.title, d.field_visit AS "fieldVisit",
      d.travel_minutes AS "travelMinutes", d.location
    FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
    WHERE a.officer_id = $1 AND a.type = 'fixed' AND a.cancelled_at IS NULL
      AND a.start_at < $3 AND a.end_at > $2 AND ($4::uuid IS NULL OR a.id <> $4)
      AND (d.field_visit OR NOT EXISTS (
        SELECT 1 FROM duty_progress p WHERE p.assignment_id = a.id AND p.entry_id IS NULL AND p.assignment_revision = a.revision
      ))
    ORDER BY a.id
  `, [officerId, start, end, exclude])
  return rows
}

function windowSql(first, last) {
  const start = '$' + first
  const end = '$' + last
  return "CASE WHEN " + start + "::timestamptz IS NOT NULL THEN tstzrange(" + start + ", " + end + ", '[)') END"
}

export function createDutyStore(pool, { readOutlook = async () => null } = {}) {
  async function transaction(work, begin = 'BEGIN') {
    const db = await pool.connect()
    try {
      await db.query(begin)
      const result = await work(db)
      await db.query('COMMIT')
      return result
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    } finally {
      db.release()
    }
  }

  async function verifyBooking(db, input, id) {
    if (input.type !== 'fixed') return
    const range = { start: input.startAt, end: input.endAt }
    const fixed = await fixedCommitments(db, input.officerId, range, id)
    const accepted = await acceptedEntries(db, input.officerId, range)
    validateFixedAvailability(range, [...fixed, ...accepted.flatMap(({ startAt: start, endAt: end, travel = [] }) =>
      [{ start, end }, ...travel.map(({ startAt, endAt }) => ({ start: startAt, end: endAt }))])],
      await readOutlook(input.officerId, range), input.requiresOutlook)
  }

  const schedule = createScheduleWorkflow({ transaction, activePlanner, getPreferences, fixedCommitments, readOutlook })

  async function aiDuty(db, actor, id, managerOnly = false) {
    const { rows: [duty] } = await db.query(`
      SELECT a.id, a.revision, a.officer_id, a.team_id, a.type, a.cancelled_at, a.duty_id,
        d.title, d.description, d.category, d.ai_fixture AS "aiFixture", d.manual_priority AS priority,
        d.deadline, d.sla_due AS "slaDue", d.requires_focus AS "requiresFocus", d.field_visit AS "fieldVisit",
        d.min_segment_minutes AS "minSegmentMinutes", d.duration_minutes AS "durationMinutes", d.priority_factors AS factors,
        EXISTS (SELECT 1 FROM schedule_entries e WHERE e.assignment_id = a.id AND e.active) AS booked
      FROM duty_assignments a JOIN duties d ON d.id = a.duty_id WHERE a.id = $1
    `, [id])
    if (!duty || duty.cancelled_at || ((managerOnly || actor.id !== duty.officer_id)
      && !await authorisedTeam(db, actor.id, duty.officer_id, duty.team_id))) throw notFound()
    return duty
  }

  return {
    ...schedule,
    ...createPlanningExceptions({ transaction, activePlanner, lockOfficer }),
    recordProgress(actor, assignmentId, entryId, progress) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id, true)
        await lockOfficer(db, actor.id)
        return recordDutyProgress(db, actor, assignmentId, entryId, progress)
      })
    },
    aiDuty(actor, id, managerOnly = false) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id)
        return aiDuty(db, actor, id, managerOnly)
      })
    },
    async aiDraft(actor, id) {
      const draft = await schedule.activeDraft(actor)
      if (draft?.id !== id) throw new RuleError(404, 'draft_not_found', 'Schedule draft not found.')
      const permitted = await transaction(async (db) => {
        const { rows } = await db.query(`
          SELECT a.id FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
          WHERE a.officer_id = $1 AND a.cancelled_at IS NULL AND d.ai_fixture IS NOT NULL
        `, [actor.id])
        return new Set(rows.map(({ id }) => id))
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      return { draft, permitted }
    },
    approveAdvice(actor, target, recommendation, changes, minSegmentMinutes) {
      return transaction(async (db) => {
        await lockOfficer(db, target.officer_id)
        const duty = await aiDuty(db, actor, target.id, true)
        if (duty.revision !== recommendation.revision || duty.officer_id !== target.officer_id) {
          throw new RuleError(409, 'assignment_changed', 'The duty changed. Request a fresh recommendation.')
        }
        if (duty.booked || duty.type === 'fixed') {
          throw new RuleError(409, 'ai_duty_booked', 'Use the assignment editor for booked duties. AI approval leaves accepted bookings in place.')
        }
        const before = { priority: duty.priority, requiresFocus: duty.requiresFocus, minSegmentMinutes: duty.minSegmentMinutes }
        const after = { ...before }
        if (changes.includes('priority') && recommendation.priority !== 'unchanged') after.priority = recommendation.priority
        if (changes.includes('focus') && recommendation.focus === 'suggest') after.requiresFocus = true
        if (changes.includes('split') && recommendation.split === 'suggest' && !duty.fieldVisit
          && Number.isInteger(minSegmentMinutes) && minSegmentMinutes >= 1 && minSegmentMinutes <= duty.durationMinutes) {
          after.minSegmentMinutes = minSegmentMinutes
        }
        const changed = [before.priority !== after.priority && 'priority', before.requiresFocus !== after.requiresFocus && 'focus',
          before.minSegmentMinutes !== after.minSegmentMinutes && 'split'].filter(Boolean)
        if (!changes.length || changes.some((field) => !changed.includes(field))) {
          throw new RuleError(400, 'invalid_ai_approval', 'Select valid recommended changes and enter a segment minimum when enabling splitting.')
        }
        await db.query('UPDATE duties SET manual_priority = $2, requires_focus = $3, min_segment_minutes = $4 WHERE id = $1',
          [duty.duty_id, after.priority, after.requiresFocus, after.minSegmentMinutes])
        const { rows: [assignment] } = await db.query(`
          UPDATE duty_assignments SET revision = revision + 1, updated_at = now() WHERE id = $1
          RETURNING id, officer_id, revision
        `, [duty.id])
        return record(db, assignment, actor.id, 'updated', null, { source: 'planning_ai', recommendationId: recommendation.id, before, after })
      })
    },
    preferences(actor) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id)
        return getPreferences(db, actor.id)
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },
    savePreferences(actor, preferences) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id, true)
        await lockOfficer(db, actor.id)
        await db.query(`
          INSERT INTO schedule_preferences (officer_id, preferences) VALUES ($1, $2)
          ON CONFLICT (officer_id) DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = now()
        `, [actor.id, preferences])
        return preferences
      })
    },
    availability(actor, range, auth) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id)
        const preferences = await getPreferences(db, actor.id)
        const fixed = await fixedCommitments(db, actor.id, range)
        const accepted = await acceptedEntries(db, actor.id, range)
        return buildAvailability({ range, preferences, fixed, exceptions: await listExceptions(db, actor.id, range),
          accepted: acceptedCommitments(accepted), travel: accepted.flatMap(({ travel }) => travel),
          outlook: await readOutlook(actor.id, range, auth) })
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },
    list(actor, { start, end }) {
      return transaction(async (db) => {
        const { rows: [current] } = await db.query("SELECT role FROM users WHERE id = $1 AND status = 'active'", [actor.id])
        if (!['manager', 'member'].includes(current?.role)) throw new RuleError(403, 'planning_forbidden', 'You do not have access to this.')
        const kind = current.role
        const { rows: officers } = await db.query(`
          SELECT o.id, ${officerName} AS name, CASE WHEN $2 = 'manager' THEN peer.team_id END AS "teamId"
          FROM users o
          LEFT JOIN team_memberships peer ON peer.user_id = o.id AND peer.kind = 'member'
          WHERE o.id = $1 OR (
            o.role = 'member' AND o.status = 'active' AND EXISTS (
              SELECT 1 FROM team_memberships viewer WHERE viewer.user_id = $1 AND viewer.kind = $2 AND viewer.team_id = peer.team_id
            )
          )
          ORDER BY name, o.id
        `, [actor.id, kind])
        const { rows: assignments } = await db.query(`
          SELECT ${fields}
          FROM duty_assignments a
          JOIN duties d ON d.id = a.duty_id
          JOIN users o ON o.id = a.officer_id
          LEFT JOIN cases c ON c.id = d.case_id AND c.team_id = a.team_id
          ${progressJoins}
          CROSS JOIN LATERAL (
            SELECT (o.role = 'member' AND o.status = 'active' AND EXISTS (
              SELECT 1 FROM team_memberships viewer
              JOIN team_memberships peer ON peer.team_id = viewer.team_id AND peer.kind = 'member'
              WHERE viewer.user_id = $1 AND viewer.kind = $2 AND viewer.team_id = a.team_id AND peer.user_id = o.id
            )) AS team_access
          ) scope
          CROSS JOIN LATERAL (
            SELECT (scope.team_access AND $2 = 'manager') AS can_manage,
                   (a.officer_id = $1 OR (scope.team_access AND $2 = 'manager')) AS full_details
          ) access
          WHERE (a.officer_id = $1 OR scope.team_access)
            AND (a.cancelled_at IS NULL OR access.full_details)
            AND (
              (a.type = 'fixed' AND a.start_at < $4 AND a.end_at > $3)
              OR (a.type = 'flexible' AND access.full_details)
            )
          ORDER BY a.start_at NULLS LAST, d.deadline NULLS LAST, d.title, a.id
        `, [actor.id, kind, start, end])
        const { rows: fixedHistory } = await db.query(`
          SELECT p.id, p.assignment_id AS "assignmentId", p.title, p.start_at AS "startAt", p.end_at AS "endAt",
            d.category, 'protected' AS status, p.planned_minutes AS "durationMinutes",
            jsonb_build_object('completedMinutes', p.completed_minutes, 'plannedMinutes', p.planned_minutes,
              'recordedAt', p.recorded_at) AS "blockProgress"
          FROM duty_progress p JOIN duty_assignments a ON a.id = p.assignment_id JOIN duties d ON d.id = a.duty_id
          WHERE p.actor_id = $1 AND p.entry_id IS NULL AND p.start_at < $3 AND p.end_at > $2
            AND NOT (a.officer_id = $1 AND a.type = 'fixed' AND a.cancelled_at IS NULL
              AND a.start_at = p.start_at AND a.end_at = p.end_at)
        `, [actor.id, start, end])
        const duties = assignments.map(({ effort, progressHistory, ...duty }) => {
          if (!effort) return duty
          const progress = effortBalance(effort)
          const status = duty.status === 'cancelled' || duty.type === 'fixed' ? duty.status
            : progress.status === 'completed' ? 'completed' : progress.reviewRequired ? 'review'
              : progress.unscheduledMinutes > 0 ? 'unscheduled' : 'scheduled'
          const history = progressHistory ?? []
          const blockProgress = duty.type === 'fixed' ? history.find((entry) => entry.entryId === null
            && Date.parse(entry.startAt) === +duty.startAt && Date.parse(entry.endAt) === +duty.endAt) : undefined
          return { ...duty, status, progress, progressHistory: history, blockProgress }
        })
        return { officers, assignments: duties, fixedHistory, accepted: await acceptedEntries(db, actor.id, { start, end }, true),
          exceptions: await listExceptions(db, actor.id, { start, end }),
          categories: CATEGORIES, priorityFactors: PRIORITY_FACTORS }
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },

    create(actor, input) {
      return transaction(async (db) => {
        const team = requireTeam(await authorisedTeam(db, actor.id, input.officerId))
        await verifyCaseLink(db, input.caseId, team)
        await lockOfficer(db, input.officerId)
        await verifyBooking(db, input)
        const { rows: [duty] } = await db.query(`
          INSERT INTO duties (title, description, category, duration_minutes, deadline, location, share_location, priority_factors, remarks,
            sla_due, manual_priority, requires_focus, field_visit, travel_minutes, min_segment_minutes, ai_fixture, case_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id
        `, dutyValues(input))
        const { rows: [assignment] } = await db.query(`
          INSERT INTO duty_assignments (duty_id, team_id, officer_id, assigned_by, type, start_at, end_at, appointment_window, requires_outlook)
          VALUES ($1, $2, $3, $4, $5, $6, $7, ${windowSql(8, 9)}, $10) RETURNING id, officer_id, revision
        `, [duty.id, team, input.officerId, actor.id, input.type, input.startAt, input.endAt, input.windowStart, input.windowEnd, input.requiresOutlook])
        return record(db, assignment, actor.id, 'created')
      })
    },

    update(actor, id, { revision, cancel, input }) {
      return transaction(async (db) => {
        const { rows: [target] } = await db.query(`
          SELECT a.officer_id FROM duty_assignments a
          JOIN team_memberships lead ON lead.team_id = a.team_id AND lead.user_id = $1 AND lead.kind = 'manager'
          WHERE a.id = $2
        `, [actor.id, id])
        if (!target) throw notFound()
        for (const officerId of new Set([target.officer_id, input?.officerId ?? target.officer_id].sort())) {
          await lockOfficer(db, officerId)
        }
        const { rows: [current] } = await db.query(`
          SELECT a.* FROM duty_assignments a
          JOIN team_memberships lead ON lead.team_id = a.team_id AND lead.user_id = $1 AND lead.kind = 'manager'
          WHERE a.id = $2 FOR UPDATE OF a
        `, [actor.id, id])
        if (!current || !await authorisedTeam(db, actor.id, current.officer_id, current.team_id)) throw notFound()
        if (current.revision !== revision || current.cancelled_at || current.officer_id !== target.officer_id) {
          throw new RuleError(409, 'assignment_changed', 'This assignment has changed. Refresh the calendar and try again.')
        }
        if (!cancel && current.officer_id !== input.officerId) {
          requireTeam(await authorisedTeam(db, actor.id, input.officerId, current.team_id))
        }
        if (!cancel) {
          const { rows: [saved] } = await db.query(`
            SELECT d.*, lower(a.appointment_window) AS window_start, upper(a.appointment_window) AS window_end,
              ${progressColumns} AS effort
            FROM duty_assignments a JOIN duties d ON d.id = a.duty_id ${progressJoins} WHERE a.id = $1
          `, [id])
          if (input.previousCaseId !== undefined && input.previousCaseId !== saved.case_id) {
            throw new RuleError(409, 'duty_case_changed', 'The linked case changed. Refresh the calendar and try again.')
          }
          if (input.caseId !== undefined && input.caseId !== saved.case_id) {
            await verifyCaseLink(db, input.caseId, current.team_id)
            // A case reference has no bearing on a booking or its progress revision.
            if (sameDuty(input, saved, current)) {
              await db.query('UPDATE duties SET case_id = $2 WHERE id = $1', [current.duty_id, input.caseId])
              return { id, revision }
            }
          }
          const progress = effortBalance(saved.effort)
          if (progress.recorded && input.durationMinutes !== saved.duration_minutes) {
            throw new RuleError(409, 'progress_effort_locked', 'Keep the original estimated effort once work has been confirmed.')
          }
          if (progress.reviewRequired && current.type === 'fixed' &&
            (input.type !== 'fixed' || (current.start_at.toISOString() === input.startAt && current.end_at.toISOString() === input.endAt))) {
            throw new RuleError(409, 'rebooking_required', 'Choose a new fixed time to rebook the unfinished appointment.')
          }
          if (progress.reviewRequired && current.type === 'flexible' && (!input.fieldVisit || !input.approveRebooking)) {
            throw new RuleError(409, 'rebooking_required', 'Confirm rebooking for the unfinished field visit.')
          }
        }
        // Retain accepted history in its draft. Changed work goes back to the backlog
        // so a previously accepted slot never silently represents a different duty.
        await db.query('UPDATE schedule_entries SET active = false WHERE assignment_id = $1 AND active', [id])
        if (cancel) {
          const { rows: [assignment] } = await db.query(`
            UPDATE duty_assignments SET cancelled_at = now(), revision = revision + 1, updated_at = now()
            WHERE id = $1 RETURNING id, officer_id, revision
          `, [id])
          return record(db, assignment, actor.id, 'cancelled')
        }
        const bookingChanged = current.officer_id !== input.officerId || current.type !== input.type
          || current.start_at?.toISOString() !== input.startAt || current.end_at?.toISOString() !== input.endAt
          || current.requires_outlook !== input.requiresOutlook
        if (bookingChanged) await verifyBooking(db, input, id)
        await db.query(`
          UPDATE duties SET title = $1, description = $2, category = $3, duration_minutes = $4, deadline = $5,
            location = $6, share_location = $7, priority_factors = $8, remarks = $9,
            sla_due = $10, manual_priority = $11, requires_focus = $12,
            field_visit = $13, travel_minutes = $14, min_segment_minutes = $15, ai_fixture = $16,
            case_id = CASE WHEN $18::boolean THEN $17::uuid ELSE case_id END WHERE id = $19
        `, [...dutyValues(input), input.caseId !== undefined, current.duty_id])
        const { rows: [assignment] } = await db.query(`
          UPDATE duty_assignments SET officer_id = $2, type = $3, start_at = $4, end_at = $5,
            appointment_window = ${windowSql(6, 7)}, requires_outlook = $8, revision = revision + 1, updated_at = now()
          WHERE id = $1 RETURNING id, officer_id, revision
        `, [id, input.officerId, input.type, input.startAt, input.endAt, input.windowStart, input.windowEnd, input.requiresOutlook])
        return record(db, assignment, actor.id, 'updated', current.officer_id)
      })
    },
  }
}
