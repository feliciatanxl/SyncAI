import pg from 'pg'
import { eventsForChange } from './activity.js'
import { DUTY_SCHEMA } from './dutySchema.js'
import { RuleError, checkPlacement, staleKinds } from './teams.js'
import { CASE_SCHEMA, CASE_SCHEMA_V2, CASE_SCHEMA_V4, CASE_SCHEMA_V7, CASE_SCHEMA_V8, CASE_SCHEMA_V9, CASE_SCHEMA_V11 } from './cases.js'
import { EMAIL_INTAKE_SCHEMA } from './emailIntake.js'
import { EMAIL_PLANNING_SCHEMA } from './emailPlanning.js'
export { DEFAULT_DB_RETRY, isTransientConnectionError, retryTransientDbOperation, runTransactionBeforeBeginRetry } from './dbRetry.js'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    TEXT NOT NULL,
  object_id    TEXT NOT NULL,
  email        TEXT,
  display_name TEXT,
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'manager', 'member')),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'disabled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, object_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;

-- Append-only audit trail. The API has no way to edit or delete rows; only the retention job removes old ones.
CREATE TABLE IF NOT EXISTS activity (
  id        BIGSERIAL PRIMARY KEY,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id  UUID REFERENCES users (id) ON DELETE SET NULL,
  action    TEXT NOT NULL,
  target_id UUID REFERENCES users (id) ON DELETE SET NULL,
  details   JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS activity_at ON activity (at);
CREATE INDEX IF NOT EXISTS activity_actor ON activity (actor_id);
CREATE INDEX IF NOT EXISTS activity_target ON activity (target_id);

CREATE TABLE IF NOT EXISTS teams (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES users (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS teams_name ON teams (lower(name));

-- Who is in which team, as manager or member. The table allows several teams per person; the partial index
-- below enforces the PoC rule of one team per team member, so relaxing it later is a one-line change.
CREATE TABLE IF NOT EXISTS team_memberships (
  team_id  UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind     TEXT NOT NULL CHECK (kind IN ('manager', 'member')),
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_team_per_member ON team_memberships (user_id) WHERE kind = 'member';

${DUTY_SCHEMA}
`

const COLUMNS = 'id, email, display_name AS "displayName", role, status, created_at AS "createdAt", last_active_at AS "lastActiveAt"'
// Start of the Singapore day for activity summary counts.
const TODAY_SG = "date_trunc('day', now() AT TIME ZONE 'Asia/Singapore') AT TIME ZONE 'Asia/Singapore'"
// Keep the throttle except on the first authenticated request of a new Singapore day.
const STALE = `GREATEST(now() - interval '5 minutes', ${TODAY_SG})`

export function createPool(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    keepAlive: true,
    connectionTimeoutMillis: 10000,
  })

  // Catch errors on idle clients so unexpected connection resets from remote
  // proxies (such as Railway's TCP proxy) do not crash the Node.js process.
  pool.on('error', (err) => {
    console.warn('PostgreSQL idle client connection issue:', err.code || err.message)
  })

  return pool
}

export const PLANNING_DUTY_CASE_LINK_SQL = `
DO $$
DECLARE
  target_schema TEXT := current_schema();
BEGIN
  IF target_schema IS NULL THEN
    RAISE EXCEPTION 'Cannot apply planning_duty_case_link: no active schema in search_path';
  END IF;
  IF to_regclass(format('%I.duties', target_schema)) IS NULL THEN
    RAISE EXCEPTION 'Cannot apply planning_duty_case_link: duties table is missing in schema %', target_schema;
  END IF;
  IF to_regclass(format('%I.cases', target_schema)) IS NULL THEN
    RAISE EXCEPTION 'Cannot apply planning_duty_case_link: cases table is missing in schema %', target_schema;
  END IF;
  EXECUTE format('ALTER TABLE %I.duties ADD COLUMN IF NOT EXISTS case_id UUID REFERENCES %I.cases (id) ON DELETE SET NULL', target_schema, target_schema);
  EXECUTE format('CREATE INDEX IF NOT EXISTS duties_case_id ON %I.duties (case_id) WHERE case_id IS NOT NULL', target_schema);
END $$;
`

export const CASE_EMAIL_INTAKE_FOUNDATION_SQL = `
CREATE TABLE IF NOT EXISTS case_email_intake (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_mailbox TEXT NOT NULL,
  message_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  sender_address TEXT,
  conversation_id TEXT,
  team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
  extraction JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_mailbox, message_id)
);
CREATE INDEX IF NOT EXISTS case_email_intake_queue ON case_email_intake (team_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS case_email_intake_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  intake_id UUID NOT NULL REFERENCES case_email_intake (id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('received', 'opened')),
  actor_id UUID REFERENCES users (id) ON DELETE SET NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_email_intake_audit_receipt ON case_email_intake_audit (intake_id);
`

// Versioned, additive migrations applied after the baseline SCHEMA above. Each runs once, in its own transaction,
// and is recorded in schema_migrations; an advisory lock stops two server instances applying one twice.
// Only ever append: never edit or remove an applied entry, and never DROP or TRUNCATE existing data.
export const MIGRATIONS = [
  { version: 1, name: 'case_action_centre_v1', sql: CASE_SCHEMA },
  { version: 2, name: 'activity_event_idempotency', sql: `
    ALTER TABLE activity ADD COLUMN IF NOT EXISTS event_id UUID;
    CREATE UNIQUE INDEX IF NOT EXISTS activity_event_once ON activity (actor_id, action, event_id);
  ` },
  { version: 3, name: 'case_action_centre_v2_crud', sql: CASE_SCHEMA_V2 },
  { version: 4, name: 'whatsapp_communication_intelligence', sql: CASE_SCHEMA_V4 },
  { version: 5, name: 'planning_duty_case_link', sql: PLANNING_DUTY_CASE_LINK_SQL },
  { version: 6, name: 'case_email_intake_foundation', sql: CASE_EMAIL_INTAKE_FOUNDATION_SQL || EMAIL_INTAKE_SCHEMA },
  { version: 7, name: 'case_action_centre_v3_complete_crud', sql: CASE_SCHEMA_V7 },
  { version: 8, name: 'whatsapp_persistent_conversation_routing', sql: CASE_SCHEMA_V8 },
  { version: 9, name: 'whatsapp_shared_collaboration_v9', sql: CASE_SCHEMA_V9 },
  { version: 10, name: 'planning_duty_case_link_repair', sql: PLANNING_DUTY_CASE_LINK_SQL },
  { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11', sql: CASE_SCHEMA_V11 },
  // Smart Planning (feature/smart-planning). Written as 7, 8 and 10 on that branch; renumbered 12, 13 and 14 on 31 Dec
  // 2026, when main's 7–11 were merged (audit F-55). Their names, SQL and order are unchanged.
  { version: 12, name: 'planning_email_imports', sql: EMAIL_PLANNING_SCHEMA },
  { version: 13, name: 'planning_email_duplicate_review', sql: `
    ALTER TABLE planning_email_imports ADD COLUMN IF NOT EXISTS duplicate_review JSONB NOT NULL DEFAULT '{}'::jsonb;
  ` },
  // Phase 3D.2 Sub-batch 4C.1: the travel reserved before a visit, captured with its progress when it is recorded (see
  // dutyProgress.js). NULL means none was captured: progress recorded before this migration. Otherwise it is an object whose
  // `reserved` list holds the intervals, so a confirmed absence of travel is an empty list, never NULL. Nothing is backfilled.
  { version: 14, name: 'planning_progress_travel_snapshot', sql: `
    ALTER TABLE duty_progress ADD COLUMN IF NOT EXISTS travel JSONB CONSTRAINT duty_progress_travel_snapshot
      CHECK (travel IS NULL OR (jsonb_typeof(travel) = 'object' AND COALESCE(jsonb_typeof(travel->'reserved') = 'array', false)));
  ` },
]

/** Ensures a migration registry contains unique integer versions and unique names. */
export function validateMigrationRegistry(registry = MIGRATIONS) {
  const seenVersions = new Set()
  const seenNames = new Set()
  for (const entry of registry) {
    if (!Number.isInteger(entry?.version) || entry.version < 1) {
      throw new Error(`Invalid migration version in registry: ${JSON.stringify(entry?.version)}`)
    }
    if (typeof entry?.name !== 'string' || !entry.name.trim()) {
      throw new Error(`Invalid migration name for version ${entry.version}`)
    }
    if (seenVersions.has(entry.version)) {
      throw new Error(`Duplicate migration version ${entry.version} in migration registry.`)
    }
    if (seenNames.has(entry.name)) {
      throw new Error(`Duplicate migration name "${entry.name}" in migration registry.`)
    }
    seenVersions.add(entry.version)
    seenNames.add(entry.name)
  }
}

/**
 * Detects collisions where a version exists in schema_migrations under a different name,
 * or where a registered migration name was previously recorded under a different version.
 */
export function findMigrationConflicts(recordedRows = [], registry = MIGRATIONS) {
  validateMigrationRegistry(registry)
  const byVersion = new Map(registry.map((m) => [m.version, m]))
  const byName = new Map(registry.map((m) => [m.name, m]))
  const conflicts = []

  for (const row of recordedRows) {
    const version = Number(row?.version)
    const recordedName = typeof row?.name === 'string' ? row.name.trim() : ''
    if (!recordedName) continue

    const expectedAtVersion = byVersion.get(version)
    if (expectedAtVersion && expectedAtVersion.name !== recordedName) {
      conflicts.push(
        `version ${version} is recorded in schema_migrations as "${recordedName}" ` +
        `but code registers "${expectedAtVersion.name}"`,
      )
      continue
    }

    const expectedForName = byName.get(recordedName)
    if (expectedForName && expectedForName.version !== version) {
      conflicts.push(
        `migration "${recordedName}" is recorded in schema_migrations at version ${version} ` +
        `but code registers it at version ${expectedForName.version}`,
      )
    }
  }
  return conflicts
}

const formatMigrationList = (items) => (items.length ? items.map((m) => `${m.version} ${m.name}`).join(', ') : 'none')

/**
 * Queries schema_migrations read-only and summarizes recorded, skipped/applied, pending, and conflicting entries.
 */
export async function getMigrationStatus(pool, registry = MIGRATIONS) {
  validateMigrationRegistry(registry)
  const existsRes = await pool.query(`SELECT current_schema() IS NOT NULL AND to_regclass(format('%I.schema_migrations', current_schema())) IS NOT NULL AS exists`)
  const hasLedger = Boolean(existsRes.rows[0]?.exists)
  const recordedRows = hasLedger
    ? (await pool.query('SELECT version, name FROM schema_migrations ORDER BY version')).rows
    : []
  const conflicts = findMigrationConflicts(recordedRows, registry)
  const recordedByVersion = new Map(recordedRows.map((r) => [Number(r.version), r.name ?? '']))
  const applied = []
  const pending = []

  for (const m of registry) {
    if (recordedByVersion.has(m.version)) {
      const recName = recordedByVersion.get(m.version)
      if (!recName || recName === m.name) applied.push({ version: m.version, name: m.name })
    } else {
      pending.push({ version: m.version, name: m.name })
    }
  }
  return { hasLedger, recorded: recordedRows, conflicts, applied, pending }
}

async function applyMigrations(pool, registry = MIGRATIONS) {
  validateMigrationRegistry(registry)
  const client = await pool.connect()
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INT PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)
    await client.query('SELECT pg_advisory_lock(727001)')
    const recordedRows = (await client.query('SELECT version, name FROM schema_migrations ORDER BY version')).rows
    const conflicts = findMigrationConflicts(recordedRows, registry)
    if (conflicts.length) {
      throw new Error(
        `Migration version conflict detected: ${conflicts.join('; ')}. ` +
        'Reconcile migration versions instead of skipping mismatched entries.',
      )
    }

    const done = new Set(recordedRows.map((r) => Number(r.version)))
    const applied = []
    const skipped = []

    for (const m of registry) {
      if (done.has(m.version)) {
        skipped.push({ version: m.version, name: m.name })
        console.log(`Skipped migration ${m.version} ${m.name} (already applied)`)
        continue
      }
      try {
        await client.query('BEGIN')
        await client.query(m.sql)
        await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name])
        await client.query('COMMIT')
        applied.push({ version: m.version, name: m.name })
        console.log(`Applied migration ${m.version} ${m.name}`)
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      }
    }
    console.log(`Migration summary — applied: [${formatMigrationList(applied)}]; skipped: [${formatMigrationList(skipped)}]`)
    return { applied, skipped }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {})
    client.release()
  }
}

export async function migrate(pool, { maxRetries = 4, retryDelayMs = 1200, registry = MIGRATIONS } = {}) {
  let attempt = 0
  while (true) {
    try {
      await pool.query(SCHEMA)
      return await applyMigrations(pool, registry)
    } catch (err) {
      if (err?.message?.startsWith('Migration version conflict detected:')) throw err
      attempt++
      if (attempt >= maxRetries) throw err
      console.warn(`Database migration attempt ${attempt}/${maxRetries} failed (${err.code || err.message}). Retrying in ${retryDelayMs}ms...`)
      await new Promise((r) => setTimeout(r, retryDelayMs))
    }
  }
}

// Tables (and later-added columns) the API needs. Checked read-only when the server won't migrate the database itself.
const REQUIRED_TABLES = ['users', 'activity', 'teams', 'team_memberships', 'schema_migrations',
  'cases', 'case_contacts', 'case_blockers', 'case_checkpoints', 'case_evidence', 'case_evidence_files', 'case_evidence_revisions',
  'case_events', 'case_event_revisions', 'case_history', 'user_notification_reads', 'case_whatsapp_messages', 'case_whatsapp_drafts',
  'whatsapp_webhook_events', 'whatsapp_conversation_routes', 'case_whatsapp_message_reads', 'whatsapp_org_settings',
  'case_email_intake', 'case_email_intake_audit', 'planning_email_imports', 'planning_email_import_sources']
const REQUIRED_COLUMNS = [
  ['users', 'last_active_at'],
  ['duties', 'case_id'],
  ['planning_email_imports', 'duplicate_review'],
  ['duty_progress', 'travel'],
  ['cases', 'follow_up_due'],
  ['cases', 'version'],
  ['cases', 'created_by'],
  ['cases', 'client_request_id'],
  ['cases', 'archived_at'],
  ['cases', 'cancelled_at'],
  ['case_blockers', 'withdrawn_at'],
  ['case_checkpoints', 'depends_on_id'],
  ['case_checkpoints', 'withdrawn_at'],
  ['case_checkpoints', 'responsible_party'],
  ['case_evidence', 'withdrawn_at'],
  ['case_evidence', 'current_revision'],
  ['case_events', 'outcome'],
  ['case_events', 'withdrawn_at'],
  ['case_contacts', 'id'],
  ['case_contacts', 'phone_e164'],
  ['case_contacts', 'whatsapp_eligible'],
  ['case_contacts', 'consent_status'],
  ['case_contacts', 'active'],
  ['case_events', 'acknowledged_at'],
  ['case_whatsapp_messages', 'retry_of_message_id'],
  ['case_whatsapp_messages', 'business_phone_number_id'],
  ['case_whatsapp_messages', 'business_phone_e164'],
  ['case_whatsapp_messages', 'sender_role'],
  ['case_whatsapp_messages', 'send_method'],
  ['case_whatsapp_messages', 'event_seq'],
]

// Read-only start-up check for a database this server doesn't migrate: only SELECTs, no locks, no writes.
// Throws a clear error when tables are missing, migrations conflict, or a versioned migration hasn't been applied yet.
export async function verifySchema(pool, registry = MIGRATIONS) {
  validateMigrationRegistry(registry)
  const tables = (await pool.query(
    `SELECT t FROM unnest($1::text[]) AS t WHERE current_schema() IS NULL OR to_regclass(format('%I.%I', current_schema(), t)) IS NULL`, [REQUIRED_TABLES],
  )).rows.map((r) => r.t)
  const columns = (await pool.query(
    `SELECT r.t || '.' || r.c AS col FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS r(t, c, ord)
     WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = current_schema() AND table_name = r.t AND column_name = r.c)
     ORDER BY r.ord`,
    [REQUIRED_COLUMNS.map((x) => x[0]), REQUIRED_COLUMNS.map((x) => x[1])],
  )).rows.map((r) => r.col)
  const recordedRows = !tables.includes('schema_migrations')
    ? (await pool.query('SELECT version, name FROM schema_migrations ORDER BY version')).rows
    : []
  const conflicts = findMigrationConflicts(recordedRows, registry)
  const applied = new Set(recordedRows.map((r) => Number(r.version)))
  const pending = registry.filter((m) => !applied.has(m.version)).map((m) => `${m.version} ${m.name}`)
  const missing = [...tables, ...columns]
  if (conflicts.length || missing.length || pending.length) {
    throw new Error(
      'The database schema is missing, out of date, or has a migration conflict, and this server does not migrate remote databases. ' +
      `${conflicts.length ? `Migration conflicts: ${conflicts.join('; ')}. ` : ''}` +
      `${missing.length ? `Missing: ${missing.join(', ')}. ` : ''}` +
      `${pending.length ? `Pending migrations: ${pending.join(', ')}. ` : ''}` +
      'Back up the database, then inspect and run scripts/migrate.js deliberately (see server/README.md).',
    )
  }
}

// The teams a person belongs to, as [{ id, name, kind }], for the admin's People list.
const TEAMS_OF_USER = `COALESCE((
  SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'kind', m.kind) ORDER BY lower(t.name))
  FROM team_memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = users.id
), '[]') AS teams`

// Postgres-backed store. Routes only talk to this interface, so tests can swap in a fake.
export function createUserStore(pool, { adminEmails = [] } = {}) {
  async function insertEvent(db, actorId, action, targetId, details = {}) {
    await db.query('INSERT INTO activity (actor_id, action, target_id, details) VALUES ($1, $2, $3, $4)', [actorId, action, targetId, details])
  }

  // Runs fn inside one transaction, so a change and its audit record are saved together or not at all.
  async function transaction(fn) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  // Unique-index clashes become the matching rule error instead of a server error.
  const uniqueClash = (err, ruleError) => {
    if (err.code === '23505') throw ruleError
    throw err
  }

  return {
    async ping() {
      await pool.query('SELECT 1')
    },

    // Finds the signed-in person, creating them as pending on first sign-in, and notes when they were last active.
    // Records registration in the same statement that creates the account.
    // Emails can be renamed or reassigned, so ADMIN_EMAILS only creates the first admin: once any admin row
    // exists, a matching email gets no special treatment and roles change only through an admin.
    async upsertFromToken({ tenantId, objectId, email, displayName }) {
      const bootstrap = Boolean(email && adminEmails.includes(email.toLowerCase()))
      const { rows } = await pool.query(
        `WITH first_admin AS (
           SELECT $5::boolean AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin') AS yes
         ), up AS (
           INSERT INTO users (tenant_id, object_id, email, display_name, role, status, last_active_at)
           SELECT $1, $2, $3, $4,
                  CASE WHEN yes THEN 'admin' ELSE 'member' END,
                  CASE WHEN yes THEN 'active' ELSE 'pending' END,
                  now()
           FROM first_admin
           ON CONFLICT (tenant_id, object_id) DO UPDATE SET
             email = EXCLUDED.email,
             display_name = EXCLUDED.display_name,
             last_active_at = CASE WHEN users.last_active_at IS NULL OR users.last_active_at < ${STALE} THEN now() ELSE users.last_active_at END,
             updated_at = now()
           WHERE users.email IS DISTINCT FROM EXCLUDED.email
              OR users.display_name IS DISTINCT FROM EXCLUDED.display_name
              OR users.last_active_at IS NULL OR users.last_active_at < ${STALE}
           RETURNING ${COLUMNS}, (xmax = 0) AS created
         ), registration AS (
           INSERT INTO activity (actor_id, action, target_id, details)
           SELECT id, 'signed_up', id, jsonb_build_object('role', role, 'status', status) FROM up WHERE created
         ), me AS (
           SELECT * FROM up
           UNION ALL
           SELECT ${COLUMNS}, false FROM users WHERE tenant_id = $1 AND object_id = $2 AND NOT EXISTS (SELECT 1 FROM up)
         )
         SELECT * FROM me`,
        [tenantId, objectId, email, displayName, bootstrap],
      )
      // A concurrent first registration may commit after the upsert snapshot.
      const { created: _created, ...user } = rows[0] ?? (await pool.query(
        `SELECT ${COLUMNS} FROM users WHERE tenant_id = $1 AND object_id = $2`, [tenantId, objectId],
      )).rows[0]
      return user
    },

    async list() {
      const { rows } = await pool.query(`SELECT ${COLUMNS}, ${TEAMS_OF_USER} FROM users ORDER BY created_at`)
      return rows
    },

    // Changes a person's role and/or status and records what changed, in one transaction, so an access change
    // can never be saved without its audit record. A role change also drops team places that no longer fit.
    update(id, { role, status }, actorId) {
      return transaction(async (db) => {
        const before = (await db.query('SELECT role, status FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0]
        if (!before) return null
        const { rows } = await db.query(
          `UPDATE users SET role = COALESCE($2, role), status = COALESCE($3, status), updated_at = now()
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [id, role ?? null, status ?? null],
        )
        const after = rows[0]
        for (const e of eventsForChange(before, after)) await insertEvent(db, actorId, e.action, id, e.details)
        if (before.role !== after.role) {
          const dropped = await db.query(
            `DELETE FROM team_memberships m USING teams t
             WHERE m.team_id = t.id AND m.user_id = $1 AND m.kind = ANY($2)
             RETURNING t.name, m.kind`,
            [id, staleKinds(after.role)],
          )
          for (const d of dropped.rows) {
            await insertEvent(db, actorId, 'team_member_removed', id, { team: d.name, kind: d.kind, reason: 'role_changed' })
          }
        }
        return after
      })
    },

    // ---- Teams ----

    // Every team with its people, for admins.
    async listTeams() {
      const { rows } = await pool.query(
        `SELECT t.id, t.name, t.created_at AS "createdAt",
                COALESCE(json_agg(json_build_object(
                  'id', u.id, 'displayName', u.display_name, 'email', u.email, 'kind', m.kind, 'status', u.status
                ) ORDER BY lower(coalesce(u.display_name, u.email))) FILTER (WHERE u.id IS NOT NULL), '[]') AS people
         FROM teams t
         LEFT JOIN team_memberships m ON m.team_id = t.id
         LEFT JOIN users u ON u.id = m.user_id
         GROUP BY t.id
         ORDER BY lower(t.name)`,
      )
      return rows
    },

    // The teams this person belongs to, with each team's managers: for their own /me record.
    async teamsOf(userId) {
      const { rows } = await pool.query(
        `SELECT t.id, t.name, m.kind,
                COALESCE((
                  SELECT json_agg(json_build_object('id', mu.id, 'displayName', mu.display_name, 'email', mu.email))
                  FROM team_memberships mm JOIN users mu ON mu.id = mm.user_id
                  WHERE mm.team_id = t.id AND mm.kind = 'manager'
                ), '[]') AS managers
         FROM team_memberships m JOIN teams t ON t.id = m.team_id
         WHERE m.user_id = $1
         ORDER BY lower(t.name)`,
        [userId],
      )
      return rows
    },

    // Only the teams this manager leads, with their members. This is the manager's whole view of other people.
    async teamsManagedBy(userId) {
      const { rows } = await pool.query(
        `SELECT t.id, t.name,
                COALESCE(json_agg(json_build_object(
                  'id', u.id, 'displayName', u.display_name, 'email', u.email, 'status', u.status, 'role', u.role, 'lastActiveAt', u.last_active_at
                ) ORDER BY lower(coalesce(u.display_name, u.email))) FILTER (WHERE u.id IS NOT NULL), '[]') AS members
         FROM teams t
         JOIN team_memberships lead ON lead.team_id = t.id AND lead.user_id = $1 AND lead.kind = 'manager'
         LEFT JOIN team_memberships m ON m.team_id = t.id AND m.kind = 'member'
         LEFT JOIN users u ON u.id = m.user_id
         GROUP BY t.id
         ORDER BY lower(t.name)`,
        [userId],
      )
      return rows
    },

    createTeam(name, actorId) {
      return transaction(async (db) => {
        const { rows } = await db
          .query('INSERT INTO teams (name, created_by) VALUES ($1, $2) RETURNING id, name, created_at AS "createdAt"', [name, actorId])
          .catch((err) => uniqueClash(err, new RuleError(409, 'name_taken', 'A team with that name already exists.')))
        await insertEvent(db, actorId, 'team_created', null, { team: name })
        return { ...rows[0], people: [] }
      })
    },

    renameTeam(id, name, actorId) {
      return transaction(async (db) => {
        const before = (await db.query('SELECT name FROM teams WHERE id = $1 FOR UPDATE', [id])).rows[0]
        if (!before) throw new RuleError(404, 'team_not_found', 'Team not found.')
        await db
          .query('UPDATE teams SET name = $2 WHERE id = $1', [id, name])
          .catch((err) => uniqueClash(err, new RuleError(409, 'name_taken', 'A team with that name already exists.')))
        if (before.name !== name) await insertEvent(db, actorId, 'team_renamed', null, { from: before.name, to: name })
        return { id, name }
      })
    },

    // Only empty teams can be deleted, so nobody silently loses their team.
    deleteTeam(id, actorId) {
      return transaction(async (db) => {
        const team = (await db.query('SELECT name FROM teams WHERE id = $1 FOR UPDATE', [id])).rows[0]
        if (!team) throw new RuleError(404, 'team_not_found', 'Team not found.')
        const people = (await db.query('SELECT count(*)::int AS n FROM team_memberships WHERE team_id = $1', [id])).rows[0].n
        if (people) throw new RuleError(409, 'team_not_empty', 'Remove everyone from the team before deleting it.')
        await db
          .query('DELETE FROM teams WHERE id = $1', [id])
          .catch((err) => {
            if (err.constraint === 'cases_team_id_fkey' && ['23503', '23001'].includes(err.code)) throw new RuleError(409, 'team_has_cases', 'This team still has cases, so it can’t be deleted.')
            throw err
          })
        await insertEvent(db, actorId, 'team_deleted', null, { team: team.name })
      })
    },

    addToTeam(teamId, userId, kind, actorId) {
      return transaction(async (db) => {
        const team = (await db.query('SELECT name FROM teams WHERE id = $1 FOR UPDATE', [teamId])).rows[0]
        if (!team) throw new RuleError(404, 'team_not_found', 'Team not found.')
        const user = (await db.query('SELECT id, role, status FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0]
        const inThisTeam = (await db.query('SELECT 1 FROM team_memberships WHERE team_id = $1 AND user_id = $2', [teamId, userId])).rowCount > 0
        const memberTeam = (await db.query(
          `SELECT t.name FROM team_memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = $1 AND m.kind = 'member'`,
          [userId],
        )).rows[0]
        checkPlacement({ user, kind, inThisTeam, memberTeamName: memberTeam?.name })
        await db
          .query('INSERT INTO team_memberships (team_id, user_id, kind) VALUES ($1, $2, $3)', [teamId, userId, kind])
          .catch((err) => uniqueClash(err, new RuleError(409, 'already_in_team', 'They’re already in a team.')))
        await insertEvent(db, actorId, 'team_member_added', userId, { team: team.name, kind })
      })
    },

    removeFromTeam(teamId, userId, actorId) {
      return transaction(async (db) => {
        const removed = (await db.query(
          `DELETE FROM team_memberships m USING teams t
           WHERE m.team_id = t.id AND m.team_id = $1 AND m.user_id = $2
           RETURNING t.name, m.kind`,
          [teamId, userId],
        )).rows[0]
        if (!removed) throw new RuleError(404, 'not_in_team', 'They’re not in this team.')
        await insertEvent(db, actorId, 'team_member_removed', userId, { team: removed.name, kind: removed.kind })
      })
    },

    logActivity(actorId, action, targetId, details) {
      return insertEvent(pool, actorId, action, targetId, details)
    },

    async recordSessionEvent(userId, action, eventId, switched = false) {
      await pool.query(
        `INSERT INTO activity (actor_id, action, target_id, event_id)
         SELECT $1, event.action, $1, $2 FROM unnest($3::text[]) AS event(action)
         ON CONFLICT (actor_id, action, event_id) DO NOTHING`,
        [userId, eventId, switched ? [action, 'account_switched'] : [action]],
      )
    },

    async activitySummary() {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE action = 'signed_in')::int AS "signIns",
                count(DISTINCT actor_id) FILTER (WHERE action = 'signed_in')::int AS "signedInUsers"
         FROM activity WHERE at >= ${TODAY_SG} AND at < ${TODAY_SG} + INTERVAL '24 hours'`,
      )
      return rows[0]
    },

    // Newest first. `person` matches either who did it or who it was done to. `before` is the last id seen, for paging.
    async listActivity({ limit, before, person, action, date }) {
      const { rows } = await pool.query(
        `SELECT a.id::text AS id, a.at, a.action, a.details,
                CASE a.action
                  WHEN 'assistant_blocked' THEN 'blocked'
                  WHEN 'assistant_masked' THEN 'masked'
                  WHEN 'assistant_helpful' THEN 'helpful'
                  WHEN 'assistant_not_helpful' THEN 'not_helpful'
                  ELSE 'success'
                END AS outcome,
                a.actor_id AS "actorId", actor.display_name AS "actorName", actor.email AS "actorEmail",
                a.target_id AS "targetId", target.display_name AS "targetName", target.email AS "targetEmail"
         FROM activity a
         LEFT JOIN users actor ON actor.id = a.actor_id
         LEFT JOIN users target ON target.id = a.target_id
         WHERE ($1::bigint IS NULL OR (a.at, a.id) < (SELECT cursor.at, cursor.id FROM activity cursor WHERE cursor.id = $1))
           AND ($2::uuid IS NULL OR a.actor_id = $2 OR a.target_id = $2)
           AND ($3::text IS NULL OR a.action = $3)
           AND ($4::text IS NULL OR (a.at >= ($4 || ' 00:00:00+08')::timestamptz AND a.at < ($4 || ' 00:00:00+08')::timestamptz + INTERVAL '24 hours'))
         ORDER BY a.at DESC, a.id DESC
         LIMIT $5`,
        [before ?? null, person ?? null, action ?? null, date ?? null, limit],
      )
      return rows
    },

    // Deletes activity older than the retention period. Returns how many rows were removed.
    async purgeActivity(days) {
      const { rowCount } = await pool.query('DELETE FROM activity WHERE at < now() - make_interval(days => $1)', [days])
      return rowCount
    },
  }
}
