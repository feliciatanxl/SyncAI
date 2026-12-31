# Category B — Smart Planning: Database Schema

**Student:** Charlisa Tan  
**Category:** Category B — Smart Planning (B011–B020), with the related Category A task intelligence work on this branch (A001, A003, A007, A010)  
**Source Branch & Commit:** `feature/smart-planning` at `3b1babe`, the merge of `main` at `ae8abf6` on 31 Dec 2026 (committed locally, not pushed). This documentation was written on 31 Dec 2026 and is not yet committed.

---

## 1. Database Overview

SyncAI uses one shared **PostgreSQL** database, accessed through the `pg` driver. Smart Planning owns **10 tables**, and this branch also built the **2 case email intake tables** that feed the Case Action Centre. In all, the merged schema creates **34 tables**: 33 application tables plus `schema_migrations`. §6 gives the count.

| Group | Tables | Created by |
| :--- | :--- | :--- |
| Core planning (8) | `duties`, `duty_assignments`, `duty_assignment_history`, `duty_progress`, `schedule_preferences`, `planning_exceptions`, `schedule_drafts`, `schedule_entries` | `DUTY_SCHEMA` in [dutySchema.js](../../../server/src/dutySchema.js), part of the baseline `SCHEMA` in [db.js](../../../server/src/db.js#L10-L58) |
| Email to Smart Planning (2) | `planning_email_imports`, `planning_email_import_sources` | Migration 12, using `EMAIL_PLANNING_SCHEMA` in [emailPlanning.js](../../../server/src/emailPlanning.js#L6-L36). Migration 13 adds a column |
| Case email intake (2) | `case_email_intake`, `case_email_intake_audit` | Migration 6, using `CASE_EMAIL_INTAKE_FOUNDATION_SQL` in [db.js](../../../server/src/db.js#L101-L125). These feed the Case Action Centre's pending queue, not planning duties |

Smart Planning also adds `duties.case_id` (migrations 5 and 10) and `duty_progress.travel` (migration 14).

- **How the schema is applied.** `migrate()` runs the baseline `SCHEMA`, including `DUTY_SCHEMA`, and then the versioned migrations ([db.js](../../../server/src/db.js#L294-L307)). The baseline is idempotent (`CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`). **Only a local database is migrated at start-up** ([index.js](../../../server/src/index.js#L34-L46)). A remote database, such as the shared Railway one, gets only the read-only `verifySchema` check, and the server stops if that fails. `scripts/migrate.js --yes` is the deliberate route, and it refuses a remote host unless `MIGRATE_REMOTE_DATABASE=true` is set.
- **Versioned migrations.** `applyMigrations` validates the registry, takes the advisory lock `727001`, refuses any version or name conflict with the recorded ledger, and runs each pending migration in its own transaction with its `schema_migrations` row ([db.js](../../../server/src/db.js#L245-L292)).
- **Concurrency.**
  - Writes that change an officer's plan take a per-officer transaction lock: generating, editing and accepting drafts, bookings, progress, block release, preferences, exceptions and officer tasks. The lock is `pg_advisory_xact_lock(hashtextextended('planning:' || officer_id, 0))` (`lockOfficer`, [scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js#L9-L11)).
  - Rows carry revision tokens: `duty_assignments.revision`, `schedule_drafts.edit_revision` and `planning_exceptions.revision`. A stale write is refused with `409`, never silently overwritten.
- **Time.** Every instant is `TIMESTAMPTZ`, sent and stored as UTC. Local Singapore dates are stored only where a calendar day is the key: `planning_exceptions.local_date` and `schedule_drafts.selected_date`.
- **What is not stored.**
  - **Outlook calendar events are never persisted.** They are read for each request, with the officer's delegated token, and only busy or free metadata is used.
  - **Microsoft To Do task bodies are not stored.** For an email import, the identifiers are kept: list id, task id, task version and a SHA-256 hash of the email's Message ID. So are the reviewed duty and the matched synthetic facts (§3.9).
  - No access or refresh tokens are stored.
- **Deletion.** Planning rows are never hard-deleted, with one exception: an officer deleting their own availability exception ([planningExceptions.js](../../../server/src/planningExceptions.js#L32)). Assignments are cancelled with `cancelled_at`, and history and progress are append-only.

---

## 2. Smart Planning Entity Relationship Diagram

Shared tables (`users`, `teams`, `team_memberships`, `cases`) are shown with only the columns Smart Planning uses. The group ERD documents them in full, in [entity-relationship-diagram.md](../group/entity-relationship-diagram.md).

```mermaid
erDiagram
    users {
        uuid id PK
        text role "admin, manager or member"
        text status "pending, active or inactive"
        text display_name
    }
    teams {
        uuid id PK
        text name
    }
    team_memberships {
        uuid team_id FK
        uuid user_id FK
        text kind "manager or member"
    }
    cases {
        uuid id PK
        uuid team_id FK
        uuid owner_id FK
        text stage
    }
    duties {
        uuid id PK
        text title
        text category
        int duration_minutes
        timestamptz deadline
        timestamptz sla_due
        text manual_priority
        jsonb priority_factors
        bool requires_focus
        bool field_visit
        int travel_minutes
        int min_segment_minutes
        text ai_fixture
        uuid case_id FK "migrations 5 and 10"
    }
    duty_assignments {
        uuid id PK
        uuid duty_id FK,UK
        uuid team_id FK
        uuid officer_id FK
        uuid assigned_by FK
        text type "flexible or fixed"
        timestamptz start_at
        timestamptz end_at
        tstzrange appointment_window
        bool requires_outlook
        timestamptz cancelled_at
        int revision
    }
    duty_assignment_history {
        bigint id PK
        uuid assignment_id FK
        uuid actor_id FK
        uuid officer_id FK
        uuid previous_officer_id FK
        text action
        int revision
        jsonb details
    }
    duty_progress {
        uuid id PK
        uuid assignment_id FK
        uuid entry_id FK,UK
        int assignment_revision
        uuid actor_id FK
        int planned_minutes
        int completed_minutes
        jsonb travel "migration 14"
    }
    schedule_preferences {
        uuid officer_id PK,FK
        jsonb preferences
    }
    planning_exceptions {
        uuid id PK
        uuid officer_id FK
        text kind "unavailable or hours"
        date local_date
        int revision
    }
    schedule_drafts {
        uuid id PK
        uuid officer_id FK
        text mode "day or week"
        date selected_date
        text status
        text inputs "SHA-256 fingerprint"
        jsonb summary
        int edit_revision
    }
    schedule_entries {
        uuid id PK
        uuid draft_id FK
        uuid assignment_id FK
        int segment_index
        bool active
        bool omitted
        jsonb details
    }
    planning_email_imports {
        uuid id PK
        uuid source_user_id FK
        uuid team_id FK
        text list_id
        text task_id
        text message_hash
        jsonb reviewed
        jsonb source_facts
        uuid assignment_id FK,UK
        uuid approved_by FK
        jsonb duplicate_review "migration 13"
    }
    planning_email_import_sources {
        uuid source_user_id PK,FK
        text list_id PK
        text task_id PK
        uuid import_id FK
    }
    case_email_intake {
        uuid id PK
        text source_mailbox
        text message_id
        uuid team_id FK
        jsonb extraction
    }
    case_email_intake_audit {
        bigint id PK
        uuid intake_id FK
        text action "received or opened"
        uuid actor_id FK
    }

    users ||--o{ team_memberships : "belongs to"
    teams ||--o{ team_memberships : "has"
    cases |o--o{ duties : "case_id (SET NULL)"
    duties ||--o| duty_assignments : "duty_id (unique)"
    teams |o--o{ duty_assignments : "team_id (SET NULL)"
    users ||--o{ duty_assignments : "officer_id"
    users ||--o{ duty_assignments : "assigned_by"
    duty_assignments ||--o{ duty_assignment_history : "assignment_id"
    users ||--o{ duty_assignment_history : "actor_id, officer_id, previous_officer_id"
    users ||--o| schedule_preferences : "officer_id"
    users ||--o{ schedule_drafts : "officer_id"
    users ||--o{ planning_exceptions : "officer_id"
    schedule_drafts ||--o{ schedule_entries : "draft_id"
    duty_assignments ||--o{ schedule_entries : "assignment_id"
    duty_assignments ||--o{ duty_progress : "assignment_id"
    schedule_entries |o--o| duty_progress : "entry_id (unique)"
    users ||--o{ duty_progress : "actor_id"
    users ||--o{ planning_email_imports : "source_user_id"
    users |o--o{ planning_email_imports : "approved_by"
    teams |o--o{ planning_email_imports : "team_id (SET NULL)"
    duty_assignments |o--o| planning_email_imports : "assignment_id (unique)"
    planning_email_imports ||--o{ planning_email_import_sources : "(import_id, source_user_id)"
    teams |o--o{ case_email_intake : "team_id (SET NULL)"
    case_email_intake ||--o{ case_email_intake_audit : "intake_id (CASCADE)"
    users |o--o{ case_email_intake_audit : "actor_id (SET NULL)"
```
*Figure 1: Smart Planning and case email intake tables, with the shared tables they reference. Where the code enforces more than the schema, §5 says so. For example, a duty always has exactly one assignment, and an email import always has at least one source row.*

**References stored inside JSONB.** The database does not enforce these, so the application checks them when it reads them:

- `schedule_entries.details.travel[].originId` and `.destinationId` point to `duty_assignments.id`, with stored revisions that are compared on read ([scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js#L27-L58)).
- `duty_assignment_history.details.entryId` points to `schedule_entries.id`, and `details.caseLink.before` / `.after` point to `cases.id`.
- `planning_email_imports.duplicate_review.*.candidates[].id` points to `duty_assignments.id` (kind `duty`) or `planning_email_imports.id` (kind `request`).

---

## 3. Data Dictionary

Conventions:

- No foreign key declares `ON UPDATE`. Where no `ON DELETE` is written, it is `NO ACTION`.
- *DUTY_SCHEMA* means the column is created or added by the idempotent baseline, outside the migration ledger (finding F-31).
- Validation limits stricter than the database's are listed under **Application validation**.

### 3.1 `duties`: the work item

What has to be done, independent of who does it or when. Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L2-L16)). Columns are added at [lines 68–77](../../../server/src/dutySchema.js#L68-L77), and `case_id` by migrations 5 and 10.

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Duty identifier |
| `title` | `TEXT` | — | No | — | Short title, 1–160 characters after trimming |
| `description` | `TEXT` | — | No | `''` | Free-text description (application limit 4,000) |
| `category` | `TEXT` | — | No | — | One of the eight fixed categories |
| `duration_minutes` | `INTEGER` | — | No | — | Required effort, 1–1,440 minutes |
| `deadline` | `TIMESTAMPTZ` | — | Yes | — | Hard deadline, if any |
| `location` | `TEXT` | — | No | `''` | Location text (application limit 250) |
| `share_location` | `BOOLEAN` | — | No | `false` | Whether the location is shown to viewers without full details of the duty; the officer and their managers always see it ([dutyStore.js](../../../server/src/dutyStore.js#L23)) |
| `priority_factors` | `JSONB` | — | No | `'{}'` | `{ service, safety, residents, concern }`, each a string of at most 500 characters ([duties.js](../../../server/src/duties.js#L6-L11)) |
| `remarks` | `TEXT` | — | No | `''` | Additional remarks (application limit 2,000) |
| `created_at` | `TIMESTAMPTZ` | — | No | `now()` | Creation time |
| `sla_due` | `TIMESTAMPTZ` | — | Yes | — | Service-level due time. The scheduler uses the earlier of `deadline` and `sla_due` |
| `manual_priority` | `TEXT` | — | Yes | — | `Critical`, `High`, `Medium` or `Low`, set by a manager or an approved AI recommendation |
| `requires_focus` | `BOOLEAN` | — | No | `false` | Prefer the officer's focus periods (B017) |
| `field_visit` | `BOOLEAN` | — | No | `false` | The work happens on site and needs travel (B016) |
| `travel_minutes` | `INTEGER` | — | No | `0` | One travel leg for a field visit, otherwise 0 |
| `min_segment_minutes` | `INTEGER` | — | Yes | — | When set, the duty may be split into parts of at least this length (B018) |
| `ai_fixture` | `TEXT` | — | Yes | — | `corridor` or `report`: marks the only duties that may be sent to Groq |
| `case_id` | `UUID` | FK → `cases.id` | Yes | — | Optional link to a Case Action Centre case, `ON DELETE SET NULL` |

- **Checks & Constraints:**
  - `CHECK (length(btrim(title)) BETWEEN 1 AND 160)`.
  - `category IN ('Inspection', 'Resident Feedback', 'Cleaning', 'Horticulture', 'Contractor', 'Maintenance', 'Admin', 'Other')`.
  - `duration_minutes BETWEEN 1 AND 1440`.
  - `jsonb_typeof(priority_factors) = 'object'`.
  - `manual_priority IN ('Critical', 'High', 'Medium', 'Low')`.
  - `(field_visit AND travel_minutes BETWEEN 1 AND 1440) OR (NOT field_visit AND travel_minutes = 0)`.
  - `min_segment_minutes IS NULL OR (NOT field_visit AND min_segment_minutes BETWEEN 1 AND duration_minutes)`.
  - `ai_fixture IN ('corridor', 'report')`.
- **Indexes:** `duties_case_id ON duties (case_id) WHERE case_id IS NOT NULL` (migrations 5 and 10).
- **Application validation** (`dutyInput`, [duties.js](../../../server/src/duties.js#L45-L119)):
  - timestamps must be ISO UTC;
  - only flexible office duties can be split;
  - a fixed booking must last at least the duration and end by the earlier of the deadline and the SLA;
  - `ai_fixture` must match an unchanged synthetic fixture.
- **Written by:**
  - `insertDuty` ([dutyStore.js](../../../server/src/dutyStore.js#L220-L231)), used for manager creation, officer quick tasks (A001) and email approval;
  - updates for manager edits, officer task edits, case-link changes and AI approval.
  - There is no `DELETE`.

### 3.2 `duty_assignments`: who does the duty, and when

One row per duty: the officer, the team, flexible or fixed timing, and the concurrency revision. Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L18-L47)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Assignment identifier, used in every planning route |
| `duty_id` | `UUID` | FK → `duties.id`, UK | No | — | The duty. At most one assignment per duty |
| `team_id` | `UUID` | FK → `teams.id` | Yes | — | The team whose managers may see and change it, `ON DELETE SET NULL` |
| `officer_id` | `UUID` | FK → `users.id` | No | — | The officer who does the work |
| `assigned_by` | `UUID` | FK → `users.id` | No | — | Who created it: a manager, or the officer for their own task (A001). Never updated |
| `type` | `TEXT` | — | No | — | `flexible` (Smart Planning schedules it) or `fixed` (a booked time) |
| `start_at` | `TIMESTAMPTZ` | — | Yes | — | Fixed start. NULL for flexible work |
| `end_at` | `TIMESTAMPTZ` | — | Yes | — | Fixed end. NULL for flexible work |
| `cancelled_at` | `TIMESTAMPTZ` | — | Yes | — | Soft cancellation time |
| `revision` | `INTEGER` | — | No | `1` | Optimistic-concurrency token, incremented on every change |
| `updated_at` | `TIMESTAMPTZ` | — | No | `now()` | Last change |
| `appointment_window` | `TSTZRANGE` | — | Yes | — | Repair appointment window `[start, end)` (B015) |
| `requires_outlook` | `BOOLEAN` | — | No | `false` | A fixed booking that the officer must confirm against their own Outlook (B014) |

- **Checks & Constraints:**
  - The table check is `(type = 'flexible' AND start_at IS NULL AND end_at IS NULL) OR (type = 'fixed' AND start_at IS NOT NULL AND end_at IS NOT NULL AND start_at < end_at)`.
  - `revision > 0`.
  - `appointment_window IS NULL OR (NOT isempty(…) AND NOT lower_inf(…) AND NOT upper_inf(…))`.
  - `NOT requires_outlook OR type = 'fixed'`.
  - `UNIQUE (duty_id)`.
- **Indexes:**
  - `duty_assignments_team (team_id)`;
  - `duty_assignments_officer (officer_id)`;
  - `duty_assignments_fixed_range (start_at, end_at) WHERE type = 'fixed' AND cancelled_at IS NULL`.
- **Written by:**
  - the insert in `insertDuty`;
  - updates to `revision = revision + 1`, which come from manager edit and cancel, officer release, officer task edit and cancel, case-link change and AI approval. Each update writes one `duty_assignment_history` row at the new revision (`record`, [dutyStore.js](../../../server/src/dutyStore.js#L108-L114)).

### 3.3 `duty_assignment_history`: append-only audit of assignment changes

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L55-L66)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PK | No | sequence | History row |
| `assignment_id` | `UUID` | FK → `duty_assignments.id` | No | — | The assignment changed |
| `actor_id` | `UUID` | FK → `users.id` | No | — | Who made the change |
| `officer_id` | `UUID` | FK → `users.id` | No | — | The officer after the change |
| `previous_officer_id` | `UUID` | FK → `users.id` | Yes | — | The officer before a manager edit; NULL on other paths |
| `action` | `TEXT` | — | No | — | `created`, `updated` or `cancelled` |
| `revision` | `INTEGER` | — | No | — | The assignment's revision after the change |
| `changed_at` | `TIMESTAMPTZ` | — | No | `now()` | When |
| `details` | `JSONB` | — | No | `'{}'::jsonb` | Which path wrote it, and its facts (see below) |

- **Checks & Constraints:** `action IN ('created', 'updated', 'cancelled')`; `UNIQUE (assignment_id, revision)`.
- **Indexes:** only the primary key and the unique constraint.
- **`details` by source:**
  - `{}`: manager creation, including email approval.
  - `{ source: 'officer_task' }`: officer quick task create, edit or cancel (A001).
  - `{ source: 'officer_release', entryId, segmentIndex, startAt, endAt, minutes }`: the officer returned a block (B014).
  - `{ source: 'planning_ai', recommendationId, before, after }`: a manager approved an AI recommendation.
  - `{ source: 'case_link', caseLink: { before, after } }`: only the case link changed (F-57).
  - `{ recordedVisits?, caseLink? }`: a manager edit or cancel.
- **Written by:** insert only, through `record()`. A save that changes nothing writes no row.

### 3.4 `duty_progress`: recorded effort for a block or booking

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L123-L138)). `travel` is added by migration 14.

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Progress record |
| `assignment_id` | `UUID` | FK → `duty_assignments.id` | No | — | The assignment |
| `entry_id` | `UUID` | FK → `schedule_entries.id`, UK | Yes | — | The scheduled block. NULL for a fixed booking |
| `assignment_revision` | `INTEGER` | — | No | — | The assignment revision recorded against |
| `actor_id` | `UUID` | FK → `users.id` | No | — | The assigned officer who recorded it |
| `title` | `TEXT` | — | No | — | Snapshot of the duty title |
| `start_at` | `TIMESTAMPTZ` | — | No | — | Block start |
| `end_at` | `TIMESTAMPTZ` | — | No | — | Block end |
| `planned_minutes` | `INTEGER` | — | No | — | The smaller of the block length and the remaining effort |
| `completed_minutes` | `INTEGER` | — | No | — | Effort the officer completed; the remainder carries over (B019) |
| `recorded_at` | `TIMESTAMPTZ` | — | No | `now()` | When it was recorded |
| `travel` | `JSONB` | — | Yes | — | Travel reserved before the visit, captured when progress is recorded (B016, migration 14) |

- **Checks & Constraints:**
  - `end_at > start_at`;
  - `planned_minutes > 0`;
  - `completed_minutes BETWEEN 0 AND planned_minutes`;
  - `UNIQUE (entry_id)`;
  - `duty_progress_travel_snapshot`: `travel IS NULL OR (jsonb_typeof(travel) = 'object' AND COALESCE(jsonb_typeof(travel->'reserved') = 'array', false))`.
- **Indexes:**
  - `duty_progress_assignment (assignment_id)`;
  - the partial unique index `duty_progress_fixed_booking (assignment_id, assignment_revision) WHERE entry_id IS NULL`, so a fixed booking has one record per revision.
- **`travel` states:**
  - `NULL`: nothing was captured, because the progress was recorded before migration 14. Nothing is backfilled.
  - `{ fieldVisit: false, reserved: [] }`: the work was not a field visit.
  - `{ fieldVisit: true, travelMinutes, location, reserved: [{ startAt, endAt, durationMinutes }] }`: a field visit. `reserved` holds at most one leg.
- **Written by:**
  - insert only ([dutyProgress.js](../../../server/src/dutyProgress.js#L69-L118)). A record is never updated.
  - Confirming the same value again returns the existing record; a different value is refused with `409 progress_already_recorded`.

### 3.5 `schedule_preferences`: each officer's working pattern

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L49-L53)). An officer has at most one row.

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `officer_id` | `UUID` | PK, FK → `users.id` | No | — | The officer |
| `preferences` | `JSONB` | — | No | — | Working days, hours, lunch, focus periods and daily limit |
| `updated_at` | `TIMESTAMPTZ` | — | No | `now()` | Last change |

- **Checks & Constraints:** `jsonb_typeof(preferences) = 'object'`.
- **`preferences` shape** (validated by `preferencesInput`, [planningAvailability.js](../../../server/src/planningAvailability.js#L17-L55)):
  - `days`: ISO weekdays 1–7, unique and sorted, at least one;
  - `workStart` and `workEnd`: `"HH:MM"`, with start before end;
  - `lunchStart` and `lunchEnd`: `"HH:MM"` or `''`;
  - `lunchByDay`: per-weekday lunch overrides;
  - `focus`: `[{ start, end }]`, non-overlapping and outside lunch;
  - `maxMinutes`: 1–1,440.
- **With no row,** `DEFAULT_PREFERENCES` applies: Monday–Friday, 08:30–17:30, lunch 12:30–13:30, no focus periods and 480 minutes ([planningAvailability.js](../../../server/src/planningAvailability.js#L5-L8)). These defaults are an implementation choice, not an EMS policy.

### 3.6 `planning_exceptions`: one-off absences and temporary hours

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L93-L103)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Exception identifier |
| `officer_id` | `UUID` | FK → `users.id` | No | — | The officer it belongs to |
| `kind` | `TEXT` | — | No | — | `unavailable` (no work) or `hours` (temporary working hours for one day) |
| `local_date` | `DATE` | — | No | — | Singapore date of `start_at` |
| `start_at` | `TIMESTAMPTZ` | — | No | — | Start |
| `end_at` | `TIMESTAMPTZ` | — | No | — | End |
| `revision` | `INTEGER` | — | No | `1` | Concurrency token for edit and delete |

- **Checks & Constraints:** `kind IN ('unavailable', 'hours')`; `end_at > start_at`.
- **Indexes:**
  - `planning_exceptions_range (officer_id, start_at, end_at)`;
  - the partial unique index `planning_exceptions_hours_per_day (officer_id, local_date) WHERE kind = 'hours'`, which allows one temporary-hours entry per day.
- **Application validation** (`exceptionInput`, [planningAvailability.js](../../../server/src/planningAvailability.js#L95-L104)):
  - whole minutes in UTC;
  - temporary hours must fall within one Singapore day;
  - an unavailable period can last at most 366 days;
  - a second set of hours for a day is refused with `409 hours_already_set`.
- **Written by:**
  - insert;
  - update, with `revision + 1`;
  - **hard delete**, the only one in Smart Planning. All of these are limited to the officer's own rows ([planningExceptions.js](../../../server/src/planningExceptions.js#L14-L50)).

### 3.7 `schedule_drafts`: a generated plan for a day or week

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L79-L91)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Draft identifier |
| `officer_id` | `UUID` | FK → `users.id` | No | — | The officer the plan is for |
| `mode` | `TEXT` | — | No | — | `day` (B011) or `week` (B012) |
| `selected_date` | `DATE` | — | No | — | The day, or a day in the week, being planned |
| `status` | `TEXT` | — | No | `'draft'` | `draft`, `accepted` or `discarded` |
| `inputs` | `TEXT` | — | No | — | SHA-256 fingerprint of everything the plan was built from |
| `summary` | `JSONB` | — | No | — | Totals, warnings, conflicts, unscheduled work and per-day workload |
| `created_at` | `TIMESTAMPTZ` | — | No | `now()` | Generated at |
| `resolved_at` | `TIMESTAMPTZ` | — | Yes | — | Accepted or discarded at |
| `edit_revision` | `INTEGER` | — | No | `1` | Concurrency token for edits to the open draft |

- **Checks & Constraints:** `mode IN ('day', 'week')`; `status IN ('draft', 'accepted', 'discarded')`.
- **Indexes:** the partial unique index `schedule_drafts_one_active (officer_id) WHERE status = 'draft'`, so an officer has at most one open draft.
- **`inputs`** is a SHA-256 digest of the preferences, tasks, commitments, accepted blocks, visits, effort balances, exceptions and Outlook state ([scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js#L150-L153)). An edit or acceptance recomputes it and refuses with `409 stale_schedule` if anything changed.
- **`summary`:**
  - totals: `availableMinutes`, `scheduledMinutes`, `unscheduledMinutes`, `protectedMinutes` and others;
  - `outlookStatus` (`confirmed` or `unknown`), `warnings`, `conflicts[]` and `unscheduled[]`;
  - `days[]`: per-day workload (B012), with committed, proposed, limit, remaining and excess minutes;
  - `period`: week totals ([smartSchedule.js](../../../server/src/smartSchedule.js#L204-L215), [planningWorkload.js](../../../server/src/planningWorkload.js#L34-L115)).

### 3.8 `schedule_entries`: the blocks a draft proposes

Created by *DUTY_SCHEMA* ([dutySchema.js](../../../server/src/dutySchema.js#L105-L121)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Block identifier, the `entryId` used when recording progress |
| `draft_id` | `UUID` | FK → `schedule_drafts.id` | No | — | The draft |
| `assignment_id` | `UUID` | FK → `duty_assignments.id` | No | — | The assignment scheduled |
| `start_at` | `TIMESTAMPTZ` | — | No | — | Block start |
| `end_at` | `TIMESTAMPTZ` | — | No | — | Block end |
| `details` | `JSONB` | — | No | — | The proposal entry: placement reason, priority, window, travel legs, segment facts |
| `active` | `BOOLEAN` | — | No | `false` | `true` once the draft is accepted and the block is in the plan |
| `segment_index` | `INTEGER` | — | No | `1` | Part number of a split duty (B018) |
| `omitted` | `BOOLEAN` | — | No | `false` | The officer removed this part from the draft |

- **Checks & Constraints:** `end_at > start_at`; `segment_index BETWEEN 1 AND 1440`; `NOT omitted OR NOT active`.
- **Indexes:**
  - the unique index `schedule_entries_draft_segment (draft_id, assignment_id, segment_index)`;
  - the partial index `schedule_entries_active_assignment (assignment_id) WHERE active`. It is not unique, because a split duty has several active parts.
  - *DUTY_SCHEMA* drops the legacy constraint `schedule_entries_draft_id_assignment_id_key` and the legacy indexes `schedule_entries_one_active` and `schedule_entries_one_active_segment`.
- **`details`:**
  - always present: `assignmentId`, `title`, `startAt`, `endAt`, `durationMinutes`, `factors`, `placement`, `priority`, `priorityReason`, `deadline`, `slaDue`, `windowStart` and `windowEnd`;
  - optional: `carryOver`, the field-visit facts (`fieldVisit`, `travelMinutes`, `location`, `assignmentRevision`), the split facts (`segmentIndex`, `segmentCount`, `requiredMinutes`, `splitReason`) and `travel[]` legs.
  - A stored travel leg counts only while its origin and destination revisions and times still match ([scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js#L27-L58)).
- **`active` is cleared by:** a manager edit or cancel, an officer release (B014), or recorded progress on an office block.

### 3.9 `planning_email_imports`: an officer's email-to-duty request

Created by migration 12 ([emailPlanning.js](../../../server/src/emailPlanning.js#L7-L25)). `duplicate_review` is added by migration 13.

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Request identifier |
| `source_user_id` | `UUID` | FK → `users.id` | No | — | The officer who submitted it |
| `team_id` | `UUID` | FK → `teams.id` | Yes | — | Team whose managers review it, `ON DELETE SET NULL` |
| `list_id` | `TEXT` | — | No | — | Microsoft To Do list id |
| `task_id` | `TEXT` | — | No | — | Microsoft To Do task id |
| `message_hash` | `TEXT` | — | No | — | SHA-256 of the email's Message ID line, used to deduplicate |
| `source_version` | `TEXT` | — | No | — | The task's `lastModifiedDateTime` when submitted |
| `reviewed` | `JSONB` | — | No | — | The officer's reviewed duty, overwritten by the manager's reviewed input on approval |
| `source_facts` | `JSONB` | — | No | — | The matched synthetic fixture facts, plus `fieldVisit` |
| `assignment_id` | `UUID` | FK → `duty_assignments.id`, UK | Yes | — | Set on approval: the duty created |
| `submitted_at` | `TIMESTAMPTZ` | — | No | `now()` | Submitted at |
| `approved_at` | `TIMESTAMPTZ` | — | Yes | — | Approved at |
| `approved_by` | `UUID` | FK → `users.id` | Yes | — | Approving manager |
| `duplicate_review` | `JSONB` | — | No | `'{}'::jsonb` | `{ officer: Decision, manager?: Decision }` (A007; migration 13) |

- **Checks & Constraints:**
  - `UNIQUE (assignment_id)`;
  - `UNIQUE (source_user_id, list_id, task_id)`;
  - `UNIQUE (source_user_id, message_hash)`;
  - `UNIQUE (id, source_user_id)`, the target of the sources table's composite key.
- **Indexes:** `planning_email_imports_team_pending (team_id) WHERE assignment_id IS NULL`.
- **Status is derived; there is no status column:**
  - *pending*: `assignment_id IS NULL` and no rejection;
  - *approved*: `assignment_id` is set;
  - *rejected*: `duplicate_review->'manager'->>'decision'` is `reject_general` or `reject_duplicate`.
  - The first decision is final ([duplicateIssues.js](../../../server/src/duplicateIssues.js#L5-L14)).
- **A `Decision`** is `{ decision, justification, candidates[], reviewedAt }`:
  - `decision` is `no_matches`, `continue_as_new` or `reject_duplicate`;
  - a justification of at most 500 characters is required when there are matches;
  - a general rejection is `{ decision: 'reject_general', reason, actorId, reviewedAt }`, with a reason of 1–500 characters.

### 3.10 `planning_email_import_sources`: To Do task aliases for one import

Created by migration 12 ([emailPlanning.js](../../../server/src/emailPlanning.js#L27-L35)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `source_user_id` | `UUID` | PK, FK (composite) | No | — | The officer |
| `list_id` | `TEXT` | PK | No | — | To Do list id |
| `task_id` | `TEXT` | PK | No | — | To Do task id |
| `source_version` | `TEXT` | — | No | — | Task version when submitted |
| `import_id` | `UUID` | FK (composite) | No | — | The import this task maps to |

- **Checks & Constraints:**
  - `PRIMARY KEY (source_user_id, list_id, task_id)`;
  - `FOREIGN KEY (import_id, source_user_id) REFERENCES planning_email_imports (id, source_user_id)`. This key guarantees an alias belongs to the same officer as its import. There is no separate key to `users`.
- **Meaning:** one row is written per submitted To Do task. A second task carrying the same email (the same `message_hash`) is recorded as an alias of the existing import, not as a new request.

### 3.11 `case_email_intake`: inbound case emails from Power Automate

Created by migration 6 ([db.js](../../../server/src/db.js#L102-L116)). This table feeds the **Case Action Centre's** pending intake queue. Nothing in the planning code reads it.

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Receipt identifier |
| `source_mailbox` | `TEXT` | UK (with `message_id`) | No | — | Configured source mailbox, lowercased |
| `message_id` | `TEXT` | UK (with `source_mailbox`) | No | — | Outlook item id, the deduplication key |
| `subject` | `TEXT` | — | No | — | Sanitised subject, at most 512 characters |
| `body_text` | `TEXT` | — | No | — | Sanitised plain-text body, at most 16,000 characters |
| `received_at` | `TIMESTAMPTZ` | — | No | — | When Outlook received it |
| `sender_address` | `TEXT` | — | Yes | — | Sender address, if supplied |
| `conversation_id` | `TEXT` | — | Yes | — | Outlook conversation id |
| `team_id` | `UUID` | FK → `teams.id` | Yes | — | Team mapped from the mailbox, `ON DELETE SET NULL` |
| `extraction` | `JSONB` | — | No | — | Deterministic extraction: `method`, `reported`, `suggested`, `missingInformation` |
| `created_at` | `TIMESTAMPTZ` | — | No | `now()` | Stored at |

- **Checks & Constraints:** `UNIQUE (source_mailbox, message_id)`.
- **Indexes:** `case_email_intake_queue (team_id, created_at DESC, id DESC)`.
- **Written by:** `INSERT … ON CONFLICT (source_mailbox, message_id) DO NOTHING`, together with the `received` audit row, in one statement ([emailIntake.js](../../../server/src/emailIntake.js#L137-L190)).

### 3.12 `case_email_intake_audit`: receipt and open events

Created by migration 6 ([db.js](../../../server/src/db.js#L117-L124)).

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | PK | No | identity | `GENERATED ALWAYS AS IDENTITY` |
| `intake_id` | `UUID` | FK → `case_email_intake.id` | No | — | The receipt, `ON DELETE CASCADE` |
| `action` | `TEXT` | — | No | — | `received` or `opened` |
| `actor_id` | `UUID` | FK → `users.id` | Yes | — | NULL for a receipt; the manager for an open. `ON DELETE SET NULL` |
| `at` | `TIMESTAMPTZ` | — | No | `now()` | When |

- **Checks & Constraints:** `action IN ('received', 'opened')`.
- **Indexes:** `case_email_intake_audit_receipt (intake_id)`.
- **Written by:** `received` on a new receipt, and `opened` on every manager detail read.

---

## 4. Design Decisions

1. **The duty is separate from its assignment.**
   - `duties` holds *what* is needed; `duty_assignments` holds *who* and *when*.
   - The schema allows a duty with no assignment, but the application always creates both in one transaction, so in practice the relationship is 1 : 1.
2. **Optimistic concurrency with an audit row per revision.**
   - Every assignment change increments `revision` and writes exactly one history row at that revision, which `UNIQUE (assignment_id, revision)` enforces.
   - Clients send the revision they last saw. A mismatch returns `409`, so a stale screen cannot overwrite a newer change.
3. **Drafts before commitment.**
   - Smart Planning only *proposes*. A draft becomes the plan only when the officer accepts it.
   - The partial unique index allows one open draft per officer.
   - The `inputs` fingerprint makes acceptance fail with `409 stale_schedule` if preferences, tasks, bookings, exceptions or Outlook changed after generation.
4. **Later changes are flagged, never applied silently.**
   - Accepted blocks keep their time when preferences, exceptions or Outlook change later.
   - The conflict is computed and shown by name (B014 and B020); no stored row is rewritten.
5. **Soft cancellation and append-only facts.**
   - Assignments are cancelled with `cancelled_at`.
   - History and progress rows are insert-only.
   - The only hard delete is an officer removing their own availability exception.
6. **Travel captured with the work (migration 14).**
   - The travel reserved before a field visit is stored with its progress, so the record stays true after the duty changes.
   - `NULL` means *not captured*: progress from before migration 14, which is never backfilled or invented. `reserved: []` means *confirmed none*.
7. **Microsoft data minimisation.**
   - Outlook events are never stored.
   - For an email import, only To Do identifiers, the task version and a hash of the Message ID are kept, with the reviewed duty and the matched synthetic facts.
   - Only seven approved synthetic fixtures can become duties.
8. **Derived email-import status.**
   - Pending, approved and rejected follow from `assignment_id` and `duplicate_review`, so there is no status column to drift.
   - The first decision is final.
9. **Optional case link.** `duties.case_id` is nullable and `ON DELETE SET NULL`, so planning never blocks Case Action Centre lifecycle operations.
10. **`DUTY_SCHEMA` outside the ledger (F-31, open, Low).**
    - The eight core planning tables predate the migration registry and stay in the idempotent baseline.
    - Later Smart Planning schema changes are versioned migrations (5, 12, 13 and 14).

---

## 5. Cardinality the Application Enforces Beyond the Schema

| Relationship | Schema allows | Application guarantees | Where |
| :--- | :--- | :--- | :--- |
| `duties` → `duty_assignments` | 1 : 0..1 | 1 : 1 | [dutyStore.js](../../../server/src/dutyStore.js#L220-L231) |
| `duty_assignments` → `duty_assignment_history` | 1 : 0..N | 1 : 1..N (a `created` row is always written) | `record()`, [dutyStore.js](../../../server/src/dutyStore.js#L108-L114) |
| `planning_email_imports` → `planning_email_import_sources` | 1 : 0..N | 1 : 1..N | [dutyStore.js](../../../server/src/dutyStore.js#L761-L800) |
| `case_email_intake` → `case_email_intake_audit` | 1 : 0..N | 1 : 1..N (`received` is written with the receipt) | [emailIntake.js](../../../server/src/emailIntake.js#L137-L190) |

---

## 6. Migration History

The registry is `MIGRATIONS` in [db.js](../../../server/src/db.js#L127-L158). Smart Planning's migrations are in bold.

| Version | Migration Name | Area | Objects | Verification status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `case_action_centre_v1` | Case Action Centre | `cases`, `case_contacts`, `case_blockers`, `case_checkpoints`, `case_evidence`, `case_events`, `case_history` | Local: verified at the merge (see note) |
| 2 | `activity_event_idempotency` | Shared audit | `activity.event_id`, index `activity_event_once` | Local: verified at the merge |
| 3 | `case_action_centre_v2_crud` | Case Action Centre | Case columns, `case_evidence_files`, `user_notification_reads` | Local: verified at the merge |
| 4 | `whatsapp_communication_intelligence` | WhatsApp | `case_whatsapp_messages`, `whatsapp_webhook_events` | Local: verified at the merge |
| **5** | **`planning_duty_case_link`** | **Smart Planning ↔ cases** | **`duties.case_id` (`ON DELETE SET NULL`), index `duties_case_id`** | **Local: verified at the merge** |
| 6 | `case_email_intake_foundation` | Case email intake (built on this branch; feeds the Case Action Centre) | `case_email_intake`, `case_email_intake_audit` | Local: verified at the merge; DB test `emailIntake.test.js` |
| 7 | `case_action_centre_v3_complete_crud` | Case Action Centre | `case_evidence_revisions`, `case_event_revisions`, `case_whatsapp_drafts` | Local: verified at the merge |
| 8 | `whatsapp_persistent_conversation_routing` | WhatsApp | `whatsapp_conversation_routes`, notify trigger | Local: verified at the merge |
| 9 | `whatsapp_shared_collaboration_v9` | WhatsApp | `case_whatsapp_message_reads`, `whatsapp_org_settings` | Local: verified at the merge |
| **10** | **`planning_duty_case_link_repair`** | **Smart Planning ↔ cases (from `main`)** | **Re-applies the version 5 DDL idempotently** | **Local: verified at the merge** |
| 11 | `whatsapp_message_ordering_and_attribution_v11` | WhatsApp | `case_whatsapp_messages.event_seq`, index, data update | Local: verified at the merge |
| **12** | **`planning_email_imports`** | **Smart Planning (email pilot)** | **`planning_email_imports`, `planning_email_import_sources`, index `planning_email_imports_team_pending`** | **Local: verified at the merge; DB test `emailPlanning.test.js`** |
| **13** | **`planning_email_duplicate_review`** | **Smart Planning (A007)** | **`planning_email_imports.duplicate_review`** | **Local: verified at the merge; DB test `emailPlanning.test.js`** |
| **14** | **`planning_progress_travel_snapshot`** | **Smart Planning (B016, Sub-batch 4C.1)** | **`duty_progress.travel`, check `duty_progress_travel_snapshot`** | **Local: verified at the merge; DB test `duties.test.js` (upgrade, rollback, no backfill, bad shapes refused)** |

**Verification note:**

- *Verified at the merge* means the 31 Dec 2026 run on a throwaway PostgreSQL 16 database ([audit §16.3](./SMART_PLANNING_FINAL_AUDIT.md#163-migration-verification-throwaway-postgresql-16-2121)). It covered five scenarios:
  - a fresh database applies 1–14 in order;
  - an upgrade from `main` applies exactly 12–14;
  - an upgrade from PR #35 (1–6) applies 7–14;
  - a rerun applies nothing;
  - a database migrated under this branch's old numbers (7, 8 and 10) is refused with "Migration version conflict detected", and the ledger is left unchanged.
- `cases.test.js` asserts the registry and ledger equal 1–14. The audit records that refusing the old numbers was tested on the throwaway database; no automated test covers it.
- **Renumbering (F-55).** Migrations 12, 13 and 14 were written as 7, 8 and 10 on this branch. They were renumbered on 31 Dec 2026, when `main`'s 7–11 were merged. Only the numbers changed; the names, SQL and order are unchanged.
- **Not verified:**
  - **Railway.** What the shared Railway database has recorded in `schema_migrations` has **not been verified**, and Railway was not accessed. The earlier development record notes migrations 5 and 6 being run there at PR #35. Before any deployment, its ledger must be read without changing anything, and migrations 12–14 applied only with team agreement (F-30 and F-55, both open as deployment safeguards; [audit §16.5](./SMART_PLANNING_FINAL_AUDIT.md#165-railway-the-recorded-migration-history-is-unverified)).
  - **PostgreSQL 18** was not run locally; it is deferred to the CI matrix.
  - **GitHub Actions** has not run these changes.

---

## 7. Schema Verification Coverage and Known Limitations

`verifySchema` is the read-only start-up check for a remote database ([db.js](../../../server/src/db.js#L309-L378)).

- **What it checks for Smart Planning:**
  - the tables `planning_email_imports` and `planning_email_import_sources`;
  - the columns `duties.case_id`, `planning_email_imports.duplicate_review` and `duty_progress.travel`;
  - that all 14 migrations are recorded, with no conflict.
- **What it does not check** (a verification limitation, found by reading the code, not by testing):
  - Six core planning tables are not in `REQUIRED_TABLES`: `duty_assignments`, `duty_assignment_history`, `schedule_preferences`, `schedule_drafts`, `schedule_entries` and `planning_exceptions`.
  - The columns *DUTY_SCHEMA* adds later, such as `appointment_window`, `requires_outlook`, `edit_revision`, `segment_index` and `omitted`, are not checked.
  - No constraint or index is checked.
  - A remote database with missing or outdated *DUTY_SCHEMA* objects could therefore pass the start-up check and fail at runtime. This is recorded for the deployment checklist, not changed here.
- **Other open schema items** from the [final audit](./SMART_PLANNING_FINAL_AUDIT.md#9-database-and-deployment-readiness):
  - F-31: *DUTY_SCHEMA* is outside the ledger.
  - F-44: no upper bound on a fixed booking's span or date.
  - F-17: orphaned email imports.
- **The group ERD differs from the merged schema.** It does not show the two email-import tables, states 32 tables instead of 34, lists migrations to V9 only, and omits `duty_progress.travel`. The proposed corrections are written up for Fel's review in [proposed-changes-for-fel.md](./proposed-changes-for-fel.md). The group file is not modified.

---

## 8. Table Count

| Source | Tables | Count |
| :--- | :--- | :--- |
| Baseline `SCHEMA` | `users`, `activity`, `teams`, `team_memberships` | 4 |
| `DUTY_SCHEMA` | the eight core planning tables | 8 |
| `applyMigrations` | `schema_migrations` | 1 |
| Migration 1 | seven case tables | 7 |
| Migrations 3, 4, 6, 7, 8, 9 | 2 + 2 + 2 + 3 + 1 + 2 | 12 |
| Migration 12 | `planning_email_imports`, `planning_email_import_sources` | 2 |
| Migrations 2, 5, 10, 11, 13, 14 | no new tables | 0 |
| **Total** | 33 application tables + `schema_migrations` | **34** |
