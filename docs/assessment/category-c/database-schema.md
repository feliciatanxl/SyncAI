# Category C — Operations Command & Case Action Centre: Database Schema

**Student:** Tan Xiu Li Felicia  
**Category:** Category C — Operations Command & Case Action Centre  
**Baseline & Deployment Status:** `origin/main` (`f156e7c`, PR #40) + validated directly against isolated PostgreSQL 18 (`migrate()` + `verifySchema()`) on `feature/railway-fullstack-deployment`

---

## 1. Database Overview

SyncAI uses a single shared **PostgreSQL** relational database hosted on Railway (`pg` driver in Node.js; **34 tables** total across **V1–V14** plus baseline `SCHEMA` and `DUTY_SCHEMA`). Category C operational data spans **18 Category C-specific tables** defined in [server/src/cases.js](../../../server/src/cases.js) across migrations **V1, V3, V4, V7, V8, V9, and V11**, linked directly to **6 shared group/cross-category tables** (`users`, `teams`, `activity`, V5/V10 `duties.case_id`, and V6 `case_email_intake` / `case_email_intake_audit`).

- **Transactional Integrity:** All operational mutations execute inside explicit `BEGIN ... COMMIT` / `ROLLBACK` transactions in `cases.js` and `caseComms.js` using row-level `FOR UPDATE` locks and PostgreSQL advisory locks (`727001` for migrations, `727002` for sequential `CAS-YYYY-XXXX` numbering).
- **Real-Time Notification Trigger:** Migration V8 attaches `trg_case_whatsapp_messages_notify` (`notify_whatsapp_sync()`) to `case_whatsapp_messages` (extended in V9 with `contactId` and `senderUserId`) so inserts/updates from both the main API and standalone webhook receiver emit non-PII routing JSON on `pg_notify('syncai_wa_sync', ...)`.
- **Schema Verification Safety:** When pointed at a remote PostgreSQL host (such as Railway), the API server and standalone webhook server execute read-only `verifySchema(pool)` checks against expected tables, columns, and `schema_migrations` entries rather than auto-migrating on startup.

---

## 2. Focused Category C Entity Relationship Diagram

```mermaid
erDiagram
    teams {
        uuid id PK
        text name UK
    }

    users {
        uuid id PK
        text email
        text display_name
        text role
        text status
    }

    activity {
        bigserial id PK
        timestamptz at
        uuid actor_id FK
        text action
        jsonb details
    }

    duties {
        uuid id PK
        uuid case_id FK
        text title
    }

    cases {
        uuid id PK
        text number UK
        uuid team_id FK
        uuid owner_id FK
        uuid created_by FK
        uuid archived_by FK
        uuid cancelled_by FK
        uuid client_request_id
        text title
        text category
        text estate
        text block
        text location
        text urgency
        text stage
        text pre_cancel_stage
        text description
        timestamptz deadline
        timestamptz follow_up_due
        int version
        timestamptz archived_at
        timestamptz cancelled_at
        timestamptz created_at
        timestamptz updated_at
    }

    case_contacts {
        uuid id PK
        uuid case_id FK
        text name
        text contact_type
        text phone_e164
        boolean active
        boolean whatsapp_eligible
        text consent_status
        timestamptz opted_out_at
        uuid deactivated_by FK
    }

    case_blockers {
        uuid id PK
        uuid case_id FK
        text title
        text responsible_party
        text party_type
        timestamptz due
        boolean resolved
        timestamptz withdrawn_at
    }

    case_checkpoints {
        uuid id PK
        uuid case_id FK
        uuid depends_on_id FK
        text kind
        text title
        text responsible_party
        boolean completed
        boolean required_for_closure
        boolean requires_manager
        int position
        timestamptz withdrawn_at
    }

    case_evidence {
        uuid id PK
        uuid case_id FK
        text title
        text type
        text status
        boolean required_for_closure
        int current_revision
        timestamptz withdrawn_at
    }

    case_evidence_files {
        uuid evidence_id PK,FK
        text content_type
        int size_bytes
        text sha256
        bytea data
    }

    case_evidence_revisions {
        uuid id PK
        uuid evidence_id FK
        int revision_number
        text file_name
        text content_type
        text sha256
        bytea data
        text verification_status
        text replace_reason
    }

    case_events {
        bigserial id PK
        uuid case_id FK
        uuid contact_id FK
        text kind
        text type
        text title
        text summary
        text channel
        text direction
        int revision_count
        timestamptz withdrawn_at
    }

    case_event_revisions {
        bigserial id PK
        bigint event_id FK
        int revision_number
        text title
        text summary
        text channel
        timestamptz edited_at
        text edit_reason
    }

    case_history {
        bigserial id PK
        uuid case_id FK
        uuid actor_id FK
        text action
        text field
        text before_value
        text after_value
        text reason
    }

    user_notification_reads {
        uuid user_id PK,FK
        text notification_key PK
        timestamptz read_at
    }

    case_whatsapp_messages {
        uuid id PK
        uuid case_id FK
        uuid contact_id FK
        uuid retry_of_message_id FK
        uuid sender_user_id FK
        text sender_role
        text send_method
        text direction
        text message_mode
        text body
        text status
        text match_status
        uuid_array candidate_case_ids
        uuid client_request_id
        text provider_message_id UK
        text from_phone_e164
        text to_phone_e164
        text business_phone_number_id
        text business_phone_e164
    }

    case_whatsapp_message_reads {
        uuid message_id PK,FK
        uuid user_id PK,FK
        timestamptz read_at
    }

    whatsapp_org_settings {
        text id PK
        text display_phone_number
        text business_display_name
        boolean ai_drafting_enabled
        boolean allow_customer_replies_only
        timestamptz last_verified_at
        boolean last_verify_ok
        text last_verify_error
        uuid updated_by FK
        timestamptz updated_at
    }

    case_whatsapp_drafts {
        uuid id PK
        uuid case_id FK
        uuid contact_id FK
        uuid updated_by FK
        text mode
        text body
        timestamptz updated_at
    }

    whatsapp_conversation_routes {
        uuid id PK
        text sender_phone_e164
        text business_phone_number_id
        uuid case_id FK
        uuid contact_id FK
        text route_source
        boolean active
    }

    whatsapp_webhook_events {
        bigserial id PK
        text dedup_key UK
        text event_type
        text provider_message_id
        text processing_status
    }

    teams ||--o{ cases : "team_id (RESTRICT)"
    users ||--o{ cases : "owner_id (RESTRICT)"
    users ||--o{ user_notification_reads : "user_id"
    users ||--o{ activity : "actor_id"
    cases o|--o{ duties : "case_id (SET NULL)"

    cases ||--o{ case_contacts : "case_id"
    cases ||--o{ case_blockers : "case_id"
    cases ||--o{ case_checkpoints : "case_id"
    case_checkpoints o|--o{ case_checkpoints : "depends_on_id"
    cases ||--o{ case_evidence : "case_id"
    case_evidence ||--o| case_evidence_files : "evidence_id"
    case_evidence ||--o{ case_evidence_revisions : "evidence_id"
    cases ||--o{ case_events : "case_id"
    case_contacts o|--o{ case_events : "contact_id"
    case_events ||--o{ case_event_revisions : "event_id"
    cases ||--o{ case_history : "case_id (RESTRICT)"

    cases o|--o{ case_whatsapp_messages : "case_id"
    case_contacts o|--o{ case_whatsapp_messages : "contact_id"
    case_whatsapp_messages o|--o{ case_whatsapp_messages : "retry_of_message_id"
    case_whatsapp_messages ||--o{ case_whatsapp_message_reads : "message_id"
    users ||--o{ case_whatsapp_message_reads : "user_id"
    users ||--o{ whatsapp_org_settings : "updated_by"
    cases ||--o{ case_whatsapp_drafts : "case_id"
    case_contacts ||--o{ case_whatsapp_drafts : "contact_id"
    users ||--o{ case_whatsapp_drafts : "updated_by"
    cases ||--o{ whatsapp_conversation_routes : "case_id"
    case_contacts o|--o{ whatsapp_conversation_routes : "contact_id"
```
*Figure 1: Focused Category C database schema distinguishing the 18 Category C tables (`cases`, `case_*`, `user_notification_reads`, `whatsapp_*`) from shared reference tables (`teams`, `users`, `activity`, `duties`).*

---

## 3. Detailed Table Definitions (Data Dictionary)

### 3.1 `cases` (Introduced V1; extended V3, V7)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique case identifier. |
| `number` | `TEXT` | UK | No | — | Sequential display number (`CAS-YYYY-XXXX`), length 1–40. |
| `team_id` | `UUID` | FK | No | — | Owning team -> `teams(id)` `ON DELETE RESTRICT`. |
| `owner_id` | `UUID` | FK | No | — | Assigned officer -> `users(id)` `ON DELETE RESTRICT`. |
| `title` | `TEXT` | — | No | — | Short operational summary (length 1–200). |
| `category` | `TEXT` | — | No | `''` | Category (`Inspection`, `Maintenance`, etc.). |
| `estate` | `TEXT` | — | No | `''` | Town Council estate name. |
| `block` | `TEXT` | — | No | `''` | Block identifier. |
| `location` | `TEXT` | — | No | `''` | Specific unit or site location (mapped as `unit` in API DTO). |
| `urgency` | `TEXT` | — | No | — | Priority tier (`critical`, `high`, `medium`, `low`). |
| `stage` | `TEXT` | — | No | `'open'` | Workflow stage (`open`, `in_progress`, `pending_external`, `ready_for_closure`, `closed`, `cancelled`). |
| `description` | `TEXT` | — | No | `''` | Detailed operational case description. |
| `deadline` | `TIMESTAMPTZ` | — | Yes | `NULL` | Response SLA cutoff timestamp. |
| `fictional` | `BOOLEAN` | — | No | `false` | Flags seeded development cases (`scripts/seed-cases.js`). |
| `created_at` | `TIMESTAMPTZ` | — | No | `now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | — | No | `now()` | Last mutation timestamp (updated alongside `version`). |
| `follow_up_due` | `TIMESTAMPTZ` | — | Yes | `NULL` | Follow-up deadline (V3). |
| `version` | `INT` | — | No | `1` | Optimistic concurrency revision counter incremented on writes (V3). |
| `created_by` | `UUID` | FK | Yes | `NULL` | Creator -> `users(id)` `ON DELETE SET NULL` (V3). |
| `client_request_id` | `UUID` | — | Yes | `NULL` | Client idempotency token for deduplicating `POST /cases` (V3). |
| `archived_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Timestamp when closed case was archived (V3). |
| `archived_by` | `UUID` | FK | Yes | `NULL` | Manager who archived -> `users(id)` `ON DELETE SET NULL` (V3). |
| `archive_reason` | `TEXT` | — | Yes | `NULL` | Mandatory justification recorded when archiving (V3). |
| `cancelled_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Timestamp when case was voided/cancelled (V7). |
| `cancelled_by` | `UUID` | FK | Yes | `NULL` | Manager who cancelled -> `users(id)` `ON DELETE SET NULL` (V7). |
| `cancel_reason` | `TEXT` | — | Yes | `NULL` | Mandatory cancellation justification (V7). |
| `pre_cancel_stage` | `TEXT` | — | Yes | `NULL` | Prior stage saved to allow accurate reinstatement (V7). |

- **Checks & Constraints:** `number` (`1..40`), `title` (`1..200`), `urgency IN ('critical', 'high', 'medium', 'low')`, `cases_stage_check` (`open`, `in_progress`, `pending_external`, `ready_for_closure`, `closed`, `cancelled`).
- **Indexes:** `cases_team (team_id)`, `cases_owner (owner_id)`, `cases_request_id_once UNIQUE (created_by, client_request_id) WHERE client_request_id IS NOT NULL`, `cases_archived (archived_at)`, `cases_cancelled (cancelled_at)`.

---

### 3.2 `case_blockers` (Introduced V1; extended V3)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique blocker identifier. |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` `ON DELETE CASCADE`. |
| `title` | `TEXT` | — | No | — | Description of holding impediment (length 1–200). |
| `responsible_party` | `TEXT` | — | No | `''` | Named contractor, agency, or team causing delay. |
| `party_type` | `TEXT` | — | No | `'internal'` | Party category (`resident`, `contractor`, `agency`, `internal`). |
| `due` | `TIMESTAMPTZ` | — | Yes | `NULL` | Expected clearance date. |
| `resolved` | `BOOLEAN` | — | No | `false` | Active (`false`) vs resolved (`true`) flag. |
| `recorded_at` | `TIMESTAMPTZ` | — | No | `now()` | Timestamp recorded. |
| `resolved_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Timestamp resolved (cleared if reopened). |
| `suggested_action` | `TEXT` | — | No | `''` | Optional recommended escalation or chase step (V3). |
| `resolution_note` | `TEXT` | — | No | `''` | Mandatory note supplied when resolving (V3). |
| `recorded_by` | `UUID` | FK | Yes | `NULL` | Officer who logged blocker -> `users(id)` `ON DELETE SET NULL` (V3). |
| `resolved_by` | `UUID` | FK | Yes | `NULL` | Officer who resolved -> `users(id)` `ON DELETE SET NULL` (V3). |
| `withdrawn_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Logical withdrawal timestamp (V3). |
| `withdrawn_by` | `UUID` | FK | Yes | `NULL` | Officer who withdrew -> `users(id)` `ON DELETE SET NULL` (V3). |
| `withdraw_reason` | `TEXT` | — | Yes | `NULL` | Mandatory reason for withdrawal (V3). |

- **Checks & Indexes:** `length(title) BETWEEN 1 AND 200`, `party_type IN ('resident', 'contractor', 'agency', 'internal')`; index `case_blockers_case (case_id)`.

---

### 3.3 `case_checkpoints` (Introduced V1; extended V3, V7)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique checkpoint identifier. |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` `ON DELETE CASCADE`. |
| `kind` | `TEXT` | — | No | — | Type (`inspection`, `resident`, `contractor`, `appointment`, `other`). |
| `title` | `TEXT` | — | No | — | Action step title (length 1–200). |
| `responsible_party` | `TEXT` | — | No | `''` | Accountable person or vendor for this step (V7). |
| `due` | `TIMESTAMPTZ` | — | Yes | `NULL` | Target deadline (`NULL` allowed). |
| `completed` | `BOOLEAN` | — | No | `false` | Completion state flag. |
| `completed_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Completion timestamp. |
| `required_for_closure` | `BOOLEAN` | — | No | `true` | Closure gate flag checked by `closureGaps()`. |
| `requires_manager` | `BOOLEAN` | — | No | `false` | Restricts completion sign-off to active managers. |
| `position` | `INT` | — | No | `0` | Display sort order within case checklist. |
| `depends_on_id` | `UUID` | FK | Yes | `NULL` | Self-referencing prerequisite -> `case_checkpoints(id)` `ON DELETE SET NULL` (V3). |
| `completion_notes` | `TEXT` | — | No | `''` | Mandatory findings for inspection/manager checkpoints (V3). |
| `completed_by` | `UUID` | FK | Yes | `NULL` | Completer -> `users(id)` `ON DELETE SET NULL` (V3). |
| `created_by` | `UUID` | FK | Yes | `NULL` | Creator -> `users(id)` `ON DELETE SET NULL` (V3). |
| `created_at` | `TIMESTAMPTZ` | — | No | `now()` | Creation timestamp (V3). |
| `withdrawn_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Logical withdrawal timestamp (V3). |
| `withdrawn_by` | `UUID` | FK | Yes | `NULL` | Officer/manager who withdrew -> `users(id)` `ON DELETE SET NULL` (V3). |
| `withdraw_reason` | `TEXT` | — | Yes | `NULL` | Mandatory withdrawal reason (V3). |

- **Checks & Indexes:** `case_checkpoints_no_self_dep CHECK (depends_on_id IS NULL OR depends_on_id <> id)`, `kind IN (...)`; index `case_checkpoints_case (case_id)`.

---

### 3.4 `case_evidence` (Introduced V1; extended V3, V7)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique evidence slot identifier. |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` `ON DELETE CASCADE`. |
| `title` | `TEXT` | — | No | — | Evidence requirement label (length 1–200). |
| `description` | `TEXT` | — | No | `''` | Contextual evidence instructions/notes (V3). |
| `file_name` | `TEXT` | — | Yes | `NULL` | Sanitised filename of active revision. |
| `type` | `TEXT` | — | No | `'Document'` | Classification (`Photo`, `Document`, `Report`, `Inspection Report`, `Completion Record`, `Resident Acknowledgement`). |
| `size` | `TEXT` | — | Yes | `NULL` | Human-readable formatted file size (e.g. `1.25 MB`). |
| `mime_type` | `TEXT` | — | Yes | `NULL` | Verified MIME type (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `text/plain`) (V3). |
| `size_bytes` | `INT` | — | Yes | `NULL` | Exact active attachment size in bytes (V3). |
| `status` | `TEXT` | — | No | `'missing'` | Verification lifecycle (`missing`, `pending_review`, `verified`, `rejected`) (V3). |
| `required_for_closure` | `BOOLEAN` | — | No | `true` | Closure gate flag (must be `verified` when `true`). |
| `current_revision` | `INT` | — | No | `1` | Active file revision number matching `case_evidence_revisions` (V7). |
| `uploaded_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Latest attachment upload timestamp. |
| `uploaded_by` | `TEXT` | — | Yes | `NULL` | Display label of latest uploader. |
| `uploaded_by_id` | `UUID` | FK | Yes | `NULL` | Uploader -> `users(id)` `ON DELETE SET NULL` (V3). |
| `verified_by` / `_by_id` / `_at` | `TEXT` / `UUID` / `TIMESTAMPTZ` | FK | Yes | `NULL` | Manager approval actor and timestamp (V1 / V3). |
| `rejected_by` / `_by_id` / `_at` / `rejection_reason` | `TEXT` / `UUID` / `TIMESTAMPTZ` / `TEXT` | FK | Yes | `NULL` | Manager rejection attribution and mandatory reason (V3). |
| `withdrawn_at` / `withdrawn_by` / `withdraw_reason` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes | `NULL` | Logical withdrawal state and justification (V3). |

- **Checks & Indexes:** `case_evidence_status_check CHECK (status IN ('missing', 'pending_review', 'verified', 'rejected'))`; index `case_evidence_case (case_id)`.

---

### 3.5 `case_evidence_files` (V3) & `case_evidence_revisions` (V7)

**`case_evidence_files`** stores the latest attachment payload (1-to-0..1 with `case_evidence`):
- `evidence_id UUID PK FK -> case_evidence(id) ON DELETE CASCADE`
- `content_type TEXT NOT NULL`
- `size_bytes INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880)` (strictly capped at 5 MB)
- `sha256 TEXT NOT NULL`, `data BYTEA NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

**`case_evidence_revisions`** retains full historical file payloads and verification outcomes when files are uploaded or replaced (1-to-N with `case_evidence`):

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique revision record ID. |
| `evidence_id` | `UUID` | FK | No | — | Parent evidence item -> `case_evidence(id)` `ON DELETE CASCADE`. |
| `revision_number` | `INT` | — | No | — | Monotonic version (`>= 1`); unique per `(evidence_id, revision_number)`. |
| `file_name` | `TEXT` | — | No | — | Sanitised attachment filename at that revision. |
| `size_label` | `TEXT` | — | No | `''` | Formatted file size label. |
| `content_type` | `TEXT` | — | No | — | Magic-byte verified MIME type. |
| `size_bytes` | `INT` | — | No | — | Exact byte count (`1..5242880`). |
| `sha256` | `TEXT` | — | No | — | SHA-256 content hash. |
| `data` | `BYTEA` | — | No | — | Raw immutable binary payload for that revision. |
| `uploaded_by` / `_id` / `_at` | `TEXT` / `UUID` / `TIMESTAMPTZ` | FK | Yes / No | `NULL` / `now()` | Uploader attribution (`uploaded_by_id -> users(id) ON DELETE SET NULL`). |
| `verification_status` | `TEXT` | — | No | `'pending_review'` | Snapshot outcome (`pending_review`, `verified`, `rejected`). |
| `verified_by` / `verified_at` | `TEXT` / `TIMESTAMPTZ` | — | Yes | `NULL` | Manager approval recorded against this revision. |
| `rejected_by` / `rejected_at` / `rejection_reason` | `TEXT` / `TIMESTAMPTZ` / `TEXT` | — | Yes | `NULL` | Manager rejection recorded against this revision. |
| `replace_reason` | `TEXT` | — | No | `''` | Mandatory justification when replacing previously verified evidence. |

- **Constraints & Indexes:** `UNIQUE (evidence_id, revision_number)`; index `case_evidence_revisions_ev (evidence_id, revision_number DESC)`.

---

### 3.6 `case_events` (V1; extended V3, V4, V7) & `case_event_revisions` (V7)

**`case_events`** stores timeline updates (system events & manual progress notes) and non-WhatsApp manual communication logs (`Phone`, `Email`, `In person`, etc.):

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PK | No | Auto | Monotonic event identifier. |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` `ON DELETE CASCADE`. |
| `at` | `TIMESTAMPTZ` | — | No | `now()` | Event creation timestamp. |
| `kind` | `TEXT` | — | No | — | Entry category (`'timeline'`, `'communication'`). |
| `type` | `TEXT` | — | No | `'update'` | Timeline subtype (`'reported'`, `'update'`, `'inspection'`, `'assigned'`, `'communication'`). |
| `title` | `TEXT` | — | No | `''` | Note or timeline heading. |
| `summary` | `TEXT` | — | No | — | Body text (`length(summary) BETWEEN 1 AND 2000`). |
| `category` | `TEXT` | — | No | `''` | Note classification category (V7). |
| `source` | `TEXT` | — | No | `''` | Provenance (e.g. `'Manual note'`, `'Case Action Centre'`). |
| `channel` | `TEXT` | — | Yes | `NULL` | Manual communication channel (`Phone`, `Email`, etc.). |
| `direction` | `TEXT` | — | Yes | `NULL` | `'inbound'` or `'outbound'`. |
| `party` | `TEXT` | — | Yes | `NULL` | Counterparty label for manual logs. |
| `contact_id` | `UUID` | FK | Yes | `NULL` | Optional link -> `case_contacts(id)` `ON DELETE SET NULL` (V4). |
| `outcome` | `TEXT` | — | Yes | `NULL` | Communication outcome (V3). |
| `follow_up_commitment` / `follow_up_due` | `TEXT` / `TIMESTAMPTZ` | — | Yes | `NULL` | Optional commitment description & target due date (V3). |
| `actor_id` / `actor_label` | `UUID` / `TEXT` | FK | Yes / No | `NULL` / `''` | Original author -> `users(id)` `ON DELETE SET NULL`. |
| `acknowledged_at` / `acknowledged_by` / `acknowledgement_note` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes | `NULL` | Added in V4 schema (`acknowledged_by -> users(id) ON DELETE SET NULL`). |
| `updated_at` / `updated_by` / `updated_by_label` / `edit_reason` | `TIMESTAMPTZ` / `UUID` / `TEXT` / `TEXT` | FK | Yes / No | `NULL` / `''` | Latest revision metadata (`updated_by -> users(id)`) (V7). |
| `revision_count` | `INT` | — | No | `1` | Total revision snapshots recorded (V7). |
| `withdrawn_at` / `withdrawn_by` / `withdrawn_by_label` / `withdraw_reason` | `TIMESTAMPTZ` / `UUID` / `TEXT` / `TEXT` | FK | Yes / No | `NULL` / `''` | Logical withdrawal / void attribution (V7). |

- **Indexes:** `case_events_case (case_id, at)`.

**`case_event_revisions`** (V7) snapshots historical `title`, `summary`, `category`, `channel`, `direction`, `party`, `outcome`, `follow_up_commitment`, `follow_up_due`, `edited_by`, `edited_by_label`, `edited_at`, and `edit_reason` linked by `event_id BIGINT NOT NULL REFERENCES case_events(id) ON DELETE CASCADE` with `UNIQUE (event_id, revision_number)` and index `case_event_revisions_ev (event_id, revision_number DESC)`.

---

### 3.7 `case_history` (V1 — Append-Only Immutable Audit) & `user_notification_reads` (V3)

**`case_history`:**

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PK | No | Auto | Monotonic audit log ID. |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` **`ON DELETE RESTRICT`** (blocks case deletion). |
| `at` | `TIMESTAMPTZ` | — | No | `now()` | Event timestamp. |
| `actor_id` | `UUID` | FK | Yes | `NULL` | Actor -> `users(id)` `ON DELETE SET NULL`. |
| `actor_label` | `TEXT` | — | No | `''` | Cached actor display name/email. |
| `action` | `TEXT` | — | No | — | Audit action code (e.g. `stage_changed`, `whatsapp_submitted`). |
| `field` | `TEXT` | — | Yes | `NULL` | Audited domain attribute or component label. |
| `before_value` | `TEXT` | — | Yes | `NULL` | Previous sanitized state (never stores private note text or message bodies). |
| `after_value` | `TEXT` | — | Yes | `NULL` | Resulting sanitized state. |
| `reason` | `TEXT` | — | Yes | `NULL` | Operational justification supplied by user/rule. |

- **Index:** `case_history_case (case_id, id)`.

**`user_notification_reads`** (V3): Composite primary key `(user_id UUID FK -> users(id) ON DELETE CASCADE, notification_key TEXT CHECK (length(1..200)))` with `read_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

---

### 3.8 `case_contacts` (Reconciled V1 -> V4 -> V7)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Unique contact identifier (promoted to PK in V4). |
| `case_id` | `UUID` | FK | No | — | Parent case -> `cases(id)` `ON DELETE CASCADE`. |
| `name` | `TEXT` | — | No | — | Contact name (length 1–120). |
| `contact_type` | `TEXT` | — | No | `'resident'` | `resident`, `contractor`, `agency` (V7), or `operational` (V4). |
| `role_label` | `TEXT` | — | No | `''` | Specific title/company label (V7). |
| `email` | `TEXT` | — | No | `''` | Contact email address (V7). |
| `preferred_channel` | `TEXT` | — | No | `'whatsapp'` | `whatsapp`, `phone`, `email`, or `in_person` (V7). |
| `preferred_language` | `TEXT` | — | No | `'en'` | `en`, `zh`, `ms`, or `ta` (V7). |
| `notes` | `TEXT` | — | No | `''` | Staff contact notes (V7). |
| `phone_e164` | `TEXT` | — | Yes | `NULL` | Validated E.164 phone matching `^\+[1-9][0-9]{7,14}$` (masked in list APIs). |
| `active` | `BOOLEAN` | — | No | `true` | Active status (`false` blocks outbound messaging and auto-routing) (V7). |
| `deactivated_at` / `deactivated_by` / `deactivation_reason` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes / No | `NULL` / `''` | Deactivation audit fields (`deactivated_by -> users(id)`) (V7). |
| `whatsapp_eligible` | `BOOLEAN` | — | No | `false` | True only when active, valid phone, `consent_status = 'granted'`, and not opted out. |
| `consent_status` | `TEXT` | — | No | `'unknown'` | `unknown`, `granted`, `declined`, `opted_out`. |
| `consent_recorded_at` / `_by` / `consent_note` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes / No | `NULL` / `''` | Consent provenance (`-> users(id)`). |
| `opted_out_at` / `opt_out_reason` | `TIMESTAMPTZ` / `TEXT` | — | Yes / No | `NULL` / `''` | Explicit opt-out audit state. |
| `created_by` / `created_at` / `updated_at` | `UUID` / `TIMESTAMPTZ` | FK | Yes / No | `NULL` / `now()` | Record timestamps and creator (`-> users(id)`). |

- **Unique & Indexes:** `case_contacts_case (case_id)`, `case_contacts_case_phone UNIQUE (case_id, phone_e164) WHERE phone_e164 IS NOT NULL`, `case_contacts_phone (phone_e164) WHERE phone_e164 IS NOT NULL`.

---

### 3.9 `case_whatsapp_messages` (Introduced V4; extended V7, V8, V9)

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Message row identifier. |
| `case_id` | `UUID` | FK | Yes | `NULL` | Linked case (`NULL` if unmatched) -> `cases(id)` `ON DELETE CASCADE`. |
| `contact_id` | `UUID` | FK | Yes | `NULL` | Linked contact -> `case_contacts(id)` `ON DELETE SET NULL`. |
| `direction` | `TEXT` | — | No | — | `'outbound'` or `'inbound'`. |
| `message_mode` | `TEXT` | — | No | `'freeform'` | `'freeform'`, `'template'`, or `'inbound'`. |
| `template_name` / `template_language` | `TEXT` | — | Yes | `NULL` | Meta template identifiers when `message_mode = 'template'`. |
| `body` | `TEXT` | — | No | — | Message text (`length(body) BETWEEN 1 AND 4096`). |
| `status` | `TEXT` | — | No | — | `sending`, `accepted`, `sent`, `delivered`, `read`, `failed`, `delivery_unknown`, `received`. |
| `match_status` | `TEXT` | — | No | `'matched'` | `matched`, `unmatched`, or `dismissed`. |
| `candidate_case_ids` | `UUID[]` | — | No | `'{}'` | Scoped candidate case IDs attached to unmatched messages. |
| `client_request_id` | `UUID` | — | Yes | `NULL` | Outbound idempotency key per `(case_id, client_request_id)`. |
| `retry_of_message_id` | `UUID` | FK | Yes | `NULL` | Self-reference -> `case_whatsapp_messages(id)` `ON DELETE SET NULL` (V7). |
| `provider_message_id` | `TEXT` | UK | Yes | `NULL` | Meta WhatsApp message ID (`wamid...`), unique where not null. |
| `sender_user_id` / `sender_label` | `UUID` / `TEXT` | FK | Yes / No | `NULL` / `''` | Employee sending outbound message (`-> users(id)`). |
| `sender_role` | `TEXT` | — | Yes | `NULL` | Employee role (`'manager'`, `'member'`, or `'admin'`) at time of send (V9). |
| `send_method` | `TEXT` | — | No | `'manual'` | `'manual'`, `'ai_assisted'`, `'retry'`, `'template'`, or `'inbound'` (V9; inbound unmatched fixed in V11). |
| `event_seq` | `BIGINT` | — | No | `nextval(...)` | Monotonic insertion sequence for deterministic same-second message ordering (V11). |
| `from_phone_e164` / `to_phone_e164` | `TEXT` | — | Yes | `NULL` | Canonical E.164 sender and recipient phones. |
| `business_phone_number_id` | `TEXT` | — | No | `'default'` | Receiving Meta Cloud API phone number ID for conversation grouping (V8). |
| `business_phone_e164` | `TEXT` | — | Yes | `NULL` | Canonical E.164 business display line from webhook metadata (V8). |
| `error_code` / `error_message` | `TEXT` | — | Yes | `NULL` | Sanitised Meta error details on failure/timeout. |
| `sent_at`, `delivered_at`, `read_at`, `failed_at`, `status_updated_at` | `TIMESTAMPTZ` | — | Yes / No | `NULL` / `now()` | Monotonic Meta lifecycle timestamps. |
| `staff_read_at` / `staff_read_by` | `TIMESTAMPTZ` / `UUID` | FK | Yes | `NULL` | Legacy global read columns retained for compatibility; V9 reads use `case_whatsapp_message_reads`. |
| `acknowledged_at` / `_by` / `acknowledgement_note` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes | `NULL` | Operational follow-up acknowledgement on inbound replies (`-> users(id)`). |
| `reconciled_at` / `_by` / `reconcile_note` | `TIMESTAMPTZ` / `UUID` / `TEXT` | FK | Yes | `NULL` | Manual resolution of `'sending'` / `'delivery_unknown'` submissions (`-> users(id)`). |
| `retain_until` / `created_at` | `TIMESTAMPTZ` | — | No | `now() + 180d` / `now()` | Retention horizon (`WHATSAPP_RETENTION_DAYS`) & message time. |

- **Indexes:** `case_wa_request_once UNIQUE (case_id, client_request_id) WHERE case_id IS NOT NULL AND client_request_id IS NOT NULL`, `case_wa_provider_msg_once UNIQUE (provider_message_id) WHERE provider_message_id IS NOT NULL`, `case_wa_case_created`, `case_wa_contact_created`, `case_wa_unmatched`, V8 `case_wa_unmatched_conv (from_phone_e164, business_phone_number_id, created_at DESC) WHERE match_status = 'unmatched'`, and V11 `case_whatsapp_messages_thread_order (case_id, contact_id, created_at DESC, event_seq DESC)`.
- **Constraints note:** `case_whatsapp_messages_sender_role_check` enforces `sender_role IS NULL OR sender_role IN ('manager', 'member', 'admin')`; `case_whatsapp_messages_send_method_check` enforces `('manual', 'ai_assisted', 'retry', 'template', 'inbound')`.
- **Database Trigger (V8 -> V9):** `trg_case_whatsapp_messages_notify AFTER INSERT OR UPDATE OF status, match_status, case_id, contact_id, acknowledged_at` executes `notify_whatsapp_sync()` (including `contactId` and `senderUserId` in V9).

---

### 3.10 `case_whatsapp_message_reads` (V9), `whatsapp_org_settings` (V9), `case_whatsapp_drafts` (V7), `whatsapp_conversation_routes` (V8), & `whatsapp_webhook_events` (V4)

1. **`case_whatsapp_message_reads`** (V9): `message_id UUID NOT NULL REFERENCES case_whatsapp_messages(id) ON DELETE CASCADE`, `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `read_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Enforces `PRIMARY KEY (message_id, user_id)` and index `case_wa_reads_user (user_id, message_id)`. Backfilled from existing `staff_read_by`/`staff_read_at` rows during V9 upgrade so per-employee unread tracking starts cleanly without losing history.
2. **`whatsapp_org_settings`** (V9): Singleton table (`id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default')`) storing non-secret company WhatsApp settings and diagnostics: `display_phone_number TEXT`, `business_display_name TEXT NOT NULL DEFAULT 'EM Services / Town Council Operations Desk'`, `ai_drafting_enabled BOOLEAN NOT NULL DEFAULT true`, `allow_customer_replies_only BOOLEAN NOT NULL DEFAULT true`, `last_verified_at TIMESTAMPTZ`, `last_verify_ok BOOLEAN`, `last_verify_error TEXT`, `updated_by UUID REFERENCES users(id) ON DELETE SET NULL`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Seeded with `'default'` row in V9.
3. **`case_whatsapp_drafts`** (V7): `id UUID PK`, `case_id UUID FK -> cases(id) ON DELETE CASCADE`, `contact_id UUID FK -> case_contacts(id) ON DELETE CASCADE`, `mode TEXT DEFAULT 'freeform' CHECK (mode IN ('freeform', 'template'))`, `template_name TEXT`, `template_language TEXT`, `template_variables JSONB DEFAULT '[]'`, `body TEXT DEFAULT ''`, `updated_by UUID FK -> users(id) ON DELETE CASCADE`, `updated_by_label TEXT`, `created_at`, `updated_at`. Enforces `UNIQUE (case_id, contact_id, updated_by)` and index `case_wa_drafts_case_user`.
4. **`whatsapp_conversation_routes`** (V8):

| Column | PostgreSQL Type | Key | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | No | `gen_random_uuid()` | Persistent route identifier. |
| `sender_phone_e164` | `TEXT` | UK | No | — | E.164 sender phone (`^\+[1-9][0-9]{7,14}$`), part 1 of unique pair. |
| `business_phone_number_id` | `TEXT` | UK | No | `'default'` | Receiving Meta line (`length 1..80`), part 2 of unique pair. |
| `business_phone_e164` | `TEXT` | — | Yes | `NULL` | Normalized business display phone. |
| `case_id` | `UUID` | FK | No | — | Designated active case -> `cases(id)` `ON DELETE CASCADE`. |
| `contact_id` | `UUID` | FK | Yes | `NULL` | Linked contact -> `case_contacts(id)` `ON DELETE SET NULL`. |
| `route_source` | `TEXT` | — | No | `'explicit'` | `explicit`, `unmatched_assigned`, or `rerouted`. |
| `assigned_by` / `assigned_by_label` | `UUID` / `TEXT` | FK | Yes / No | `NULL` / `''` | Designating officer -> `users(id)` `ON DELETE SET NULL`. |
| `reason` | `TEXT` | — | No | `''` | Recorded explanation for routing/rerouting. |
| `active` | `BOOLEAN` | — | No | `true` | Active route toggle (deactivated on opt-out or deactivation). |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | — | No | `now()` | Lifecycle timestamps. |

- **Constraints & Indexes (V8):** `UNIQUE (sender_phone_e164, business_phone_number_id)`, `wa_conv_routes_case (case_id) WHERE active = true`, `wa_conv_routes_sender (sender_phone_e164, business_phone_number_id) WHERE active = true`.

5. **`whatsapp_webhook_events`** (V4): `id BIGSERIAL PK`, `dedup_key TEXT UNIQUE NOT NULL (length 1..240)`, `event_type CHECK ('message', 'status', 'other')`, `provider_message_id`, `phone_number_id`, `business_account_id`, `event_timestamp TIMESTAMPTZ`, `processing_status CHECK ('processed', 'unmatched', 'ignored', 'out_of_order')`, `detail_code`, `received_at TIMESTAMPTZ DEFAULT now()`. Indexed on `wa_webhook_received (received_at DESC)`.

*(Item numbering corrected: items 1–4 above cover `case_whatsapp_message_reads`, `whatsapp_org_settings`, `case_whatsapp_drafts`, and `whatsapp_conversation_routes`.)*

### 3.11 Shared Tables Referenced by Category C

- **`users` (`db.js`):** Entra `(tenant_id, object_id)` identity, `role` (`admin` / `manager` / `member`), `status` (`pending` / `active` / `disabled`). Referenced by `cases.owner_id`, actor columns, `case_whatsapp_message_reads`, `case_whatsapp_drafts`, and `whatsapp_org_settings`.
- **`teams` (`db.js`):** Team units referenced by `cases.team_id` (`ON DELETE RESTRICT`).
- **`activity` (`db.js`):** Append-only system governance log receiving redacted `case_*`, `case_whatsapp_draft_saved`/`case_whatsapp_draft_discarded` (`{ caseId, contactType }` metadata only — zero draft text or PII), and `whatsapp_settings_*` / `whatsapp_connection_checked` metadata events alongside `case_history`.
- **`duties` (`dutySchema.js`), `duty_assignments`, & `duty_progress`:** Category B planning tables storing optional V5/V10 link `duties.case_id UUID REFERENCES cases(id) ON DELETE SET NULL`; hydrated read-only by `cases.js` (`linkedDuties`, `integrations.tasksApi = true`) under manager/officer RBAC without duplicating task storage in Category C.
- **`case_email_intake` & `case_email_intake_audit` (`db.js`, V6):** Pending Power Automate email intake queue scoped to `teams(id)` feeding future Category C intake triage ([handover](../category-b/case-action-centre-email-handover.md)).

---

## 4. Category C Database Design Decisions

1. **Restricted Deletion & Soft Removal States:** `case_history.case_id` (`ON DELETE RESTRICT`) prevents physically deleting cases with audit logs. Operational errors use soft state columns (`cancelled_at`, `archived_at`, `withdrawn_at`, `active = false`) instead of `DELETE`, preserving historical messages, contacts, and notes for statutory accountability.
2. **Immutable Revisions (`case_evidence_revisions`, `case_event_revisions`):** Replaced evidence uploads and edited notes/manual communication logs append immutable versioned snapshots while updating the active pointer, preventing silent tampering with verified documents or officer records.
3. **Outbox-Style Send Pattern & Idempotency:** Outbound WhatsApp records are inserted in PostgreSQL (`status = 'sending'`) with unique `(case_id, client_request_id)` *before* making the external HTTP request to Meta, preventing double-sending during timeouts and capturing exact `provider_message_id`, `sender_role`, `send_method`, and `retry_of_message_id` lineage.
4. **Cross-Process Live Notification & Shared Collaboration Without Polling Overhead:** `notify_whatsapp_sync()` sends lightweight case/contact/sender UUIDs via `pg_notify` rather than phone numbers or message bodies, enabling `whatsappStream.js` to enforce per-user case scope before broadcasting SSE updates, while `case_whatsapp_message_reads` keeps unread counts independent per employee across shared manager/officer conversations.

---

## 5. Complete Shared Database Migration History (V1–V14)

| Version | Migration Name | Owner / Module | Objects Introduced / Modified | Code & Deployment Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| `1` | `case_action_centre_v1` | Category C (`CASE_SCHEMA`) | `cases`, `case_contacts`, `case_blockers`, `case_checkpoints`, `case_evidence`, `case_events`, `case_history` | Registered in `db.js`; verified locally & on Railway Postgres. |
| `2` | `activity_event_idempotency` | Shared Identity | `activity.event_id`, `activity_event_once` unique index | Registered in `db.js`; verified locally & on Railway Postgres. |
| `3` | `case_action_centre_v2_crud` | Category C (`CASE_SCHEMA_V2`) | `case_evidence_files`, `user_notification_reads`, case/blocker/checkpoint/evidence archive & withdrawal columns | Registered in `db.js`; verified locally & on Railway Postgres. |
| `4` | `whatsapp_communication_intelligence` | Category C (`CASE_SCHEMA_V4`) | `case_contacts.id` PK promotion + consent/phone columns, `case_whatsapp_messages`, `whatsapp_webhook_events` | Registered in `db.js`; verified locally & on Railway Postgres. |
| `5` | `planning_duty_case_link` | Team — Category B Planning | Nullable `duties.case_id` FK (`ON DELETE SET NULL`) + `duties_case_id` index | Reconciled in `db.js`; verified locally & on Railway Postgres. |
| `6` | `case_email_intake_foundation` | Team — Email Intake | `case_email_intake`, `case_email_intake_audit` | Reconciled in `db.js`; verified locally & on Railway Postgres. |
| `7` | `case_action_centre_v3_complete_crud` | Category C (`CASE_SCHEMA_V7`) | `cases.cancelled_*`, `case_evidence_revisions`, `case_event_revisions`, `case_whatsapp_drafts`, `case_contacts.active`/channels, `retry_of_message_id` | Registered in `db.js`; verified locally & on Railway Postgres. |
| `8` | `whatsapp_persistent_conversation_routing` | Category C (`CASE_SCHEMA_V8`) | `business_phone_number_id`, `business_phone_e164`, `whatsapp_conversation_routes`, `notify_whatsapp_sync()` trigger | Registered in `db.js`; verified locally & on Railway Postgres. |
| `9` | `whatsapp_shared_collaboration_v9` | Category C (`CASE_SCHEMA_V9`) | `case_whatsapp_messages.sender_role` & `send_method`, `case_whatsapp_message_reads`, `whatsapp_org_settings`, `notify_whatsapp_sync()` update | Registered in `db.js`; verified locally & on Railway Postgres. |
| `10` | `planning_duty_case_link_repair` | Team / Category B & C (`PLANNING_DUTY_CASE_LINK_SQL`) | Idempotent repair of `duties.case_id` and `duties_case_id` index in `current_schema()` | Registered in `db.js`; verified on isolated Postgres 18 & Railway Postgres. |
| `11` | `whatsapp_message_ordering_and_attribution_v11` | Category C (`CASE_SCHEMA_V11`) | `case_whatsapp_messages.event_seq`, `case_whatsapp_messages_thread_order` index, and scoped `send_method = 'inbound'` repair for Meta inbound rows | Registered in `db.js`; verified on isolated Postgres 18 & Railway Postgres. |
| `12` | `planning_email_imports` | Category B (`EMAIL_PLANNING_SCHEMA`) | `planning_email_imports`, `planning_email_import_sources` | Merged in PR #40 (`f156e7c`); verified on isolated Postgres 18 & applied on Railway Postgres. |
| `13` | `planning_email_duplicate_review` | Category B | `planning_email_imports.duplicate_review` JSONB column | Merged in PR #40 (`f156e7c`); verified on isolated Postgres 18 & applied on Railway Postgres. |
| `14` | `planning_progress_travel_snapshot` | Category B | `duty_progress.travel` JSONB column + `duty_progress_travel_snapshot` check constraint | Merged in PR #40 (`f156e7c`); verified on isolated Postgres 18 & applied on Railway Postgres. |
