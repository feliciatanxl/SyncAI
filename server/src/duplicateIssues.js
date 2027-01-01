import { createHash } from 'node:crypto'
import { RuleError } from './teams.js'
import { EMAIL_TASK_FIXTURES } from './emailTaskAi.js'

// A manager's final rejection of an email duty request is stored in duplicate_review.manager.
// Both kinds are final: a rejected request never returns to the queue, is never approved and is
// never offered as a duplicate candidate. Every rejection check uses these helpers.
export const REJECTED_DECISIONS = Object.freeze({ reject_general: 'general', reject_duplicate: 'duplicate' })
const decisionSql = (alias) => `${alias}.duplicate_review->'manager'->>'decision'`
export const rejectedImportSql = (alias) =>
  `COALESCE(${decisionSql(alias)} IN (${Object.keys(REJECTED_DECISIONS).map((decision) => `'${decision}'`).join(',')}), false)`
export const rejectionColumnsSql = (alias) => `${rejectedImportSql(alias)} AS rejected,
  CASE ${decisionSql(alias)} ${Object.entries(REJECTED_DECISIONS).map(([decision, type]) => `WHEN '${decision}' THEN '${type}'`).join(' ')} END AS "rejectionType"`
export const rejectionType = (review) => Object.hasOwn(REJECTED_DECISIONS, review?.manager?.decision ?? '') ? REJECTED_DECISIONS[review.manager.decision] : null

export function canonicalFixture(facts) {
  return EMAIL_TASK_FIXTURES.find(({ facts: known }) => Object.entries(known).every(([key, value]) => facts?.[key] === value))
}

const assets = [
  ['handrail', /\b(?:hand\s?rails?|railings?|banisters?)\b/i],
  ['water leak', /\b(?:leak(?:s|ing|age)?|water dripping|dripping water|burst pipe)\b/i],
  ['lift fault', /\b(?:lifts?|elevators?)\b/i],
  ['lighting', /\b(?:lights?|lighting|lamps?)\b/i],
  ['drain', /\b(?:drains?|drainage)\b/i],
]
const ordinals = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']

function signals(report) {
  const reportedIssue = /^Reported issue:\s*(.+)$/im.exec(report.description ?? '')?.[1]
  const text = [report.location, report.title, report.issue ?? reportedIssue ?? report.description].filter(Boolean).join(' ').toLowerCase()
  const block = /\b(?:block|blk)\s*[-#]?\s*(\d+[a-z]?)\b/.exec(text)?.[1]
  const numeric = /\b(?:level|floor|storey)\s*(\d+)\b/.exec(text) ?? /\b(\d+)(?:st|nd|rd|th)\s*(?:floor|level|storey)\b/.exec(text)
  const ordinal = ordinals.findIndex((word) => new RegExp(`\\b${word}\\s+(?:floor|level|storey)\\b`).test(text))
  const concerns = [report.description, report.concern].filter(Boolean).join(' ')
  return { block, floor: numeric ? Number(numeric[1] ?? numeric[2]) : ordinal >= 0 ? ordinal : undefined,
    safetyConcern: /\b(?:potential safety risk|safety concern|safety hazard)\b/i.test(concerns),
    assets: assets.filter(([, pattern]) => pattern.test(text)).map(([name]) => name) }
}

export function matchingReasons(incoming, candidate) {
  const a = signals(incoming), b = signals(candidate)
  if (a.block && b.block && a.block !== b.block) return []
  if (a.floor !== undefined && b.floor !== undefined && a.floor !== b.floor) return []
  const shared = a.assets.filter((asset) => b.assets.includes(asset))
  if (!shared.length || a.assets.some((asset) => !b.assets.includes(asset)) || b.assets.some((asset) => !a.assets.includes(asset))) return []
  const reasons = [`Related asset or issue: ${shared.join(', ')}`]
  if (a.block && b.block) reasons.push(`Same block ${a.block.toUpperCase()}`)
  else reasons.push('Block information is incomplete')
  if (a.floor !== undefined && b.floor !== undefined) reasons.push(`Same floor ${a.floor}`)
  else reasons.push('Floor information is incomplete')
  if (incoming.category === candidate.category) reasons.push('Same duty category')
  if (a.safetyConcern && b.safetyConcern) reasons.push('Both report a potential safety concern')
  return reasons
}

// Only select the fields an officer can already see. Private descriptions and
// locations never enter matching for another officer's assignment.
async function dutyCandidates(db, actor, team, dutyId = null) {
  const { rows } = await db.query(`
    SELECT a.id, 'duty' AS kind, d.title, d.category,
      CASE WHEN $3 OR a.officer_id=$1 THEN d.description END AS description,
      COALESCE(NULLIF(u.display_name,''),'Officer') AS "officerName",
      CASE WHEN $3 OR a.officer_id=$1 THEN d.duration_minutes END AS "durationMinutes",
      CASE WHEN $3 OR a.officer_id=$1 THEN i.source_facts END AS facts,
      CASE WHEN $3 OR a.officer_id=$1 OR d.share_location THEN d.location END AS location,
      CASE WHEN a.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN ($3 OR a.officer_id=$1) AND COALESCE((SELECT SUM(completed_minutes) FROM duty_progress WHERE assignment_id=a.id),0)>=d.duration_minutes THEN 'completed'
        WHEN a.type='fixed' THEN 'protected'
        WHEN EXISTS(SELECT 1 FROM schedule_entries WHERE assignment_id=a.id AND active) THEN 'scheduled'
        ELSE 'unscheduled' END AS status,
      a.start_at AS "startAt", a.end_at AS "endAt",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('startAt',s.start_at,'endAt',s.end_at) ORDER BY s.start_at)
        FROM (SELECT start_at,end_at FROM schedule_entries WHERE assignment_id=a.id AND active ORDER BY start_at LIMIT 20) s), '[]'::jsonb) AS slots
    FROM duty_assignments a JOIN duties d ON d.id=a.duty_id
    LEFT JOIN planning_email_imports i ON i.assignment_id=a.id
    JOIN team_memberships m ON m.team_id=a.team_id AND m.user_id=a.officer_id AND m.kind='member'
    JOIN users u ON u.id=a.officer_id AND u.role='member' AND u.status='active'
    WHERE ($2::uuid IS NULL OR a.team_id=$2) AND ($4::uuid IS NULL OR a.id=$4)
      AND EXISTS (SELECT 1 FROM team_memberships viewer WHERE viewer.team_id=a.team_id AND viewer.user_id=$1 AND viewer.kind=CASE WHEN $3 THEN 'manager' ELSE 'member' END)
      AND (a.cancelled_at IS NULL OR $3 OR a.officer_id=$1)
      AND ($3 OR a.officer_id=$1 OR a.type='fixed')
    ORDER BY (a.cancelled_at IS NULL) DESC,a.updated_at DESC,a.id LIMIT 120
  `, [actor.id, team, actor.role === 'manager', dutyId])
  return rows
}

export async function readDuplicateDuty(db, actor, id) {
  const [duty] = await dutyCandidates(db, actor, null, id)
  if (!duty) throw new RuleError(404, 'assignment_not_found', 'Duty assignment not found.')
  const { facts, ...details } = duty
  return details
}

export async function findDuplicateIssues(db, actor, team, incoming, exclude = null, sourceFacts = null) {
  const duties = await dutyCandidates(db, actor, team)
  const { rows: pending } = await db.query(`
    SELECT i.id, 'request' AS kind, i.reviewed->>'title' AS title, i.reviewed->>'category' AS category,
      i.reviewed->>'description' AS description, i.reviewed->>'location' AS location, i.source_facts AS facts,
      'pending review' AS status, i.reviewed->>'startAt' AS "startAt", i.reviewed->>'endAt' AS "endAt"
    FROM planning_email_imports i JOIN team_memberships m ON m.team_id=i.team_id AND m.user_id=i.source_user_id AND m.kind='member'
    JOIN users u ON u.id=i.source_user_id AND u.role='member' AND u.status='active'
    WHERE i.team_id=$2 AND i.assignment_id IS NULL AND NOT ${rejectedImportSql('i')}
      AND ($3 OR i.source_user_id=$1) AND ($4::uuid IS NULL OR i.id<>$4)
    ORDER BY i.submitted_at DESC,i.id LIMIT 80
  `, [actor.id, team, actor.role === 'manager', exclude])
  const pairs = []
  const incomingFixture = canonicalFixture(sourceFacts)
  const matches = [...duties, ...pending].flatMap(({ description, facts, ...candidate }) => {
    const reasons = matchingReasons(incoming, { ...candidate, description })
    const fixture = canonicalFixture(facts)
    if (reasons.length && incomingFixture && fixture && pairs.length < 3) pairs.push({ id: candidate.id, incoming: incomingFixture.id, candidate: fixture.id })
    return reasons.length ? [{ ...candidate, reasons, historical: ['cancelled', 'completed'].includes(candidate.status) }] : []
  }).sort((a, b) => Number(a.historical) - Number(b.historical))
  const reviewToken = createHash('sha256').update(JSON.stringify([actor.id, team, exclude,
    incoming.title, incoming.description, incoming.location, incoming.category, matches])).digest('hex')
  const result = { matches, reviewToken }
  Object.defineProperty(result, 'pairs', { value: pairs })
  return result
}

export function recordDuplicateDecision(result, review, reject = false) {
  const { matches, reviewToken } = result
  const justification = typeof review?.justification === 'string' ? review.justification.trim() : ''
  if (reject && !matches.length) throw new RuleError(409, 'duplicate_review_required', 'No current equivalent duty is available. Review the request again.', result)
  if (matches.length && (review?.reviewToken !== reviewToken || !justification || justification.length > 500)) {
    const error = new RuleError(409, 'duplicate_review_required', 'Review the potential related duties and enter a short justification to continue.', result)
    error.duplicatePairs = result.pairs
    throw error
  }
  return { decision: reject ? 'reject_duplicate' : matches.length ? 'continue_as_new' : 'no_matches', justification: matches.length ? justification : '',
    candidates: matches.map(({ id, kind, reasons, status }) => ({ id, kind, reasons, status })), reviewedAt: new Date().toISOString() }
}
