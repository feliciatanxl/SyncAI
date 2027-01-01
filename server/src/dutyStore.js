import { isDeepStrictEqual } from 'node:util'
import { CATEGORIES, PRIORITY_FACTORS } from './duties.js'
import { buildAvailability, DEFAULT_PREFERENCES, overlaps, singaporeDate, singaporeDays } from './planningAvailability.js'
import { commitmentConflicts, requireBookingFits } from './planningBooking.js'
import { travelBefore, travelLayout } from './planningTravel.js'
import { dailyWorkload, entriesWithin, workloadTotals } from './planningWorkload.js'
import { createScheduleWorkflow, acceptedCommitments, acceptedEntries, lockOfficer, openDraftEntries } from './scheduleWorkflow.js'
import { createPlanningExceptions, listExceptions } from './planningExceptions.js'
import { RuleError } from './teams.js'
import { managerRejection, reviewedEmailDuty } from './emailPlanning.js'
import { findDuplicateIssues, readDuplicateDuty, recordDuplicateDecision, rejectedImportSql, rejectionColumnsSql, rejectionType } from './duplicateIssues.js'
import { actualByDay, completedBlocks, effortBalance, historicalVisits, keptVisit, progressColumns, progressJoins, recordDutyProgress } from './dutyProgress.js'
import { selectTasks, taskState } from './myTasks.js'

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
  access.can_manage AS "canManage",
  CASE WHEN access.full_details THEN EXISTS (
    SELECT 1 FROM duty_assignment_history created WHERE created.assignment_id = a.id AND created.action = 'created'
      AND created.actor_id = created.officer_id
  ) END AS "addedByOfficer",
  mine.task AS "ownTask",
  CASE WHEN mine.task = 'own' THEN a.revision END AS "taskRevision"
`

// The listing's sources and the viewer's access to each duty, for `fields` ($1 the viewer, $2 their role). Shared by My
// Plan's calendar listing and My Tasks (Phase 5B, D3a), so both read a duty, its case and its effort the same way. Moved
// unchanged from list().
const listingSources = `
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
  -- Phase 5A (A001), for a task the viewer added to their own plan: 'own' while it is still theirs to change, as
  -- ownTask() checks; 'changed' once anyone else has changed it; 'other_team' once they are no longer on its team
  -- (for their own rows, scope.team_access is exactly that membership). Null for every other duty.
  CROSS JOIN LATERAL (
    SELECT CASE WHEN a.officer_id = $1 AND a.assigned_by = $1 THEN CASE
      WHEN EXISTS (SELECT 1 FROM duty_assignment_history other WHERE other.assignment_id = a.id AND other.actor_id <> $1)
        THEN 'changed'
      WHEN NOT scope.team_access THEN 'other_team'
      ELSE 'own' END END AS task
  ) mine
`

// A listed duty's effort, status and fixed-appointment progress, from the effort figures and progress history the
// listing reads. Shared by My Plan's calendar listing and My Tasks (Phase 5B, D3a), so a task is completed, in review,
// scheduled or unscheduled by one rule. Moved unchanged from list().
function withEffort({ effort, progressHistory, ...duty }) {
  if (!effort) return duty
  const progress = effortBalance(effort)
  const status = duty.status === 'cancelled' || duty.type === 'fixed' ? duty.status
    : progress.status === 'completed' ? 'completed' : progress.reviewRequired ? 'review'
      : progress.unscheduledMinutes > 0 ? 'unscheduled' : 'scheduled'
  const history = progressHistory ?? []
  const blockProgress = duty.type === 'fixed' ? history.find((entry) => entry.entryId === null
    && Date.parse(entry.startAt) === +duty.startAt && Date.parse(entry.endAt) === +duty.endAt) : undefined
  return { ...duty, status, progress, progressHistory: history, blockProgress }
}

// Phase 5B (My Tasks): each listed task's accepted calendar blocks, and whether progress is recorded at each. Only the
// signed-in officer's own tasks are asked for.
async function taskBlocks(db, officerId, ids) {
  const blocks = new Map(ids.map((id) => [id, []]))
  if (!ids.length) return blocks
  const { rows } = await db.query(`
    SELECT e.id, e.assignment_id AS "assignmentId", e.segment_index AS "segmentIndex", e.start_at AS "startAt", e.end_at AS "endAt",
      floor(extract(epoch FROM (e.end_at - e.start_at)) / 60)::int AS minutes,
      EXISTS (SELECT 1 FROM duty_progress p WHERE p.entry_id = e.id) AS recorded
    FROM schedule_entries e JOIN duty_assignments a ON a.id = e.assignment_id
    WHERE e.active AND a.officer_id = $1 AND e.assignment_id = ANY($2::uuid[])
    ORDER BY e.start_at, e.segment_index, e.id
  `, [officerId, ids])
  for (const { assignmentId, ...block } of rows) blocks.get(assignmentId).push(block)
  return blocks
}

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

// F-57 (30 Dec 2026): a travel leg stored with an accepted block names the visits it joins at the revisions it was planned
// for, and it is held only while those revisions are current (acceptedEntries). When a change leaves a booking exactly as it
// was (only its case link changed), the officer's legs that name it at revision `from` move to `to`, so the plan holds the
// same travel. Legs naming an earlier revision were not held and still are not; open drafts go out of date as usual.
async function keepTravelRevision(db, officerId, assignmentId, from, to) {
  await db.query(`
    UPDATE schedule_entries e SET details = jsonb_set(e.details, '{travel}', (
      SELECT jsonb_agg(leg
        || CASE WHEN leg->>'destinationId' = $2::text AND leg->>'destinationRevision' = $3::text
          THEN jsonb_build_object('destinationRevision', $4::int) ELSE '{}'::jsonb END
        || CASE WHEN leg->>'originId' = $2::text AND leg->>'originRevision' = $3::text
          THEN jsonb_build_object('originRevision', $4::int) ELSE '{}'::jsonb END
        ORDER BY position)
      FROM jsonb_array_elements(e.details->'travel') WITH ORDINALITY AS legs (leg, position)))
    FROM duty_assignments owner
    WHERE owner.id = e.assignment_id AND owner.officer_id = $1 AND e.active AND jsonb_typeof(e.details->'travel') = 'array'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.details->'travel') stored
        WHERE (stored->>'destinationId' = $2::text AND stored->>'destinationRevision' = $3::text)
          OR (stored->>'originId' = $2::text AND stored->>'originRevision' = $3::text))
  `, [officerId, assignmentId, from, to])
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

// `recorded`: work at the booking's current time was recorded by its current officer, as the calendar matches a block's
// progress, so an edit that keeps the time (a new title, say) does not make it unrecorded (Phase 3D.2 Sub-batch 4C).
// `progressTravel`: the travel that progress captured when it was recorded (Sub-batch 4C.1), or null when it captured
// none (recorded before migration 14) or nothing is recorded. A captured record is preferred to one that is not.
async function fixedCommitments(db, officerId, { start, end }, exclude = null) {
  const { rows } = await db.query(`
    SELECT a.id, a.revision AS "assignmentRevision", a.start_at AS start, a.end_at AS "end", d.title, d.field_visit AS "fieldVisit",
      d.travel_minutes AS "travelMinutes", d.location, recorded.id IS NOT NULL AS recorded, recorded.travel AS "progressTravel"
    FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
    LEFT JOIN LATERAL (
      SELECT p.id, p.travel FROM duty_progress p WHERE p.assignment_id = a.id AND p.entry_id IS NULL AND p.actor_id = a.officer_id
        AND p.start_at = a.start_at AND p.end_at = a.end_at
      ORDER BY p.travel IS NULL, p.recorded_at, p.id LIMIT 1
    ) recorded ON true
    WHERE a.officer_id = $1 AND a.type = 'fixed' AND a.cancelled_at IS NULL
      AND a.start_at < $3 AND a.end_at > $2 AND ($4::uuid IS NULL OR a.id <> $4)
      AND (d.field_visit OR NOT EXISTS (
        SELECT 1 FROM duty_progress p WHERE p.assignment_id = a.id AND p.entry_id IS NULL AND p.assignment_revision = a.revision
      ))
    ORDER BY a.id
  `, [officerId, start, end, exclude])
  return rows
}

// The officer's commitments in `range` as every check reads them: bookings, accepted blocks and the travel they hold,
// recorded work, and recorded visits kept with their travel after a change (Phase 3D.2 Sub-batch 4C). `exclude` is a
// booking being changed: it and the travel held into or out of it are left out, while its recorded work stays.
async function commitmentsOf(db, officerId, range, exclude = null) {
  const fixed = await fixedCommitments(db, officerId, range, exclude)
  const entries = await acceptedEntries(db, officerId, range)
  return {
    fixed, accepted: acceptedCommitments(entries),
    travel: entries.flatMap((entry) => entry.travel).filter((leg) => !exclude || (leg.originId !== exclude && leg.destinationId !== exclude)),
    completed: await completedBlocks(db, officerId, range, { fixed, accepted: entries }),
    historical: await historicalVisits(db, officerId, range, { fixed, accepted: entries }),
  }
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

  async function createAssignment(db, actor, input) {
    const team = requireTeam(await authorisedTeam(db, actor.id, input.officerId))
    await verifyCaseLink(db, input.caseId, team)
    await lockOfficer(db, input.officerId)
    await verifyBooking(db, input)
    return insertDuty(db, team, actor.id, input)
  }

  // Saves a duty and its assignment, with `actorId` recorded as the one who assigned it.
  async function insertDuty(db, team, actorId, input, details = {}) {
    const { rows: [duty] } = await db.query(`
      INSERT INTO duties (title, description, category, duration_minutes, deadline, location, share_location, priority_factors, remarks,
        sla_due, manual_priority, requires_focus, field_visit, travel_minutes, min_segment_minutes, ai_fixture, case_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id
    `, dutyValues(input))
    const { rows: [assignment] } = await db.query(`
      INSERT INTO duty_assignments (duty_id, team_id, officer_id, assigned_by, type, start_at, end_at, appointment_window, requires_outlook)
      VALUES ($1, $2, $3, $4, $5, $6, $7, ${windowSql(8, 9)}, $10) RETURNING id, officer_id, revision
    `, [duty.id, team, input.officerId, actorId, input.type, input.startAt, input.endAt, input.windowStart, input.windowEnd, input.requiresOutlook])
    return record(db, assignment, actorId, 'created', null, details)
  }

  // Phase 5A (A001): an officer adds tasks for themselves straight to their Unscheduled Tasks (approved design option A:
  // no approval queue; their manager sees them and keeps every existing manager permission). They need an active team
  // membership, which is held for the change. Their own cases are the only ones they may link: those Case Action Centre's
  // member scope lets them open (owned by them, on their team), active and not closed, read under a share lock so
  // ownership, team or stage cannot change before the tasks are saved. A link grants nothing on the case itself.
  async function ownTeam(db, officerId) {
    const { rows: [member] } = await db.query(`
      SELECT m.team_id FROM team_memberships m JOIN users u ON u.id = m.user_id
      WHERE u.id = $1 AND u.role = 'member' AND u.status = 'active' AND m.kind = 'member'
      FOR SHARE OF u, m
    `, [officerId])
    if (!member) throw new RuleError(403, 'task_team_required', 'You need an active team membership to add tasks to your plan.')
    return member.team_id
  }

  async function verifyOwnCase(db, caseId, officerId, teamId) {
    if (!caseId) return
    const { rows: [kase] } = await db.query(
      'SELECT stage FROM cases WHERE id = $1 AND team_id = $2 AND owner_id = $3 AND archived_at IS NULL FOR SHARE', [caseId, teamId, officerId])
    if (!kase) throw new RuleError(404, 'task_case_unavailable', 'Choose one of your own open cases. This case isn’t available to you.')
    if (kase.stage === 'closed') throw new RuleError(409, 'duty_case_closed', 'Choose an open case to link to this task.')
  }

  // A task is the officer's own while they added it for themselves and nobody else has changed it since: never what a
  // request says, but the stored creator, assignee and history. A manager's edit, cancellation or reassignment ends it,
  // so the creator keeps no rights over a task given to someone else, and a manager's change is never undone here.
  async function ownTask(db, actor, id) {
    const { rows: [task] } = await db.query(`
      SELECT a.id, a.revision, a.type, a.team_id, a.duty_id, a.cancelled_at, d.case_id,
        a.assigned_by = $2 AND NOT EXISTS (
          SELECT 1 FROM duty_assignment_history h WHERE h.assignment_id = a.id AND h.actor_id <> $2
        ) AS own,
        EXISTS (SELECT 1 FROM schedule_entries e WHERE e.assignment_id = a.id AND e.active) AS scheduled,
        EXISTS (SELECT 1 FROM duty_progress p WHERE p.assignment_id = a.id) AS recorded
      FROM duty_assignments a JOIN duties d ON d.id = a.duty_id
      WHERE a.id = $1 AND a.officer_id = $2
      FOR UPDATE OF a
    `, [id, actor.id])
    if (!task) throw notFound()
    if (!task.own) {
      throw new RuleError(403, 'task_not_own', 'Your manager assigned or has changed this duty, so only they can edit or delete it.')
    }
    return task
  }

  // Every path that creates or changes a fixed booking (create, edit, reassignment and email approval) calls this
  // after taking the officer's planning lock, so preferences, exceptions and commitments cannot change meanwhile. It
  // applies the planner's availability, workload and travel rules to the assigned officer (Phase 3D.2 Batch 4A).
  // An invalid booking is refused; there is no override. `id` is the booking being changed: its own reservation and
  // travel legs are left out because this change replaces them, while its recorded work stays. `kept` are the recorded
  // visits this same change keeps with their travel (Sub-batch 4C), not yet in history while it is checked. One whose
  // progress captured its travel (Sub-batch 4C.1) is already among the commitments, so it is counted once.
  async function verifyBooking(db, input, id = null, kept = []) {
    if (input.type !== 'fixed') return
    const range = singaporeDays(input.startAt, input.endAt)
    const preferences = await getPreferences(db, input.officerId)
    const commitments = await commitmentsOf(db, input.officerId, range, id)
    const known = (visit) => commitments.historical.some((other) => other.assignmentId === id
      && (other.entryId ?? null) === (visit.entryId ?? null) && Date.parse(other.start) === Date.parse(visit.startAt))
    const availability = buildAvailability({
      range, preferences, ...commitments,
      historical: [...commitments.historical, ...kept.filter((visit) => visit.officerId === input.officerId && !known(visit))
        .map((visit) => keptVisit(id, visit))],
      exceptions: await listExceptions(db, input.officerId, range),
      // Only the officer's own sign-in can read their Outlook, so for a manager this is normally unknown.
      outlook: await readOutlook(input.officerId, range),
    })
    requireBookingFits({ availability, maxMinutes: preferences.maxMinutes, requiresOutlook: input.requiresOutlook,
      booking: { ...input, id: id ?? 'new-booking' } })
  }

  // The officer's commitments in `range` that no longer fit their availability (Phase 3D.2 Sub-batch 4B), checked day by
  // day with the planner's own rules (commitmentConflicts). Only SyncAI data is used: Outlook needs the officer's own
  // sign-in, so the officer's browser adds Outlook overlaps itself. `own` words them for the officer; a manager gets
  // only conflicts with the bookings `visible` allows.
  async function officerConflicts(db, officerId, range, { own = true, visible, now = Date.now() } = {}) {
    const days = singaporeDays(range.start, range.end)
    const preferences = await getPreferences(db, officerId)
    const commitments = await commitmentsOf(db, officerId, days)
    const { fixed, accepted } = commitments
    const exceptions = await listExceptions(db, officerId, days)
    const dates = new Set([...fixed, ...accepted].filter((block) => +new Date(block.end) > now && +new Date(block.start) < Date.parse(range.end))
      .map((block) => singaporeDate(block.start)))
    const conflicts = []
    for (const date of [...dates].sort()) {
      const midnight = Date.parse(date + 'T00:00:00+08:00')
      const day = { start: new Date(midnight).toISOString(), end: new Date(midnight + 86_400_000).toISOString() }
      const availability = buildAvailability({ range: day, preferences, ...commitments, exceptions })
      conflicts.push(...commitmentConflicts({ availability, now, own, visible }).map((conflict) => ({ ...conflict, officerId })))
    }
    return conflicts
  }

  // The end of the officer's last commitment that has not ended, or null.
  async function lastCommitmentEnd(db, officerId) {
    const { rows: [{ last }] } = await db.query(`
      SELECT greatest(
        (SELECT max(e.end_at) FROM schedule_entries e JOIN duty_assignments a ON a.id = e.assignment_id
          WHERE a.officer_id = $1 AND a.cancelled_at IS NULL AND e.active AND e.end_at > now()),
        (SELECT max(a.end_at) FROM duty_assignments a
          WHERE a.officer_id = $1 AND a.type = 'fixed' AND a.cancelled_at IS NULL AND a.end_at > now())
      ) AS last
    `, [officerId])
    return last
  }

  // The travel reserved before a visit now (travelBefore): the legs stored into it and the leg the rules lay out for it,
  // from the officer's SyncAI commitments, preferences and exceptions.
  async function reservedBefore(db, officerId, assignmentId, startAt, endAt) {
    const range = singaporeDays(startAt, endAt)
    const availability = buildAvailability({ range, preferences: await getPreferences(db, officerId),
      ...await commitmentsOf(db, officerId, range), exceptions: await listExceptions(db, officerId, range) })
    return travelBefore(availability, assignmentId, startAt)
  }

  // Phase 3D.2 Sub-batch 4C.1: what a progress record captures of the travel reserved before its visit. It is read inside
  // the recording transaction, after the officer's planning lock, which every change to the officer's commitments,
  // preferences and exceptions also takes, so it is the travel committed at that moment. Every record captures something:
  // a visit with no travel reserved, or work that is not a field visit, captures an empty list, so only progress recorded
  // before migration 14 has none. Like the booking check and 4C, it reads SyncAI data only, not Outlook.
  async function travelSnapshot(db, officerId, { assignmentId, start, end, fieldVisit, travelMinutes, location }) {
    if (!fieldVisit) return { fieldVisit: false, reserved: [] }
    const leg = await reservedBefore(db, officerId, assignmentId, new Date(start).toISOString(), new Date(end).toISOString())
    return { fieldVisit: true, travelMinutes, location, reserved: leg ? [leg] : [] }
  }

  // Phase 3D.2 Sub-batch 4C (F-46): the recorded field visits a manager's change takes out of the officer's plan, each
  // with the travel reserved before it, for the change's history row. A field visit's accepted block stays in the plan
  // after progress, so a recorded visit leaves it only here: every edit or cancellation returns a duty's planned blocks,
  // and a booking leaves when it is cancelled, reassigned, moved or made flexible (`bookingLeaves`). Progress that captured
  // its travel (Sub-batch 4C.1) is copied exactly, so the history row and the progress record never disagree. Progress
  // recorded before migration 14 keeps the travel reserved just before the change (travelBefore) and the location and
  // buffer it was planned with: an accepted block's own copy, or the booking's. Only SyncAI data is read, as in the
  // booking check: a manager cannot read Outlook.
  async function keptVisits(db, assignmentId, bookingLeaves) {
    const { rows } = await db.query(`
      SELECT p.actor_id AS "officerId", p.entry_id AS "entryId", p.title, p.start_at AS "startAt", p.end_at AS "endAt",
        CASE WHEN p.entry_id IS NULL THEN d.travel_minutes ELSE COALESCE((e.details->>'travelMinutes')::int, 0) END AS "travelMinutes",
        CASE WHEN p.entry_id IS NULL THEN d.location ELSE e.details->>'location' END AS location, p.travel AS captured
      FROM duty_progress p JOIN duty_assignments a ON a.id = p.assignment_id JOIN duties d ON d.id = a.duty_id
      LEFT JOIN schedule_entries e ON e.id = p.entry_id
      WHERE p.assignment_id = $1 AND p.actor_id = a.officer_id AND CASE WHEN p.entry_id IS NULL
        THEN $2 AND a.type = 'fixed' AND d.field_visit AND p.start_at = a.start_at AND p.end_at = a.end_at
        ELSE e.active AND COALESCE((e.details->>'fieldVisit')::boolean, false) END
      ORDER BY p.start_at, p.id
    `, [assignmentId, bookingLeaves])
    const kept = []
    for (const { captured, ...visit } of rows) {
      const startAt = visit.startAt.toISOString()
      const endAt = visit.endAt.toISOString()
      // A capture holds at most one interval, because travelBefore joins a visit's legs into one block.
      kept.push(captured
        ? { ...visit, startAt, endAt, travelMinutes: captured.travelMinutes, location: captured.location, travel: captured.reserved[0] ?? null }
        : { ...visit, startAt, endAt, travel: await reservedBefore(db, visit.officerId, assignmentId, startAt, endAt) })
    }
    return kept
  }

  // The travel of the officer's own field visits in `range` that their calendar shows apart from accepted blocks, laid out
  // once from SyncAI data, as the booking check lays it out:
  //   - recorded: the travel kept with a visit a change took out of the plan, and the travel laid out before a recorded
  //     visit still in it (Sub-batch 4C);
  //   - booked: the travel laid out before an unrecorded booking (Sub-batch 4E.1). The workload already counts it, but the
  //     calendar showed it only inside a draft, so the officer's browser could not check it against Outlook.
  // Travel that an accepted block holds is listed with that block, and none of this is counted again anywhere.
  async function visitTravel(db, officerId, range) {
    const days = singaporeDays(range.start, range.end)
    const commitments = await commitmentsOf(db, officerId, days)
    const availability = buildAvailability({ range: days, preferences: await getPreferences(db, officerId),
      ...commitments, exceptions: await listExceptions(db, officerId, days) })
    const recorded = availability.visits.filter((visit) => visit.recorded || visit.progress)
    const booked = new Set(commitments.fixed.filter(({ fieldVisit, recorded: done }) => fieldVisit && !done)
      .map(({ id, start }) => id + '|' + +new Date(start)))
    const laidOut = availability.days.flatMap((day) => travelLayout({ ...day, confirmedFree: day.unverifiedWindows, availableMinutes: Infinity },
      [], availability.visits, availability.travel, -Infinity).blocks ?? [])
    const bounds = { start: Date.parse(range.start), end: Date.parse(range.end) }
    const listed = (legs) => legs.filter((leg) => overlaps({ start: Date.parse(leg.startAt), end: Date.parse(leg.endAt) }, bounds))
      .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id))
    const plain = ({ start: _start, end: _end, ...leg }) => leg
    return {
      recorded: listed([...availability.travel.filter((leg) => leg.recorded), ...laidOut
        .filter((leg) => recorded.some((visit) => visit.id === leg.destinationId && visit.start === leg.end))
        .map((leg) => ({ ...plain(leg), recorded: true }))]),
      booked: listed(laidOut.filter((leg) => booked.has(leg.destinationId + '|' + leg.end)).map(plain)),
    }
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
        return recordDutyProgress(db, actor, assignmentId, entryId, progress, (visit) => travelSnapshot(db, actor.id, visit))
      })
    },
    // Returns one of the officer's own accepted flexible blocks to Unscheduled Tasks (Phase 3D.2 Sub-batch 4B, Q5). Only
    // a block that has not started and has no recorded progress qualifies; fixed appointments, other officers' blocks,
    // recorded work and a field visit awaiting rebooking review do not. The duty stays assigned and its other segments
    // stay as they are: only this block's unrecorded minutes return to the backlog, once, because the effort balance
    // counts active unrecorded blocks. Travel legs into or out of a released visit stop being held in the same
    // transaction; if that would leave another visit that day without enough travel time, nothing changes. Taking the
    // officer's planning lock orders this with progress recording, draft acceptance and manager edits, and the
    // revision change makes any open draft and any manager editor working from the old state stale.
    releaseEntry(actor, assignmentId, entryId) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id, true)
        await lockOfficer(db, actor.id)
        const { rows: [assignment] } = await db.query(
          'SELECT id, officer_id, type, cancelled_at FROM duty_assignments WHERE id = $1 FOR UPDATE', [assignmentId])
        const { rows: [block] } = assignment?.officer_id === actor.id ? await db.query(`
          SELECT e.id, e.active, e.segment_index AS "segmentIndex", e.start_at AS "startAt", e.end_at AS "endAt",
            EXISTS (SELECT 1 FROM duty_progress p WHERE p.entry_id = e.id) AS recorded, ${progressColumns} AS effort
          FROM schedule_entries e JOIN duty_assignments a ON a.id = e.assignment_id JOIN duties d ON d.id = a.duty_id
          ${progressJoins}
          WHERE e.id = $1 AND e.assignment_id = $2
        `, [entryId, assignmentId]) : { rows: [] }
        if (!block) throw new RuleError(404, 'release_not_found', 'This block was not found in your plan.')
        const refuse = (message) => { throw new RuleError(409, 'release_not_allowed', message) }
        const stale = () => { throw new RuleError(409, 'release_not_active', 'This block is no longer in your accepted plan. Refresh My Plan to see the current schedule.') }
        if (assignment.cancelled_at) stale()
        if (block.recorded) refuse('Progress is recorded for this block, so it stays in your calendar.')
        if (!block.active) stale()
        if (assignment.type !== 'flexible') refuse('Fixed appointments stay protected. Ask your manager to move or reassign it.')
        const now = Date.now()
        if (+block.startAt <= now) refuse('Only blocks that haven’t started can be returned to Unscheduled Tasks.')
        if (effortBalance(block.effort).reviewRequired) refuse('This field visit is awaiting rebooking review by your manager.')

        const day = singaporeDays(block.startAt, block.endAt)
        const gaps = async () => (await officerConflicts(db, actor.id, day, { now }))
          .filter(({ code }) => code === 'travel_gap')
        const before = new Set((await gaps()).map(({ refs }) => refs.join('|')))
        await db.query('UPDATE schedule_entries SET active = false WHERE id = $1', [entryId])
        const { rows: [updated] } = await db.query(`
          UPDATE duty_assignments SET revision = revision + 1, updated_at = now() WHERE id = $1 RETURNING id, officer_id, revision
        `, [assignmentId])
        const introduced = (await gaps()).filter(({ refs }) => !before.has(refs.join('|')))
        if (introduced.length) {
          throw new RuleError(409, 'release_travel_gap', 'Returning this block would leave too little travel time before another field visit. '
            + introduced.map(({ message }) => message).join(' ') + ' Keep this block, or return the later visit first.', { conflicts: introduced })
        }
        const minutes = Math.round((block.endAt - block.startAt) / 60_000)
        await record(db, updated, actor.id, 'updated', null, {
          source: 'officer_release', entryId, segmentIndex: block.segmentIndex,
          startAt: block.startAt.toISOString(), endAt: block.endAt.toISOString(), minutes,
        })
        return { id: updated.id, revision: updated.revision, releasedMinutes: minutes }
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
        const build = async (period) => buildAvailability({ range: period, preferences, ...await commitmentsOf(db, actor.id, period),
          exceptions: await listExceptions(db, actor.id, period), outlook: await readOutlook(actor.id, period, auth) })
        const availability = await build(range)
        // Phase 3D.2 Sub-batch 4D (B012, Q6): each whole Singapore day's workload, counted as the planner counts it, for
        // accepted weeks as well as drafts. The open draft's blocks in the period are added as proposed, never as committed.
        // Outlook is the officer's own calendar, read with their sign-in as the planner reads it; when it cannot be read the
        // days say so and free time is not confirmed.
        const days = singaporeDays(range.start, range.end)
        const daily = days.start === range.start && days.end === range.end ? availability : await build(days)
        const draft = await openDraftEntries(db, actor.id)
        const entries = draft ? entriesWithin(draft.entries, days) : []
        const workload = dailyWorkload({ availability: daily, range: days, entries, actual: await actualByDay(db, actor.id, days) })
        return { ...availability, workload: { days: workload, period: workloadTotals(workload), outlookStatus: daily.outlookStatus,
          proposal: entries.length ? { draftId: draft.id, revision: draft.revision, mode: draft.mode, date: draft.date } : null } }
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
          ${listingSources}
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
        const duties = assignments.map(withEffort)
        // Commitments that no longer fit (Phase 3D.2 Sub-batch 4B): all of the signed-in officer's upcoming ones, so a
        // change of preferences or availability is explained wherever its effect falls, and for a manager also the
        // bookings they manage in this period. Colleagues' commitments are never checked or described.
        const now = Date.now()
        const last = await lastCommitmentEnd(db, actor.id)
        const conflicts = last ? await officerConflicts(db, actor.id, { start: new Date(now).toISOString(), end: last.toISOString() }, { now }) : []
        const managed = new Map()
        for (const duty of duties) {
          if (!duty.canManage || duty.type !== 'fixed' || duty.cancelledAt || duty.officerId === actor.id || +duty.endAt <= now) continue
          managed.set(duty.officerId, (managed.get(duty.officerId) ?? new Set()).add(duty.id))
        }
        for (const [officerId, bookings] of managed) {
          conflicts.push(...await officerConflicts(db, officerId, { start, end }, {
            own: false, now, visible: (block) => block.kind === 'fixed' && bookings.has(block.assignmentId),
          }))
        }
        const travel = await visitTravel(db, actor.id, { start, end })
        return { officers, assignments: duties, fixedHistory, conflicts, accepted: await acceptedEntries(db, actor.id, { start, end }, true),
          recordedTravel: travel.recorded, bookingTravel: travel.booked,
          exceptions: await listExceptions(db, actor.id, { start, end }),
          categories: CATEGORIES, priorityFactors: PRIORITY_FACTORS }
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },
    // Phase 5B (My Tasks): the signed-in officer's own tasks, read from the same columns, sources and effort rule as
    // list() (D3a), so a task shows the same deadline, case, priority and status on both pages. Officers only (D5); it
    // reads nothing of a colleague's, and never Outlook, Microsoft To Do or the AI assistant. It changes nothing.
    tasks(actor, query) {
      return transaction(async (db) => {
        const { rows: [current] } = await db.query("SELECT role FROM users WHERE id = $1 AND status = 'active'", [actor.id])
        if (current?.role !== 'member') throw new RuleError(403, 'planning_forbidden', 'You do not have access to this.')
        const { rows } = await db.query(`
          SELECT ${fields},
            EXISTS (SELECT 1 FROM planning_email_imports i WHERE i.assignment_id = a.id) AS "fromEmailImport",
            (SELECT max(p.recorded_at) FROM duty_progress p WHERE p.assignment_id = a.id) AS "lastRecordedAt"
          ${listingSources}
          WHERE a.officer_id = $1
        `, [actor.id, 'member'])
        // A completed task was completed when its last progress was recorded: every task needs at least a minute of
        // effort, so a completed one always has a record.
        const all = rows.map(({ lastRecordedAt, ...row }) => {
          const task = withEffort(row)
          return { ...task, completedAt: taskState(task) === 'completed' ? lastRecordedAt : null }
        })
        const page = selectTasks(all, query)
        const blocks = await taskBlocks(db, actor.id, page.tasks.map(({ id }) => id))
        return { view: query.view, ...page, tasks: page.tasks.map((task) => ({ ...task, blocks: blocks.get(task.id) })), categories: CATEGORIES }
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },

    create(actor, input) {
      return transaction((db) => createAssignment(db, actor, input))
    },

    // Phase 5A (A001): the officer's own flexible tasks, one or a breakdown of a case, saved in one transaction so a
    // refusal leaves none behind. They go to the officer's Unscheduled Tasks only: nothing is scheduled or accepted, and
    // an open draft no longer matches its inputs, so it must be regenerated before it can be accepted.
    createOwnTasks(actor, { caseId, tasks }) {
      return transaction(async (db) => {
        const team = await ownTeam(db, actor.id)
        await verifyOwnCase(db, caseId, actor.id, team)
        await lockOfficer(db, actor.id)
        const created = []
        for (const input of tasks) created.push(await insertDuty(db, team, actor.id, { ...input, caseId }, { source: 'officer_task' }))
        return { tasks: created }
      })
    },

    // Phase 5A (A001): the officer edits or deletes their own task while it is unscheduled and has no recorded progress. A
    // scheduled one is returned through the existing release first. Deleting is the existing cancellation: the duty and
    // its history are kept, and a linked case is never changed. It stays flexible and theirs; a case link may change only
    // to another of their own open cases.
    changeOwnTask(actor, id, { revision, cancel, input }) {
      return transaction(async (db) => {
        const team = await ownTeam(db, actor.id)
        await lockOfficer(db, actor.id)
        const task = await ownTask(db, actor, id)
        if (task.cancelled_at || task.revision !== revision) {
          throw new RuleError(409, 'assignment_changed', 'This task has changed. Refresh My Plan and try again.')
        }
        if (task.team_id !== team || task.type !== 'flexible') throw new RuleError(403, 'task_not_own', 'This task is no longer on your team’s plan.')
        if (task.recorded) throw new RuleError(409, 'task_progress_locked', 'Work has been recorded on this task, so it stays as it is.')
        if (task.scheduled) {
          throw new RuleError(409, 'task_scheduled', 'This task is in your accepted schedule. Return it to Unscheduled Tasks first.')
        }
        if (cancel) {
          const { rows: [assignment] } = await db.query(`
            UPDATE duty_assignments SET cancelled_at = now(), revision = revision + 1, updated_at = now()
            WHERE id = $1 RETURNING id, officer_id, revision
          `, [id])
          return record(db, assignment, actor.id, 'cancelled', null, { source: 'officer_task' })
        }
        const relink = input.caseId !== undefined && input.caseId !== task.case_id
        if (relink) await verifyOwnCase(db, input.caseId, actor.id, team)
        await db.query(`
          UPDATE duties SET title = $1, description = $2, category = $3, duration_minutes = $4, deadline = $5,
            location = $6, share_location = $7, priority_factors = $8, remarks = $9,
            sla_due = $10, manual_priority = $11, requires_focus = $12,
            field_visit = $13, travel_minutes = $14, min_segment_minutes = $15, ai_fixture = $16,
            case_id = CASE WHEN $18::boolean THEN $17::uuid ELSE case_id END WHERE id = $19
        `, [...dutyValues(input), relink, task.duty_id])
        const { rows: [assignment] } = await db.query(`
          UPDATE duty_assignments SET appointment_window = ${windowSql(2, 3)}, revision = revision + 1, updated_at = now()
          WHERE id = $1 RETURNING id, officer_id, revision
        `, [id, input.windowStart, input.windowEnd])
        return record(db, assignment, actor.id, 'updated', null, { source: 'officer_task' })
      })
    },

    emailImportStatus(actor, listId, taskId) {
      return transaction(async (db) => {
        const { rows: [row] } = await db.query(`
          SELECT i.id, i.assignment_id IS NOT NULL AS imported,
            i.duplicate_review->'officer'->>'decision' AS "duplicateDecision",
            ${rejectionColumnsSql('i')},
            CASE i.duplicate_review->'manager'->>'decision'
              WHEN 'reject_general' THEN i.duplicate_review->'manager'->>'reason'
              WHEN 'reject_duplicate' THEN i.duplicate_review->'manager'->>'justification' END AS "rejectionReason",
            CASE WHEN ${rejectedImportSql('i')} THEN (i.duplicate_review->'manager'->>'reviewedAt')::timestamptz END AS "rejectedAt",
            CASE WHEN a.officer_id=$1 AND a.cancelled_at IS NULL THEN a.id END AS "assignmentId",
            CASE WHEN a.officer_id=$1 AND a.cancelled_at IS NULL THEN a.start_at END AS "startAt"
          FROM planning_email_import_sources source JOIN planning_email_imports i ON i.id=source.import_id
          LEFT JOIN duty_assignments a ON a.id=i.assignment_id
          WHERE source.source_user_id=$1 AND source.list_id=$2 AND source.task_id=$3
        `, [actor.id, listId, taskId])
        return row ?? null
      })
    },
    submitEmailImport(actor, source, body, review) {
      return transaction(async (db) => {
        const { rows: [member] } = await db.query(
          "SELECT m.team_id FROM team_memberships m JOIN users u ON u.id=m.user_id WHERE u.id=$1 AND u.role='member' AND u.status='active' AND m.kind='member' FOR UPDATE OF u FOR SHARE OF m", [actor.id])
        if (!member) throw new RuleError(403, 'import_team_required', 'You need an active team membership to submit a duty for manager review.')
        const input = reviewedEmailDuty(body, actor.id, source.fieldVisit)
        // Serialize submissions by source account so two different tasks representing
        // the same message cannot create different approval records or aliases.
        const { rows: [existingTask] } = await db.query(`
          SELECT i.id, CASE WHEN a.officer_id=$1 AND a.cancelled_at IS NULL THEN a.id END AS "assignmentId",
            ${rejectionColumnsSql('i')}
          FROM planning_email_import_sources source
          JOIN planning_email_imports i ON i.id=source.import_id
          LEFT JOIN duty_assignments a ON a.id=i.assignment_id
          WHERE source.source_user_id=$1 AND source.list_id=$2 AND source.task_id=$3
        `, [actor.id, source.listId, source.taskId])
        // A replay of a rejected request (same task, or the same message through another task)
        // returns the rejection: it never creates a new request that bypasses the manager.
        const replay = ({ id, assignmentId, rejected, rejectionType: type }) => rejected ? { id, assignmentId, rejected, rejectionType: type } : { id, assignmentId }
        if (existingTask) return replay(existingTask)
        let { rows: [result] } = await db.query(
          `SELECT i.id, CASE WHEN a.officer_id=$1 AND a.cancelled_at IS NULL THEN a.id END AS "assignmentId",
            ${rejectionColumnsSql('i')} FROM planning_email_imports i LEFT JOIN duty_assignments a ON a.id=i.assignment_id WHERE i.source_user_id=$1 AND i.message_hash=$2`,
          [actor.id, source.messageHash])
        if (!result) {
          const officer = recordDuplicateDecision(await findDuplicateIssues(db, actor, member.team_id, input, null, source.facts), review)
          const { rows: [created] } = await db.query(`
            INSERT INTO planning_email_imports (source_user_id,team_id,list_id,task_id,message_hash,source_version,reviewed,source_facts,duplicate_review)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, assignment_id AS "assignmentId"
          `, [actor.id, member.team_id, source.listId, source.taskId, source.messageHash, source.version,
            input, { ...source.facts, fieldVisit: source.fieldVisit }, { officer }])
          result = created
        }
        await db.query(`
          INSERT INTO planning_email_import_sources(source_user_id,list_id,task_id,source_version,import_id)
          VALUES ($1,$2,$3,$4,$5)
        `, [actor.id, source.listId, source.taskId, source.version, result.id])
        return replay(result)
      })
    },

    emailImportQueue(actor) {
      return transaction(async (db) => {
        const { rows } = await db.query(`
          SELECT i.id, i.reviewed, i.source_facts AS facts, i.submitted_at AS "submittedAt",
            i.duplicate_review AS "duplicateReview",
            COALESCE(NULLIF(u.display_name,''),'Officer') AS "officerName"
          FROM planning_email_imports i JOIN users u ON u.id=i.source_user_id
          JOIN team_memberships lead ON lead.team_id=i.team_id AND lead.user_id=$1 AND lead.kind='manager'
          JOIN team_memberships member ON member.team_id=i.team_id AND member.user_id=u.id AND member.kind='member'
          WHERE i.assignment_id IS NULL AND NOT ${rejectedImportSql('i')}
            AND u.status='active' AND u.role='member' ORDER BY i.submitted_at
        `, [actor.id])
        return rows
      })
    },

    emailImportDuplicates(actor, id, body) {
      return transaction(async (db) => {
        const { rows: [row] } = await db.query('SELECT * FROM planning_email_imports WHERE id=$1', [id])
        if (!row || !await authorisedTeam(db, actor.id, row.source_user_id, row.team_id)) throw notFound()
        if (row.assignment_id || rejectionType(row.duplicate_review)) throw new RuleError(409, 'import_decided', 'This request has already been decided.')
        const input = body ? reviewedEmailDuty(body, row.source_user_id, row.source_facts.fieldVisit) : row.reviewed
        return findDuplicateIssues(db, actor, row.team_id, input, id, row.source_facts)
      })
    },

    duplicateDutyDetails(actor, id) {
      return transaction((db) => readDuplicateDuty(db, actor, id))
    },

    approveEmailImport(actor, id, body) {
      return transaction(async (db) => {
        const { rows: [row] } = await db.query('SELECT * FROM planning_email_imports WHERE id=$1 FOR UPDATE', [id])
        if (!row || !await authorisedTeam(db, actor.id, row.source_user_id, row.team_id)) throw notFound()
        if (rejectionType(row.duplicate_review)) throw new RuleError(409, 'import_rejected', 'This email duty request has already been rejected.')
        if (row.assignment_id) return { id: row.id, assignmentId: row.assignment_id }
        const input = reviewedEmailDuty(body, row.source_user_id, row.source_facts.fieldVisit)
        const manager = recordDuplicateDecision(await findDuplicateIssues(db, actor, row.team_id, input, id, row.source_facts), body.duplicateReview)
        const assignment = await createAssignment(db, actor, input)
        await db.query('UPDATE planning_email_imports SET assignment_id=$2, reviewed=$3, approved_at=now(), approved_by=$4, duplicate_review=$5 WHERE id=$1',
          [id, assignment.id, input, actor.id, { ...row.duplicate_review, manager }])
        return { id, assignmentId: assignment.id }
      })
    },
    rejectEmailImport(actor, id, body) {
      return transaction(async (db) => {
        const { rows: [row] } = await db.query('SELECT * FROM planning_email_imports WHERE id=$1 FOR UPDATE', [id])
        // The row lock serialises approval and rejection, and the team check runs before the payload
        // is read, so other teams learn nothing about the request, its status or its reason.
        if (!row || !await authorisedTeam(db, actor.id, row.source_user_id, row.team_id)) throw notFound()
        const general = managerRejection(body)
        if (row.assignment_id) throw new RuleError(409, 'import_approved', 'This request has already been approved.')
        const decided = rejectionType(row.duplicate_review)
        const decidedError = () => new RuleError(409, 'import_decided', 'This request has already been decided.')
        if (general) {
          // The first decision is final. An identical retry (from any authorised manager) changes
          // nothing, so the original manager and time remain; any other change is refused.
          if (decided === 'general' && row.duplicate_review.manager.reason === general.reason) return { id, rejected: true, rejectionType: 'general' }
          if (decided) throw decidedError()
          await db.query(`
            UPDATE planning_email_imports SET duplicate_review = duplicate_review || jsonb_build_object('manager',
              jsonb_build_object('decision', 'reject_general', 'reason', $2::text, 'actorId', $3::text, 'reviewedAt', now()))
            WHERE id=$1
          `, [id, general.reason, actor.id])
          return { id, rejected: true, rejectionType: 'general' }
        }
        if (decided === 'duplicate') return { id, rejected: true, rejectionType: 'duplicate' }
        if (decided) throw decidedError()
        const input = reviewedEmailDuty(body, row.source_user_id, row.source_facts.fieldVisit)
        const manager = recordDuplicateDecision(await findDuplicateIssues(db, actor, row.team_id, input, id, row.source_facts), body.duplicateReview, true)
        await db.query('UPDATE planning_email_imports SET duplicate_review=$2 WHERE id=$1', [id, { ...row.duplicate_review, manager: { ...manager, actorId: actor.id } }])
        return { id, rejected: true, rejectionType: 'duplicate' }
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
        let saved = null
        let caseLink = null
        if (!cancel) {
          saved = (await db.query(`
            SELECT d.*, lower(a.appointment_window) AS window_start, upper(a.appointment_window) AS window_end,
              ${progressColumns} AS effort
            FROM duty_assignments a JOIN duties d ON d.id = a.duty_id ${progressJoins} WHERE a.id = $1
          `, [id])).rows[0]
          if (input.previousCaseId !== undefined && input.previousCaseId !== saved.case_id) {
            throw new RuleError(409, 'duty_case_changed', 'The linked case changed. Refresh the calendar and try again.')
          }
          const progress = effortBalance(saved.effort)
          if (input.caseId !== undefined && input.caseId !== saved.case_id) {
            caseLink = { before: saved.case_id, after: input.caseId }
            await verifyCaseLink(db, input.caseId, current.team_id)
            // A case reference has no bearing on a booking, so a change of only the case keeps the plan as it is. F-57
            // (30 Dec 2026): it is recorded in the duty's history like any other manager change, under a new revision,
            // which also ends an officer's rights to a task they added. Stored travel legs that name the duty move to the
            // new revision with it, so the plan holds the same travel. Recorded work is tied to the revision it was
            // recorded at (a booking's progress and its rebooking review), so once work is recorded the change is saved
            // unrecorded, as before; an officer can no longer change such a task anyway.
            if (sameDuty(input, saved, current)) {
              await db.query('UPDATE duties SET case_id = $2 WHERE id = $1', [current.duty_id, input.caseId])
              if (progress.recorded) return { id, revision }
              const { rows: [assignment] } = await db.query(`
                UPDATE duty_assignments SET revision = revision + 1, updated_at = now() WHERE id = $1 RETURNING id, officer_id, revision
              `, [id])
              await keepTravelRevision(db, current.officer_id, id, revision, assignment.revision)
              return record(db, assignment, actor.id, 'updated', null, { source: 'case_link', caseLink })
            }
          }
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
          // A save that changes nothing is not a change (30 Dec 2026): nothing is recorded, the revision stays, and accepted
          // blocks stay in the plan. The checks above still refuse it where they refuse any edit. (A change of only the case
          // link has returned above, and sameDuty leaves the case out.)
          if (sameDuty(input, saved, current)) return { id, revision }
        }
        // Sub-batch 4C: a booking that stays at the same time for the same officer is the recorded visit itself, so once
        // work there is recorded it keeps the field-visit setting, travel buffer and location it was planned with.
        // Rebooking remaining work at another time keeps the recorded visit and its travel in history, so that may change them.
        const sameBooking = !cancel && current.type === 'fixed' && input.type === 'fixed' && input.officerId === current.officer_id
          && current.start_at.toISOString() === input.startAt && current.end_at.toISOString() === input.endAt
        if (sameBooking && (saved.field_visit || input.fieldVisit) && (saved.field_visit !== input.fieldVisit
          || saved.travel_minutes !== input.travelMinutes || saved.location !== input.location)) {
          const { rowCount } = await db.query(`
            SELECT 1 FROM duty_progress WHERE assignment_id = $1 AND entry_id IS NULL AND actor_id = $2 AND start_at = $3 AND end_at = $4
          `, [id, current.officer_id, current.start_at, current.end_at])
          if (rowCount) {
            throw new RuleError(409, 'progress_travel_locked', 'Work at this appointment has been recorded, so its field-visit setting, travel buffer and location stay as they are. Rebook any remaining work at a new time to change them.')
          }
        }
        // Recorded field visits this change takes out of the plan keep their travel in its history row (Sub-batch 4C).
        const kept = await keptVisits(db, id, !sameBooking)
        const details = { ...(kept.length && { recordedVisits: kept }), ...(caseLink && { caseLink }) }
        // Retain accepted history in its draft. Changed work goes back to the backlog
        // so a previously accepted slot never silently represents a different duty.
        await db.query('UPDATE schedule_entries SET active = false WHERE assignment_id = $1 AND active', [id])
        if (cancel) {
          const { rows: [assignment] } = await db.query(`
            UPDATE duty_assignments SET cancelled_at = now(), revision = revision + 1, updated_at = now()
            WHERE id = $1 RETURNING id, officer_id, revision
          `, [id])
          return record(db, assignment, actor.id, 'cancelled', null, details)
        }
        const bookingChanged = current.officer_id !== input.officerId || current.type !== input.type
          || current.start_at?.toISOString() !== input.startAt || current.end_at?.toISOString() !== input.endAt
          || current.requires_outlook !== input.requiresOutlook
          // The travel a fixed visit needs depends on these, so the whole replacement is checked again.
          || saved.field_visit !== input.fieldVisit || saved.travel_minutes !== input.travelMinutes || saved.location !== input.location
        if (bookingChanged) await verifyBooking(db, input, id, kept)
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
        return record(db, assignment, actor.id, 'updated', current.officer_id, details)
      })
    },
  }
}
