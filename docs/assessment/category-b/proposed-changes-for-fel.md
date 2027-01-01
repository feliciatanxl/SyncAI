# Proposed Changes to Shared Assessment Files (for Fel's Review)

**Prepared by:** Charlisa Tan (Category B — Smart Planning), 31 Dec 2026  
**Status:** proposals only. **None of these files has been changed.** Each change below waits for Fel's review and agreement.  
**Checked against:** `feature/smart-planning` at `3b1babe`, the merge of `main` at `ae8abf6`. The group files are identical to `main` at `ae8abf6`.  
**Updated:** 1 Jan 2027, section 3 only, after the pull request review of `30d2a82`.

The schema facts below were taken from the code: [dutySchema.js](../../../server/src/dutySchema.js), [db.js](../../../server/src/db.js) and [emailPlanning.js](../../../server/src/emailPlanning.js). They are documented in [database-schema.md](./database-schema.md).

---

## 1. `docs/assessment/README.md`: add Category B

**Why.** The assessment index lists only Category C under Part B, so the Category B deliverables are not linked.

**Proposed change 1.1.** Add a student line under the existing one (line 6):

```markdown
- **Student (Category B):** Charlisa Tan
```

**Proposed change 1.2.** Add a section after the Category C section. "Part B" is the existing heading's own term for individual components.

```markdown
### Part B — Individual Component (Category B: Smart Planning)

- **[Category B Overview & Index](./category-b/README.md)**
1. **[Use Cases (`UC-B-01` – `UC-B-16`)](./category-b/use-cases.md)** — Actors, Mermaid use case diagram, tabular specifications with error codes and implementation status, and business rules. UC-B-16 (My Tasks) is a proposal and is not implemented.
2. **[Database Schema & Data Dictionary](./category-b/database-schema.md)** — Smart Planning ERD, data dictionary for 10 planning and 2 case email intake tables, design decisions, and the V1–V14 migration history with verification status.
3. **[REST API Documentation](./category-b/api-documentation.md)** — 35 operations: 30 `/api/planning`, 2 `/api/task-intelligence` and 3 email intake.

#### Supplementary Category B Artefacts

- **[OpenAPI 3.0.3 Specification](./category-b/openapi.yaml)** — YAML contract aligned with the Category B API documentation.
- **[Feature Traceability Matrix](./category-b/traceability-matrix.md)** — Requirement-to-source-to-test matrix for B011–B020 and the related Category A work.
```

---

## 2. `docs/assessment/group/entity-relationship-diagram.md`: bring the ERD up to the merged schema

**Why.** The ERD was written from a `feature/whatsapp-webhook` commit, before migrations 12–14 were merged. It is unchanged since `main` at `ae8abf6`.

| # | Where (line) | Current | Proposed |
| :--- | :--- | :--- | :--- |
| 2.1 | Header, line 6 | Source `feature/whatsapp-webhook` (`e5c9cd6…`) | Add: "Reconciled with `feature/smart-planning` at `3b1babe` (migrations 12–14)" |
| 2.2 | §1, line 12 | Lists `db.js`, `dutySchema.js`, `cases.js` and `emailIntake.js` as the sources, with "32 tables" | Add [server/src/emailPlanning.js](../../../server/src/emailPlanning.js), which holds migration 12. The count is **34 tables (33 application tables + `schema_migrations`)** |
| 2.3 | §1, line 14 | "additive migrations **V1–V9**" | "**V1–V14**". Add short bullets: V10 `planning_duty_case_link_repair` re-applies the V5 DDL; V11 adds `case_whatsapp_messages.event_seq`; V12 creates `planning_email_imports` and `planning_email_import_sources`; V13 adds `planning_email_imports.duplicate_review`; V14 adds `duty_progress.travel` with the check `duty_progress_travel_snapshot` |
| 2.4 | §1, line 25 | Microsoft To Do lists and tasks "are **not stored in PostgreSQL**" | Outlook events and To Do task bodies are not stored. For an email-derived duty request, `planning_email_imports` keeps the To Do list and task ids, the task version, a SHA-256 hash of the email's Message ID, the reviewed duty and the matched synthetic facts |
| 2.5 | §2 diagram | No `planning_email_imports` or `planning_email_import_sources` | Add both entities (see the block below) and their relationships |
| 2.6 | §2 diagram, `duty_progress` (lines 500–512) | No `travel` column | Add `jsonb travel "V14, check duty_progress_travel_snapshot"` |
| 2.7 | §2 diagram | No lines from `users` to `duty_assignment_history` or `duty_progress` | Add `users ||--o{ duty_assignment_history : "actor_id, officer_id, previous_officer_id"` and `users ||--o{ duty_progress : "actor_id"` |
| 2.8 | Figure 1 caption, line 585 | "all 32 tables" | "all 34 tables" |
| 2.9 | §3 footnote, line 626 | Audit attribution columns, including `actor_id` and `assigned_by`, are described as "`ON DELETE SET NULL`" | Add an exception: in Smart Planning, `duty_assignments.assigned_by` and `officer_id`, `duty_assignment_history.actor_id` and `officer_id`, and `duty_progress.actor_id` are **NOT NULL with NO ACTION** ([dutySchema.js](../../../server/src/dutySchema.js#L22-L23), [lines 58–59](../../../server/src/dutySchema.js#L58-L59), [line 128](../../../server/src/dutySchema.js#L128)). Row 618 of the same ERD already says NO ACTION for `officer_id` and `assigned_by` |
| 2.10 | §3 table, `duties` → `duty_assignments` (lines 569, 617) | `||--||` (1 : 1) | `||--o|`: the schema allows 0..1, while the application always creates both in one transaction |
| 2.11 | §1 line 20, §3 line 621 (minor) | "`UNIQUE (draft_id, assignment_id, segment_index)`"; `schedule_entries` "including … field travel intervals" | A unique **index** `schedule_entries_draft_segment`. The travel legs are JSON inside `schedule_entries.details.travel`, not rows |
| 2.12 | Diagram (minor) | Unique markers missing | Mark `UNIQUE (source_mailbox, message_id)` on `case_email_intake` and `UNIQUE (assignment_id, revision)` on `duty_assignment_history` |

**Proposed diagram additions (Mermaid):**

```mermaid
erDiagram
    planning_email_imports {
        uuid id PK
        uuid source_user_id FK
        uuid team_id FK
        text list_id
        text task_id
        text message_hash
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
    users ||--o{ planning_email_imports : "source_user_id"
    users |o--o{ planning_email_imports : "approved_by"
    teams |o--o{ planning_email_imports : "team_id (SET NULL)"
    duty_assignments |o--o| planning_email_imports : "assignment_id (unique)"
    planning_email_imports ||--o{ planning_email_import_sources : "(import_id, source_user_id)"
```

**Proposed relationship-table rows:**

| Parent | Child | Foreign key | On delete | Cardinality | Meaning |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `users` | `planning_email_imports` | `source_user_id`; `approved_by` | NO ACTION | 1 : 0..N; 0..1 : 0..N | The submitting officer; the approving manager |
| `teams` | `planning_email_imports` | `team_id` | SET NULL | 0..1 : 0..N | The team whose managers review the request |
| `duty_assignments` | `planning_email_imports` | `assignment_id` (unique) | NO ACTION | 0..1 : 0..1 | Set on approval: the duty created |
| `planning_email_imports` | `planning_email_import_sources` | `(import_id, source_user_id)` → `(id, source_user_id)` | NO ACTION | 1 : 0..N (the application writes at least 1) | To Do task aliases for the same email |

---

## 3. `docs/architecture.md` line 365: the link to the Power Automate intake document

**Background.** Charlisa wrote this line (commit `f1f163a`). It links to `power-automate-email-intake.md` in `docs/`.

On 31 Dec 2026 that document was moved to `docs/assessment/category-b/`, and the move is committed (`188c7b2`, in the pull request at `30d2a82`). **The link on line 365 is therefore broken.** The pull request review on 1 Jan 2027 found it. The same links in Charlisa's own Category B documents were corrected in that review.

**Proposed change:**

```markdown
See the [API contract, synthetic pilot setup, and deployment runbook](assessment/category-b/power-automate-email-intake.md).
```

`docs/architecture.md` is a shared file, so the change is listed here for agreement rather than made directly.

---

## 4. Optional, for consistency

| File | Current | Suggested |
| :--- | :--- | :--- |
| `docs/assessment/category-c/database-schema.md` §5 | The migration history lists V1–V11 | Add rows V12–V14 (Smart Planning), as in [database-schema.md §6](./database-schema.md#6-migration-history), if the table is meant to cover the whole registry |
| `README.md` line 144 | Smart Planning: "server planning engine in development" | The server planning engine is implemented; see the [Category B status summary](./README.md#status-summary) |
| `docs/assessment/group/system-architecture.md` line 45 | "Fully Implemented" for Smart Planning, with no qualification | Add: "B014 is verified for the personal Microsoft account workflow. The school/EMS tenant and a live Microsoft manager sign-in are not verified. Railway migrations 12–14 are pending verification (F-55, F-30)" |
| `server/README.md` lines 274–280 | The migration list stops at V7 | List V1–V14 |
