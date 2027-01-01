# SyncAI Entity Relationship Diagram (ERD)

**Project:** SyncAI — EM Services 12i Smart Work Planner  
**Team:** Team 24  
**Scope:** Authoritative Group Database ER Model (All Integrated Domains)  
**Baseline:** `origin/main` at `f156e7c` (PR #40) + validated directly against isolated PostgreSQL 18 (`migrate()` + `verifySchema()`)

---

## 1. Schema Discovery & Reconciled Final State

Inspecting [`server/src/db.js`](../../../server/src/db.js), [`server/src/dutySchema.js`](../../../server/src/dutySchema.js), [`server/src/cases.js`](../../../server/src/cases.js), [`server/src/emailIntake.js`](../../../server/src/emailIntake.js), and [`server/src/emailPlanning.js`](../../../server/src/emailPlanning.js), and extracting the live catalog from an isolated migrated PostgreSQL 18 database confirms a single shared **PostgreSQL** schema containing **34 tables** (**33 application tables** across five domains plus **1 migration ledger table**, `schema_migrations`), **96 indexes**, and **2 triggers** (`trg_case_whatsapp_messages_notify` on `INSERT` and `UPDATE`).

Reconciling baseline DDL (`SCHEMA` + `DUTY_SCHEMA`) across additive migrations **V1–V14** establishes the implemented final state:

- **`case_contacts` PK & contact types (V1 -> V4 -> V7):** V4 (`CASE_SCHEMA_V4`) replaced V1's `case_id` PK with `id UUID PRIMARY KEY` and added partial unique index `case_contacts_case_phone (case_id, phone_e164) WHERE phone_e164 IS NOT NULL`, enabling 1-to-many contacts per case. V7 added `'agency'`, soft deactivation (`active`, `deactivated_at`, `deactivated_by`, `deactivation_reason`), and channel/language preferences.
- **`case_evidence.status` & immutable revisions (V1 -> V3 -> V7):** V3 expanded status to `('missing', 'pending_review', 'verified', 'rejected')` and added `case_evidence_files`. V7 added `current_revision` and `case_evidence_revisions`.
- **`cases.stage` cancellation support (V1 -> V7):** V7 expanded `stage` to include `'cancelled'` alongside `cancelled_at`, `cancelled_by`, `cancel_reason`, and `pre_cancel_stage`.
- **`case_events` revisions & logical withdrawal (V1 -> V3 -> V4 -> V7):** V3 added outcome/follow-up columns; V4 added `contact_id` and acknowledgement columns; V7 added `revision_count`, edit/withdrawal columns, and `case_event_revisions`.
- **`duties.case_id` cross-domain link (V5, V10):** V5 added nullable `duties.case_id REFERENCES cases (id) ON DELETE SET NULL` and partial index `duties_case_id`; V10 (`planning_duty_case_link_repair`) idempotently ensures both exist.
- **Email intake foundation (V6):** Added `case_email_intake` (`UNIQUE (source_mailbox, message_id)`) and `case_email_intake_audit` for Power Automate case intake.
- **WhatsApp routing, shared collaboration & thread ordering (V8, V9, V11):** V8 added `business_phone_number_id` (default `'default'`), `business_phone_e164`, `whatsapp_conversation_routes` (`UNIQUE (sender_phone_e164, business_phone_number_id)`), and `notify_whatsapp_sync()`. V9 added `sender_role`/`send_method`, `case_whatsapp_message_reads` (`PRIMARY KEY (message_id, user_id)`), singleton `whatsapp_org_settings` (`id = 'default'`), and expanded `notify_whatsapp_sync()`. V11 added `case_whatsapp_messages.event_seq` (`BIGSERIAL`-backed sequence) and `case_whatsapp_messages_thread_order` index.
- **`schedule_entries` segment uniqueness (`DUTY_SCHEMA`):** Enforces unique index `schedule_entries_draft_segment (draft_id, assignment_id, segment_index)` and partial index `schedule_entries_active_assignment`; travel intervals sit inside `details` JSONB.
- **Email-to-Smart-Planning & duplicate review (V12, V13):** V12 added `planning_email_imports` (recording the officer's submitted To Do `list_id`/`task_id`, `source_version`, SHA-256 `message_hash`, reviewed JSONB duty, and matched synthetic `source_facts`) and `planning_email_import_sources` (mapping composite `(source_user_id, list_id, task_id)` to `(import_id, source_user_id)`). V13 added `planning_email_imports.duplicate_review` (`JSONB NOT NULL DEFAULT '{}'`). External **Outlook Calendar events** and **non-imported Microsoft To Do tasks** stay transient in browser/Graph API calls and are **not stored in PostgreSQL**.
- **Travel snapshots on recorded progress (V14):** Added `duty_progress.travel` (`JSONB`) with check constraint `duty_progress_travel_snapshot`.

---

## 2. Complete System-Wide Entity Relationship Diagram (34 Tables)

```mermaid
erDiagram
    users {
        uuid id PK
        text tenant_id UK
        text object_id UK
        text email
        text display_name
        text role
        text status
        timestamptz created_at
        timestamptz updated_at
        timestamptz last_active_at
    }

    teams {
        uuid id PK
        text name UK
        timestamptz created_at
        uuid created_by FK
    }

    team_memberships {
        uuid team_id PK,FK
        uuid user_id PK,FK
        text kind
        timestamptz added_at
    }

    activity {
        bigserial id PK
        timestamptz at
        uuid actor_id FK
        text action
        uuid target_id FK
        jsonb details
        uuid event_id
    }

    schema_migrations {
        int version PK
        text name
        timestamptz applied_at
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
        boolean fictional
        int version
        timestamptz archived_at
        text archive_reason
        timestamptz cancelled_at
        text cancel_reason
        timestamptz created_at
        timestamptz updated_at
    }

    case_contacts {
        uuid id PK
        uuid case_id FK
        text name
        text contact_type
        text role_label
        text email
        text preferred_channel
        text preferred_language
        text notes
        text phone_e164
        boolean active
        timestamptz deactivated_at
        uuid deactivated_by FK
        text deactivation_reason
        boolean whatsapp_eligible
        text consent_status
        timestamptz consent_recorded_at
        uuid consent_recorded_by FK
        text consent_note
        timestamptz opted_out_at
        text opt_out_reason
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    case_blockers {
        uuid id PK
        uuid case_id FK
        text title
        text responsible_party
        text party_type
        timestamptz due
        boolean resolved
        timestamptz recorded_at
        uuid recorded_by FK
        timestamptz resolved_at
        uuid resolved_by FK
        text suggested_action
        text resolution_note
        timestamptz withdrawn_at
        uuid withdrawn_by FK
        text withdraw_reason
    }

    case_checkpoints {
        uuid id PK
        uuid case_id FK
        uuid depends_on_id FK
        text kind
        text title
        text responsible_party
        timestamptz due
        boolean completed
        timestamptz completed_at
        uuid completed_by FK
        text completion_notes
        boolean required_for_closure
        boolean requires_manager
        int position
        uuid created_by FK
        timestamptz created_at
        timestamptz withdrawn_at
        uuid withdrawn_by FK
        text withdraw_reason
    }

    case_evidence {
        uuid id PK
        uuid case_id FK
        text title
        text description
        text file_name
        text type
        text size
        text mime_type
        int size_bytes
        text status
        boolean required_for_closure
        int current_revision
        timestamptz uploaded_at
        text uploaded_by
        uuid uploaded_by_id FK
        text verified_by
        uuid verified_by_id FK
        timestamptz verified_at
        text rejected_by
        uuid rejected_by_id FK
        timestamptz rejected_at
        text rejection_reason
        timestamptz withdrawn_at
        uuid withdrawn_by FK
        text withdraw_reason
    }

    case_evidence_files {
        uuid evidence_id PK,FK
        text content_type
        int size_bytes
        text sha256
        bytea data
        timestamptz created_at
    }

    case_evidence_revisions {
        uuid id PK
        uuid evidence_id FK
        int revision_number
        text file_name
        text size_label
        text content_type
        int size_bytes
        text sha256
        bytea data
        text uploaded_by
        uuid uploaded_by_id FK
        timestamptz uploaded_at
        text verification_status
        text verified_by
        timestamptz verified_at
        text rejected_by
        timestamptz rejected_at
        text rejection_reason
        text replace_reason
    }

    case_events {
        bigserial id PK
        uuid case_id FK
        uuid contact_id FK
        timestamptz at
        text kind
        text type
        text title
        text summary
        text category
        text source
        text channel
        text direction
        text party
        text outcome
        text follow_up_commitment
        timestamptz follow_up_due
        uuid actor_id FK
        text actor_label
        timestamptz acknowledged_at
        uuid acknowledged_by FK
        text acknowledgement_note
        timestamptz updated_at
        uuid updated_by FK
        text updated_by_label
        text edit_reason
        int revision_count
        timestamptz withdrawn_at
        uuid withdrawn_by FK
        text withdrawn_by_label
        text withdraw_reason
    }

    case_event_revisions {
        bigserial id PK
        bigint event_id FK
        int revision_number
        text title
        text summary
        text category
        text channel
        text direction
        text party
        text outcome
        text follow_up_commitment
        timestamptz follow_up_due
        uuid edited_by FK
        text edited_by_label
        timestamptz edited_at
        text edit_reason
    }

    case_history {
        bigserial id PK
        uuid case_id FK
        timestamptz at
        uuid actor_id FK
        text actor_label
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
        bigint event_seq "V11 ordering sequence"
        uuid staff_read_by FK
        uuid acknowledged_by FK
        uuid reconciled_by FK
        text direction
        text message_mode
        text template_name
        text template_language
        text body
        text status
        text match_status
        uuid_array candidate_case_ids
        uuid client_request_id
        text provider_message_id UK
        text sender_label
        text from_phone_e164
        text to_phone_e164
        text business_phone_number_id
        text business_phone_e164
        text error_code
        text error_message
        timestamptz sent_at
        timestamptz delivered_at
        timestamptz read_at
        timestamptz failed_at
        timestamptz status_updated_at
        timestamptz staff_read_at
        timestamptz acknowledged_at
        text acknowledgement_note
        timestamptz reconciled_at
        text reconcile_note
        timestamptz retain_until
        timestamptz created_at
    }

    case_whatsapp_drafts {
        uuid id PK
        uuid case_id FK
        uuid contact_id FK
        uuid updated_by FK
        text mode
        text template_name
        text template_language
        jsonb template_variables
        text body
        text updated_by_label
        timestamptz created_at
        timestamptz updated_at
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

    whatsapp_conversation_routes {
        uuid id PK
        text sender_phone_e164 UK
        text business_phone_number_id UK
        text business_phone_e164
        uuid case_id FK
        uuid contact_id FK
        uuid assigned_by FK
        text route_source
        text assigned_by_label
        text reason
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }

    whatsapp_webhook_events {
        bigserial id PK
        text dedup_key UK
        text event_type
        text provider_message_id
        text phone_number_id
        text business_account_id
        timestamptz event_timestamp
        text processing_status
        text detail_code
        timestamptz received_at
    }

    duties {
        uuid id PK
        uuid case_id FK
        text title
        text description
        text category
        int duration_minutes
        timestamptz deadline
        timestamptz sla_due
        text manual_priority
        boolean requires_focus
        boolean field_visit
        int travel_minutes
        int min_segment_minutes
        text ai_fixture
        text location
        boolean share_location
        jsonb priority_factors
        text remarks
        timestamptz created_at
    }

    duty_assignments {
        uuid id PK
        uuid duty_id UK,FK
        uuid team_id FK
        uuid officer_id FK
        uuid assigned_by FK
        text type
        timestamptz start_at
        timestamptz end_at
        tstzrange appointment_window
        boolean requires_outlook
        timestamptz cancelled_at
        int revision
        timestamptz updated_at
    }

    duty_assignment_history {
        bigserial id PK
        uuid assignment_id UK,FK
        uuid actor_id FK
        uuid officer_id FK
        uuid previous_officer_id FK
        text action
        int revision UK
        jsonb details
        timestamptz changed_at
    }

    schedule_preferences {
        uuid officer_id PK,FK
        jsonb preferences
        timestamptz updated_at
    }

    planning_exceptions {
        uuid id PK
        uuid officer_id FK
        text kind
        date local_date
        timestamptz start_at
        timestamptz end_at
        int revision
    }

    schedule_drafts {
        uuid id PK
        uuid officer_id FK
        text mode
        date selected_date
        text status
        text inputs
        jsonb summary
        int edit_revision
        timestamptz created_at
        timestamptz resolved_at
    }

    schedule_entries {
        uuid id PK
        uuid draft_id FK
        uuid assignment_id FK
        int segment_index
        timestamptz start_at
        timestamptz end_at
        jsonb details
        boolean active
        boolean omitted
    }

    duty_progress {
        uuid id PK
        uuid assignment_id FK
        uuid entry_id UK,FK
        int assignment_revision
        uuid actor_id FK
        text title
        timestamptz start_at
        timestamptz end_at
        int planned_minutes
        int completed_minutes
        timestamptz recorded_at
        jsonb travel "V14 check duty_progress_travel_snapshot"
    }

    planning_email_imports {
        uuid id PK
        uuid source_user_id FK
        uuid team_id FK
        text list_id UK
        text task_id UK
        text message_hash UK
        text source_version
        jsonb reviewed
        jsonb source_facts
        uuid assignment_id UK,FK
        timestamptz submitted_at
        timestamptz approved_at
        uuid approved_by FK
        jsonb duplicate_review "V13"
    }

    planning_email_import_sources {
        uuid source_user_id PK,FK
        text list_id PK
        text task_id PK
        text source_version
        uuid import_id FK
    }

    case_email_intake {
        uuid id PK
        text source_mailbox UK
        text message_id UK
        text subject
        text body_text
        timestamptz received_at
        text sender_address
        text conversation_id
        uuid team_id FK
        jsonb extraction
        timestamptz created_at
    }

    case_email_intake_audit {
        bigint id PK
        uuid intake_id FK
        text action
        uuid actor_id FK
        timestamptz at
    }

    users ||--o{ teams : "creates"
    users ||--o{ team_memberships : "holds"
    teams ||--o{ team_memberships : "contains"
    users ||--o{ activity : "acts or targets"
    users ||--o{ user_notification_reads : "acknowledges"
    users ||--o{ case_whatsapp_message_reads : "reads individually"
    users ||--o{ whatsapp_org_settings : "configures"

    teams ||--o{ cases : "owns"
    users ||--o{ cases : "assigned/created/archived/cancelled"
    cases ||--o{ case_contacts : "tracks"
    cases ||--o{ case_blockers : "has"
    cases ||--o{ case_checkpoints : "tracks"
    case_checkpoints o|--o{ case_checkpoints : "depends_on"
    cases ||--o{ case_evidence : "requires"
    case_evidence ||--o| case_evidence_files : "stores active bytes"
    case_evidence ||--o{ case_evidence_revisions : "versions"
    cases ||--o{ case_events : "records"
    case_contacts o|--o{ case_events : "linked communication"
    case_events ||--o{ case_event_revisions : "versions"
    cases ||--o{ case_history : "audits (RESTRICT)"

    cases o|--o{ case_whatsapp_messages : "threads"
    case_contacts o|--o{ case_whatsapp_messages : "participant"
    case_whatsapp_messages o|--o{ case_whatsapp_messages : "retry_of"
    case_whatsapp_messages ||--o{ case_whatsapp_message_reads : "tracks per-user reads"
    cases ||--o{ case_whatsapp_drafts : "holds draft"
    case_contacts ||--o{ case_whatsapp_drafts : "for contact"
    users ||--o{ case_whatsapp_drafts : "authored by"
    cases ||--o{ whatsapp_conversation_routes : "designated inbound route"
    case_contacts o|--o{ whatsapp_conversation_routes : "routed contact"

    cases o|--o{ duties : "links work item (V5)"
    duties ||--o| duty_assignments : "assigned as"
    teams o|--o{ duty_assignments : "scoped to"
    users ||--o{ duty_assignments : "officer / assigner"
    duty_assignments ||--o{ duty_assignment_history : "audits revisions"
    users ||--o{ duty_assignment_history : "actor_id, officer_id, previous_officer_id"
    users ||--o| schedule_preferences : "configures"
    users ||--o{ planning_exceptions : "declares"
    users ||--o{ schedule_drafts : "generates"
    schedule_drafts ||--o{ schedule_entries : "places"
    duty_assignments ||--o{ schedule_entries : "scheduled across"
    duty_assignments ||--o{ duty_progress : "records progress"
    schedule_entries o|--o| duty_progress : "tracked by entry"
    users ||--o{ duty_progress : "actor_id"

    users ||--o{ planning_email_imports : "source_user_id"
    users o|--o{ planning_email_imports : "approved_by"
    teams o|--o{ planning_email_imports : "team_id (SET NULL)"
    duty_assignments o|--o| planning_email_imports : "assignment_id (unique)"
    planning_email_imports ||--o{ planning_email_import_sources : "(import_id, source_user_id)"

    teams o|--o{ case_email_intake : "routes mail"
    case_email_intake ||--o{ case_email_intake_audit : "logs receipt/open"
    users o|--o{ case_email_intake_audit : "reviews"
```
*Figure 1: Complete system-wide SyncAI PostgreSQL Entity Relationship Diagram (all 34 tables across Identity, Case Action Centre, WhatsApp Communications, Smart Planning, Email Intake, and Schema Migrations).*

---

## 3. Relationship Summary Table

| Parent Table | Child Table | Foreign Key Column | On Delete Action | Cardinality | Relationship Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `users` | `teams` | `created_by` | `SET NULL` | 1 : 0..N | Tracks which administrator created each team. |
| `teams`, `users` | `team_memberships` | `team_id`, `user_id` | `CASCADE` | N : M (Junction) | Places managers on teams and restricts each member to at most one team (`one_team_per_member`). |
| `users` | `activity` | `actor_id`, `target_id` | `SET NULL` | 1 : 0..N | Records immutable system governance, session, AI guardrail, and case metadata events. |
| `users` | `user_notification_reads` | `user_id` | `CASCADE` | 1 : 0..N | Persists dismissed/read alert keys per officer. |
| `teams` | `cases` | `team_id` | `RESTRICT` | 1 : 0..N | Isolates operational cases to owning Town Council team (stops deleting teams with cases). |
| `users` | `cases` | `owner_id` / `created_by`, `archived_by`, `cancelled_by` | `RESTRICT` (`owner_id`) / `SET NULL` | 1 : 0..N | Assigns responsible officer and captures lifecycle actors. |
| `cases` | `case_contacts` | `case_id` | `CASCADE` | 1 : 0..N | Associates residents, contractors, agencies, and operational contacts with a case. |
| `cases` | `case_blockers` | `case_id` | `CASCADE` | 1 : 0..N | Captures active, resolved, or withdrawn external/internal holds affecting case stage. |
| `cases` | `case_checkpoints` | `case_id` | `CASCADE` | 1 : 0..N | Defines inspections, callbacks, contractor steps, appointments, and closure sign-offs. |
| `case_checkpoints` | `case_checkpoints` | `depends_on_id` | `SET NULL` | 0..1 : 0..N | Models acyclic prerequisite order between checkpoints within the same case. |
| `cases` | `case_evidence` | `case_id` | `CASCADE` | 1 : 0..N | Tracks required/supporting documents and review status (`missing` -> `pending_review` -> `verified`/`rejected`). |
| `case_evidence` | `case_evidence_files` | `evidence_id` (PK) | `CASCADE` | 1 : 0..1 | Stores the current binary attachment (`BYTEA`, <= 5 MB) separately from list metadata. |
| `case_evidence` | `case_evidence_revisions` | `evidence_id` | `CASCADE` | 1 : 0..N | Preserves immutable binary revisions (`revision_number`) when verified or rejected evidence is replaced. |
| `cases` | `case_events` | `case_id` | `CASCADE` | 1 : 0..N | Stores manual progress notes (`timeline`) and logged non-WhatsApp calls/emails (`communication`). |
| `case_contacts` | `case_events` | `contact_id` | `SET NULL` | 0..1 : 0..N | Optionally links manual communication logs to a case contact. |
| `case_events` | `case_event_revisions` | `event_id` | `CASCADE` | 1 : 0..N | Preserves prior note or manual communication text whenever an officer/manager edits an entry. |
| `cases` | `case_history` | `case_id` | `RESTRICT` | 1 : 0..N | Enforces append-only case auditability (`RESTRICT` prevents deleting any case with audit records). |
| `cases`, `case_contacts` | `case_whatsapp_messages` | `case_id` (`CASCADE`), `contact_id` (`SET NULL`) | `CASCADE` / `SET NULL` | 0..1 : 0..N | Stores outbound/inbound WhatsApp messages (nullable FKs while quarantined as `unmatched`). |
| `case_whatsapp_messages` | `case_whatsapp_messages` | `retry_of_message_id` | `SET NULL` | 0..1 : 0..N | Links a manual retry attempt to the failed original message so retries stay safe and bounded. |
| `case_whatsapp_messages`, `users` | `case_whatsapp_message_reads` | `message_id`, `user_id` | `CASCADE` | N : M (Junction) | Tracks individual employee read timestamps without erasing other team members' unread alerts (V9). |
| `cases`, `case_contacts`, `users` | `case_whatsapp_drafts` | `case_id`, `contact_id`, `updated_by` | `CASCADE` | N : 1..1 | Stores at most one private unsent composer draft per employee, contact, and case. |
| `cases`, `case_contacts` | `whatsapp_conversation_routes` | `case_id` (`CASCADE`), `contact_id` (`SET NULL`) | `CASCADE` / `SET NULL` | 1 : 0..N | Persists explicit `(sender_phone_e164, business_phone_number_id)` -> `case_id` routing across shared phone numbers. |
| `users` | `whatsapp_org_settings` | `updated_by` | `SET NULL` | 1 : 0..1 | Singleton company WhatsApp configuration (`id = 'default'`) and admin connection check audit timestamps (V9). |
| `cases` | `duties` | `case_id` (V5) | `SET NULL` | 0..1 : 0..N | Optionally links a scheduled field duty directly to an operational case. |
| `duties` | `duty_assignments` | `duty_id` (UK) | Default (`NO ACTION`) | 1 : 0..1 | Assigns each duty to an officer, team, fixed/flexible mode, and Outlook window (app creates both in one transaction). |
| `teams`, `users` | `duty_assignments` | `team_id` (`SET NULL`), `officer_id`/`assigned_by` | `SET NULL` / `NO ACTION` | 1 : 0..N | Assigns duties within team governance boundaries. |
| `duty_assignments`, `users` | `duty_assignment_history` | `assignment_id`, `actor_id`, `officer_id`, `previous_officer_id` | Default (`NO ACTION`) | 1 : 0..N | Append-only audit of creation, updates, Planning AI approvals, and cancellations. |
| `users` | `schedule_preferences`, `planning_exceptions`, `schedule_drafts` | `officer_id` | Default (`NO ACTION`) | 1 : 0..1 / 0..N | Stores per-officer working hours, unavailable exceptions, and active/accepted schedule drafts. |
| `schedule_drafts`, `duty_assignments` | `schedule_entries` | `draft_id`, `assignment_id` | Default (`NO ACTION`) | 1 : 0..N | Maps time-blocked segments inside a draft (travel intervals stored inside `details.travel` JSONB; unique index `schedule_entries_draft_segment`). |
| `duty_assignments`, `schedule_entries`, `users` | `duty_progress` | `assignment_id`, `entry_id` (UK), `actor_id` | Default (`NO ACTION`) | 1 : 0..N | Records elapsed completed minutes tied to assignment revision, segment/fixed booking, and V14 `travel` JSONB snapshot. |
| `users` | `planning_email_imports` | `source_user_id`; `approved_by` | Default (`NO ACTION`) | 1 : 0..N; 0..1 : 0..N | Tracks the submitting officer and the approving manager for email-derived duty requests (V12–V13). |
| `teams` | `planning_email_imports` | `team_id` | `SET NULL` | 0..1 : 0..N | Scopes pending email duty requests to the team whose managers review them. |
| `duty_assignments` | `planning_email_imports` | `assignment_id` (UK) | Default (`NO ACTION`) | 0..1 : 0..1 | Set on manager approval to link the created `duty_assignments` record. |
| `planning_email_imports` | `planning_email_import_sources` | `(import_id, source_user_id)` -> `(id, source_user_id)` | Default (`NO ACTION`) | 1 : 0..N | Stores To Do `(list_id, task_id)` source aliases deduplicated onto one email import request (`source_user_id, list_id, task_id` PK). |
| `teams` | `case_email_intake` | `team_id` | `SET NULL` | 0..1 : 0..N | Stores Power Automate complaint emails scoped to mapped teams (`NULL` goes to triage managers). |
| `case_email_intake`, `users` | `case_email_intake_audit` | `intake_id` (`CASCADE`), `actor_id` (`SET NULL`) | `CASCADE` / `SET NULL` | 1 : 0..N | Audits receipt and manager opening of intake receipts. |

*(Audit/attribution columns on Cases, WhatsApp, Teams & Intake reference `users(id)` via `ON DELETE SET NULL`. By contrast, Smart Planning's `duty_assignments.officer_id` and `assigned_by`, `duty_assignment_history.actor_id`, `officer_id` and `previous_officer_id`, `duty_progress.actor_id`, `planning_exceptions.officer_id`, `schedule_drafts.officer_id`, `schedule_preferences.officer_id`, `planning_email_imports.source_user_id` and `approved_by`, and `planning_email_import_sources.source_user_id` enforce `ON DELETE NO ACTION`.)*

---

## 4. Supplementary Domain ER Diagrams

### 4.1 Identity & Governance Domain

```mermaid
erDiagram
    users ||--o{ teams : "created_by"
    users ||--o{ team_memberships : "user_id"
    teams ||--o{ team_memberships : "team_id"
    users ||--o{ activity : "actor_id / target_id"
    users ||--o{ user_notification_reads : "user_id"
```
*Figure 2: Identity, team placement, governance audit log, and notification read tracking.*

### 4.2 Work Planning, Duties & Email Imports Domain

```mermaid
erDiagram
    cases o|--o{ duties : "case_id (V5)"
    duties ||--o| duty_assignments : "duty_id"
    teams o|--o{ duty_assignments : "team_id"
    users ||--o{ duty_assignments : "officer_id / assigned_by"
    duty_assignments ||--o{ duty_assignment_history : "assignment_id"
    users ||--o{ duty_assignment_history : "actor_id / officer_id"
    users ||--o| schedule_preferences : "officer_id"
    users ||--o{ planning_exceptions : "officer_id"
    users ||--o{ schedule_drafts : "officer_id"
    schedule_drafts ||--o{ schedule_entries : "draft_id"
    duty_assignments ||--o{ schedule_entries : "assignment_id"
    duty_assignments ||--o{ duty_progress : "assignment_id"
    schedule_entries o|--o| duty_progress : "entry_id"
    users ||--o{ duty_progress : "actor_id"
    users ||--o{ planning_email_imports : "source_user_id"
    users o|--o{ planning_email_imports : "approved_by"
    teams o|--o{ planning_email_imports : "team_id"
    duty_assignments o|--o| planning_email_imports : "assignment_id"
    planning_email_imports ||--o{ planning_email_import_sources : "(import_id, source_user_id)"
```
*Figure 3: Smart work planning, officer preferences, exceptions, segmented schedule drafts, progress travel snapshots, and synthetic email imports (V12–V14).*

### 4.3 Email Intake & Schema Migrations Domain

```mermaid
erDiagram
    teams o|--o{ case_email_intake : "team_id"
    case_email_intake ||--o{ case_email_intake_audit : "intake_id"
    users o|--o{ case_email_intake_audit : "actor_id"
    schema_migrations {
        int version PK
        text name
        timestamptz applied_at
    }
```
*Figure 4: Power Automate case email intake foundation (V6) and additive migration ledger (`V1–V14`).*

*(For focused **Category C Case Management & WhatsApp Intelligence** and **Category B Smart Planning & Email Intake** domain ER models and column-level data dictionaries, refer to [Category C Database Schema](../category-c/database-schema.md) and [Category B Database Schema](../category-b/database-schema.md).)*
