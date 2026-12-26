# SyncAI AI assistance log

**Last updated:** 18 December 2026  
**AI assistant:** OpenAI Codex  
**Scope:** My Plan and Smart Planning (B011–B020), case-to-duty linking, and the A003 email-to-task work. The Case Action Centre appears here as an integration dependency owned by another team member.

I used Codex to inspect the codebase, help implement and refine features, review integration risks, write and run tests, troubleshoot local setup, and draft documentation and PR copy. I set the scope and acceptance criteria, steered the UI through feedback, and performed the live Microsoft workflow test. This log reconstructs the main work from the development conversation and repository. Requests below are paraphrased.

## Development record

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

## Individual component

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

Migration 5 adds the optional case reference and sets it to null if the parent case is deleted. Migration 6 adds the intake and intake audit tables. [Planning schema](../server/src/dutySchema.js) · [Migrations](../server/src/db.js) · [Intake schema](../server/src/emailIntake.js)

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

The case picker reads from the existing `GET /api/cases` endpoint. [Express route handlers](../server/src/app.js) · [Email intake request and response contract](power-automate-email-intake.md)

## Project references

- [Smart Planning feature tracker](../SMART_PLANNING_FEATURE_TRACKER.md)
- [Smart Planning parity audit](../SMART_PLANNING_PARITY.md)
- [Power Automate email intake setup](power-automate-email-intake.md)
- [Case Action Centre email intake handover](case-action-centre-email-handover.md)
- [PR #35](https://github.com/feliciatanxl/SyncAI/pull/35)
