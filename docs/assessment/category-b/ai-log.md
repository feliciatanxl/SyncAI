# SyncAI AI assistance log

**Last updated:** 31 December 2026  
**AI assistants:** OpenAI Codex, to 25 December 2026; Claude Code by Anthropic, using Claude Opus 5.5, from 26 December 2026  
**Scope:** My Plan and Smart Planning (B011–B020), case-to-duty linking, email intake, the A003 email-to-task and A007 duplicate detection work, A001 quick task capture, and the merge and documentation for the individual assessment. The Case Action Centre appears here as an integration dependency owned by another team member.

I used Codex to inspect the codebase, help implement and refine features, review integration risks, write and run tests, troubleshoot local setup, and draft documentation and PR copy. I set the scope and acceptance criteria, steered the UI through feedback, and performed the live Microsoft workflow test. This log reconstructs the main work from the development conversation and repository. Requests below are paraphrased.

From 26 December I used Claude Code to audit the feature, fix the findings, verify changes locally, prepare and guide live Microsoft checks, merge `main` and prepare the assessment documentation. It worked under rules I set:

- External AI processing used only approved synthetic data, and no real EMS information was sent to AI services or personal Microsoft accounts.
- The shared Railway database was never accessed. Database tests ran on disposable local Docker PostgreSQL.
- Nothing was committed, pushed, merged or deployed without my approval. I made every commit myself.
- Authentication, authorisation and tests were not weakened, and no test timeout was raised to hide a failure.
- No EMS policy, SLA requirement or priority rule was invented. Product decisions are recorded as decisions, not as EMS requirements.

I reviewed and approved each stage before the next one started.

## Development record to PR #35 (OpenAI Codex)

| Area | Request and AI assistance | My decisions and verification |
| --- | --- | --- |
| My Plan calendar and duty model | Codex helped combine Outlook events and SyncAI duties in FullCalendar, build the officer backlog and manager assignment flow, and implement server-side role and team checks. | I approved team visibility for operational duties, kept flexible duties in the backlog until scheduled, and required fixed duties to remain protected. I retained the existing four EM Services priority factors and asked for the existing explanations to be reused. |
| My Plan UI and assignment forms | Codex helped refine the calendar toolbar, task drawer, responsive layout, Assign Duty form, and Schedule Preferences dialog. I supplied reference screenshots for the dialog. | I requested selectable Standalone duty and Link to a case cards, expandable form sections, and a visible action footer. I kept the dark-blue My Plan banner for consistency with other pages. Local browser checks covered the calendar views, filters, drawer, and responsive dialogs. |
| Smart Planning | Codex helped implement and test daily and weekly drafts, editable proposals, Outlook conflict protection, field-visit travel buffers, task splitting, and unfinished-work carry-over. | I required a review step before accepting a schedule and protected Outlook commitments during edits. The feature tracker records live checks for own-account Outlook Busy events, field visits, splitting, and carry-over. Availability checks for another officer’s Outlook mailbox remain outside this implementation. |
| AI duty and schedule review | Codex helped refine the presentation of recommendations into current-to-suggested values and move detailed reasoning into expandable sections. It also helped verify structured output validation, approval permissions, and fallback behaviour. | I requested recommendations unselected by default, explicit manager approval, and preserved audit history. The app limits Groq-assisted recommendations to approved synthetic examples. Schedule generation and validation use deterministic rules. |
| Case-to-duty linking | Codex helped implement and audit linking from My Plan. The audit covered authorised case access, multiple duties per case, case changes, completion and unlinking, and compatibility with scheduling. | I chose a case picker inside Assign Duty and kept changes within My Plan’s scope. The case deadline is shown for reference and the duty retains its own scheduling settings. Standalone duties remain supported. |
| Email intake and handover | Codex helped implement authenticated pending intake, deterministic extraction, duplicate protection, audit records, and manager-scoped retrieval. It also helped draft the Power Automate setup guide and Case Action Centre handover. | I limited the pilot to synthetic messages. Pending receipts stay in intake until the Case Action Centre owner defines confirmation and rejection. Extracted issue and location are treated as sender claims, and priority, deadlines, and SLA decisions remain with the case workflow. |
| Microsoft live workflow | Codex helped document the Power Automate workflow and interpret the test screenshots. | I sent a test email to the school Outlook mailbox. Power Automate converted the body to plain text and created a Microsoft To Do task. I confirmed the task appeared in SyncAI’s **My Microsoft To Do** panel through read-only Microsoft Graph. |
| PostgreSQL and PR preparation | Codex helped diagnose local startup and migration version conflicts, test SQL against isolated PostgreSQL, and draft the PR title, description, and reviewer checklist. | I requested local testing while the shared schema was being coordinated. After the migration numbering was reconciled, I ran the approved SQL in Railway. My `psql` output showed a successful commit and ledger entries for migrations 5 and 6. |

## Verification at the PR #35 milestone

- **Frontend:** 172 tests passed. The production build succeeded with a bundle-size warning. The test runner also logged a jsdom `NodeFilter` error without failing the suite.
- **Backend:** 134 tests passed against isolated PostgreSQL. Coverage included role and team restrictions, schedule validation, and synthetic email intake authentication, deduplication, persistence, and manager retrieval.
- **Migrations:** The standalone SQL for migration 5 (`planning_duty_case_link`) and migration 6 (`case_email_intake_foundation`) was rehearsed locally starting from migration 4 and rerun successfully. Both entries were recorded on Railway.
- **Verified live:** School Outlook mailbox → Power Automate → Microsoft To Do → SyncAI **My Microsoft To Do**.
- **Open at this milestone:** Live Power Automate delivery to the SyncAI pending intake API and the production smoke check for the merged application. The intake API passed synthetic delivery tests.

## Phase 3C email work, 18–25 December 2026

Between PR #35 and 26 December I built the email-to-task work:
- email details for Microsoft To Do tasks (Phase 3C.2);
- email task intelligence (3C.3);
- the manager-reviewed import into Smart Planning (3C.4) and its UI polish (3C.4.1);
- duplicate issue detection (A007).

Codex was the assistant in this period; this log does not itemise its part. The phase documents record the work: [Microsoft To Do email details](microsoft-todo-email-details.md), [email task intelligence](email-task-intelligence.md), [email-to-Smart Planning import](email-to-smart-planning.md), [UI polish](planning-task-ui-polish.md) and [duplicate issue detection](email-duplicate-review.md).

## Development record from 26 December 2026 (Claude Code)

| Area | Request and AI assistance | My decisions and verification |
| --- | --- | --- |
| Functional audit (Phase 3D.1), 26 Dec | Claude Code audited the feature against the prototype and the B011–B020 requirements, ran probes on a disposable local PostgreSQL, and recorded its findings (F-numbers) with a prioritised remediation plan ([audit](SMART_PLANNING_FINAL_AUDIT.md)). The audit changed no code. | I reviewed the findings and approved the remediation batches that followed. |
| Remediation batches 1–3, 26 Dec | Claude Code made the database test guard and CI settings reliable (F-09, F-02), kept recorded work counting towards the daily limit (F-01), and added general manager rejection of email duty requests (F-03), each with tests ([audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log)). | I approved each batch after reviewing its local results. B011 became Fully implemented. |
| Batch 4 gap analysis, 26 Dec | Claude Code compared the remaining requirements with the code and proposed a completion plan ([gap analysis](SMART_PLANNING_BATCH4_GAP_ANALYSIS.md)). | I approved it with seven policy decisions (Q1–Q7): block invalid bookings with no manager override; no cross-mailbox Outlook access; reserve travel before the first or only visit, an assumption pending EMS; preserve recorded travel; let officers release their own eligible future blocks; show workload for accepted weeks too; and apply the planner's hard deadline to fixed bookings, with priority advisory only. |
| Sub-batches 4A–4D, 26–27 Dec | Claude Code built shared validation for manager bookings, meeting protection and post-booking conflict messages, officer release of blocks, historical field-visit travel and weekly workload visibility, with database tests and mutation checks. Historical travel needed one new column (`duty_progress.travel`). | I approved each sub-batch, and the new column for local development only. B012, B015, B016 and B020 became Fully implemented. |
| Outlook protection, 4E and 4E.1, 27–28 Dec | Claude Code made the browser and the server read Outlook the same way, checked conflicts against all of the officer's own commitments, and showed and checked the travel before accepted fixed bookings. It prepared a guarded runbook for a live check on a local database. | I decided that checking while My Plan is open, for the loaded period, is enough. There is no background monitoring, stored token, new permission or cross-mailbox access. |
| Live Microsoft check (B014), 29 Dec | Claude Code checked that the live API used a local database and not Railway, removed the AI and email settings from its environment, and guided the steps E1–E14. | I ran the check with my own personal Microsoft account and synthetic meetings, because the school tenant needs administrator consent for Calendars.Read. Every step passed. I approved B014 as Fully implemented for the verified personal-account workflow. The school or EMS tenant is not verified. |
| My Plan UI fixes and F-56, 29 Dec | At my request Claude Code fixed the overlapping "+1 more" label and added the dark theme to My Plan (F-26). It then kept a visit's travel reserved when a meeting overlaps it (F-56). | I asked for travel shortened by working hours or an earlier visit to be named in the message. I repeated the live E13 step and it passed. Category B was then frozen. |
| A001 quick task capture, 29–30 Dec | Claude Code built task capture for officers: standalone or case-linked tasks go straight into their own backlog, and they can edit or delete only their own unscheduled tasks. It found and fixed F-57, where a manager's case-only change did not end the officer's rights, and prepared a live check. | I chose option A, with no approval queue: a product decision, not an EMS policy. I approved the F-57 fix as an exception to the Category B freeze. I ran the live check (A1–A13) with two of my personal accounts, giving the manager role locally, and approved A001 as Fully implemented for the approved design. A010 stays Partially implemented. |
| My Tasks proposal, 30 Dec | From my decisions, Claude Code wrote a pre-implementation review ([proposal](MY_TASKS_PROPOSAL.md)). | It awaits my approval. Nothing in it is implemented. |
| Merge of `main`, 31 Dec | Claude Code resolved the merge conflicts with my teammates' work, renumbered my migrations 7, 8 and 10 to 12, 13 and 14 after `main`'s 1–11, and verified the result on a throwaway PostgreSQL 16 ([audit §16](SMART_PLANNING_FINAL_AUDIT.md#16-merge-of-main-into-featuresmart-planning-31-dec-2026)). | I approved the renumbering and the related changes to a teammate's two test files, reviewed the results and committed the merge. Railway was not accessed, so its migration history is unverified and must be checked before any deployment. |
| Assessment documentation, 31 Dec | Claude Code combined my Smart Planning documents into one file, moved my documents into this folder and wrote the Category B assessment documents from the code. Helper agents gathered cited facts from the code, and Claude Code checked them before use. | I chose which documents to include and where they go. Changes to my teammate's files go to them as proposals. |

## Verification at the 31 December merge

- **Backend:** 319 tests passed and none were skipped, against a throwaway PostgreSQL 16 (a local run with CI's settings).
- **Frontend:** 320 tests passed and none were skipped. Lint reported no errors, and the production build passed.
- **Migrations:** 21 of 21 checks passed: a fresh database, upgrades from `main` and from PR #35, reruns, and a database with the old numbers being refused.
- **Verified live:** the B014 Outlook workflow on 29 December and A001 in the running app on 30 December, both with my personal Microsoft accounts.
- **Not verified:** GitHub Actions has not run these changes, including PostgreSQL 18. Nor are the school or EMS Microsoft tenant, a live Microsoft manager sign-in, or Railway's migration history.

## Individual component

*This section shows the component at the PR #35 milestone (16 December 2026). The current documentation is in this folder: the [Category B overview](README.md), [use cases](use-cases.md), [database schema](database-schema.md), [API documentation](api-documentation.md), [OpenAPI specification](openapi.yaml) and [traceability matrix](traceability-matrix.md).*

### Use Cases

| Actor | Goal and main flow | Outcome and exceptions |
| --- | --- | --- |
| Officer or manager | Open My Plan, switch between personal and authorised team views, and filter by officer or duty category. | Outlook events are read-only. The server scopes operational duty data to the user’s role and team. Outlook connection failures are shown separately from an empty calendar. |
| Manager | Assign a standalone duty or select an existing authorised case, choose an eligible officer, and set the assignment type. | A flexible duty enters the officer’s backlog. A fixed duty needs a start and end time and appears as a protected commitment. The linked case deadline is shown for reference, and completing the duty leaves the case lifecycle intact. |
| Officer or manager | Set working preferences or date-specific availability, generate a day or week draft, review or move proposed blocks, then accept or discard it. | Acceptance persists the schedule after validation. Stale drafts and moves that conflict with protected time require the user to resolve the conflict or regenerate. Travel buffers and opted-in task splitting are considered during planning. |
| Assigned officer | Record actual minutes worked on a scheduled duty. | Confirmed work is recorded against the duty. Eligible unfinished flexible work can return to the backlog. Fixed and field work require manager review for follow-up. |
| Officer or authorised manager | Request AI review for an approved synthetic duty or draft. A manager can select individual proposed changes and approve them. | Recommendations start unselected. An approved change is audited. An expired recommendation requires a fresh review, and deterministic planning remains available when AI review is unavailable. |
| Power Automate and authorised manager | Submit a synthetic plain-text email to the intake API, then retrieve the pending receipt for review. | Duplicate delivery returns the original receipt. Managers can retrieve only in-scope records. The Case Action Centre owner handles the future confirmation and case creation workflow. |
| Microsoft 365 user | Send a test email to the watched Outlook mailbox and open the resulting task in SyncAI’s **My Microsoft To Do** panel. | Power Automate creates the task in Microsoft To Do. SyncAI reads it through Microsoft Graph. This workflow was verified live. |

### Database Schema

The following PostgreSQL tables cover this component. My Plan reuses the existing `users`, `teams`, and `cases` tables.

| Table | Key fields and relationships |
| --- | --- |
| `duties` | UUID primary key. Stores title, category, estimated duration, deadlines, priority factors, and planning constraints. Nullable `case_id` references `cases.id`. Multiple duties may reference the same case. |
| `duty_assignments` | UUID primary key. Unique `duty_id` references a duty. `officer_id` and `assigned_by` reference users, and `team_id` references a team. Stores assignment type, booking times, appointment window, revision, and cancellation timestamp. |
| `duty_assignment_history` | Records the actor, officer, action, revision, and details. Each assignment and revision pair is unique. |
| `schedule_preferences` and `planning_exceptions` | Preferences store one JSONB settings record per officer. Exceptions store dated unavailability or working-hours overrides and their revisions. |
| `schedule_drafts` and `schedule_entries` | Drafts store officer, selected date, mode, status, and edit revision. Each entry links a draft to an assignment and stores start and end times, segment index, and whether it is active or omitted. There is at most one open draft per officer. |
| `duty_progress` | Links an assignment to its actor and, for accepted schedule blocks, its schedule entry. Stores planned and completed minutes. A fixed booking is identified for progress recording by assignment and revision. |
| `case_email_intake` | Stores source mailbox, message ID, sanitised plain text, timestamps, optional team, and JSONB extraction. The mailbox and message ID pair is unique. |
| `case_email_intake_audit` | References an intake receipt and records the actor where applicable, timestamp, and `received` or `opened` action. |

Migration 5 adds the optional case reference and sets it to null if the parent case is deleted. Migration 6 adds the intake and intake audit tables. [Planning schema](../../../server/src/dutySchema.js) · [Migrations](../../../server/src/db.js) · [Intake schema](../../../server/src/emailIntake.js)

### API Documentation

My Plan routes use the signed-in user’s bearer token. The server enforces role, team, and record ownership checks. The Power Automate delivery route uses a dedicated service bearer secret.

| Method and endpoint | Access and request | Result |
| --- | --- | --- |
| `GET /api/planning/calendar`, `GET /api/planning/availability` | Officer or manager. Supply ISO 8601 `start` and `end` for a range of up to 62 days. | Returns scoped calendar data or the signed-in user’s availability for the range. |
| `GET` or `PUT /api/planning/preferences` | Officer or manager. `PUT` supplies the signed-in user’s schedule preferences. | Returns current or saved preferences. |
| `GET` or `POST /api/planning/exceptions`, `PATCH` or `DELETE /api/planning/exceptions/:id` | Officer or manager acting on their own exceptions. Edit and delete require the current `revision` query parameter. | Returns existing, created, or updated exceptions. Delete returns `204`. |
| `GET` or `POST /api/planning/drafts` | Officer or manager. `POST` takes a `date` and `mode` (`day` or `week`). Regeneration can identify the previous draft and revision. | Returns the active draft or creates one with `201`. |
| `PUT /api/planning/drafts/:id/entries/:assignmentId` | Draft owner. Supply `revision`, `startAt`, and optionally `segmentIndex`. Use a null `startAt` to omit the proposal. | Returns the updated draft after validation. |
| `PATCH /api/planning/drafts/:id` | Draft owner. Supply `action` (`accept` or `discard`) and the current revision when available. | Returns the resolved status. Acceptance persists validated schedule entries. |
| `POST /api/planning/assignments`, `PATCH /api/planning/assignments/:id` | Authorised manager. Create with duty fields, officer, type, and optional `caseId`. Fixed assignments also need `startAt` and `endAt`. | Returns the created or updated assignment and validates any case link. |
| `PUT /api/planning/assignments/:id/progress` | Assigned officer, including a manager recording their own duty. Supply `completedMinutes`, `assignmentRevision`, and the schedule `entryId` when applicable. | Records progress against the scheduled block or fixed booking. |
| `GET /api/planning/ai/fixtures` | Manager. | Returns the approved synthetic examples used for AI testing. |
| `POST /api/planning/assignments/:id/ai-review`, `POST /api/planning/drafts/:id/ai-review` | In-scope officer or manager. Draft review takes the current `revision`. | Returns advisory review for eligible synthetic inputs according to the feature configuration. |
| `POST /api/planning/assignments/:id/ai-approval` | Authorised manager. Supply `recommendationId` and the selected `changes`. | Applies and audits approved changes. An expired or stale recommendation returns `409`. |
| `POST /api/integrations/email-intake` | Service bearer. Supply `sourceMailbox`, `messageId`, `subject`, `bodyText`, and `receivedAt`. | Returns `{ id, status, duplicate }`, with `201` for first delivery and `200` for a duplicate. |
| `GET /api/case-intake`, `GET /api/case-intake/:id` | Authorised manager. Listing accepts an optional `before` cursor. | Returns scoped summaries or an audited receipt detail. An out-of-scope receipt returns `404`. |

The case picker reads from the existing `GET /api/cases` endpoint. [Express route handlers](../../../server/src/app.js) · [Email intake request and response contract](../../power-automate-email-intake.md)

## Project references

- [Category B overview](README.md)
- [Smart Planning feature tracker](SMART_PLANNING_FEATURE_TRACKER.md)
- [Smart Planning parity audit](SMART_PLANNING_PARITY.md)
- [Final audit and remediation log](SMART_PLANNING_FINAL_AUDIT.md)
- [Batch 4 gap analysis](SMART_PLANNING_BATCH4_GAP_ANALYSIS.md)
- [Smart Planning PostgreSQL tests](smart-planning-database-tests.md)
- [My Tasks proposal](MY_TASKS_PROPOSAL.md)
- [Power Automate email intake setup](../../power-automate-email-intake.md)
- [Case Action Centre email intake handover](../../case-action-centre-email-handover.md)
- [PR #35](https://github.com/feliciatanxl/SyncAI/pull/35)
