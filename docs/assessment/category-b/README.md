# Category B — Smart Planning

- **Student Name:** Charlisa Tan
- **Team:** Team 24
- **Individual Contribution:** Category B — Smart Planning (B011–B020), with the related Category A task intelligence work on this branch (A001, A003, A007, A010)
- **Documented Branch & Commit:** `feature/smart-planning` at `3b1babe`, the merge of `main` at `ae8abf6` on 31 Dec 2026 (committed locally, not pushed). This documentation was written on 31 Dec 2026 and is not yet committed.

---

## Scope & Feature Overview

Smart Planning is SyncAI's calendar-aware work planner for property officers and their managers, in the **My Plan** workspace.

- **Daily and weekly planning (B011, B012):**
  - proposes a day or a Monday-to-Sunday week;
  - explains every placement, lists the work that does not fit, and shows each day's workload against the officer's limit;
  - nothing is committed until the officer accepts the draft.
- **Calendar-aware blocks and meeting protection (B013, B014):**
  - plans around working hours, lunch, availability exceptions, fixed bookings, travel and the officer's own Outlook busy time;
  - flags meetings or changes that appear after acceptance by name, and moves nothing automatically.
- **Manager bookings and appointment windows (B015):** managers book fixed appointments or windows. Every booking path runs one shared check against the officer's availability, workload and travel.
- **Travel, focus, splitting and carry-over (B016–B019):**
  - field visits reserve travel buffers;
  - focus work prefers the officer's focus periods;
  - long work splits into parts;
  - recorded effort returns only the unfinished remainder to the backlog.
- **Preferences and exceptions (B020):** each officer sets their working days, hours, lunch, focus periods, daily limit and one-off exceptions.
- **Related task intelligence on this branch:**
  - officer quick task capture (A001);
  - manual task breakdown (A010, partial);
  - AI-assisted review of approved synthetic examples (Phase 2D);
  - the synthetic email-to-Smart Planning pilot with duplicate review (A003, A007);
  - the Power Automate case email intake that feeds the Case Action Centre.

### Status Summary

| ID | Requirement | Status |
| :--- | :--- | :--- |
| B011 | Daily auto-schedule | **Fully implemented** (verified locally) |
| B012 | Weekly workload plan | **Fully implemented** (verified locally; approved 27 Dec 2026) |
| B013 | Calendar-aware time blocks | **Fully implemented** (verification gaps noted) |
| B014 | Meeting protection | **Fully implemented for the verified personal Microsoft account workflow** (approved 29 Dec 2026, after live check E1–E14) |
| B015 | Repair appointment windows | **Fully implemented** (approved 27 Dec 2026) |
| B016 | Field-visit travel buffers | **Fully implemented** (approved 27 Dec 2026; migration 14 for local development only) |
| B017 | Flexible focus periods | **Fully implemented** |
| B018 | Task splitting across slots | **Fully implemented** |
| B019 | Unfinished task carry-over | **Fully implemented** |
| B020 | Schedule preference controls | **Fully implemented** (approved 27 Dec 2026) |
| A001 | Quick task capture | **Fully implemented for the approved design, option A** (approved 30 Dec 2026) |
| A010 | Task breakdown into steps | **Partially implemented** |
| A003 | Email-to-task extraction | **Partially implemented** (by design, for synthetic-data compliance). The pilot is demo-ready |
| A007 | Duplicate issue detection | **Partially implemented** (audit classification) |
| — | My Tasks (Phase 5B) | **Proposed: not implemented** ([proposal](./MY_TASKS_PROPOSAL.md)) |

The statuses come from the [feature tracker](./SMART_PLANNING_FEATURE_TRACKER.md) and the [final audit](./SMART_PLANNING_FINAL_AUDIT.md). The [traceability matrix](./traceability-matrix.md#4-inconsistencies-in-the-supporting-records) lists where those records disagree and which reading is used.

---

## Mandatory Assessment Deliverables

1. **[Use Cases](./use-cases.md):**
   - the actor model;
   - the Category B Mermaid use case diagram (`UC-B-01` to `UC-B-16`, with UC-B-16 a proposal);
   - tabular use case specifications, with error codes and implementation status;
   - the business rules summary.
2. **[Database Schema](./database-schema.md):**
   - the Smart Planning Mermaid ER diagram;
   - the data dictionary for the 10 planning tables and the 2 case email intake tables, with JSONB shapes;
   - design decisions;
   - the migration history (V1–V14) with verification status;
   - the limits of `verifySchema`.
3. **[API Documentation](./api-documentation.md):**
   - the 35 operations (30 `/api/planning`, 2 `/api/task-intelligence`, 3 email intake);
   - authentication, roles and team scoping;
   - validation, errors and rate limits;
   - the Microsoft Graph and Outlook integration;
   - the AI restrictions;
   - known limitations.

## Supplementary Technical Documentation

- **[OpenAPI 3.0.3 Specification](./openapi.yaml):** a machine-readable contract aligned with the [API Documentation](./api-documentation.md).
- **[Feature Traceability Matrix](./traceability-matrix.md):** each requirement mapped to its use case, React components, API endpoints, server modules, PostgreSQL tables, tests and status, with the evidence summary and the remaining gaps.

## Supporting Records (development history, kept as written)

| Record | What it holds |
| :--- | :--- |
| [SMART_PLANNING_FEATURE_TRACKER.md](./SMART_PLANNING_FEATURE_TRACKER.md) | Requirement classifications, approvals and verification per batch |
| [SMART_PLANNING_FINAL_AUDIT.md](./SMART_PLANNING_FINAL_AUDIT.md) | The full audit: findings F-01 to F-57, the Phase 3D.2 remediation log, Phase 5A, the merge record and the pull request review |
| [SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md](./SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md) | The pull request review of `30d2a82` (1 Jan 2027): what was changed, and the follow-up items for the team to agree |
| [SMART_PLANNING_BATCH4_GAP_ANALYSIS.md](./SMART_PLANNING_BATCH4_GAP_ANALYSIS.md) | The Batch 4 gap analysis and the policy questions Q1–Q7 |
| [SMART_PLANNING_PARITY.md](./SMART_PLANNING_PARITY.md) | Parity with the original prototype, and live verification notes |
| [smart-planning-database-tests.md](./smart-planning-database-tests.md) | How the PostgreSQL test suites run safely, and their verification record |
| [email-to-smart-planning.md](./email-to-smart-planning.md), [email-duplicate-review.md](./email-duplicate-review.md), [email-task-intelligence.md](./email-task-intelligence.md), [microsoft-todo-email-details.md](./microsoft-todo-email-details.md), [planning-task-ui-polish.md](./planning-task-ui-polish.md) | Phase 3C email-to-task work |
| [power-automate-email-intake.md](power-automate-email-intake.md), [case-action-centre-email-handover.md](case-action-centre-email-handover.md) | Case email intake set-up and the Case Action Centre handover. Moved here from `docs/` on 31 Dec 2026 |
| [MY_TASKS_PROPOSAL.md](./MY_TASKS_PROPOSAL.md) | The Phase 5B proposal, awaiting decisions D1–D14. **Not implemented** |
| [ai-log.md](./ai-log.md) | Record of AI assistance and its rules |
| [smart-planning.md](./smart-planning.md) | A combined read-only copy of the earlier Smart Planning documents, rebuilt from the originals |

## Shared Application Dependencies

- **Group architecture and full schema:** [Group System Architecture](../group/system-architecture.md) and the [Group Entity Relationship Diagram](../group/entity-relationship-diagram.md). The group ERD predates the merge of migrations 12–14; the corrections proposed for Fel are in [proposed-changes-for-fel.md](./proposed-changes-for-fel.md).
- **Identity and teams:** Microsoft Entra token validation ([auth.js](../../../server/src/auth.js)), `users`, `teams` and `team_memberships`. Roles are read from the database on every request, and admins have no planning access.
- **Case Action Centre (Category C):** the optional link `duties.case_id → cases.id` (migrations 5 and 10), and the read-only case pickers through `GET /api/cases`. The case email intake (migration 6) feeds Category C's pending queue.
- **Microsoft Graph:**
  - `Calendars.Read`, for the officer's own calendar: browser display, plus on-behalf-of busy times on the server;
  - `Tasks.Read`, for the synthetic To Do pilot.
- **Groq:** advisory only, and restricted to approved synthetic fixtures.

## Deployment Blockers and Verification Limits

- **Railway.**
  - The shared Railway database's recorded migration history is **unverified**, and Railway was not accessed.
  - Before any deployment, its `schema_migrations` must be read without changing anything, a backup taken, and migrations 12–14 applied only with team agreement.
  - **F-55** and **F-30** stay open as deployment safeguards.
- **GitHub Actions** has not run these changes. All results are from local CI-equivalent runs: backend 319/319 and frontend 320/320, 0 skipped.
- **PostgreSQL 18** has not been run locally; it is deferred to the CI matrix.
- **Microsoft accounts.** The live checks used a personal Microsoft account. **The school or EMS tenant and a live Microsoft manager sign-in are not verified**, and the manager role was given locally.
- **Synthetic data only.** External AI processing is restricted to approved synthetic data, and only approved synthetic emails can become duties.
- **Ask SyncAI.** The outdated planning description in `server/src/assistant.js` is left for a separate fix (F-10).
