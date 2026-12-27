import { RuleError } from './teams.js'

const FIELDS = 'id, kind, local_date::text AS date, start_at AS start, end_at AS "end", revision'

export async function listExceptions(db, officerId, range) {
  const { rows } = await db.query(
    'SELECT ' + FIELDS + ' FROM planning_exceptions WHERE officer_id = $1'
      + (range ? ' AND start_at < $3 AND end_at > $2' : '') + ' ORDER BY start_at, id',
    range ? [officerId, range.start, range.end] : [officerId],
  )
  return rows
}

export function createPlanningExceptions({ transaction, activePlanner, lockOfficer }) {
  return {
    exceptions(actor) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id)
        return listExceptions(db, actor.id)
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    },
    saveException(actor, id, revision, input) {
      return transaction(async (db) => {
        await activePlanner(db, actor.id, true)
        await lockOfficer(db, actor.id)
        if (id) {
          const { rows: [current] } = await db.query('SELECT revision FROM planning_exceptions WHERE id = $1 AND officer_id = $2', [id, actor.id])
          if (!current) throw new RuleError(404, 'exception_not_found', 'Availability exception not found.')
          if (current.revision !== revision) throw new RuleError(409, 'exception_changed', 'This exception changed. Reopen availability exceptions and try again.')
        }
        if (!input) {
          await db.query('DELETE FROM planning_exceptions WHERE id = $1 AND officer_id = $2', [id, actor.id])
          return
        }
        const { kind, date, start, end } = input
        if (kind === 'hours') {
          const { rowCount } = await db.query(
            "SELECT id FROM planning_exceptions WHERE officer_id = $1 AND kind = 'hours' AND local_date = $2 AND id IS DISTINCT FROM $3::uuid",
            [actor.id, date, id],
          )
          if (rowCount) throw new RuleError(409, 'hours_already_set', 'Temporary working hours already exist for this date. Edit that exception instead.')
        }
        const values = [actor.id, kind, date, start, end]
        const { rows: [saved] } = id
          ? await db.query('UPDATE planning_exceptions SET kind = $2, local_date = $3, start_at = $4, end_at = $5, revision = revision + 1 WHERE officer_id = $1 AND id = $6 RETURNING ' + FIELDS, [...values, id])
          : await db.query('INSERT INTO planning_exceptions (officer_id, kind, local_date, start_at, end_at) VALUES ($1, $2, $3, $4, $5) RETURNING ' + FIELDS, values)
        return saved
      })
    },
  }
}
