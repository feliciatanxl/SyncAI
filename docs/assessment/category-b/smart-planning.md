# Smart Planning documentation

All of the Smart Planning documentation in one file: the B011–B020 features, the Category A work built on them
(A001 quick task capture, A003 email-to-task and A007 duplicate detection), and the My Tasks proposal.

Each part below reproduces one of the documents listed here. Its text is unchanged; only its headings sit one level
lower, and its links point to sections of this file or to files from this folder. The original documents are kept
as they are. If a part here and its original ever differ, the original is the current version.

## Contents

| Part | Document | Original |
|---|---|---|
| 1 | [Feature tracker](#smart-planning-feature-tracker) | `SMART_PLANNING_FEATURE_TRACKER.md` |
| 2 | [Prototype parity](#smart-planning-parity) | `SMART_PLANNING_PARITY.md` |
| 3 | [Final audit and remediation log](#smart-planning-phase-3d1-final-functional-audit) | `SMART_PLANNING_FINAL_AUDIT.md` |
| 4 | [Batch 4 gap analysis](#smart-planning-phase-3d2-batch-4-gap-analysis-and-completion-proposal) | `SMART_PLANNING_BATCH4_GAP_ANALYSIS.md` |
| 5 | [PostgreSQL tests](#smart-planning-postgresql-tests) | `smart-planning-database-tests.md` |
| 6 | [Microsoft To Do email details (3C.2)](#microsoft-to-do-email-task-details-phase-3c2) | `microsoft-todo-email-details.md` |
| 7 | [Email task intelligence (3C.3)](#phase-3c3--my-tasks-email-intelligence) | `email-task-intelligence.md` |
| 8 | [Email-to-Smart Planning import (3C.4)](#phase-3c4--email-to-smart-planning-import) | `email-to-smart-planning.md` |
| 9 | [UI polish (3C.4.1)](#phase-3c41--smart-planning-and-task-intelligence-ui-polish) | `planning-task-ui-polish.md` |
| 10 | [Duplicate issue detection (A007)](#a007-smart-duplicate-issue-detection) | `email-duplicate-review.md` |
| 11 | [My Tasks proposal](#my-tasks-pre-implementation-review-and-proposal) | `MY_TASKS_PROPOSAL.md` |

---

## Smart Planning feature tracker

*Part 1 of 11. Original: `SMART_PLANNING_FEATURE_TRACKER.md`.*

Status describes the full-stack application after Phase 2D. Prototype behavior provides the functional reference. My Plan uses the existing FullCalendar workspace and refined event cards.

*31 Dec 2026: this tracker and the other Smart Planning documents moved from the repository root and `docs/` to `docs/assessment/category-b/`. Paths mentioned in entries before that date are their old locations.*

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| B011 | Daily auto-schedule | Fully implemented | Verified live with assigned duties and real Outlook availability. Tests cover hard constraints, stale drafts and atomic acceptance. The stale-draft and acceptance tests are PostgreSQL-backed and, from Phase 3D.2, are configured to run in CI (see [database tests](#smart-planning-postgresql-tests)). From Phase 3D.2 Batch 2, work already recorded on a day keeps counting toward that day's limit when the plan is regenerated, edited or accepted. |
| B012 | Weekly workload plan | Fully implemented | Generate a Monday–Sunday proposal across configured working days. Move proposals between days, return them to backlog, and inspect recalculated capacity and advisory warnings. |
| B013 | Calendar-aware time blocks | Fully implemented | Drafts use preferences, lunch, trusted Outlook, fixed duties, accepted entries and persisted unavailable periods or temporary working hours. Draft edits share the acceptance validator. Live Outlook verification is tracked under B014. |
| B014 | Meeting protection | Partially implemented | Verified own-account Outlook Busy protection in the live worker app, including drag rejection and fresh acceptance. Manager bookings that need another officer's Outlook verification still fail closed. |
| B015 | Repair appointment windows | Partially implemented | Flexible placement respects appointment windows, estimates and deadlines. Fixed appointments protect their times. Cross-mailbox availability verification stays outside this phase. |
| B016 | Field-visit travel buffers | Implemented | Managers configure each visit. Generation and edits account for travel in capacity and explain conflicts. Accepted travel persists in PostgreSQL. Verified with two test visits and an actual Outlook Busy event. |
| B017 | Flexible focus periods | Fully implemented | Duties marked for focus try preferred slots first. The proposed event explains fallback to an available ordinary slot. |
| B018 | Task splitting across slots | Implemented | An opted-in flexible office duty may use several slots when its full effort fits within the segment minimum and schedule constraints. A live 180-minute test duty persisted as three segments under one assignment. |
| B019 | Unfinished task carry-over | Implemented | Officers confirm actual effort per block. Eligible unfinished work returns under the same duty, net of active reservations. Fixed and field work require manager review. Live verification carried 60 minutes of a 180-minute duty across working days and completed it. A block with recorded progress keeps its scheduled time in that day's workload limit; only the unfinished effort returns to the backlog (Phase 3D.2 Batch 2). |
| B020 | Schedule preference controls | Fully implemented | Officers and managers edit their own recurring preferences, unavailable periods and date-specific working-hour overrides. PostgreSQL persists exceptions and drafts go stale when the inputs change. |

See the [parity audit](#smart-planning-parity) for prototype source mapping, verification boundaries and the proposed next phase.

### Phase 3D verification status

The [Phase 3D.1 final audit](#smart-planning-phase-3d1-final-functional-audit) re-assessed these statuses against the code and tests. Where it disagrees with the column above, the audit classification is the evidence-based one. The statuses above will be reconciled after the Phase 3D.2 gap analysis (Batch 4).

| ID | Audit classification | Main reason |
| --- | --- | --- |
| B011 | Fully implemented (from Phase 3D.2 Batch 2; verified locally, GitHub Actions pending) | F-01 is fixed: recorded work keeps consuming the daily limit. Greedy first-fit placement and the time-dependent draft fingerprint (F-33) remain as limitations, not requirement gaps |
| B012 | **Fully implemented** (verified locally; approved on 27 Dec 2026 after Sub-batch 4D) | Sub-batch 4D: each day's committed, proposed, limit and remaining or excess, for drafts and accepted weeks, counted by the planner's own rules and shown in the Work Week and Day headers and the schedule review. Over-limit days are named and never offset by weekly totals, and recorded time, actual effort and travel are separated (F-07, F-47 resolved locally). The daily-limit defect it shared with B011 (F-01) is fixed |
| B013 | Fully implemented | Hard constraints held across randomised plans and edits |
| B014 | **Fully implemented for the verified personal Microsoft account workflow** (approved 29 Dec 2026, after live check E1–E14) | Not verified: the school or EMS Microsoft tenant (which may need administrator consent for Calendars.Read before deployment) and a live Microsoft manager sign-in; the manager side is verified locally only. F-56 resolved locally on 29 Dec 2026; live step E13 is to be repeated. History: from Sub-batch 4B (verified locally): a meeting added after acceptance is named on the block; officers can return eligible blocks (F-06); `unknown` Outlook status is not treated as free (F-53); and the always-failing manager option is replaced by the appointment-window workflow (F-51). Still partial: Outlook overlaps are found only for the period loaded in My Plan, and this has not been verified against live Outlook data. Cross-mailbox checks stay unavailable by policy (Q2). Sub-batch 4E (verified locally): the browser and the server read Outlook in the same way. Every own accepted block and its travel in the loaded period is checked, whatever the filters show, and Refresh Outlook also reloads the server figures. SyncAI checks Outlook only while My Plan is open. 4E approved on 28 Dec 2026 (still Partial). Sub-batch 4E.1 (verified locally): the travel before accepted bookings is drawn and checked against Outlook outside a draft too, with the manager as the remedy. Still partial: live evidence, and finding F-56 (a meeting that overlaps a booking's travel releases the rest of that travel for planning) |
| B015 | Fully implemented (from Sub-batch 4B, approved 27 Dec 2026; verified locally, GitHub Actions pending) | Sub-batch 4B names post-booking conflicts for the officer and the manager (F-52, F-54) and replaces the Outlook option with the appointment-window workflow (F-51). From Batch 4A, every fixed-appointment write is checked against the officer's availability, workload, travel and deadline (F-04, F-48 and F-49 resolved). Outlook cannot be checked for manager bookings: a documented policy (Q2), not a gap |
| B016 | Fully implemented (from Sub-batch 4C.1, approved 27 Dec 2026; verified locally, GitHub Actions pending; migration 10 approved for local development only) | Sub-batch 4C.1: progress on a field visit captures the travel reserved before it in the same transaction (migration 10, `duty_progress.travel`, applied only to disposable local PostgreSQL), so a recorded appointment still in the plan keeps exactly that travel whatever later changes to neighbouring visits, working hours, exceptions or lunch (L1 resolved locally for progress recorded from migration 10 on; older progress keeps 4C's behaviour, a documented legacy limitation). Sub-batch 4C: a recorded field visit keeps the travel reserved before it, for the officer who recorded it, after the visit is edited, cancelled or reassigned (F-46 resolved locally). A recorded flexible visit also keeps its stored travel when an earlier visit changes. From Batch 4A (verified locally), fixed visits need their travel gap at booking (F-50), and the buffer is reserved before the first or only visit, an assumption pending EMS (Q3, F-27). F-56 (resolved locally on 29 Dec 2026): travel that a meeting, lunch, an absence or other work overlaps stays reserved and named, instead of being released |
| B017 | Fully implemented | |
| B018 | Fully implemented | |
| B019 | Fully implemented | Carry-over regression tests pass after the F-01 fix, and the remainder returns to the backlog exactly once. Progress can still be recorded before a block occurs (F-35) |
| B020 | Fully implemented (from Sub-batch 4B, approved 27 Dec 2026; verified locally, GitHub Actions pending) | Sub-batch 4B checks later preference and availability changes against existing commitments with the planner's rules and names the conflicts without changing anything (F-54). Officers can return eligible blocks (F-06), and generation tests cover the changed preferences (F-11). The planner honours the daily limit, including recorded work (F-01), and from Batch 4A manager fixed bookings follow working days and hours, temporary hours, lunch, unavailable periods and the daily limit (F-04, F-45, F-48) |

**Test evidence (Phase 3D.2, Batch 1).** All three PostgreSQL suites (duties, email planning, email intake) are now protected by a fail-closed disposable-database guard and are configured to run in CI. The email-planning suite no longer depends on today's date. Local CI-equivalent run: 152/152 pass, 0 skipped. GitHub Actions has not yet run these changes.

**Daily workload accounting (Phase 3D.2, Batch 2).** A block with recorded progress keeps its full scheduled time in that Singapore day's workload and on the calendar, whatever effort was confirmed. Confirmed effort reduces only the duty's remaining effort, and the unfinished part returns to the backlog once. This time-based model is **the current implementation assumption, not a confirmed EM Services policy**. EMS may instead define the limit as actual effort. Evidence: 11 new engine tests and 6 new PostgreSQL tests, including the two reproduced failures (480 and 540 minutes against a 300-minute limit), now prevented. A mutation check showed the new tests fail without the fix. Local CI-equivalent run: 169/169 pass, 0 skipped. GitHub Actions has not yet run these changes. Details: [audit §14](#14-phase-3d2-remediation-log).

**Manager rejection of email duty requests (Phase 3D.2, Batch 3).** This is email-to-Smart Planning integration, so the B011–B020 classifications above are unchanged. Managers can now reject any pending email duty request for an operational reason, with a 1–500-character reason, as well as rejecting it as a duplicate when matches exist. There are three final states (approved, rejected by manager, rejected as duplicate), and the first committed decision is final. A rejected request leaves the queue and creates no duty or backlog entry. It is not offered as a duplicate candidate, and resubmitting the same task or email returns the rejection. The submitting officer sees the status and the manager's reason in the To Do task details. No migration was needed: the decision uses the existing JSONB decision record. Evidence: new PostgreSQL tests for validation, role and team scope, finality, concurrent approval and rejection, rollback and persistence; route-level authorisation tests for the six email-import endpoints (F-08, partly resolved); and 15 new frontend tests. Ten server mutations and six of seven client mutations were caught; the seventh is an equivalent mutant. Local CI-equivalent run: 173/173 pass, 0 skipped. GitHub Actions has not yet run these changes. Not verified with a live Microsoft manager sign-in; the screens were checked in a local synthetic harness. Deferred: return for correction, matching against historical rejected requests, officer withdrawal and orphaned requests (F-17). Details: [audit §14](#14-phase-3d2-remediation-log) and [duplicate review integration](#a007-smart-duplicate-issue-detection).

**Shared manager-booking validation (Phase 3D.2, Sub-batch 4A).** Every path that creates or changes a fixed booking now runs one server check: create, edit, reassignment and email approval. The check uses the planner's own availability, workload and travel functions, so there is no second scheduling engine. A booking is refused (409) if it falls outside the officer's working days or hours (temporary hours honoured), over lunch (per-weekday lunch honoured) or in an unavailable period. It is also refused if it overlaps other bookings, accepted work, recorded work or travel, takes the day over the daily limit (recorded work and travel counted once; equal to the limit allowed), or leaves too little travel time. A fixed booking must also end by the earlier of its deadline and SLA, with or without a window (400). The officer's planning lock is held throughout; reassignment checks the receiving officer and locks both officers in a fixed order.

Approved policy:
- **No manager override (Q1).**
- **No cross-mailbox Outlook (Q2).** The Assign Duty dialog says the officer's Outlook can't be checked, and a booking that requires verified Outlook is refused with guidance. Sub-batch 4B will revise that option.
- **Travel before the first visit (Q3, an implementation assumption pending EMS confirmation).** A field visit's buffer is reserved before the first or only visit of the day as well as between sites, so the planner also reserves it.

The dialog lists every reason when there are several, opens the relevant sections and keeps the entered values. No migration was needed. Evidence: 5 new pure booking tests, 2 new planner tests, 5 new PostgreSQL subtests (all the reproduced invalid bookings, edits, reassignment, and concurrency between managers, acceptance, preference changes and reassignments) and 3 new frontend tests. All nine server mutations were caught. Local CI-equivalent run: 184/184 pass, 0 skipped. GitHub Actions has not yet run these changes. A booking over the officer's Outlook meeting still cannot be detected from the manager's account. Classifications are unchanged: B014, B015, B016 and B020 stay partial for the reasons in the table above. Details: [audit §14](#14-phase-3d2-remediation-log).

**Meeting protection, post-booking conflicts and officer release (Phase 3D.2, Sub-batch 4B).** When a later change leaves an accepted block or a booking outside the officer's availability, My Plan now names it. Such changes include a new Outlook meeting, new working hours, days or lunch, temporary hours, an unavailable period or a lower daily limit.
- **Marker and summary.** The block gets a subtle marker, and a collapsed summary above the calendar says nothing has been moved.
- **What each conflict names.** Each conflict gives the duty, the day and time, the constraint and who can resolve it.
- **One rule set.** The check reuses the planner's and the booking check's rules, so there is no second rule set. It also covers bookings made before 4A.
- **Outlook.** Outlook overlaps are found in the officer's own browser, from their own calendar, and never shown to others. Each block shows its Outlook status as checked, overlapping, can't be confirmed free, or not checked.
- **Managers.** Managers see conflicts for the bookings they manage, with no Outlook or absence details.
- **Nothing changes by itself.** Nothing is cancelled, shortened or moved automatically, and saving preferences says existing commitments were not changed.
- **Return to Unscheduled Tasks.** Officers can return their own future, unrecorded, flexible blocks. This happens under the planning lock and keeps the duty. A split duty keeps its other segments. The effort returns once, open drafts go stale, and a field visit's travel goes with it. The return is refused, with no change, if another visit would lose its travel time.
- **Fixed appointments.** They stay until a manager moves or reassigns them.
- **Manager Outlook option.** The always-failing "requires verified Outlook" option is replaced by **Let the officer schedule it**. This turns the time into an appointment window that the officer's planner fills only in Outlook-verified free time. There is no cross-mailbox access and no new permission.
- **Draft warnings.** These now use the same named wording.

No migration was needed.

Evidence:
- 4 new conflict tests, 4 new generation tests (F-11) and 1 route test;
- 6 new PostgreSQL subtests (release rules, travel, defensive fixtures, post-booking conflicts, a stale draft after a preference change, and concurrency of releases with progress, edits, cancellation, acceptance and reassignment);
- 9 new frontend tests.

All 34 server and 11 client mutations were caught. Local CI-equivalent run: 199/199 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in or Outlook data was used. **Approved on 27 Dec 2026:** B015 and B020 are Fully implemented. B014 stays partial (loaded-period Outlook check, no live verification). B016 (4C) and B012 (4D) stay partial. Category B coverage after 4B: 7 Fully and 3 Partial. Details: [audit §14](#14-phase-3d2-remediation-log).

**Historical field-visit travel (Phase 3D.2, Sub-batch 4C).** A field visit with recorded progress now keeps the travel reserved before it, for the officer who recorded it, when a manager later cancels, edits or reassigns it (F-46).
- **How.** The visit and its travel are kept in that change's existing history row, with the location and buffer it was planned with. No migration was needed.
- **Where it counts.** Every planning path counts and protects the kept travel: generation, manual edits, acceptance, manager bookings, availability, post-booking conflicts, release and the daily limit. Each counts it once.
- **Recorded flexible visits.** One still in the plan keeps the travel stored with it when an earlier visit changes, and is never given travel it did not have.
- **Lock.** Field-visit setting, buffer and location are locked only for a booking that stays at the same time with the same officer after work there is recorded. Remaining work can still be rebooked elsewhere.
- **My Plan.** Recorded travel is shown with a dashed edge and a short note, and cannot be moved or returned.
- **Ended travel.** The planner now also counts travel that already ended earlier in the day.

Evidence:
- 5 new pure tests, 11 new PostgreSQL subtests (including concurrency) and 3 new frontend tests.
- Of 32 server mutations, 30 were caught and 2 are equivalent. All 10 client mutations were caught.
- Local CI-equivalent run: 215/215 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in was used.

Limitation: a recorded booking still in the plan followed the live travel rules until a manager changed it (L1). **Approved on 27 Dec 2026**, with B016 kept Partial for L1, which Sub-batch 4C.1 addresses. Details: [audit §14](#14-phase-3d2-remediation-log).

**Fixed-appointment historical travel (Phase 3D.2, Sub-batch 4C.1).** Recording progress on a field visit now captures the travel reserved before it, so a recorded appointment keeps that travel from the moment work is recorded, not only once a manager changes it.
- **Migration 10** (approved in principle): one nullable `duty_progress.travel` JSONB column with a shape check. NULL means not captured (progress recorded before migration 10); an empty list means no travel was reserved. Nothing is backfilled. Applied only to guarded, disposable local PostgreSQL, never to Railway. Version 9 is left unused because a teammate branch uses it.
- **Capture.** Written with the progress record, in the same transaction and under the officer planning lock, and never changed afterwards. A failed transaction leaves nothing.
- **One source.** Captured travel comes first, then 4C's history copy for older progress, then 4C's behaviour. Each visit's travel is counted once.
- **My Plan.** Unchanged: travel captured before a recorded appointment is shown as Recorded, exactly like a recorded flexible visit's.

Evidence:
- 2 new pure tests, 10 new PostgreSQL subtests (including concurrency, failed transactions and the migration itself) and 1 new frontend test. The remaining limitation was reproduced before the fix.
- Of 36 server mutations, 28 were caught and 8 are equivalent (results identical by construction, or states the progress rules make impossible).
- Local CI-equivalent run: 227/227 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in was used.

Legacy limitation: progress recorded before migration 10 keeps 4C's behaviour. **Approved on 27 Dec 2026**, with migration 10 approved for local development only: B016 is Fully implemented, giving 8 Fully and 2 Partial (B012, B014). The legacy limitations are retained, and no historical travel is fabricated for older progress records. Details: [audit §14](#14-phase-3d2-remediation-log).

**Mandatory pre-merge and deployment blocker: migration numbering.**
- This branch's migrations 7 and 8 have the same numbers as different migrations on `origin/feature/whatsapp-webhook`. The migrator refuses a database whose recorded version has another name.
- Migration 10 does not resolve this.
- No teammate migration has been renumbered, modified or reconciled, and the shared Railway database has not been accessed or migrated.
- The team must agree migration ordering and the applied migration history before merging or deploying. Details: audit F-55.
- **Update, 31 Dec 2026: merge of `main` resolved and staged, not committed** ([audit §16](#16-merge-of-main-into-featuresmart-planning-31-dec-2026)).
  - **Renumbered.** With the user's approval, this branch's 7, 8 and 10 are now 12, 13 and 14, after `main`'s teammate migrations 1–11. Names, SQL and order are unchanged; 1–11 are untouched.
  - **Verified locally on PostgreSQL 16 (21/21).** A fresh database, and upgrades from `main` and from #35, each with a rerun. A database migrated under the old numbers is refused.
  - **Results (local CI-equivalent).** Backend 319/319, 0 skipped, after one approved change to a teammate test's expected message. Frontend 320/320, 0 skipped. Lint has no errors and adds no warnings beyond the two parents. The build passes.
  - **Railway's recorded migration history is unverified.** It was not accessed. A read-only check of it is a prerequisite for any future deployment. F-55 and F-30 stay open as deployment safeguards until it is verified and the team approves.
  - **Not done.** Not committed or pushed. GitHub Actions, including PostgreSQL 18, has not run.
  - **Later on 31 Dec 2026:** the user committed the merge locally as `3b1babe`. It is not pushed, and GitHub Actions has not run.
- **Pull request review of `30d2a82` (1 Jan 2027): changes made locally, not committed** ([audit §17](#17-pull-request-review-of-30d2a82-1-jan-2027); [follow-up items](SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md)).
  - **Approved by the user** as narrow exceptions to the Category B freeze: both blocking findings (the Team Calendar officer; inactive case links on the officer and manager routes), confirmation focus, the duplicate-review AI limit (F-42), email-import diagnostics (F-21, partly) and broken documentation links. Later the same day, one follow-on correction: both case pickers use the server's case-link rule (archived, cancelled and closed cases are not offered).
  - **Results (local CI-equivalent).** Backend 329/330, 0 skipped: the one failure is Fel's V8 upgrade test, which fails the same way on unchanged `30d2a82` code (audit §17.2). Frontend 332/334 after the picker correction: the 2 failures are Fel's Case Action Centre tests timing out under full load, and they pass alone (327/327 before the correction). Lint 0 errors. The build passes. Each new test fails against the previous code.
  - **Not changed; recorded for the team to agree:** the Outlook wording, Accept on an outdated draft, My Plan translations, F-35, F-44 and date formatting.
  - **F-55 and F-30** stay mandatory pre-merge and deployment blockers until Railway's migration ledger is confirmed. GitHub Actions has not run on these changes.

**Weekly workload visibility (Phase 3D.2, Sub-batch 4D).** Each day's workload is now visible for accepted weeks as well as drafts.
- **Headers.** The Work Week, Week and Day headers of the officer's own plan show a compact line and a thin meter:
  - "5h 30m / 6h 30m", using the configured daily limit;
  - "2h + 4h 20m / 6h 30m" with a draft, the proposed part striped;
  - a warning icon and red when over the limit, amber when approaching it;
  - "Non-working" on days off;
  - a "?" marker when Outlook could not be verified.

  The words carry every state, and the full description is read out and shown on hover. Narrow columns use a short form. Team Calendar, Month and Agenda are unchanged.
- **Schedule review.**
  - A compact daily table: committed, proposed, limit, remaining or excess, and a total.
  - Over-limit days are named, and the weekly remaining capacity never offsets them.
  - Inside the existing collapsed "Capacity and workload": confirmed free time, which can be less than the remaining capacity, and each day by kind.
- **Recorded work (F-47).** Recorded work keeps its whole calendar reservation, while actual effort decides how much of the duty remains. Travel also uses the limit. This is explained once in the review, in a day's description, and in the progress dialog when less than the block is recorded.
- **One count.** The server counts every figure with the planner's own rules, so the number shown is the number enforced. The existing `GET /planning/availability` route returns them for accepted weeks, with the open draft overlaid as proposed. Outlook is the officer's own, read as the planner reads it, and unknown Outlook is never shown as free time. 4B's named warnings are reused unchanged. No migration and no new permission.

Evidence:
- 12 new pure tests, 3 new PostgreSQL subtests and 11 new frontend tests.
- All 16 server and 13 client mutations were caught, after four tests were added for mutations that first survived.
- The screenshot harness found a first-render crash in My Plan before this report. It was fixed and is covered by a new mount test.
- Local CI-equivalent run: 242/242 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in was used.

**Approved on 27 Dec 2026:** B012 is Fully implemented, giving 9 Fully and 1 Partial (B014). The 85% approaching-limit threshold is a UI convention only, not an EMS business rule. Details: [audit §14](#14-phase-3d2-remediation-log).

**Outlook meeting protection (Phase 3D.2, Sub-batch 4E).** My Plan and the planner now read Outlook in the same way, and a meeting that overlaps accepted work is always found while My Plan is open.
- **One reading of Outlook.** The officer's browser and the server treat every Graph availability state the same way:
  - Busy, tentative, out of office, working elsewhere, and a missing or unknown status all hold time.
  - Free and cancelled events hold none, including private free events.
  - A reminder with no length no longer blocks a whole period.
  - A response that can't be read in full is never treated as free time.
- **Every accepted block is checked.** That covers every unrecorded accepted block, the travel before an accepted field visit, and every own booking without progress, whatever the category filter shows. A travel overlap is named, for example "Travel before Lift visit (Tue 29 Dec, 09:30–10:00) overlaps an Outlook meeting at 09:40–09:50."
- **Refresh Outlook** also reloads the calendar, workload and conflicts. A removed meeting clears its warning.
- **Reads stay current.** A slower, older read never replaces a newer one, and an account change never shows the previous account's events.
- **Mobile.** The "Outlook data is incomplete" message now wraps at 390 px.
- **Scope.** SyncAI checks Outlook only while My Plan is open, for the period shown. It does not monitor Outlook in the background.

Evidence:
- A shared fixture of 25 synthetic Graph cases is checked by both server and browser tests.
- 29 new Outlook reader tests and 4 new PostgreSQL subtests cover meetings added, moved or removed before acceptance, unavailable Outlook, edits into meetings, release and replanning, and the appointment-window workflow.
- 39 new frontend tests.
- All 12 server and 13 client mutations were caught.
- Local CI-equivalent run: 275/275 pass, 0 skipped. GitHub Actions has not yet run these changes.

**Live Microsoft verification is outstanding.** `server/.env` points at the shared Railway database, so an API started normally from `server/` would use Railway. The live check must therefore run through a separate local API on the disposable database. (The test server then on port 3000 used a local database.) A guarded runbook is ready. **Proposed:** B014 stays Partial until that live evidence is collected, giving 9 Fully and 1 Partial. Details: [audit §14](#14-phase-3d2-remediation-log).

**Approved on 28 Dec 2026:** Sub-batch 4E's local results. B014 stays Partial, and Category B stays at 9 Fully and 1 Partial. Also approved:
- checking Outlook while My Plan is open, for the loaded period;
- no background monitoring, persistent tokens, new permissions or cross-mailbox access;
- keeping the tentative and working-elsewhere policies.

**Travel before accepted bookings (Phase 3D.2, Sub-batch 4E.1).** The travel SyncAI reserves before an accepted field-visit booking now appears in My Plan when no draft is open.
- **Drawing.** It is drawn as the usual travel card, beside its booking.
- **Checking.** It is checked against the officer's Outlook, whatever the category filter shows. A meeting during it is named, for example "Travel before Lift lobby inspection, Block 118 (Tue 29 Dec, 08:30–09:00) overlaps an Outlook meeting at 08:40–08:50. Ask your manager to move or reassign …". The officer cannot release or drag the booking or its travel.
- **One source.** The server lays the travel out with its existing rules and lists it with the calendar, so nothing is counted twice. An open draft shows its own travel on the days it covers. Recorded and historical travel stays recorded travel.

Evidence:
- Local CI-equivalent run: 277/277, 0 skipped.
- Full frontend: 282/282.
- All 4 server and 10 client mutations caught.
- Screenshots at 1280 px and 390 px.

**New finding F-56 (pre-existing, not fixed):** when an Outlook meeting overlaps part of the travel before a booking, the planner treats the rest of that travel as free: it can schedule work there, and the workload stops counting it. The draft does warn. Fixing it changes the scheduling engine, so it needs approval.

**Proposed:** B014 stays Partial pending live evidence (E1–E14) and the F-56 decision. Details: [audit §14](#14-phase-3d2-remediation-log).

**Live Microsoft check (29 Dec 2026, completed).**
- **Account.** The school tenant requires administrator approval for calendar access, so the check uses the user's own personal Microsoft account (Calendars.Read only), with synthetic meetings and the local `syncai_live` database. The AI, email-intake and WhatsApp services stayed off.
- **Passed:** E1–E12 and E14. These cover live Outlook meetings in My Plan, scheduling around them, a new meeting blocking acceptance, a named conflict after refresh, return and replan, workload, persistence, the appointment window, the booking travel with no draft open, and the filter.
- **E13.** Passed. The marking and the conflict summary are shown, F-56 was confirmed live (Thursday read 1h 10m), and after the fix the "+1" pill sits whole inside the card. The user reported the expanded wording and the dark theme as good, without screenshots.
- **Proposed, awaiting approval:** B014 Fully implemented, giving Category B ten Fully. Caveats: an EMS tenant may need administrator consent for Calendars.Read; the manager side is verified locally only; F-56 is documented.
- **Approved on 29 Dec 2026:** Sub-batches 4E and 4E.1, the live results and the UI fixes. B014 is Fully implemented for the verified personal Microsoft account workflow, and all ten Category B features are functionally implemented, with the documented limitations and deployment blockers (including F-55) retained. The school or EMS tenant and a live Microsoft manager sign-in are not verified.

**My Plan UI fixes (29 Dec 2026, local).**
- **The "+1 more" overlap pill.** It was squeezed to the hidden meeting's 15 px and cut in half, FullCalendar's sticky rule let it shift, and it ended past the card's edge. It now keeps its full height and stays inside the card.
- **Dark theme (F-26, My Plan part).** There is now a dark value from Fluent tokens for every fixed colour in `planning.css`. The light theme is pixel-identical apart from the pills.
- **Dark theme, My tasks part.** The two remaining F-26 colours on My tasks (the To Do duplicates panel) now have dark values. The duplicate-AI label goes from 2.62:1 to 7.44:1. F-26 is resolved locally.
- **Evidence.** A new stylesheet test (5/5, 8/8 mutations caught); full frontend 287/287; lint exit 0; build passes.

**F-56 travel under a conflict (29 Dec 2026, local).**
- **Cause.** In E13 the planner dropped the 30-minute travel before the Thursday booking because Meeting F (09:40–09:50) sat inside it. Thursday counted the booking and the meeting, 70 minutes, instead of the union, 90. The rest of the travel was also free for other work. It was a defect, not the approved accounting.
- **Fix.** One change in the shared travel layout: that travel now stays reserved, counted once, and the conflict is still named. The workload, the calendar, the planner, edits, acceptance and the manager booking check agree. As before, no travel is reserved outside working hours. No migration and no client change.
- **Evidence.** 7 new tests and 1 new PostgreSQL subtest, which fail on the old engine; 5/5 mutations caught; local CI-equivalent run 285/285; full frontend 287/287 on the third of three runs (two load timeouts before it); lint and build pass.
- **Follow-up on approval.** Travel that working hours or the previous visit shortens is now named as short. For example: "Only 15 of the 30 minutes of travel needed before … fall within your working hours." A shortened leg is never treated as the full travel; the planner and the booking check still refuse new work that would need one. Two of the user's tests take the explicit wording. 4/4 mutations caught; local CI-equivalent run 285/285.
- **Live.** E13 was repeated with the restarted live API on 29 Dec 2026 and passed, as reported by the user (no screenshots kept): Thursday read 1h 30m with Meeting F, the booking and its travel were protected and named, nothing moved, and deleting F cleared the warning at 1h 30m. The database confirms the booking was unchanged. **F-56 resolved. Category B is frozen from here.** Details: [audit §14](#14-phase-3d2-remediation-log).

**Phase 5A: A001 Quick Task Capture (29 Dec 2026, local).** Category B stays frozen; A001 reuses the duty model and the planner unchanged. See the A001 row below and [audit §15](#15-phase-5a-a001-quick-task-capture-category-a-29-dec-2026).
- **Evidence.** A001 PostgreSQL suite 13/13; 18/18 mutations caught; backend default run 187 pass, 5 skipped; full frontend 301/301; lint and build pass; 56 screenshots (light and dark, desktop and mobile, synthetic data). Local CI-equivalent run 298/298 before the final test change; its rerun is outstanding because Docker Desktop stopped.
- **Follow-up (30 Dec 2026), after approval in principle.**
  - **Backend.** The local CI-equivalent rerun with the final code and tests passed 298/298, 0 skipped. Every database-gated suite ran, and the migration tests passed; there was no Railway contact. Mutations 21/21 caught; full frontend 302/302; lint unchanged; build passes.
  - **Officers now see why they can't edit.** When a manager's change or a team move has ended their rights, task details say so in place of Edit task and Delete task. The ownership policy is unchanged.
  - **The typo question.** The stored history cannot tell a manager's typo fix from a priority or deadline change, so the conservative rule is needed for now.
  - **New finding F-57, not fixed.** A manager's case-only re-link is not recorded, so it leaves the officer's rights in place. It needs a decision. *Fixed later the same day (below).*
  - **Live check prepared, not yet run:** `.cache/phase-5a-a001/live/RUNBOOK.md`.
  - **Clean-up.** `syncai-batch4e-pg` removed; `syncai-a001-pg` kept for the live check.
- **F-57 corrected (30 Dec 2026), option (a), a narrow approved exception to the Category B freeze.** See [audit §15.7](#157-f-57-correction-and-the-no-op-save-30-dec-2026).
  - **The change.** A manager's change of only a task's case link (link, replace or remove) is now recorded in the duty history under a new revision, with the case before and after, in one transaction. That ends the creator's rights, and "Added by you" stays. The plan, its travel, the workload and progress stay as they were: stored travel legs move to the new revision.
  - **Residual.** Once work is recorded, the change is saved unrecorded as before. A new revision would break recorded progress and the rebooking review, and the officer can no longer change such a task anyway.
  - **No-op saves.** A manager's save that changes nothing no longer counts as a change. Before, it ended the officer's rights and returned accepted blocks to the backlog.
  - **Evidence.** A001 suite 16/16, in five runs; duties suite 53/53; local CI-equivalent 301/301, 0 skipped; 28/28 mutations caught; full frontend 302/302; lint unchanged; build passes. Two of the user's own Category B tests were updated for the approved behaviour.
  - **Runbook.** It gains identity checkpoints, the F-57 scenario (A12c) and an optional no-op check (A12d). Still no migration, no Railway contact and nothing committed.
- **A001 live check completed (30 Dec 2026), steps 1–13 with A12c and A12d.** See [audit §15.8](#158-a001-live-check-in-the-running-app-30-dec-2026).
  - **Set-up.** Local `syncai_live` in `syncai-a001-pg`, the guarded launcher, and two of the user's personal Microsoft accounts: the officer, and a manager whose role was given locally. Synthetic cases only; no Railway contact.
  - **Result.** Every step passed. The database confirmed each result it can show, and every case was unchanged. F-57 passed live: the manager's case-only change was recorded as `case_link` and locked the officer out, and "Added by you" stayed. Screenshots were received for A11b, A12a and A12b; the rest is the user's report.
  - **Not shown live.** A scheduled block keeping its time after a case-only change; the automated tests cover it. Not verified: a live Microsoft manager sign-in and the school or EMS tenant. GitHub Actions has not run.
  - **Approved on 30 Dec 2026:** A001 Fully implemented for the approved design. A010 stays Partial. F-55 still blocks merge and deployment.

### Phase 2D AI-assisted review

| Capability | Full-stack status | Evidence and remaining work |
| --- | --- | --- |
| Structured duty recommendations | Implemented for approved synthetic examples | Groq reviews operational considerations, priority, focus, splitting and missing information. Backend validation and a server-owned fixture allowlist gate the results. Real EMS processing requires approval. |
| Schedule explanations | Implemented | Draft review shows scheduler decisions for all duties and optional AI-selected highlights for approved synthetic examples. Staff can generate, edit and accept drafts independently of AI availability. |
| Human approval and audit | Implemented | Managers can approve supported changes to eligible duties in their scope. Approval checks the reviewed revision, records the recommendation and changes in duty history, and makes affected drafts stale. Verified live with a focus preference and tested with a manual priority change. |
| B019 progress correction | Future scope | Confirmed progress is preserved. The parity report describes a future correction workflow and the authority EMS needs to confirm. |

### Phase 3C.5 Task Intelligence

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| A001 | Quick task capture | **Fully implemented** for the approved design, option A (approved 30 Dec 2026 after local verification, the F-57 fix and the live check, audit §15.8; not verified: a live Microsoft manager sign-in and the school or EMS tenant; GitHub Actions has not run) | Officers add their own flexible tasks from **Add task** in My Plan, standalone or as a breakdown of one of their own open cases (several tasks saved atomically, with the total effort). Tasks go straight to Unscheduled Tasks and are planned like any flexible duty; no Outlook, To Do or AI is needed. Officers edit or delete only their own unscheduled tasks without progress; a manager's change, a reassignment or a team move ends those rights. Managers see "Added by officer" and keep their rights. No migration. Officer self-capture without approval is an approved design decision, not EMS policy. Outstanding: a live check (runbook ready, with the F-57 scenario) and GitHub Actions. F-57 (a manager's case-only re-link was not recorded) was fixed locally on 30 Dec 2026, under option (a); the local CI-equivalent passed 301/301 after it. Details: [audit §15](#15-phase-5a-a001-quick-task-capture-category-a-29-dec-2026) |
| A010 | Task breakdown into steps | Partially implemented | Phase 5A contributes a **manual** case breakdown: one case becomes several independent, trackable tasks. AI-suggested steps for real cases and steps tracked within a single task are not implemented, so A010 is not complete: the manual breakdown is built, the AI-assisted one is not. |
| A007 | Smart duplicate issue detection | Implemented and verified in the approved synthetic email import pilot | Backend normalises known asset synonyms, block and floor references, retrieves scoped candidate duties and pending requests, and requires a reviewed justification before creating another duty. Managers can approve, or reject as a duplicate, after a fresh check. Since Phase 3D.2 Batch 3 (F-03, verified locally), they can also reject any pending request for an operational reason, and rejected requests are excluded from duplicate candidates. Two separately received synthetic emails reached SyncAI through the live Power Automate/To Do flow; deterministic and live Groq comparisons identified related reports. The seeded local manager rejected both new requests, retaining the existing duty; exact-source replay remained idempotent. Migration 8 persists both decisions. See [duplicate review integration](#a007-smart-duplicate-issue-detection). |

---

## Smart Planning parity

*Part 2 of 11. Original: `SMART_PLANNING_PARITY.md`.*

The [original HTML prototype](../../../prototype/index.html) loads its own CSS and JavaScript. Its active My Plan route runs through [app.js](../../../prototype/js/app.js), [plan.js](../../../prototype/js/pages/plan.js), and [smartPlan.js](../../../prototype/js/pages/smartPlan.js). The React My Plan route loads [TeamCalendar](../../../client/src/features/planning/TeamCalendar.jsx) through [MemberPortal](../../../client/src/pages/MemberPortal.jsx). The prototype remains the functional reference for scheduling and is unchanged by this refinement.

The table describes parity in the React and Express application. A feature can be fully implemented and still require verification in a live Microsoft tenant. Test filenames in the last column are relative to the prototype, client, or server test directories named in the row.

| Original HTML prototype feature | Original implementation or file | Corresponding React component | Required backend service | Current implementation status | Remaining work | Verification or test coverage |
| --- | --- | --- | --- | --- | --- | --- |
| Daily and weekly schedule generation and preview | [smartPlan.js](../../../prototype/js/pages/smartPlan.js), [smartSchedule.js](../../../prototype/js/smartSchedule.js) `buildSmartSchedule`, [scheduleReview.js](../../../prototype/js/scheduleReview.js) `generateDraft` | TeamCalendar and CalendarToolbar display calendar periods | Shared deterministic scheduling service and draft store | Partially implemented | Generate proposals for explicit dates and overlay proposed blocks in the calendar. | Prototype `smart-planning.test.mjs` and `schedule-review.test.mjs`. Browser fixture verifies calendar views only. |
| Outlook meetings and fixed commitments on the same calendar | [plan.js](../../../prototype/js/pages/plan.js), `protectedCommitments` in [smartSchedule.js](../../../prototype/js/smartSchedule.js) | TeamCalendar, OutlookEventDetails, DutyDetails, useOutlookEvents | Existing duty calendar API and delegated Graph adapter | Fully implemented | Verify the unified view with a real consented Microsoft mailbox. Scheduling around the commitments is tracked separately. | Client Graph and calendar-event tests. Chrome rendered both fixture sources and a read-only Outlook detail dialog. |
| Protected commitments remain immovable | [smartSchedule.js](../../../prototype/js/smartSchedule.js), [scheduleReview.js](../../../prototype/js/scheduleReview.js) | TeamCalendar sets `editable={false}`. OutlookEventDetails has no write actions. Authorised managers can edit SyncAI duties through DutyDetails. | Existing duty store. Phase 2 draft edits must validate against protected commitments. | Fully implemented | Keep proposed-block edit permissions separate from protected events when introducing drag-and-drop. | Client Graph consent and GET tests, Chrome read-only dialog, PostgreSQL manager edit and cancellation tests. |
| Calendar navigation and own-calendar data scope | [plan.js](../../../prototype/js/pages/plan.js), [smartPlan.js](../../../prototype/js/pages/smartPlan.js) | CalendarToolbar, TeamCalendar, useOutlookEvents | Existing delegated `/me/calendarView` adapter and role-scoped duty calendar API | Fully implemented | Verify real Outlook date navigation in a consented tenant. | Chrome verified seven-day and five-day requests, weekly stepping, and no Outlook display in team mode. Client Graph tests cover UTC request boundaries and paging. |
| Manager assignments, colleague calendar access and team filters | [taskCapture.js](../../../prototype/js/taskCapture.js) `taskAssignees`, [smartPlan.js](../../../prototype/js/pages/smartPlan.js) `currentPlanningOfficer` | AssignDutyDialog, CalendarToolbar, TeamCalendar | Existing Express assignment and calendar routes, PostgreSQL duty store | Fully implemented | Add workload and escalation information separately. | Live isolated PostgreSQL route tests cover access, team scope, persistence, cancellation and optimistic concurrency. Client planning tests cover intersecting filters and Chrome exercised category filtering. |
| Flexible work enters the officer's backlog | [taskCapture.js](../../../prototype/js/taskCapture.js), [state.js](../../../prototype/js/state.js) `openTasksFor`, [smartPlan.js](../../../prototype/js/pages/smartPlan.js) | UnscheduledTasks, TeamCalendar | Existing duty store and authorised calendar API | Fully implemented | Add proposal-specific reasons to the backlog during draft review. | PostgreSQL tests retrieve the correct officer's backlog after reopening the API and connection pool. Chrome opened and closed the fixture drawer. |
| Task capture, statuses and case dependencies | [taskCapture.js](../../../prototype/js/taskCapture.js), [taskCaptureDialog.js](../../../prototype/js/pages/taskCaptureDialog.js), [tasks.js](../../../prototype/js/pages/tasks.js) | AssignDutyDialog and DutyDetails cover duty creation, edit and cancellation | Canonical planning task inputs from duties and eligible case or task records | Partially implemented | Carry forward officer task capture, supported statuses, case links, dependencies and elapsed effort where applicable. Avoid duplicate task records. | Prototype `task-capture.test.mjs`, `smart-planning.test.mjs`. Current server tests cover duty create, update and cancellation. |
| EM Services' four operational considerations | [cases.js](../../../prototype/js/cases.js) `CASE_PRIORITY_ORDER`, [taskIntelligence.js](../../../prototype/js/taskIntelligence.js) `priorityFactors` | AssignDutyDialog and DutyDetails capture and show Service, Safety, Residents’ well-being and Actual concern | Existing duty factor fields. Future evidence and priority adapter. | Partially implemented | Map operational evidence and carry the factor explanations into proposals. | Prototype `smart-planning.test.mjs` checks explanation order. Server duty validation tests check accepted factor fields. |
| Explainable task ranking | [taskIntelligence.js](../../../prototype/js/taskIntelligence.js), [ai.js](../../../prototype/js/ai.js) `scoreTask`, ordering in [smartSchedule.js](../../../prototype/js/smartSchedule.js) | DutyDetails and UnscheduledTasks show recorded factors | Deterministic ordering with a reason for each priority decision | Partially implemented | Explain why tasks rank where they do, separating recorded factors from the scheduler's actual ordering. | Prototype `rules.test.mjs` covers score and hard constraints. `smart-planning.test.mjs` covers deadline ordering and manual priority ties. |
| Relationship between EMS considerations, demo scores and scheduling order | [ai.js](../../../prototype/js/ai.js), [smartSchedule.js](../../../prototype/js/smartSchedule.js), [prototype scoring notes](../../demo-script.md) | No scheduling order or score in the React calendar | Versioned, deterministic priority policy | Requires client confirmation | Confirm any production use of demo scoring weights or any change to precedence. Preserve the active My Plan order in parity fixtures. | Prototype `rules.test.mjs` records the assumed weights. `smart-planning.test.mjs` records actual scheduling order. |
| Schedule preferences, working days and hours | [schedulePreferences.js](../../../prototype/js/schedulePreferences.js), [schedulePreferencesDialog.js](../../../prototype/js/pages/schedulePreferencesDialog.js) | CalendarToolbar offers a Monday–Friday display. TeamCalendar shows a default time window. | Officer-scoped PostgreSQL preference storage and server validation | Partially implemented | Configure officer-specific working days and hours. Keep the current Working week display separate from scheduling availability. | Prototype `smart-planning.test.mjs` checks validation, permitted scope and persistence. Chrome confirms five visible weekdays. |
| Lunch breaks and focus periods | [schedulePreferences.js](../../../prototype/js/schedulePreferences.js) `lunchForDate`, [smartSchedule.js](../../../prototype/js/smartSchedule.js) `dailyCapacity` and `selectSlot` | None in My Plan | Preference service and interval-based scheduling rules | Not implemented | Carry weekday-specific lunch protection, validated focus periods and fallback to ordinary free slots. | Prototype `smart-planning.test.mjs` covers weekday lunch and draft invalidation. |
| Estimated and remaining task duration | [taskCapture.js](../../../prototype/js/taskCapture.js) `taskDuration`, [smartSchedule.js](../../../prototype/js/smartSchedule.js) `remainingDuration` | AssignDutyDialog, DutyDetails, UnscheduledTasks | Existing duty estimates. Calculation of remaining effort in the planning service. | Partially implemented | Account for elapsed work and flag fixed appointments shorter than remaining effort. | Prototype smart-planning tests cover short or elapsed commitments. Client planning and server duty tests cover duration inputs. |
| Deadline and SLA constraints | [taskIntelligence.js](../../../prototype/js/taskIntelligence.js) `taskDeadline` and `deadlineAlert`, [smartSchedule.js](../../../prototype/js/smartSchedule.js) | AssignDutyDialog, UnscheduledTasks and DutyDetails | Explicit deadline, SLA and statutory inputs. Effective deadline resolver. | Partially implemented | Keep earlier-of-SLA-or-task-deadline handling and hard scheduling cutoffs. Preserve the source and reason. | Prototype smart-planning tests cover earlier SLA and hard deadline failures. PostgreSQL fixture preserves the recorded duty deadline. |
| Daily limits and weekly workload or free capacity | [smartSchedule.js](../../../prototype/js/smartSchedule.js) `dailyCapacity`, [smartPlan.js](../../../prototype/js/pages/smartPlan.js) `renderDaily` and `renderWeek` | TeamCalendar | Capacity service using protected interval unions, preferences and remaining effort | Not implemented | Show per-day and weekly workload and capacity. Flag overload and distinguish unknown from confirmed availability. | Prototype smart-planning tests cover daily caps and weekly allocation. |
| Conflict validation before a fixed duty becomes protected | [smartSchedule.js](../../../prototype/js/smartSchedule.js) `dailyCapacity`, [planningIssues.js](../../../prototype/js/planningIssues.js) | AssignDutyDialog validates timestamps, TeamCalendar displays saved blocks | Transactional overlap check for SyncAI commitments, plus an authorised availability policy | Partially implemented | Reject conflicting create and edit operations. Confirm how a manager can validate Outlook availability without seeing colleague meeting details, and define what happens when availability is unknown. | Server tests check timestamp validation and persistence. The duty store currently has no overlap check. Prototype tests cover conflict warnings and protected blocks. |
| Conflict feedback and manual flexible-block moves | [planningIssues.js](../../../prototype/js/planningIssues.js) `blockingPlanningIssues`, [legacy planner](../../../prototype/js/pages/planner.js) `saveBlock`, [planner.js](../../../prototype/js/planner.js) `checkPlan` | TeamCalendar currently displays non-editable persisted events | Shared draft validation for proposed moves and final acceptance | Not implemented | Limit drag and equivalent keyboard editing to flexible proposal blocks. Revalidate protected overlaps, constraints and dependencies on the server. | Prototype planning-issues and rules tests. No React drag or draft validation coverage. |
| Explanations for unscheduled tasks | [smartSchedule.js](../../../prototype/js/smartSchedule.js) `buildSmartSchedule`, [smartPlan.js](../../../prototype/js/pages/smartPlan.js) | UnscheduledTasks | Structured per-task outcomes from the scheduler | Partially implemented | Show proposal-specific reasons such as no continuous slot, overdue deadline, dependency, no availability or insufficient capacity. | Prototype smart-planning tests cover hard deadlines, capacity and fixed work. Browser confirms the existing backlog only. |
| Scheduling Review Required and corrective actions | [planningIssues.js](../../../prototype/js/planningIssues.js) `scheduleIssues`, [planningIssuePanel.js](../../../prototype/js/pages/planningIssuePanel.js) | None in My Plan | Issue classification and suggested corrections based on constraints | Not implemented | Present blocking issues, protected warnings, candidate windows, reschedule guidance and task links in the calendar review. | Prototype `planning-issues.test.mjs` covers issue classification, acknowledgement and request eligibility. |
| Manager schedule change requests and escalation | [planningIssues.js](../../../prototype/js/planningIssues.js) `requestScheduleChange`, [my-requests.js](../../../prototype/js/pages/my-requests.js), [approval-governance.js](../../../prototype/js/pages/approval-governance.js) | No schedule request or manager review in My Plan | Persisted, team-scoped schedule adjustment request and audit trail | Not implemented | Preserve request eligibility, duplicate prevention, reasons, status, manager review and protected data. | Prototype `planning-issues.test.mjs` and `operational-change-approval.test.mjs`. |
| Draft acceptance, rejection and replacement | [scheduleReview.js](../../../prototype/js/scheduleReview.js) `reviewDraft`, `acceptDraft`, `discardDraft`, [state.js](../../../prototype/js/state.js) | None in My Plan | PostgreSQL draft and accepted-block lifecycle with transactional acceptance | Not implemented | Preserve acknowledgement, cross-date and cross-officer duplicate checks, accepted history, and discard without changing source tasks or accepted schedules. | Prototype `schedule-review.test.mjs` covers daily and weekly acceptance, duplicate protection, rejection and persistence. |
| Stale draft detection | [scheduleReview.js](../../../prototype/js/scheduleReview.js) `planningInputs` and `changedPlanningInputs` | None for schedules. Duty details already use assignment revisions. | Input versions or fingerprints checked transactionally on acceptance | Not implemented | Check tasks, prerequisites, preferences, officer availability and protected commitments. Require regeneration and identify the changed inputs. | Prototype schedule-review and smart-planning tests. PostgreSQL test verifies assignment edit revisions only. |
| Validation, warnings and empty states | [smartPlan.js](../../../prototype/js/pages/smartPlan.js), [schedulePreferences.js](../../../prototype/js/schedulePreferences.js), [planningIssues.js](../../../prototype/js/planningIssues.js) | TeamCalendar, UnscheduledTasks, AssignDutyDialog, GraphErrorBar | Existing duty validation and availability handling. Future preferences and planning review validation. | Partially implemented | Preserve distinct empty backlog, no working availability, all work scheduled, missing Outlook, stale proposal and warnings. | Chrome verified unknown Outlook availability and clear disabled Assign duty explanation. Prototype suites exercise planning warnings and validation. |
| Earlier planner strategies, alternatives, emergency rescheduling and simulation | [planner.js](../../../prototype/js/planner.js), [legacy planner page](../../../prototype/js/pages/planner.js), [simulation.js](../../../prototype/js/simulation.js) | No equivalent in My Plan | Single scheduling service with any approved strategy and simulation extensions | Requires client confirmation | The active My Plan route uses a different scheduler from these earlier demo tools. Confirm which extensions are required before bringing them into the shared service. | Prototype `rules.test.mjs` and simulation-related rules tests. No React parity coverage. |

### Reusable rules and migration adapters

- Use [smartSchedule.js](../../../prototype/js/smartSchedule.js) as the primary scheduling reference. Port interval merging, protected time subtraction, workday and daily limits, focus-first slot selection, dependency checks and reason generation as deterministic functions. Pass a Singapore-aware clock, normalised intervals and authorised records explicitly. The prototype reads seeded state and a fixed demo clock.
- Port [schedulePreferences.js](../../../prototype/js/schedulePreferences.js) validation and weekday lunch lookup. Preserve defaults, interval ordering and legal time bounds. PostgreSQL should own production preferences.
- Reuse [taskIntelligence.js](../../../prototype/js/taskIntelligence.js) deadline selection and factor explanations. The active scheduler orders by effective deadline, manual priority and task ID. [ai.js](../../../prototype/js/ai.js) supplies a separate numeric explanation with proposed demo weights. Keep those paths distinct until EM Services confirms any production changes, including precedence between hard safety or statutory constraints and other recorded concerns.
- Port [planningIssues.js](../../../prototype/js/planningIssues.js) and [scheduleReview.js](../../../prototype/js/scheduleReview.js) as backend validation and review rules. Replace in-memory draft state, demo-date fingerprints and local storage with versioned input snapshots, transactional writes and an audit trail. Use the same preflight rules for proposed moves and final acceptance.

### Phase 1 verification

| Scope | Result |
| --- | --- |
| React and Microsoft Graph fixtures | Chrome rendered one calendar with Outlook meetings and SyncAI duties, verified that Outlook details were read-only, and verified that private fixture events were reduced to Busy. It confirmed week and working-week ranges, exact current-time marker visibility, weekend styling, calendar navigation, the assignment hint, the collapsible backlog, team category filtering and the failed Outlook state. Client tests cover officer/category filter intersection, Graph paging, UTC bounds, scoped tokens, malformed responses and event normalization. |
| Live PostgreSQL 16 | All 42 server tests passed with a temporary loopback-only PostgreSQL instance. The duty integration test uses isolated fixtures and a mock identity verifier. It verified role and team permissions, manager create/edit/cancel, the officer's flexible backlog, new API session and pool persistence, visibility redaction and stale concurrent updates. |
| Live Microsoft tenant | Pending. Browser Graph requests and tokens were fixture responses. Real mailbox consent, returned events and navigation against Microsoft require a signed-in test mailbox. The PostgreSQL integration does not verify real Entra sign-in or deployed infrastructure. |
| Build and automated suites | Production client build passed. All 121 client and 184 prototype tests passed. The prototype suite ran on its pinned Monday demo date, 16 November 2026, consistent with CI. |

### Phase 2A implementation

See the [B011–B020 feature tracker](#smart-planning-feature-tracker) for current feature-level status. The comparison and verification above record the Phase 1 baseline.

- The active My Plan route in [smartPlan.js](../../../prototype/js/pages/smartPlan.js) uses [smartSchedule.js](../../../prototype/js/smartSchedule.js) for intervals and contiguous flexible slots, [schedulePreferences.js](../../../prototype/js/schedulePreferences.js) for working times, [taskIntelligence.js](../../../prototype/js/taskIntelligence.js) for effective deadlines and explanations, [planningIssues.js](../../../prototype/js/planningIssues.js) for conflict review, and [scheduleReview.js](../../../prototype/js/scheduleReview.js) for proposal lifecycle. The earlier [planner.js](../../../prototype/js/planner.js) implements alternative strategies, travel estimates, splitting and related experimentation. The React interface and the original prototype remain intact. Priority ordering and weights were left as they were.
- The new [availability service](../../../server/src/planningAvailability.js) ports the interval and preference rules. It distinguishes confirmed free intervals and unverified windows, uses half-open ranges, and accepts trusted Outlook busy intervals, accepted schedules and availability exceptions as separate inputs. The current server pulls fixed duties and preferences from PostgreSQL. Accepted schedules and availability exceptions have no persisted source yet. Microsoft Graph remains delegated and read-only in the browser. Browser data cannot certify another officer's mailbox or serve as evidence to approve a fixed booking.
- The [duty store](../../../server/src/dutyStore.js) validates fixed writes under a per-officer transaction lock and checks known protected intervals. A booking marked Outlook-dependent is rejected unless a trusted server adapter confirms coverage for the entire slot. No live adapter is configured in the app. Regular SyncAI-only bookings are still available, and flexible duties may carry an allowed window without reserving it.
- The [migration](../../../server/src/dutySchema.js) adds a per-officer `schedule_preferences` table, a nullable `duty_assignments.appointment_window` PostgreSQL range and a `requires_outlook` flag defaulting to false. Existing assignments retain their prior type and time. Appointment windows remain visible only to the owner and authorised managers with full duty access.
- The API adds own-account endpoints `GET /api/planning/preferences`, `PUT /api/planning/preferences`, and `GET /api/planning/availability?start=…&end=…`. The existing assignment endpoints accept optional `windowStart`, `windowEnd` and `requiresOutlook` fields. Only managers can write assignments, within their existing team scope.
- Future approved case work should link duties to the canonical Case Action Centre record through an authorised backend reference. The existing duty and assignment model remains the integration point. This phase adds neither duplicate case storage nor a Power Automate intake.

#### Phase 2A verification

- All 45 server tests passed against an isolated PostgreSQL 16 instance. The API fixture verifies preference creation, updates, account isolation and persistence across pool/API restart. It also verifies unknown Outlook, an untrusted client verification claim, and two concurrent fixed writes for the same officer and interval yielding one booking and one conflict.
- All 122 client tests passed, including appointment-window serialization in Singapore time. The production build passed. All 184 original prototype tests passed on the same pinned demo date as Phase 1.
- Tenant verification remains open. Test a trusted server integration with complete, partial and unavailable coverage, consent and team authorization, and overlapping, adjacent and private events. Server interval tests use synthetic Outlook coverage. They establish server behavior without confirming live Microsoft restrictions or mailbox access.

### Phase 2B implementation

- [smartSchedule.js](../../../server/src/smartSchedule.js) ports the active prototype's earliest deadline or SLA ordering, recorded manual priority tie-break, continuous slot placement, protected intervals and daily workload limits. It tries preferred focus windows for duties marked as requiring focus, then explains the normal-slot fallback. Recorded EM Services factors explain the work in Service, Safety, Residents’ well-being and Actual concern order. These fields have no numerical weights. Established legacy strategies, travel, splitting and carry-over are outside this phase.
- [scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js) generates an officer-scoped draft with an input fingerprint. It accepts or discards the draft transactionally under the same per-officer lock as duty and preference writes. Acceptance fetches fresh Outlook coverage, checks for changed inputs and validates every stored slot against the fresh constraints. Accepted blocks are additive and stay in the calendar during review of another draft. Manager edits or cancellation release an accepted slot for the affected duty, with the original proposal left in history.
- The migration adds `schedule_drafts` and `schedule_entries`, with unique active draft and assignment constraints, plus optional `sla_due`, `manual_priority` and `requires_focus` fields on duties. Both tables remain scoped to the draft owner at the API layer. New routes are `GET /api/planning/drafts`, `POST /api/planning/drafts` with date, mode and expected prior draft ID, and `PATCH /api/planning/drafts/:id` with accept or discard. The calendar endpoint includes the owner's active accepted entries.
- [planningOutlook.js](../../../server/src/planningOutlook.js) uses a verified SyncAI API assertion and the API registration's optional `ENTRA_PLANNING_CLIENT_SECRET` to exchange for delegated `Calendars.Read`. The API queries the officer's own Microsoft Graph calendar view using read-only time, all-day, cancellation and availability fields. It preserves Singapore all-day boundaries, handles recurrence through calendarView, and treats failed or partial coverage as unknown. It validates next-page targets and never stores Microsoft tokens or event details. Configure consent for the confidential API registration in a test tenant before enabling this option. The existing browser Outlook view retains its independent delegated flow. [Microsoft Entra OBO documentation](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-on-behalf-of-flow).
- The current Groq integration serves Ask SyncAI. Draft scheduling and explanations are deterministic. A later AI explanation feature could summarize the engine's structured reasons if the product approves its privacy and data handling. The AI provider should never calculate trusted availability or authorize acceptance.
- My Plan overlays labelled proposed and accepted events in the existing FullCalendar workspace. Its review dialog shows available and remaining capacity, proposed and protected workloads, deadline risks and unscheduled reasons. Discarding a draft leaves accepted entries and duties intact.

#### Phase 2B verification

- Chrome opened Schedule Preferences, changed the daily limit, saved it and reopened the dialog to confirm persistence. The browser then generated a weekly proposal, opened a proposed event, reviewed and accepted the draft, generated a daily proposal, and discarded it. The accepted blocks remained visible. These checks used the real Express app and temporary PostgreSQL 16 with synthetic Entra and Outlook fixtures.
- All 49 server tests passed with isolated PostgreSQL, including concurrent acceptance, stale Outlook and preference inputs, role and owner checks, restart persistence, and rejection without changing accepted work. All 122 client tests and 184 prototype tests passed. The client production build passed. Live Microsoft tenant verification remains pending.

### Phase 2C.1 implementation

- `planning_exceptions` stores officer-owned unavailable periods and one temporary working-hours override per Singapore date, with revision checks. Officers can manage their records from Schedule Preferences. The calendar shows them in My Calendar. The API adds `GET/POST /api/planning/exceptions` and `PATCH/DELETE /api/planning/exceptions/:id?revision=…`. One unavailable interval can cover annual or medical leave, training, or a partial day. The record stores time and type only, so medical details are neither required nor shared.
- Draft edits use `PUT /api/planning/drafts/:id/entries/:assignmentId` with the draft revision and a planned start or null to return the duty to backlog. The migration adds `schedule_drafts.edit_revision`. FullCalendar moves and accessible date/time edits share this endpoint. Officers can undo the latest change in the session. Server-side conflicts include protected intervals, lunch, unavailable periods, other duties, workload, appointment windows and deadlines. Successful edits recalculate workload. Failed edits return up to three valid alternative starts where available. Advisory warnings remain in draft review.
- Validation uses current Outlook coverage and the same availability and placement checks on edit and acceptance. Exception and duty writes are serialized with draft changes. An exception change that affects the draft period makes the draft stale. Overlapping existing protected events stay visible as an advisory warning. Placing a proposed duty over either is blocking. Missing trusted Outlook coverage still blocks editing or acceptance of bookable entries.
- The active prototype's `smartSchedule.js` sorts by earliest effective deadline, manual priority and task ID. Phase 2C.1 preserves this sequence. The separate prototype `ai.js` scored safety and statutory urgency using demo weights. The current scheduling order matches the active My Plan flow, but does not establish that deadline-first ordering covers all EMS emergency safety escalation expectations. Confirm that policy with EMS before making it a production rule. No priority weights or Groq scheduling calls were added.

#### Live Outlook verification

An app owner and, where required, a tenant administrator should follow the [Generate Schedule setup guide](../../../client/README.md#outlook-setup-for-generate-schedule) on the registration matching `ENTRA_CLIENT_ID`. The guide covers delegated `Calendars.Read`, tenant consent, the server-only `ENTRA_PLANNING_CLIENT_SECRET` value, frontend redirect, and restarting Express.

Using the signed-in Sync AI worker in the running app, daily and weekly drafts placed assigned work within working hours, lunch constraints and a recorded appointment window. A valid drag from 08:30 to 09:30 saved. Dragging into the 11:15–14:15 fixed appointment or a real Outlook Busy block was rejected. Manual editing rejected conflicts and offered valid alternatives. A temporary availability exception made a draft stale and affected regeneration. The exception was removed after the check.

A real Outlook appointment marked Busy on 7 December 2026 from 09:45 to 10:15 SGT appeared in My Plan. Extending that test appointment caused the server to reject the older draft as stale. After restoring the original appointment window, the regenerated schedule was accepted with fresh Outlook availability. Accepted work persisted across refresh and draft discard. One earlier stale-acceptance attempt returned a gateway error. The repeat returned the expected stale-draft message and a later valid acceptance succeeded. No underlying cause was confirmed for the isolated gateway error.

Live coverage was verified for the worker's own mailbox and a timed Busy appointment. Other tenants, mailbox types, event types and cross-mailbox manager booking are separate verification cases. The test suite exercises synthetic incomplete and unavailable coverage and confirms that generation, editing and acceptance continue to require trusted availability.

### Phase 2C.2 field-visit travel

- Managers select Office-based or Field visit in the existing assignment form and configure whole minutes for each field visit. The manager can enter the location using the existing field and sharing controls. Existing duties default to Office-based. No routing service or AI estimate is used.
- Within each Singapore workday, adjacent field visits at different or unknown locations need the larger of their two configured buffers. Location matching normalizes Unicode, spacing and case and requires a nonempty match. A buffer occupies one continuous interval immediately before the destination, after the previous visit. Office duties do not generate travel and still occupy time. The current rule assumes no first-visit, last-visit, interday or office-return leg. Confirm with EMS if those legs or authoritative site identifiers should be added.
- The existing scheduling engine considers both neighboring legs when proposing or moving a visit. A leg must fit working hours, Outlook Busy and fixed commitments, lunch, unavailable periods, other duties and the daily capacity limit. Appointment windows and deadlines apply to the visit itself. Review shows additional travel and the capacity left after reserving it. If a locked pair already has insufficient travel, the draft reports the conflict and preserves the appointments.
- The existing My Plan calendar shows travel blocks with destination, duration and status. They cannot be dragged independently and never appear in Unscheduled Tasks. A pair consisting entirely of fixed commitments can show a calculated travel reservation during draft review. That calculation stays advisory for fixed bookings. Acceptance persists travel attached to accepted duties and rereads fresh Outlook coverage.
- PostgreSQL adds `duties.field_visit` and `duties.travel_minutes` through the existing migration. Travel linked to an accepted duty is stored in the corresponding `schedule_entries.details` JSONB in the same acceptance transaction. Calendar reads expose accepted travel while its endpoints remain active at the stored times and revisions. Calendar access, editing and acceptance retain the existing owner and manager team checks.
- Assignment POST/PATCH and calendar responses now carry `fieldVisit` and `travelMinutes`. Draft and owner-calendar entries may contain `travel` details. Draft summaries add `travelMinutes` and `fixedTravel` when applicable. The existing generation, edit, undo, accept and discard entry points handle travel without new routes. Older open drafts can require regeneration after the deployment because the input fingerprint now includes travel configuration.

#### Verification

- In the running app, an authorised manager assigned 30-minute lift and lighting inspections at Blocks 101 and 102 with 20- and 30-minute buffers. The worker's 7 December draft reserved 11:15–11:45 SGT before the lighting inspection while keeping the real Outlook Busy block and previously accepted duty protected. Moving the lighting inspection to 09:00 showed a travel-specific conflict and suggested 11:45. The worker accepted the draft and the travel block stayed visible after refresh.
- Captured screenshots show duty configuration, proposed travel, travel conflict feedback and accepted travel. They use labelled test records. Live verification used the signed-in ChatGPT in-app browser. A standalone Chrome connection was unavailable.
- All 54 server tests passed with isolated PostgreSQL 16, all 126 client tests passed and all 184 prototype tests passed. Client lint and the production build passed with Case Action Centre lint warnings and a bundle-size advisory. PostgreSQL tests cover authorization, edits, undo, backlog, stale inputs, acceptance and discard. Engine tests cover locations, office duties, daily and weekly scheduling, protected events, lunch, exceptions, fixed appointments and capacity. Client tests cover assignment payloads and non-draggable travel blocks. The original prototype remains unchanged.

### Phase 2C.3 task splitting

- Managers can opt flexible office duties into splitting and set a whole-minute minimum per segment between 1 and the total estimated effort. Existing duties start with splitting off. Fixed appointments and field visits stay indivisible. The configured minimum and effort together bound the number of segments. Confirm with EMS before enabling splitting for field visits.
- The deterministic scheduler preserves deadline, SLA and recorded priority ordering. It first tries one continuous slot across the selected period. If that fails, an opted-in duty can use several slots or working days. It tries preferred focus periods where relevant and places all required minutes or leaves the parent in the backlog. The allocator considers appointment windows, workload limits, Outlook, lunch, exceptions, fixed appointments, accepted work and travel. It uses the prototype's minimum-chunk principle and searches feasible remainders before committing any part. [Prototype placement logic](../../../prototype/js/planner.js) · [Scheduler](../../../server/src/smartSchedule.js) · [Segment allocator](../../../server/src/scheduleSegments.js)
- Each part keeps its original segment number within the draft and accepted schedule, including after a move. An officer can move or omit a single part. Omission keeps the other parts in place, exposes the unplaced effort under one parent in Unscheduled Tasks, and blocks acceptance while the duty is partly placed. Undo, placing a missing part from the drawer, or regenerating can restore that effort. Removing all parts returns the parent to backlog. A duty with no parts in the draft can still be placed manually as one block.
- My Plan retains the refined card styles and adds compact `1/3` badges on cards with room. The tooltip and existing details dialog show the part, duration, parent effort and scheduling reason. The draft review differentiates unique duties, scheduled segments, scheduled effort, unscheduled effort and remaining capacity. [Card renderer](../../../client/src/features/planning/CalendarEventCard.jsx) · [Calendar and editing](../../../client/src/features/planning/TeamCalendar.jsx) · [Draft review](../../../client/src/features/planning/ScheduleDraftDialog.jsx)
- PostgreSQL adds nullable `duties.min_segment_minutes` and adds `schedule_entries.segment_index` and `omitted`. The migration gives existing entries index 1 and preserves their IDs, times and status. Unique keys now cover draft, assignment and segment, plus an active segment index per assignment. Acceptance rereads current Outlook availability and checks the entire group under the existing officer transaction lock. Active segments protect capacity and exclude the parent from regeneration. [Schema](../../../server/src/dutySchema.js) · [Duty store](../../../server/src/dutyStore.js) · [Draft workflow](../../../server/src/scheduleWorkflow.js)
- Assignment writes and authorized calendar reads carry `splittable` and `minSegmentMinutes`. Entry edits accept an optional `segmentIndex` defaulting to 1. Draft and accepted entries expose segment identity, and split entries include `segmentCount`, `requiredMinutes` and `splitReason`. Draft responses include `omittedSegments` available for restoration. An older open draft may require regeneration after the deployment because its input fingerprint predates split configuration. [API routes](../../../server/src/app.js) · [Assignment validation](../../../server/src/duties.js)

#### Live verification

- Before the new implementation, the development database and source check confirmed the interrupted migration and code were fully reverted. The original one-entry keys were present and the interrupted columns and indexes were absent.
- In the running application on 7 December 2026, a manager configured a labelled 180-minute estate inspection report with a 45-minute minimum. The worker's daily draft placed 45, 75 and 60 minutes around the existing real Outlook Busy appointment, accepted work, travel, lunch and a labelled fixed handover. The live app showed the three badges in Day, Week and Month at desktop width. Crowded Month cells retain FullCalendar's overflow list.
- The worker confirmed 180 required and scheduled minutes, moved part 3 to 15:45 SGT by drag and drop, and saw a protected-conflict error for a move into the fixed handover. Removing part 2 exposed 75 missing minutes and disabled acceptance. Undo restored the part. Fresh Outlook validation accepted the complete report. All three parts and the existing travel block survived refresh, and later weekly generation and discard left the accepted report unchanged.
- The verification captures include the manager form, each desktop view, segment details, conflict, incomplete draft and accepted schedule. They use labelled test fixtures in the signed-in browser. The Outlook test event was left as recorded.
- The regression run passed all 58 server tests with isolated PostgreSQL 16, 128 client tests and 184 prototype tests. Client lint and the production build passed with existing Case Action Centre warnings and a bundle-size advisory. The PostgreSQL fixture verified authorization, concurrent acceptance, stale Outlook, stable segment IDs, complete effort and discard. The original prototype has no changes.

### Phase 2C.4 unfinished task carry-over

- The prototype separates estimated effort, recorded work and completion. The full-stack phase uses that principle with explicit officer confirmation. My Plan assignments are the existing duty record for this feature. My Tasks and Case Action Centre have no shared completion record for these assignments, so this phase neither creates a second task list nor changes case closure status. Carry-over retains the assignment ID and any existing metadata. Automatic case-to-duty linkage remains outside the current API. [Prototype remaining effort](../../../prototype/js/state.js) · [Case service](../../../client/src/features/cases/caseService.js)
- An officer can confirm full or partial work, or mark a block unfinished with zero minutes, in existing appointment and accepted-duty details. Amounts are bounded by both the planned block and the remaining parent effort. Saving confirms one outcome for that block. An identical retry returns the same confirmation and a conflicting retry is rejected. Managers can view progress within their existing team scope, and officers record their own work. Closing a block releases eligible office effort. The app never infers completion from elapsed calendar time.
- The parent balance is required effort minus all confirmed work. Active accepted reservations that have time remaining are counted separately from elapsed reservations awaiting confirmation. Both categories are withheld from new placement until the officer confirms the outcome. Uncovered minutes become a single backlog item under the parent. A new daily or weekly draft proposes only eligible uncovered effort, including B018 splitting where enabled. It uses the original priority, appointment window, deadline, SLA and protected availability. Expired limits remain blocking and visible.
- Unfinished fixed appointments require a manager to explicitly book a new fixed interval. Unfinished field visits require manager approval through the existing assignment editor and retain their travel rules. Existing field reservations and associated travel can remain protected until review. The estimate is locked after the first progress confirmation so the original required effort remains attributable. Confirm with EMS whether early confirmations, one-time finalization, correction permissions, and residual rebooking lengths need different operational rules. This release has no correction UI for a confirmed block. Fixed rebooking uses the original booking-duration validation even when less effort remains.
- Historical entries preserve their booked times and expose confirmed minutes separately. The calendar uses a compact completion or carry-over icon and points to existing details. Draft review separates unique duties, segments, draft effort and remaining capacity from confirmed, reserved and unbooked minutes. Period confirmed totals attach to the booked starting period and count a block once, even for an appointment spanning periods. The record captures effort and confirmation time, without implying minute-by-minute attendance.
- The migration adds `duty_progress` with assignment and accepted-entry references, booking revision for fixed appointments, officer, booked interval, planned effort, completed effort and confirmation time. It prevents duplicate confirmation with per-entry and fixed-booking uniqueness. The active segment index becomes a lookup index so a later allocation can reuse the same part number. Draft/assignment/segment uniqueness remains per allocation, and the officer transaction lock and fresh balance validation prevent double booking. [Schema](../../../server/src/dutySchema.js) · [Progress accounting](../../../server/src/dutyProgress.js) · [Draft workflow](../../../server/src/scheduleWorkflow.js)
- `PUT /api/planning/assignments/:id/progress` accepts `completedMinutes` and either an accepted `entryId` or the current fixed `assignmentRevision`. Calendar responses include authorized parent balances, progress history and historical fixed entries. Assignment edits can explicitly approve unfinished field rebooking. Draft summaries expose effort balances, and fingerprints include progress and reservations so a progress write makes earlier drafts stale. Older draft fingerprints may require regeneration after deployment. [API](../../../server/src/app.js) · [Calendar](../../../client/src/features/planning/TeamCalendar.jsx) · [Progress dialog](../../../client/src/features/planning/DutyProgress.jsx) · [Review](../../../client/src/features/planning/ScheduleDraftDialog.jsx)

#### Live verification

- Used the existing labelled 180-minute report assigned and accepted in Phase 2C.3. The signed-in worker confirmed its 45- and 75-minute parts, and a real draft proposed no duplicate effort while the 60-minute part remained accepted. Marking that part unfinished returned exactly one 60-minute item.
- A draft for 8 December 2026 initially left the item unscheduled because its appointment window ended the previous day. The manager explicitly extended the window on the labelled fixture. With the worker’s new test-only Outlook Busy appointment from 08:30 to 09:00 SGT, the planner placed the 60 minutes from 09:00 to 10:00 and rejected a move into the Busy block. The tested report had no deadline or SLA. Automated tests cover explicit deadline and SLA preservation.
- The worker accepted only the report remainder, verified it after refresh, confirmed the last 60 minutes, and saw 180 complete with zero remaining. Weekly/daily eligibility uses the same server accounting. Regeneration excluded the completed parent and historical entries remained available. The screenshots show progress entry, protected future effort, backlog, Outlook conflict, accepted carry-over and completion history.
- All 60 server tests passed with isolated PostgreSQL 16, all 128 client tests passed and all 184 prototype tests passed. Client lint and production build passed with the existing Case Action Centre lint warnings and bundle-size advisory. PostgreSQL coverage includes unauthorized writes, repeated and conflicting confirmation, future reservations, stale drafts, deadline and SLA preservation, rebooking, acceptance and remaining-effort persistence.
- The tracker lists final core coverage. Cross-mailbox booking verification still fails closed. Case-to-duty links and broader event or tenant validation remain separate work.

### Phase 2D AI-assisted Smart Planning

The prototype prioritisation framework considers service impact, safety, residents’ well-being and the reported concern. Phase 2D uses those considerations for advisory review and preserves recorded deadlines, SLA and manual priority in the deterministic scheduler. My Plan retains its calendar, controls, proposals, progress and acceptance. Duty details and draft review show optional AI guidance alongside recorded facts. The existing How SyncAI Decides page explains the two roles and the conditions for human approval. [Prototype prioritisation](../../../prototype/js/ai.js) · [Contextual review](../../../client/src/features/planning/PlanningAdvice.jsx) · [How SyncAI Decides](../../../client/src/components/HowItDecides.jsx)

#### Provider, input and output

- The shared server Groq client uses `GROQ_API_KEY` and `openai/gpt-oss-120b` through Groq Chat Completions in strict JSON Schema mode. A planning call has an eight-second timeout. Each signed-in person can make up to 12 review requests per ten minutes. The bounded process-local cache coalesces identical requests, keeps valid results for ten minutes and caches provider failures for 45 seconds. A duty revision or draft revision change produces a new cache key. After a server restart or cache expiry, an approval requires a fresh review. [Groq structured output documentation](https://console.groq.com/docs/structured-outputs) · [Transport](../../../server/src/assistant.js) · [Planning advisor](../../../server/src/planningAdvisor.js)
- The server owns two approved synthetic examples, `TEST AI — Corridor obstruction` and `TEST AI — Service follow-up report`. It requires an exact fixture marker, title, category and description match before a duty can qualify. For duty review Groq receives a per-request alias, canonical synthetic description and category, the recorded priority enum, eligibility flags for focus and splitting, and codes for absent information. Draft review sends aliases and validated evidence enum codes for eligible synthetic duties. Duty titles, recorded operational-factor values, Microsoft tokens, Outlook details, names, contact details, company-authored descriptions, locations, database IDs, exact deadlines and calendar timestamps are excluded from model input. The server uses the Groq key solely to authenticate the provider request. [Fixture definitions](../../../server/src/planningAiFixtures.js) · [Assignment validation](../../../server/src/duties.js)
- The duty response requires `dutyId`, `priority`, `factors`, `rationale`, `risks`, `focus`, `split`, `missing` and `uncertainty`. Priority can be `Critical`, `High`, `Medium`, `Low` or `unchanged`. Factors and rationale use the established considerations or an unclear rationale. Risk flags cover possible safety, service, resident impact and missing information. Focus and split use `leave` or `suggest`. Missing items must match the server-supplied list, and uncertainty calls for review or identifies limited information. The backend rejects malformed shapes, duplicates, unsupported values, unknown aliases and changes outside the supplied eligibility. The UI maps validated codes to short explanations.
- The draft response is `highlights`, a list of up to four `{ dutyId, signal }` pairs, selected from actual scheduler evidence for up to eight eligible duties. Signals cover recorded priority, placement, splits, travel, carry-over, unscheduled work and deadline risk. The backend rejects any pair absent from the evidence, and the UI renders each verified pair with predefined text. Detailed deterministic reasons and backlog explanations remain available for all duties. Missing credentials, provider downtime, timeouts, rate limits, and invalid output have distinct explanatory states. Generation, edits and acceptance continue to use the existing scheduler and fresh Outlook validation regardless of AI status.

#### Approval, persistence and API

- An officer can review their own eligible duty or draft. A manager can review duties within existing team scope. The duty dialog shows each proposed change beside the recorded setting and requires the manager to select the changes to apply. The manager supplies the minimum segment length when enabling splitting. Approval may affect manual priority, preferred focus or eligible splitting. The operation rechecks the receipt, revision, assignment scope and booking status under the existing officer lock. Fixed appointments and duties with active accepted reservations are excluded from this approval flow. Approval changes the input revision, so an affected draft requires regeneration before acceptance. The model has no schedule write or approval authority.
- The existing migration adds nullable `duties.ai_fixture` and `duty_assignment_history.details` JSONB with an empty-object default. Approved changes reuse the duty history action with `source: planning_ai`, a recommendation ID and before/after values. Recommendations and draft highlights are cached in memory. [Migration](../../../server/src/dutySchema.js) · [Duty store](../../../server/src/dutyStore.js)
- New endpoints are manager-only `GET /api/planning/ai-fixtures`, assignment-scoped `POST /api/planning/assignments/:id/ai-review`, manager-only `POST /api/planning/assignments/:id/ai-approval`, and draft-owner `POST /api/planning/drafts/:id/ai-review`. The draft endpoint takes the current revision. Approval takes the receipt, selected change keys and a segment minimum when requested. Generation and acceptance retain their existing API. [API routes](../../../server/src/app.js) · [Manager assignment dialog](../../../client/src/features/planning/AssignDutyDialog.jsx)

#### Verification

- In the running app, the manager assigned the labelled corridor example with recorded Low priority. Live Groq review flagged potential safety and resident impact, identified service impact as missing, and suggested focus and splitting. The manager approved only focus. The worker’s pre-approval daily draft became stale and its acceptance was rejected. The worker regenerated a weekly draft and received live Groq highlights in both the daily and weekly review. The daily proposal placed the synthetic inspection from 09:15 to 10:00 SGT, after the live Outlook Busy appointment from 08:30 to 09:00 SGT on 8 December 2026. An ordinary test duty outside the allowlist returned the restricted status and remained scheduled. The weekly draft was left open for review.
- All 65 server tests passed with isolated PostgreSQL 16, along with 128 client and 184 prototype tests. Client lint and the production build passed with the existing Case Action Centre and bundle-size warnings. Provider-contract tests cover allowed output, malformed and unsupported values, injected and sensitive input exclusion, missing credentials, failures, timeout, throttling, evidence validation and caching. The PostgreSQL test verifies officer and unrelated-manager restrictions, audited approval of manual priority, stale acceptance and deterministic scheduling with a simulated provider outage. The original HTML prototype remains unchanged.

#### Phase 2D files

- Server integration and persistence. [app.js](../../../server/src/app.js) · [assistant.js](../../../server/src/assistant.js) · [duties.js](../../../server/src/duties.js) · [dutySchema.js](../../../server/src/dutySchema.js) · [dutyStore.js](../../../server/src/dutyStore.js) · [planningAdvisor.js](../../../server/src/planningAdvisor.js) · [planningAiFixtures.js](../../../server/src/planningAiFixtures.js)
- Client review, assignment and information. [AssignDutyDialog.jsx](../../../client/src/features/planning/AssignDutyDialog.jsx) · [DutyDetails.jsx](../../../client/src/features/planning/DutyDetails.jsx) · [PlanningAdvice.jsx](../../../client/src/features/planning/PlanningAdvice.jsx) · [ScheduleDraftDialog.jsx](../../../client/src/features/planning/ScheduleDraftDialog.jsx) · [TeamCalendar.jsx](../../../client/src/features/planning/TeamCalendar.jsx) · [HowItDecides.jsx](../../../client/src/components/HowItDecides.jsx)
- Tests and tracker. [duties.test.js](../../../server/test/duties.test.js) · [planningAdvisor.test.js](../../../server/test/planningAdvisor.test.js) · [Feature tracker](#smart-planning-feature-tracker)

#### EMS decisions and future work

- Real EMS data stays outside Phase 2D external processing. Confirm allowable duty fields, approved provider, data residency, retention, access and contractual terms before expanding the allowlist. Confirm with EMS how officers should review safety and resident-impact inferences, which roles own priority changes, and whether any escalation or SLA policy may be surfaced. The current feature adds no weights or policies.
- B019 retains confirmed progress. A future correction should require a reason and an authorised role agreed with EMS, with additional review where required. Under the officer transaction lock, append a correction that references and supersedes the original, recording actor, time, reason and before/after values. Check the corrected effort against the original reservation and the assignment total, then recompute confirmed, reserved and uncovered effort. Preserve both records and booked intervals for audit. If the corrected balance conflicts with accepted reservations, flag it for explicit reconciliation. Include the effective correction in draft fingerprints so older drafts require regeneration. Agree on review rights and correction cutoff rules before implementation.
- A follow-on Task Intelligence phase can evaluate case-to-duty linkage and human-reviewed task triage using agreed operational fields. Scope Power Automate email-to-case separately after confirming mailbox ownership, allowed senders and attachments, data handling, duplicate and replay protection, monitoring and an operator review process.

---

## Smart Planning: Phase 3D.1 final functional audit

*Part 3 of 11. Original: `SMART_PLANNING_FINAL_AUDIT.md`.*

| | |
|---|---|
| Audit date | 26 December 2026 |
| Location | Moved on 31 Dec 2026, with the other Smart Planning documents, from the repository root and `docs/` to `docs/assessment/category-b/`. Paths mentioned in entries before that date are their old locations |
| Branch | `feature/smart-planning` at `94e6b3b`, plus uncommitted working-tree changes |
| Scope | Category B Smart Planning (B011–B020, primary). Category A Task Intelligence (A001–A010, supplementary). Email-to-Smart Planning integration |
| Method | Read-only audit. No repository files were changed except this report. Commands and probes ran locally. No database other than a disposable local Docker PostgreSQL was used. No Groq, Microsoft Graph or other external calls were made |
| Out of scope | Changes to Case Action Centre, to the HTML prototype or to the shared Railway database. Failures in teammate-owned tests are reported but not investigated in depth |

---

### 1. Executive summary

**Overall: the scheduling engine is solid and the database layer is ready. Some claims in the existing documentation overstate completion and verification. Before assessment, fix one hard-constraint defect, one workflow dead end and a gap in automated test coverage.**

**What is strong:**

- **Hard constraints hold.** About 4,500 randomly generated day and week plans and 400 random manual edits were checked against an independent constraint checker. No plan or accepted edit broke working hours, lunch, Outlook busy time, fixed appointments, unavailable periods, deadlines or SLAs, appointment windows, segment minimums, travel overlap or the daily cap.
- **Acceptance is safe under concurrency.** Draft acceptance runs in one transaction under a per-officer advisory lock and re-reads Outlook and database state before committing. Every write path that changes an officer's planning state takes the same lock.
- **Migrations 1–8 are ready.** On a disposable PostgreSQL they pass a fresh install, a genuine upgrade from the committed migration-6 schema with all existing data preserved byte for byte, rollback after a failure, recovery, and the guard against a mismatched migration ledger.
- **Security posture is good.** Every route needs authentication, and roles are read from the database. Team scope is enforced in SQL. The synthetic-data AI gate is enforced on the server. AI output is validated against a schema and cannot bypass manager approval. No secrets are in the client bundle, and no email bodies or tokens are logged.

**What needs attention before assessment** (no Critical findings):

| # | Finding | Severity |
|---|---|---|
| F-01 | The daily workload limit can be exceeded after an officer records progress. Recording progress removes the block from that day's capacity, so re-planning adds more work than the limit. Reproduced: 480 minutes scheduled against a 300-minute limit. **Resolved locally in Phase 3D.2 Batch 2 (§14); GitHub Actions not yet run.** | High |
| F-02 | No Smart Planning PostgreSQL integration or authorisation test runs in CI, because of an environment variable name mismatch. The email integration test also hard-codes 23 Dec 2026 and now fails. **Resolved locally in Phase 3D.2 Batch 1 (§14); GitHub Actions not yet run.** | High |
| F-03 | Managers can only reject an email duty request as a *duplicate*. A request with no duplicate match can only be approved, so it can stay pending forever. **Resolved locally in Phase 3D.2 Batch 3 (§14); GitHub Actions not yet run.** | High |

**Mandatory pre-merge and deployment blocker (recorded 27 Dec 2026, F-55 in §9):**

- Migrations 7 and 8 on this branch share their numbers with different migrations on `origin/feature/whatsapp-webhook`.
- Migration 10 does not resolve this.
- No teammate migration has been renumbered, modified or reconciled, and the shared Railway database has not been accessed or migrated.
- The team must agree migration ordering and the applied migration history before merging or deploying.
- **Update, 31 Dec 2026 (§16).** `main` now holds the teammate migrations 1–11 (PR #39). While merging it, this branch's 7, 8 and 10 were renumbered 12, 13 and 14, with the user's approval. Their names, SQL and order are unchanged, and teammate migrations 1–11 are untouched. The numbering collision is resolved in the merged code, subject to the user's review and GitHub Actions.
- **Still a deployment blocker: Railway's recorded migration history is unverified.** Railway was not accessed. Verifying its `schema_migrations` against the merged registry is a **prerequisite for any future deployment** (§16.5), and F-30 still needs a backup and a team decision after that. **F-55 and F-30 both stay open as deployment safeguards** until Railway's history is verified and the team approves.

**Corrections to the handover baseline:**

- **Category B:** The handover says all ten features are implemented. On the evidence, **4 are Fully implemented (B013, B017, B018, B019) and 6 are Partially implemented (B011, B012, B014, B015, B016, B020)**. In each Partial case the gap is narrow; none is a missing feature. The repository's own tracker already lists B014 and B015 as Partial. *(Phase 3D.2 Batch 2: B011 moved to Fully implemented after the F-01 fix, so 5 are now Fully and 5 Partial. See §14.)* *(Batch 4A: manager bookings are now checked against the officer's availability, workload, travel and deadline, resolving F-04, F-45, F-48, F-49 and F-50 locally. The counts are unchanged, because B014, B015, B016 and B020 each still have a documented gap. See §14.)* *(Batch 4B: post-booking conflicts are named, officers can return eligible blocks, the manager Outlook option is replaced by a working path, and the F-11 generation tests are added (F-06, F-11, F-51, F-52, F-53, F-54 resolved locally). **Approved on 27 Dec 2026:** B015 and B020 are Fully implemented, giving 7 Fully and 3 Partial (B012, B014, B016). See §14.)* *(Sub-batch 4C: a recorded field visit now keeps the travel reserved before it after it is edited, cancelled or reassigned, for the officer who recorded it (F-46 resolved locally). **Approved on 27 Dec 2026**, with B016 kept Partial for limitation L1. See §14.)* *(Sub-batch 4C.1: progress on a field visit now captures the travel reserved before it, in a new nullable column (migration 10, applied only to disposable local PostgreSQL), so a recorded appointment keeps that travel from the moment work is recorded (L1 resolved locally). **Approved on 27 Dec 2026** (migration 10 for local development only): B016 is Fully implemented, giving 8 Fully and 2 Partial (B012, B014). See §14.)* *(Sub-batch 4D: each day's committed, proposed, limit and remaining or excess, for drafts and accepted weeks, in the Work Week and Day headers and the review, counted by the planner's own rules (F-07, F-47 resolved locally). **Approved on 27 Dec 2026:** B012 is Fully implemented, giving 9 Fully and 1 Partial (B014). See §14.)* *(Sub-batch 4E: the browser and the server now read Outlook in the same way, and every own accepted block and its travel in the loaded period is checked. Live Microsoft verification is outstanding, and a guarded runbook is ready. **Proposed:** B014 stays Partial pending live evidence, so Category B remains 9 Fully and 1 Partial. See §14.)* *(**Approved on 28 Dec 2026**: B014 stays Partial, 9 Fully and 1 Partial. Sub-batch 4E.1: the travel before accepted bookings is now shown and checked against Outlook outside a draft. New finding F-56: a meeting that overlaps a booking's travel releases the rest of that travel for planning; it is not fixed and needs a decision. See §14.)* *(**Approved on 29 Dec 2026**: Sub-batches 4E and 4E.1, the live Microsoft verification and the UI fixes. **B014 is Fully implemented for the verified personal Microsoft account workflow**, so all ten Category B features are recorded as functionally implemented, with the documented limitations and deployment blockers retained. The school or EMS Microsoft tenant and a live Microsoft manager sign-in are not verified. F-56 was then investigated and resolved locally: a leg that something overlaps stays reserved, and its conflict is named. Live step E13 is to be repeated. See §14.)*
- **Category A:** **0 of 10 are fully usable on real data.** Four (A002, A004, A005, A006) are Missing from the production app. The other six are Partial, and the AI-assisted ones work only for the 7 approved synthetic fixtures.
- **Test counts:** "142 backend tests passed" is reproducible only with a test database configured. Without one, the default run is 90 pass and 6 skipped. With a disposable database it is now **141 pass and 1 fail** (the date-dependent test).

---

### 2. Repository and Git state

| Item | Observed |
|---|---|
| Branch | `feature/smart-planning`, HEAD `94e6b3b` (merge of `origin` into the branch) |
| Relation to `origin/main` (local ref) | 114 commits ahead, 0 behind |
| Uncommitted changes | 23 modified tracked files (+1,307 / −309 lines) and 23 untracked files: the Phase 3C.3–3C.5 email intelligence, duplicate review, UI polish and docs |
| Stashes | 3 pre-existing stash entries, left untouched |
| Line endings | Git warns that LF will become CRLF in 11 modified files. This is cosmetic but will make diffs noisy at commit time. Consider a `.gitattributes` decision before committing |
| Instruction files | No `AGENTS.md` or `CLAUDE.md` in the repository. Instructions come from `README.md`, `CONTRIBUTING.md`, `server/README.md`, `SMART_PLANNING_FEATURE_TRACKER.md`, `SMART_PLANNING_PARITY.md` and `docs/` |
| Database migrations | `server/src/db.js`, versions 1–8. Versions 7 (`planning_email_imports`) and 8 (`planning_email_duplicate_review`) exist only in the working tree. *(Phase 3D.2 Sub-batch 4C.1 adds version 10, `planning_progress_travel_snapshot`, also uncommitted; 9 is left unused. See §14.)* **The 7/8 numbering collision with `origin/feature/whatsapp-webhook` is a mandatory pre-merge and deployment blocker (F-55, §9).** |
| Shared Railway database | Not connected, not inspected, not migrated. `server/.env` points at it, so every command in this audit explicitly unset `DATABASE_URL` |

**Uncommitted work is at risk.** All of Phases 3C.3–3C.5 exist only in the working tree. A backup branch or commit is advisable as soon as you approve one; this audit did not create one.

---

### 3. Category B requirements traceability (B011–B020)

Legend for test coverage:
- **CI**: runs in a default `npm test` or `vitest run`.
- **DB-gated**: runs only when `SYNCAI_TEST_DATABASE_URL` is set. CI never sets it (F-02). This audit ran these tests against a disposable local PostgreSQL, and they pass.
- **Probe**: a scratch script written for this audit (see §5.1).

| ID | Requirement (prototype / parity reference) | Actual implementation | Main files | Automated tests | Manual / live evidence (as documented) | Known limitations | Status |
|---|---|---|---|---|---|---|---|
| **B011** Daily auto-schedule | Generate a reviewable daily plan from the backlog, respecting all hard constraints. Accept, regenerate or discard it | Deterministic greedy placement ordered by earliest deadline or SLA, then manual priority, then id. Reviewable draft. Transactional acceptance with stale-input fingerprint | `server/src/smartSchedule.js`, `scheduleWorkflow.js`, `planningAvailability.js`, `dutyStore.js`; `client/src/features/planning/TeamCalendar.jsx`, `ScheduleDraftDialog.jsx` | CI: `smartSchedule.test.js` (ordering, protected time, lunch, edits, unknown Outlook). DB-gated: `duties.test.js` (stale, concurrent accept, incomplete, draft changed) | Tracker: verified live with assigned duties and real Outlook. Parity doc: Chrome checks | **F-01**: daily limit exceeded after same-day progress. Greedy first-fit, not optimal packing. Fingerprint is time-dependent (F-33) | **Partially implemented** (one hard-constraint defect, F-01). *Phase 3D.2 Batch 2: F-01 fixed and verified locally, so now **Fully implemented** (§14)* |
| **B012** Weekly workload plan | Monday–Sunday plan over working days. Show **per-day and weekly** workload and capacity. Flag overload (`SMART_PLANNING_PARITY.md:23`) | Weekly generation across working days. Proposals can be moved between days or back to the backlog | `smartSchedule.js`, `ScheduleDraftDialog.jsx`, `CalendarToolbar.jsx` | CI: `smartSchedule.test.js` (weekly caps and focus, weekly splitting, next-day travel), `planning.test.js` | Parity doc: weekly proposal generated and accepted in Chrome | **F-07**: only weekly *totals* are shown, with no per-day capacity or overload view, and the overload warning does not name the day. Same daily-limit defect as F-01 *(fixed in Batch 2; F-07 remains)* | **Partially implemented**. *Sub-batch 4D: each day's committed, proposed, limit and remaining or excess, for drafts and accepted weeks, counted by the planner's own rules and shown in the Work Week and Day headers and the review; over-limit days named and never offset by weekly totals; recorded time, actual effort and travel separated (F-07, F-47 resolved locally). **Approved on 27 Dec 2026: Fully implemented (verified locally)** (§14)* |
| **B013** Calendar-aware time blocks | Place blocks only in time that is genuinely free | Subtracts working hours, lunch (including per weekday), trusted Outlook busy time, fixed duties, accepted entries with travel, unavailable periods and temporary hours. Unknown or partial Outlook coverage fails closed. Edits use the same validator as acceptance | `planningAvailability.js`, `planningExceptions.js`, `planningOutlook.js`, `smartSchedule.js` | CI: `planningAvailability.test.js`, `smartSchedule.test.js`. Probes: 4,500-plan fuzz, 400-edit fuzz, no violations. Temporary-hours and per-weekday lunch *scheduling* have no CI test (F-11) | Tracker; live Outlook checks recorded under B014 | Out-of-hours Outlook events reduce daytime capacity without warning (F-05, a policy question for EMS). Accepted blocks are not re-validated later (F-06) | **Fully implemented** (verification gaps noted) |
| **B014** Meeting protection | Never schedule over Outlook meetings. Protect existing commitments | Own-account Outlook busy time is read on the server through on-behalf-of (OBO) authentication, using only busy metadata. Tentative, working-elsewhere and unknown count as busy. Incomplete pages fail closed. Drag and acceptance re-check against fresh Outlook | `planningOutlook.js`, `planningAvailability.js`, `scheduleWorkflow.js`, `useOutlookEvents.js` | CI: `smartSchedule.test.js` (OBO scoping, incomplete pages, unknown Outlook). Probes: overlapping and back-to-back meetings correct | Tracker: own-account protection verified live, including drag rejection and fresh acceptance | Manager bookings cannot verify *another* officer's Outlook and fail closed (documented). A meeting added after acceptance is not flagged on the specific block, and the officer cannot release the block (F-06) | **Partially implemented** (matches the tracker). *Batch 4A: the booking dialog now states that Outlook can't be checked, and the refusal explains how to keep verification. Still Partial: F-06, F-51 and F-53 are 4B (§14)*. *Batch 4B: a meeting added after acceptance is named on the block, eligible blocks can be returned, `unknown` is handled, and the always-failing option is replaced by the window workflow (F-06, F-51, F-53 resolved locally). **Proposed: still Partial.** Outlook overlaps are found only for the loaded period, and this path is not verified against live Outlook data (§14)*. *Sub-batch 4E: the browser and the server interpret every Graph availability state the same way, against one shared fixture. Every own accepted block and its travel in the loaded period is checked, whatever the filters show. Refresh Outlook also reloads the server figures, and stale or other-account reads are discarded (R1–R8 resolved locally). SyncAI checks only while My Plan is open; there is no background monitoring. **Proposed: still Partial**, pending live evidence E1–E11. A guarded runbook avoids the shared Railway database (§14)*. *Sub-batch 4E approved 28 Dec 2026 (still Partial). Sub-batch 4E.1: the travel before accepted, unrecorded bookings is listed with the calendar from the server's own layout, drawn outside a draft and checked against Outlook, whatever the filters show, with the manager as the remedy. Still Partial: live evidence E1–E14 and F-56 (§14)*. *Live check E1–E14 passed on 29 Dec 2026 with a personal Microsoft account. **Approved on 29 Dec 2026: Fully implemented for the verified personal Microsoft account workflow.** Not verified: the school or EMS tenant (which may need administrator consent for Calendars.Read) and a live Microsoft manager sign-in. F-56 was resolved locally afterwards; E13 is to be repeated live (§14)* |
| **B015** Repair appointment windows | Flexible duties are placed inside their appointment window and before the deadline. Fixed appointments protect their time | Window and deadline both cap placement. Fixed appointments are protected | `duties.js`, `smartSchedule.js`, `dutyStore.js`, `AssignDutyDialog.jsx`, `planning.js` | CI: `smartSchedule.test.js`, `planning.test.js`. Probe: window and deadline caps, fixed protection | Tracker; parity doc (daily and weekly drafts respected a recorded window) | **F-04**: fixed bookings ignore the officer's recorded unavailable periods. No cross-mailbox check | **Partially implemented** (matches the tracker). *Batch 4A: every fixed-appointment write is checked against the officer's availability, workload, travel and deadline (F-04, F-48, F-49 resolved locally). Still Partial: conflicts that arise after booking are not named in the officer's plan (F-52, F-54), and Outlook can't be checked for manager bookings (Q2) (§14)*. *Batch 4B: post-booking conflicts are named for the officer and the manager (F-52, F-54), and the Outlook option became the appointment-window workflow (F-51). **Proposed, awaiting approval: Fully implemented (verified locally).** Q2 remains a documented policy (§14)* |
| **B016** Field-visit travel buffers | Reserve travel time around field visits | One configured travel leg between visits at different sites, before the destination. It avoids lunch, Outlook and exceptions, is skipped for same-site pairs and counts toward the daily limit. Persisted on acceptance | `planningTravel.js`, `smartSchedule.js`, `scheduleWorkflow.js`, `calendarEvents.js` | CI: `smartSchedule.test.js`, `calendarEvents.test.js`, `planning.test.js`. DB-gated: travel persistence | Tracker: two test visits (20- and 30-minute buffers) with a real Outlook busy event; persisted after refresh | No office-to-first-site or return leg, so a single visit gets no buffer (F-27). Parity doc records this as an assumption awaiting EMS confirmation | **Partially implemented** (pending the EMS decision on office legs). *Batch 4A: the buffer is now reserved before the first or only visit (Q3, an assumption pending EMS), and fixed visits need their travel gap at booking (F-50). Still Partial: recorded visits lose their leg after edit, cancellation or reassignment (F-46, 4C) (§14). Sub-batch 4C: recorded visits keep their travel through edit, cancellation and reassignment (F-46 resolved locally). **Proposed, awaiting approval: Fully implemented**, with limitation L1 documented (§14)*. *Sub-batch 4C.1 closed L1 (migration 10). **Approved on 27 Dec 2026: Fully implemented (verified locally)**, with the legacy limitations LG1 and LG2 retained (§14)*. *F-56, resolved locally on 29 Dec 2026: a leg that something now overlaps stays reserved and named, instead of being released (§14)* |
| **B017** Flexible focus periods | Focus-marked duties go into preferred focus periods first and fall back with an explanation | As required. The fallback reason is shown on the proposal | `smartSchedule.js`, `scheduleSegments.js`, `SchedulePreferencesDialog.jsx` | CI: `smartSchedule.test.js` (prefer focus, fallback message, split across focus) | Tracker; parity doc (live AI focus suggestion approved) | The fallback is decided per day, so in weekly mode an ordinary Monday slot beats a free Tuesday focus slot (F-32). This matches the prototype | **Fully implemented** |
| **B018** Task splitting across slots | An opted-in flexible duty may span several slots, each at least the minimum segment length | Opt-in only. Never applies to field visits or fixed duties. All effort is placed or none is. Segment edits keep the sibling segments together | `scheduleSegments.js`, `smartSchedule.js`, `draftReview.js` | CI: 4 `smartSchedule.test.js` cases, `draftReview.test.js`, `calendarEvents.test.js`. DB-gated: multi-segment persistence. Probe fuzz: no segment-minimum or opt-in violations | Tracker: live 180-minute duty persisted as three segments | A minimum segment above half the effort can never split, yet the form accepts it (F-34) | **Fully implemented** |
| **B019** Unfinished task carry-over | Unfinished effort returns to the backlog under the same duty | Officers confirm actual effort per block. The remainder (required − completed − future − awaiting) goes back to the backlog, clamped at zero. Fixed and field work need manager review | `dutyProgress.js`, `scheduleWorkflow.js`, `dutyStore.js`, `DutyProgress.jsx` | CI: `effortBalance` unit test, carry-over keeps SLA cut-offs. DB-gated: full SQL flow (passes in this audit's isolated run) | Tracker: live 60-of-180-minute carry-over completed across days | Recording progress frees the block's capacity (F-01, *fixed in Batch 2*). Progress can be recorded before a block starts (F-35). The correction workflow is future scope | **Fully implemented** (the capacity side effect is tracked under F-01). *Batch 2: carry-over regression tests still pass, so the classification stands* |
| **B020** Schedule preference controls | Officers and managers edit their own working days and hours, lunch, focus periods, daily limit, unavailable periods and temporary hours. Persisted. Drafts go stale when these change | All controls are present and validated, persisted in PostgreSQL, saved under the officer lock, and they mark drafts stale | `planningAvailability.js`, `planningExceptions.js`, `SchedulePreferencesDialog.jsx`, `AvailabilityExceptionsDialog.jsx` | CI: preference validation. DB-gated: exception persistence and stale-on-change. No CI test for temporary hours or per-weekday lunch scheduling (F-11) | Parity doc: daily limit changed and persisted in Chrome | The daily limit is not fully honoured (F-01). Unavailable periods are bypassed by manager fixed bookings (F-04) | **Partially implemented** (controls complete; two enforcement gaps). *Batch 2: the planner now honours the limit (F-01 fixed). Still Partial because of F-04 and because manager fixed bookings are not checked against the limit (F-45)*. *Batch 4A: manager bookings now follow every preference control, including the daily limit (F-04, F-45, F-48 resolved locally). Still Partial: later preference or unavailable-period changes are not checked against existing bookings and blocks (F-54, F-06; 4B), and generation tests for temporary hours and per-weekday lunch are still missing (F-11) (§14)*. *Batch 4B: later preference and availability changes are checked against existing commitments and named, without changing them, and eligible blocks can be returned (F-54, F-06). Generation tests are added (F-11). **Proposed, awaiting approval: Fully implemented (verified locally)** (§14)* |

**Positive functional confirmations from the B-series probes:**
- **Ordering:** earliest deadline or SLA first, then Critical, High, Medium, Low, then id. Undated work sorts after dated work.
- **Overlapping meetings:** overlapping busy events are merged, back-to-back meetings leave no zero-length slots, and the overlap warning is issued.
- **Past time:** nothing is placed before the current time, and starts are minute-aligned.
- **Singapore time:** +08:00 is handled correctly. A week containing 31 Dec 2026 starts on Monday 28 Dec, and a Sunday maps to the preceding Monday.
- **Host timezone:** scheduler output is identical with the server host set to UTC or to Singapore time.
- **Oversized tasks:** a task longer than any free slot is left unscheduled with a reason. A 1,440-minute task split into 1-minute segments across 7 days was placed in about 38 ms.
- **Conflict suggestions:** every suggestion offered for a rejected edit was itself valid (0 bad suggestions in 276 rejections).

---

### 4. Category A Task Intelligence assessment (A001–A010)

A feature counts only if a user can complete it end to end in the React/Express app. Something that exists only in `prototype/` counts as Missing.

| ID | Feature | What exists | Main files | Tests | Status |
|---|---|---|---|---|---|
| A001 | Quick task capture | Managers have a full duty-creation form (Assign Duty). There is no quick, one-line or officer self-capture. *(Phase 5A, 29 Dec 2026: officers add their own flexible tasks from My Plan, standalone or as a breakdown of one of their own cases, under the approved design option A. See §15)* | `AssignDutyDialog.jsx`, `duties.js`, `app.js`. *Phase 5A: `AddTaskDialog.jsx`, `TaskCasePicker.jsx`, `ownTasks.js`, `dutyStore.js`* | Duty validation only. *Phase 5A: `quickTaskCapture.test.js` (PostgreSQL), `quickTaskCapture.test.jsx`* | **Partially implemented** *(Phase 5A: **implemented, pending final verification**. The backend CI-equivalent rerun passed on 30 Dec 2026; F-57 was fixed locally the same day (§15.7), and the live check in the running app, F-57 included, was completed that evening (§15.8). **Approved on 30 Dec 2026: Fully implemented for the approved design**)* |
| A002 | Natural-language task intake | Prototype only (`parseNaturalTask`, `prototype/js/ai.js:314`) | none | none | **Missing** |
| A003 | Email-to-task extraction | A real end-to-end path: Outlook → Power Automate → To Do → Graph → browser extraction → server source verification → manager approval → backlog. Deliberately gated: only the **7 approved synthetic fixtures** can become duties. A real email shows extraction for display but cannot be imported | `taskEmail.js`, `MicrosoftTaskDetails.jsx`, `EmailPlanningReview.jsx`, `server/src/emailPlanning.js`, `dutyStore.js` | `taskEmail.test.js` (8), `emailPlanning.test.js` (client, 3), server source reader. DB-gated end-to-end test | **Partially implemented** (by design, for synthetic-data compliance) |
| A004 | Voice note to task draft | No code path | none | none | **Missing** |
| A005 | Task templates | Prototype only (`PROJECT_TEMPLATES`). The fixture loader is not a template system | none | none | **Missing** |
| A006 | Recurring task rules | No recurrence rules or generation | none | none | **Missing** |
| A007 | Duplicate issue detection | Deterministic matching (normalises Blk and Block, floors, asset synonyms) plus optional Groq comparison. Server-computed review token and justification. Manager re-check at approval. Persistent review history (migration 8). Verified live with two synthetic emails. **Runs only on the email-import path.** Manager-created duties are never checked (F-15). Measurable false negatives (F-13, F-14) | `duplicateIssues.js`, `dutyStore.js`, `planningAdvisor.js`, `EmailPlanningReview.jsx`, `duplicateReview.js` | `duplicateIssues.test.js` (3). DB-gated flow | **Partially implemented** |
| A008 | Smart categories and tags | Categories exist but are chosen manually. AI category suggestion works for synthetic fixtures only. **There are no tags** | `duties.js`, `emailTaskAi.js`, `EmailTaskAdvice.jsx` | AI category validated against the allowed list | **Partially implemented** |
| A009 | Priority explanations | Recorded priority factors and a generic ordering explanation. A per-task explanation exists only for synthetic fixtures | `smartSchedule.js`, `planningAdvisor.js`, `emailTaskAi.js`, `PlanningAdvice.jsx` | Validation tests only | **Partially implemented** |
| A010 | Task breakdown into steps | AI-suggested steps for synthetic fixtures, flattened into the description text. Not persisted as trackable steps. *(Phase 5A contributes a **manual** case breakdown: an officer saves several independent, trackable tasks for one of their own cases in one step. No AI suggests them, and steps of a single task are still not tracked. See §15)* | `emailTaskAi.js`, `emailPlanning.js` (client), `EmailTaskAdvice.jsx` | Validation and prefill tests | **Partially implemented** |

**Documentation gap:** the tracker covers only A007. Add a Category A section with per-ID status so the supplementary scope is not over-read.

---

### 5. Functional verification results

#### 5.1 How verification was done

| Method | Detail |
|---|---|
| Regression suites | See §5.2 |
| Disposable PostgreSQL | Docker `postgres:16-alpine` container `syncai-audit-pg`, bound to `127.0.0.1:55432`, database `syncai_test` |
| Pure-engine probes | Scratch scripts run with `env -u DATABASE_URL -u GROQ_API_KEY node …`. They import `server/src` modules directly. No network |
| Evidence location | `C:\Users\charb\AppData\Local\Temp\claude\s\647219332357\scratchpad\probes\` (`b011-b020/`, `category-a/`, `email-integration/`, `quality/`, `security/`, `ui/`, `data-integrity/`, `main/`, `verify-*/`). **This folder is temporary.** Ask if you want these probes kept, for example under a git-ignored `audit/` folder or turned into proper tests in Phase 3D.2 |
| Independent verification | Seven audit dimensions ran independently, and each was followed by an adversarial verifier that tried to refute every finding. One finding was refuted and five were downgraded; they are not listed as defects. Everything below was confirmed, and the High findings were also checked directly in the source code |

#### 5.2 Regression suites (actual results, 26 Dec 2026)

| Suite | Command | Result |
|---|---|---|
| Backend, default (no DB) | `cd server && npm test` (DB variables unset) | **90 pass, 0 fail, 6 skipped** (93 top-level tests). Skipped: both Smart Planning DB suites, email-intake pilot, 3 Case Action Centre DB suites |
| Backend, isolated DB | Same, with `TEST_DATABASE_URL`, `SYNCAI_TEST_DATABASE_URL` and `SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL` set to the local container | **141 pass, 1 fail, 0 skipped** (142). Failure: `emailPlanning.test.js` *"email imports upgrade safely…"*, `400 !== 201` |
| Root cause of that failure | Scratch copy with logging | `POST /drafts {date:'2026-12-23'}` returns `400 past_schedule` (*"Choose today or a future planning period."*). The **code is correct**: the test hard-codes a date that is now in the past. With the clock shifted to 20 Dec 2026 (scratch `--import` preload), **both email-planning tests pass**. Part of F-02 |
| Frontend | `cd client && npx vitest run` | **194 pass, 2 fail** (196, 24 files). Both failures are in `src/features/cases/caseCrud.test.jsx` (**teammate-owned**): 5000 ms timeouts plus a non-fatal `ReferenceError: NodeFilter is not defined` from jsdom. **Run on its own, the file passes 10/10**, so these are load-related timeouts in the full run. Timeouts were not raised |
| Lint | `cd client && npm run lint` (oxlint) | **Exit 0, 19 warnings.** 17 in Case Action Centre files (teammate-owned), 1 in `MemberPortal.jsx:229` and 1 in `AssistantChat.jsx:272` (`set-state-in-effect`). No Smart Planning component warnings |
| Production build | `cd client && npm run build` | **Pass** (4.8 s). Warning: chunks over 500 kB. `planning-*.js` is **1,073 kB (280 kB gzip)** and `index-*.js` is 769 kB. Consider code-splitting FullCalendar and Fluent icons (Low) |

#### 5.3 Functional area results

| Area | Result | Evidence |
|---|---|---|
| Daily and weekly scheduling | Pass, except F-01 (limit after progress; *fixed in Batch 2*) and F-07 (no per-day view) | Fuzz probes `p4_fuzz.mjs`, `p5_edit_fuzz.mjs`; `smartSchedule.test.js` |
| Deadline, SLA and manual priority ordering | Pass | `p1_core.mjs`; `smartSchedule.test.js` *"daily scheduling uses the earlier SLA and manual priority on deadline ties"* |
| Outlook meeting protection | Pass for the officer's own account. Manager cross-mailbox checks are not available (documented) | `p1_core.mjs`; OBO tests |
| Working hours, lunch, workload limit | Pass, except F-01 (limit ignores confirmed work; *fixed in Batch 2*) and F-05 (out-of-hours events reduce capacity) | `p3_carry_time_edit.mjs`, `quality/evening.mjs` |
| Fixed and flexible appointment windows | Flexible: pass. Fixed: F-04 (ignores unavailable periods; *resolved locally in Batch 4A*) | `p2_windows_travel_focus.mjs` |
| Travel buffers | Pass for inter-visit legs. No office legs (F-27; *Batch 4A reserves the buffer before the first or only visit, a Q3 assumption pending EMS*) | `p2`, `p4`; `smartSchedule.test.js` |
| Focus preferences | Pass. Per-day fallback (F-32) | `p2`; `smartSchedule.test.js` |
| Task splitting | Pass | `p2`, `p4` |
| Carry-over of unfinished effort | Pass (arithmetic and SQL flow) | `p3`; DB-gated `duties.test.js` passes in the isolated run |
| Preference persistence | Pass | DB-gated `duties.test.js` |
| Proposal editing, alternatives, undo | Pass. All 276 rejected random edits came with valid suggestions | `p5_edit_fuzz.mjs`; `smartSchedule.test.js` |
| Draft acceptance and stale detection | Pass. Transactional, fingerprinted, Outlook re-read | DB-gated `duties.test.js`; code trace `scheduleWorkflow.js:140-229` |
| Concurrent operations | Pass. Per-officer advisory lock on every writer; partial unique index allows one open draft per officer; concurrent acceptance tested | `duties.test.js:165, 265, 408` (DB-gated) |
| Duty progress tracking | Pass, but progress can be recorded before a block starts (F-35). *Since Batch 2, early recording no longer frees the block's time or capacity* | `dutyProgress.js:66-104` |

---

### 6. Integration verification results (email to Smart Planning)

The **Live** column records only what the repository documents as live-verified (`docs/email-*.md`, `docs/microsoft-todo-email-details.md`, `docs/ai-log.md`, tracker). This audit sent no emails and made no Graph or Groq calls.

| Step | Implementation | Automated tests (type) | Live (as documented) | Status / issues |
|---|---|---|---|---|
| Outlook → Power Automate → To Do | External flow | None (outside the repo) | Yes, 22–23 Dec 2026, synthetic emails, **plain-text body only** | The flow template and the exact To Do body format are **not documented in the repo** (F-37). HTML bodies were not verified live |
| Graph To Do read (MSAL scopes, paging, errors) | `client/src/lib/graph.js`, `auth/msal.js`, `useGraph.js` | `graph.todo.test.js`, `msal.test.js` (mocked fetch) | Yes | List truncation is silent (F-38) |
| Email extraction (browser) | `taskEmail.js` | `taskEmail.test.js` (pure) | Yes, plain text | Browser and server eligibility rules disagree for HTML bodies (F-12) |
| AI recommendations | `emailTaskAi.js`, `planningAdvisor.js` | `emailTaskAi.test.js` (mocked) | Yes, Groq | AI validator lets "Blk 999", invented deadlines and SLA claims through (F-16) |
| Manual fallback without AI | `EmailTaskAdvice.jsx`, client `emailPlanning.js` | Pure prefill test | Yes (AI disabled run) | Pass. If the fixtures endpoint fails, manual import is blocked too |
| Duplicate detection | `duplicateIssues.js` | `duplicateIssues.test.js` (pure and mocked); DB-gated flow | Yes, deterministic plus Groq | False negatives (F-13, F-14). Email path only (F-15) |
| Officer submission | `server/src/emailPlanning.js`, `dutyStore.js:381-421` | Mocked source reader; DB-gated idempotency and concurrency | Yes | Graph 429/5xx reported as 403 "reconnect" (F-18). Reviewed form lost on token redirect (F-39) |
| Manager approval | `dutyStore.js:452-465` | DB-gated (role, team, concurrent approve, rollback; since Batch 3, refused after any rejection) | **Not live with a real Microsoft manager login.** Seeded local manager only | Approval works. Stale second approval silently drops edits (F-40) |
| Manager rejection | `dutyStore.js:466-495`, `emailPlanning.js:131-153`, `duplicateIssues.js:8-15` | DB-gated (general and duplicate rejection, finality, concurrency, failure rollback); fake-store route tests in `app.test.js` (Batch 3) | Seeded manager only; synthetic browser harness for the UI | *General rejection added in Batch 3 (F-03 resolved locally).* Orphaned after a team change (F-17) |
| Backlog → schedule → acceptance | Existing lifecycle | DB-gated (`emailPlanning.test.js:136-163`) | Yes (local draft accepted, kept after refresh) | Pass (time-bombed test: F-02) |
| Persistence (migrations 7 and 8) | `db.js`, `emailPlanning.js` | DB-gated; this audit's migration probe | Isolated DB only; Railway not migrated | Pass (§9) |
| Account isolation | Imports keyed by SyncAI user. Graph caches keyed by account. Server binds Graph `/me` to the verified token's object ID (`oid`) | Mocked plus DB-gated | — | Pass |
| Authentication expiry | MSAL `interaction_required` triggers a redirect. Expired Graph token is rejected by the server | `msal.test.js` | — | Works safely but loses form state (F-39) |

**Verification tiers, honestly stated:**

- **Live, synthetic data:** Outlook, Power Automate, To Do, Graph read, extraction, Groq advice, duplicate warning, officer submit, backlog, draft and acceptance.
- **Isolated PostgreSQL with a seeded identity:** all manager decisions, concurrency, rollback, and migrations 7 and 8.
- **Mocked unit tests:** Graph paging and errors, AI failure modes.
- **Unverified:** a live manager Microsoft login, HTML-formatted To Do bodies, and real (non-fixture) email content, which is excluded by design.

---

### 7. Security and data integrity findings

**Confirmed controls** (verified by code trace and probes):
- **Authentication:** every planning, email and AI route uses `authenticate` and `allow()`. Role and status are read from the database on every request (`app.js:174-195`).
- **Token checks:** JWTs are RS256 via `jose`, with the issuer bound to the tenant, the audience checked and an optional tenant allowlist (`auth.js:7-18`).
- **Officer scope:** preferences, exceptions, drafts and progress are scoped to `actor.id` in SQL. `PUT /planning/preferences` rejects an `officerId` field.
- **Manager scope:** every manager write passes `authorisedTeam()`. Moving an officer to another team removes the previous manager's access. Nobody can approve their own request: submission is member-only and approval is manager-only.
- **Synthetic-data gate (server-side):** email AI accepts only a 64-hex digest mapped to server-owned facts. Duty AI requires an unchanged fixture. The officer cannot spoof identity on import: `officerId` is forced, and `caseId`, `aiFixture` and `slaDue` are rejected.
- **Prompt injection:** Groq receives only canonical fixture facts, never Graph tokens, sender or message ID. Injected or modified content is refused before any call. Output is validated against a schema, and AI cannot bypass approval: `approveAdvice` re-reads under lock, checks the revision and applies only fields the manager selected.
- **Integrity:** email imports are backed by unique constraints (verified on PostgreSQL in §9). Approval and rejection use `SELECT … FOR UPDATE`. Duplicate review tokens are recomputed on the server. *(Batch 3: the first committed manager decision is final; a later approval or a different rejection is refused with 409.)*
- **Secrets:** no secrets in `client/src`. `.env` files are git-ignored. No email bodies, tokens or Groq payloads are logged. Strict security headers (CSP `default-src 'none'`, `nosniff`, `DENY`, `no-store`).
- **Rate limits:** 12 AI requests per 10 minutes per user, plus 300 requests per 15 minutes per IP globally.

**Findings:**

| ID | Severity | Finding | Files | Recommended fix |
|---|---|---|---|---|
| F-03 | High (**resolved locally, §14 Batch 3**; officer withdrawal deferred) | An email request with no duplicate match cannot be rejected, and officers cannot withdraw. The only way out of the queue is approval, which pressures managers into creating duties that should not exist | `server/src/duplicateIssues.js:113`, `dutyStore.js:459-470`, `client/src/components/EmailPlanningReview.jsx:139-148` | Add a general `decision: 'rejected'` with a required 1–500-character rationale, separate from `reject_duplicate`. Show Reject for every request. Optionally add an officer withdraw action. Add DB tests |
| F-08 | Medium (part of F-02) | All planning and email **authorisation, IDOR and team-scope** regression tests are DB-gated and never run in CI. `app.test.js` has 0 `/planning` route tests | `server/test/duties.test.js:52`, `emailPlanning.test.js:42`, `.github/workflows/ci.yml:45` | Wire the database variable in CI (F-02). Add fake-store role-gating tests for every `/planning/*` route in `app.test.js`. **Partly resolved (§14):** the DB authorisation tests are now configured to run in CI (Batch 1). Batch 3 added fake-store route tests for the six email-import endpoints (401, 403, 400 for invalid IDs, no store call before authorisation). The fake-store route tests for the other `/planning/*` routes are still open |
| F-09 | Medium (**resolved, §14**) | The Smart Planning test DB variable has **no local-only guard**. The Case Action Centre tests refuse non-local or non-"test" databases; `duties.test.js` and `emailPlanning.test.js` do not. Since `server/.env` contains the Railway URL, a mistaken value would create and drop schemas on the shared database | `server/test/duties.test.js:52-55`, `server/test/emailPlanning.test.js:42-45` (compare `cases.test.js:23-27`) | Reuse the `databaseHost(url).local` and name-contains-`test` guard from `cases.test.js` |
| F-16 | Medium | The AI email-advice validator only recognises `Block N`. Invented "Blk 999", "Tower 7 level 3", "by Friday 5pm" and "EMS SLA requires response in 2 hours" pass and are prefilled into the duty description | `server/src/emailTaskAi.js:77-96`, `client/src/lib/emailPlanning.js:4-7` | Share one location normaliser (block or blk, unit `#NN-NN`, level) with `duplicateIssues.js`. Reject location tokens and deadline or SLA phrases that are not in the fixture facts |
| F-19 | Medium | Graph and Outlook network calls run **inside open DB transactions** while holding the officer advisory lock and a pooled connection (up to about 12 s each; default pool of 10; no `statement_timeout` or `idle_in_transaction_session_timeout`). A slow Graph could exhaust the pool for every API, including teammates' routes | `server/src/scheduleWorkflow.js:118, 140-146`, `dutyStore.js:181, 277-287`, `planningOutlook.js:57`, `db.js:66-71` | Fetch Outlook before `BEGIN`, then re-validate DB state under the lock. Or set `SET LOCAL idle_in_transaction_session_timeout` / `lock_timeout` |
| F-20 | Medium | `transaction()` runs `ROLLBACK` without a catch. If the connection has dropped, the ROLLBACK error **replaces the original error**, so a retryable outage becomes a 500 instead of `planning_database_unavailable` (503) | `server/src/dutyStore.js:142-155` (same pattern in `db.js` user store, shared) | `await db.query('ROLLBACK').catch(() => {})`, rethrow the original error, and `db.release(err)` on connection errors |
| F-21 | Medium (**partly resolved locally, §17**: the log is sanitised; the response is still a generic 503) | The email-import error handler turns *every* unexpected error into a generic 503 and logs nothing useful (`'Email duty import failed.'`). Bugs look like outages | `server/src/app.js:923-926` | Log a sanitised `{name, code, route}` (no body or token). Map 23505 to 409. Reserve 503 for connectivity errors |
| F-41 | Low | The token verifier does not check token type or scope (`scp`/`roles`), so ID tokens and app-only tokens for the same audience are accepted | `server/src/auth.js:7-28` | Require `scp` to contain the API scope (or the expected `roles`) |
| F-42 | Low (**resolved locally, §17**: a per-person limit inside the advisor, which marks pairs `busy` instead of refusing the review) | Duplicate-comparison Groq calls are not covered by the per-user AI rate limit | `server/src/app.js:363-385` | Apply `planningAiLimit` to the duplicate-comparison routes |
| F-43 | Low | AI recommendation approval depends on an in-memory cache with FIFO eviction in a single process. After a restart or with multiple instances, approval needs a fresh review | `server/src/planningAdvisor.js:94-119` | Acceptable for the proof of concept; document it |
| F-44 | Low | Fixed bookings have no bounds on span or date (past dates, or centuries ahead) | `server/src/duties.js:81-97` | Bound the date range (for example, today − 1 day to + 2 years) |

---

### 8. UI and accessibility findings

**Confirmed as intended (preserve these):**
- No `!important` anywhere in the planning CSS.
- **The Comfortable/Spacious density selector is fully removed.** Only a code comment remains at `TeamCalendar.jsx:38`; there is no storage key and no CSS left.
- Icon-only buttons have `aria-label`s.
- The overlap popover handles keyboard correctly: auto-focus on open, Escape closes it, focus returns to the anchor.
- Event cards have a single tab stop and a description that is not announced twice.
- **Light-theme contrast passes AA.** AI accent 12.8:1, amber warning 5.7:1, event meta text about 6.2–6.7:1.
- The shared dialog frame scrolls the content and keeps a sticky footer.
- Event text truncates with ellipsis or line clamping.
- Keyboard alternatives to drag exist: *Place in draft* and *Edit proposal*.
- Loading, error and empty states exist on the calendar, backlog and case picker.
- The duplicate review moves focus to its heading when matches arrive.
- The toolbar reflows at narrow widths through container queries.

| ID | Severity | Finding | Files | Recommended fix (no redesign) |
|---|---|---|---|---|
| F-22 | Medium | **Focus is not returned to the trigger** after closing any planning or task dialog (controlled `<Dialog>` without `DialogTrigger` or `useRestoreFocusTarget`). Keyboard users drop to `<body>` and must tab back through the calendar | `TeamCalendar.jsx:483, 512-587`, `UnscheduledTasks.jsx:36-38`, `MicrosoftToDo.jsx:88`, `EmailPlanningReview.jsx:131-134`, `DutyDetails.jsx:26` | Add `useRestoreFocusTarget()` on each opener, or save and restore `document.activeElement`. For FullCalendar events, re-query by event id |
| F-23 | Medium | The proposed or accepted duty dialog shows **Linked case only for split segments**. A single-block, case-linked duty never shows its case | `client/src/features/planning/ScheduleDraftDialog.jsx:195-202` | Move the `linkedCase` row out of the `segmentCount > 1` branch, matching `DutyDetails.jsx:40` |
| F-24 | Medium | In dense weeks (`eventMaxStack: 1`), **Outlook meetings win the visible slot** (`sourceRank` Outlook 0, accepted 4, proposed 5), so protected SyncAI duties are hidden behind "+N more" | `client/src/features/planning/calendarEvents.js:12-15`, `TeamCalendar.jsx:40-43, 445-446` | Re-rank so SyncAI duties come before Outlook. Keep the "+N more" grouping unchanged. Add a unit test on the sort key |
| F-25 | Medium | `eventMinHeight={1}`: a 5-minute event is about 7 px tall (measured 12 px for "Handover check"). Tiny click and tap target (WCAG 2.2 SC 2.5.8). This setting predates the current changes | `TeamCalendar.jsx:443`, `planning.css:589-592, 685-701` | Use an `eventMinHeight` of about 20–22 px (a 15-minute block is already about 20 px), or add an invisible hit area of at least 24 px. Hide text below about 14 px |
| F-26 | Medium | **Dark theme:** hard-coded light surfaces and text give unreadable Plan text (period heading 1.30:1, captions 1.36:1, duplicate AI text 2.62:1). *Resolved locally on 29 Dec 2026: My Plan, and the two My tasks colours (see "My Plan UI fixes")* | `planning.css:6, 19, 83-93, 142, 238-241, 297, 528-536`, `MicrosoftToDo.css:133, 145`, `preferences.jsx:63` | Replace the hard-coded colours with Fluent tokens, or scope a dark-theme override. The light theme is unchanged either way |
| F-28 | Medium | In the manager email review, a **failed or in-flight duplicate check renders as nothing**, which looks like "no matches". The error shows on the queue behind the modal | `client/src/components/EmailPlanningReview.jsx:52, 104-114, 127, 137` | Give the duplicate check its own loading, error and result states inside the dialog (Spinner, MessageBar with Retry). Disable Approve until the check resolves |
| F-29 | Medium | No component or interaction tests for any Smart Planning or email UI. The verification claims in `docs/planning-task-ui-polish.md` rely on git-ignored `.cache/` screenshots and scripts | `client/src/features/planning/*.test.js` (pure helpers only), `.gitignore:258` | Add a few Vitest and Testing Library tests: linked case shown, focus restored, duplicate-review states, backlog states |
| — | Low | Other UI items, all confirmed and all small polish: "+N more" pill can cover the right-hand card in Day view; cancel confirmation appears at the bottom of the scroll area and its trigger unmounts; "Linked duty no longer available" shown in a green success bar; fullscreen mode has no Escape exit and Tab escapes behind the overlay; disabled *Add to My Plan* explains itself only in a `title` tooltip; repeated buttons have identical names; inconsistent AI and amber tokens (`#7955b5`, `#a66b19` hard-coded); 24 px Dropdown next to a 40 px Select in the filter popover; duplicated or stale CSS rules and dead selectors; no Retry when Preferences or Exceptions fail to load; the UI polish doc still cites the removed density checks | see agent evidence in §5.1 probes `ui/` | Batch these in a polish pass after the Medium items |

---

### 9. Database and deployment readiness

**Isolated PostgreSQL verification** (probe `main/migrations.mjs`, output in `main/migrations.out`):

| Check | Result |
|---|---|
| Fresh database, two concurrent migrators, then a third run | Ledger `[1..8]`, `verifySchema` OK, idempotent. One transient `23505` during the concurrent run was absorbed by the retry, because the baseline `SCHEMA` runs **outside** the advisory lock (`db.js:147`). Low, shared code |
| Genuine upgrade: committed HEAD `db.js` (ledger `[1..6]`), seeded data in all planning tables, then working-tree `db.js` | Ledger `[1..8]`. **All pre-existing tables are byte-for-byte unchanged (md5 of every row).** New imports get `duplicate_review = {}` |
| Unique constraints | Same user, list and task: rejected (23505). Same user and `message_hash`: rejected (23505). Same hash from a different user: accepted (per-user scope, as designed) |
| Foreign keys | All planning foreign keys use the default RESTRICT (no cascading loss of history). `team_id` uses `ON DELETE SET NULL` (see F-17). `duties.case_id` uses `ON DELETE SET NULL` to cases. Deleting a user who has imports is blocked (23503) |
| Indexes on migration 7 tables | Primary key, `(source_user_id, list_id, task_id)`, `(source_user_id, message_hash)`, `(id, source_user_id)`, `assignment_id` unique, partial `team_pending` index |
| Transaction rollback | Forced a failure inside migration 7 (a view with the same name). Error 42809, ledger stays `[1..6]`, **no partial table left**. Recovery run completes to `[1..8]` |
| Ledger name guard | Version 7 recorded under a different name is detected, and startup is refused |
| Compatibility with team features | Migrations 7 and 8 reference only `users`, `teams` and `duty_assignments`, with no Case Action Centre tables. Case Action Centre DB suites pass on the same migrated database. No version collision with other branches (`origin/main` stops at 4). *(Since then, teammate branch `origin/feature/whatsapp-webhook` uses 7–9, so this branch's 7 and 8 share their numbers. See §14, Sub-batch 4C.1, deployment notes.)* |

**Deployment risks:**

| ID | Severity | Risk | Recommendation |
|---|---|---|---|
| F-30 | Medium | **Railway is not migrated** for versions 7 and 8. `verifySchema` lists `planning_email_imports` and `duplicate_review` as required, so a deployed API against the unmigrated shared database will refuse to start. *(Sub-batch 4C.1 adds version 10 and `duty_progress.travel` to the same checks.)* *(31 Dec 2026: these are now versions 12, 13 and 14, after `main`'s 7–11 (§16). Railway's recorded history is unverified. Stays open as a deployment safeguard.)* | **First verify Railway's recorded history, read-only (§16.5): a prerequisite for any deployment.** Then back up Railway, and run `MIGRATE_REMOTE_DATABASE=true node --env-file=.env scripts/migrate.js --yes` **with team agreement**. Coordinate with the teammates who own migrations 1–11 on `main`. Not done in this audit |
| F-55 | **High: mandatory pre-merge and deployment blocker** | **Migration numbers collide across branches.** This branch's 7 (`planning_email_imports`) and 8 (`planning_email_duplicate_review`) have the same numbers as `origin/feature/whatsapp-webhook`'s 7 (`case_action_centre_v3_complete_crud`) and 8 (`whatsapp_persistent_conversation_routing`). The migrator refuses to start when a recorded version has a different name, so a database migrated from one branch cannot run the other. Migration 10 avoids a further collision but does not resolve this one | Before merging or deploying, the team agrees the migration order and the applied migration history (including what Railway has recorded). Then one side is renumbered by agreement. Not done: as instructed, no teammate migration was changed and Railway was not accessed. **31 Dec 2026: numbering resolved in the merge of `main` (§16).** This branch's 7, 8 and 10 became 12, 13 and 14, with the user's approval; teammate migrations 1–11 are unchanged. **Still open, as a deployment safeguard:** Railway's recorded history is unverified, and verifying it, with team approval, is a prerequisite for any deployment (§16.5). Any database migrated under the old numbers is refused by the merged code (§16.3) |
| F-31 | Low | The planning tables (`DUTY_SCHEMA`) are re-applied on every boot outside the versioned ledger, and `verifySchema` does not check them | Leave as is for the proof of concept. Document it in `server/README.md` |
| F-17 | Medium | A pending import whose officer changes team (or whose team is deleted) is **orphaned**: no manager queue shows it, approval and rejection return 404, and the officer cannot resubmit | Re-home pending imports when read or when membership changes, or mark them withdrawn so the officer can resubmit |
| — | Low | The email-import queue query has no `LIMIT`. Duplicate scans are capped at 120 duties and 80 requests per team without saying so | Paginate, and log or show the truncation |

---

### 10. Code quality findings

| ID | Severity | Finding | Files | Recommendation |
|---|---|---|---|---|
| F-02 | High (**resolved locally, §14**) | (1) CI sets `TEST_DATABASE_URL`, but both Smart Planning DB suites read `SYNCAI_TEST_DATABASE_URL`, so they are **always skipped in CI**. (2) `emailPlanning.test.js` hard-codes `2026-12-23` and fails from 24 Dec 2026 (`duties.test.js` correctly uses 2099 dates). The tracker's statement that tests cover stale drafts and atomic acceptance is true only when a developer sets the variable by hand | `.github/workflows/ci.yml:41-46`, `server/test/duties.test.js:52`, `server/test/emailPlanning.test.js:42, 126-135` | Accept either variable name (with the F-09 guard) or add the variable to CI. Move the test dates to 2099 or derive them from the clock. Do **not** add `faketime` to hide the issue. Document the variables in `server/README.md` |
| F-12 | Medium | **Client and server email rules drift apart.** The browser enables *Add to My Plan* for HTML bodies (anchors, tables, `<font>`, `<head><meta>`, numeric entities, bidi characters) that the server always rejects with 403 `source_restricted`, after the officer has filled in the form. Five of eight HTML variants mismatch | `client/src/lib/taskEmail.js:4-27, 86-105`, `server/src/emailPlanning.js:42-78`, `MicrosoftTaskDetails.jsx:139-146` | Make the server authoritative (a dry-run eligibility check), or align the whitelist. Add a shared parity test |
| F-13 | Medium | Duplicate matching treats "Blk 12" and "Block 012" (and "Blk 120A" and "Block 120 A") as *different* blocks and **hard-excludes** them. The docs say Blk and Block are normalised | `server/src/duplicateIssues.js:21, 32`, `docs/email-duplicate-review.md:9` | Normalise leading zeros and allow a space before the suffix. Add tests |
| F-14 | Medium | Asset matching requires **exactly the same set of assets** from a 5-word vocabulary. "Handrail and lighting damaged" vs "Handrail damaged" gives no match, and "Lift lobby light" counts as a lift fault. Seepage, pest and refuse issues are never matched | `server/src/duplicateIssues.js:9-15, 34-44` | Match on any shared asset at the same block and floor, and report the differences as uncertainty. Treat "lift lobby" as a location |
| F-15 | Medium | Duplicate detection runs only for synthetic email imports. `POST /planning/assignments` never checks | `server/src/app.js:389-391` | Run it in an advisory mode in Assign Duty, or relabel A007's scope in the tracker |
| F-18 | Medium | Graph 429 and 5xx during source verification become **403 "Reconnect and retry"**. `Retry-After` is dropped | `server/src/emailPlanning.js:93-105` | Map 429 and 5xx to 503 with a retry message, and pass `Retry-After` through |
| F-05 | Medium | Out-of-hours Outlook events (for example 19:00–23:00) reduce daytime capacity with no warning (480 → 240 minutes) | `server/src/smartSchedule.js:25-33`, `planningOutlook.js:3` | **Confirm the policy with EMS**, then clip commitments to the working window or warn |
| F-04 | Medium | Fixed bookings ignore the officer's recorded unavailable periods. **Resolved locally in Phase 3D.2 Batch 4A (§14): refused with 409 `unavailable` on create, edit, reassignment and email approval; GitHub Actions not yet run** | `server/src/dutyStore.js:174-182`, `planningAvailability.js:211-220` | Load unavailable exceptions in `verifyBooking` and return 409 (or require a logged manager override) |
| F-06 | Medium | Officers cannot release or re-plan an accepted block, even when a new Outlook meeting overlaps it. **Resolved locally in Phase 3D.2 Batch 4B (§14): officers return their own future, unrecorded, flexible blocks to Unscheduled Tasks under the officer lock, and the overlapping block is marked and named. GitHub Actions not yet run** | `calendarEvents.js:85-87`, `app.js:313-345`, `dutyStore.js:525` | Add an owner-scoped "return to backlog" action for blocks with no progress, and highlight the overlapping block |
| F-07 | Medium | The weekly plan shows totals only, with no per-day capacity or overload breakdown | `smartSchedule.js:190-207`, `ScheduleDraftDialog.jsx:127-133` | Add a per-day `summary.days[]` and a small table in the weekly review. *Resolved locally in Sub-batch 4D (§14); approved on 27 Dec 2026* |
| F-10 | Medium | **Outdated documentation:**<ul><li>`server/README.md:139` says Smart Planning exists only in the prototype.</li><li>The README documents migrations 1–2 only and `TEST_DATABASE_URL` only.</li><li>`ENTRA_PLANNING_CLIENT_SECRET` is missing from the README env table.</li><li>`docs/architecture.md:223` lists server-side planning as planned.</li><li>The `graph.js:3-4` comment says Graph tokens are never sent to the API, but the import does send one (documented correctly elsewhere).</li><li>`docs/email-to-smart-planning.md` lists 4 of the 7 email routes.</li><li>`assistant.js:36` says the planning engine is "coming".</li></ul> | as listed | Documentation pass in Phase 3D.2 |
| F-11 | Medium | Temporary working hours, per-weekday lunch *scheduling* and exception validation have no test that runs in CI. *Partly resolved in Batch 4A: both are pinned in the pure booking-assessment tests (`planningBooking.test.js`); generation tests are still missing*. **Resolved locally in Batch 4B (§14): 4 generation tests in `smartSchedule.test.js` and a PostgreSQL stale-draft test** | `planningAvailability.js:139-196`, `server/test/planningAvailability.test.js` | Add pure tests |
| F-01 | High | (See §1.) `dutyProgress.js:104` deactivates the entry. `scheduleWorkflow.js:41` reads only active entries. `capacity()` never counts `periodCompletedMinutes` (`scheduleWorkflow.js:114-117`) | `server/src/dutyProgress.js:104`, `scheduleWorkflow.js:41, 114-117`, `dutyStore.js:127-129`, `smartSchedule.js:25-33` | Count same-day confirmed progress toward each day's workload (counted against the limit, not blocking slots). Add a pure regression test. **Resolved locally in Batch 2 (§14).** The implementation also keeps the recorded block's calendar slot, because counting it without blocking let new work reuse that time (shown by the 540-minute reproduction) |
| F-45 | Medium | *(Recorded in Batch 2.)* Manager fixed bookings are not checked against the officer's daily workload limit. `verifyBooking` checks overlaps and Outlook only. The planner then schedules nothing more on that day and shows the over-limit warning, but committed time can still exceed the limit. **Resolved locally in Phase 3D.2 Batch 4A (§14): policy Q1 is to block, so a booking that would take the day over the limit, counting recorded work and travel, is refused with 409 `daily_limit`. GitHub Actions not yet run** | `server/src/dutyStore.js:174-182` | Policy question for EMS (block, warn, or allow with a logged override). Do not invent a rule. At minimum, warn the manager |
| F-46 | Low | *(Recorded in Batch 2, from code reading; not reproduced.)* Travel legs are not historical. They are held only by active entries, so after a field visit with recorded progress is edited, cancelled or reassigned, its travel leg stops counting toward that day's workload. The visit's own time still counts. The planner could re-plan up to the leg's minutes on that day. *(Reproduced in four variants and raised to Medium in the Batch 4 gap analysis.)* **Resolved locally in Phase 3D.2 Sub-batch 4C (§14): when a manager's change takes a recorded field visit out of the plan, the visit and its travel are kept in that change's history row for the officer who recorded it, and every planning path counts and protects them. A recorded flexible visit still in the plan keeps its stored travel. A recorded booking still in the plan follows the live rules until it is changed (limitation L1). GitHub Actions not yet run** | `server/src/scheduleWorkflow.js:27-40` (`holds ON e.active`), `dutyStore.js:525` | Keep the legs of recorded visits, or record travel minutes with progress |
| F-47 | Low | *(Recorded in Batch 2.)* The review dialog does not separate recorded block time. *Protected workload* now includes it, while *Confirmed complete in this period* shows confirmed effort, which can be smaller (for example 120 of 240). The calendar does show the block ("Completed block" / "Unfinished block", "X of Y min confirmed"), so it is not an invisible restriction | `ScheduleDraftDialog.jsx:127-150` | Minimal improvement (not implemented): a `summary.recordedMinutes` field and one *Capacity and workload* row, "Recorded blocks kept in the limit", with a one-line hint. *Resolved locally in Sub-batch 4D (§14): recorded time, actual effort and travel are shown per day, with a short explanation; approved on 27 Dec 2026* |
| F-56 | Medium | *(Recorded in Sub-batch 4E.1; pre-existing.)* When an Outlook meeting overlaps part of the travel before a booking, `travelLayout` cannot fit the leg, so it reports a protected conflict (the draft names it). The rest of that travel is then treated as free: generation can place work in it, and the workload counts it as 0 (probe: a task placed at 09:30–10:00 inside a 45-minute leg; committed 75 instead of 105) | `planningTravel.js` (`travelLayout`), `smartSchedule.js`, `planningWorkload.js` | Keep a conflicting leg reserved as travel while still naming the conflict, in every path that uses `travelLayout`. This is an engine change, so it needs approval. Affects B014 and B016 under an Outlook conflict. ***Resolved on 29 Dec 2026*** (§14, F-56): the leg stays reserved and named in every path, and shortened travel is named as short; verified locally and in the live E13 repeat (user-reported) |
| F-57 | Low | **Resolved locally (30 Dec 2026, option (a), §15.7); live check A12c passed the same day (§15.8).** *(Found in the Phase 5A follow-up, 30 Dec 2026, where A001 meets the existing manager edit.)* When a manager changes **only the case link** of a duty, the manager's update saves the new case with no history row and no revision change. For a task an officer added, nothing then shows that a manager changed it. The officer keeps Edit task and Delete task, and can replace or remove the manager's link. Probe: a manager linked an officer's task to a colleague's case; the officer then relinked it to their own case (200). The officer cannot see a colleague's case, so the ordinary edit form leaves such a link alone; only an explicit change of case replaces it. The manager's case-only change is also missing from the duty's history | `server/src/dutyStore.js` (the case-only branch of the manager `update`; `ownTask`) | *Approved: (a), as a narrow exception to the Category B freeze.* A case-only change to a duty with no recorded work is now recorded in the duty history under a new revision (`source: case_link`, the case before and after), in the same transaction. The plan, its stored travel, the workload and progress stay as they were. Once work is recorded, the change is saved unrecorded, as before: a documented residual, since recorded work already ends the officer's rights. A plain revision change, as first proposed, would have broken recorded progress, the rebooking review and stored travel. See §15.7 |
| — | Low | Other quality items:<ul><li>`app.js` (931 lines) and `TeamCalendar.jsx` (591 lines) are large, with a few unused exports.</li><li>Field-visit placement scans minute by minute inside the locked transaction: 40 visits took about 1 s.</li><li>Second-precision fixed appointments can produce suggestions that `PUT` rejects.</li><li>The client duplicates the server's fixture-id rule for field visits.</li><li>The client calendar ignores Outlook `showAs='unknown'`, which the server treats as busy. *(F-53, resolved locally in Batch 4B.)*</li><li>AI failures are cached for 45 s, so an immediate *Try again* repeats the failure.</li><li>`ai_fixture CHECK IN ('corridor','report')` puts synthetic fixture names in the production schema. It is gated to `import.meta.env.DEV` in the UI and to an exact match on the server, so nothing leaks into normal workflows.</li></ul> | see §5.1 `quality/` probes | Address opportunistically |

**Hardcoded synthetic values:** confirmed safe. Fixture offers in the duty form require `import.meta.env.DEV`. The server accepts `aiFixture` only on an exact title, description and category match. The email AI is digest-gated. No demo data appears in normal workflows.

---

### 11. Outstanding limitations

These are documented by design or awaiting an external decision. They are not defects.

1. External AI processing is restricted to 7 approved synthetic email fixtures and the duty fixtures. Real EMS data needs EMS approval.
2. The personal Microsoft account and To Do pipeline is a synthetic-data proof of concept. The direct Power Automate HTTP connector was blocked by premium licensing.
3. **A live Microsoft manager login has not been verified.** Manager decisions were tested with a seeded local manager against the real backend.
4. Cross-mailbox Outlook verification for manager bookings is not available. These bookings fail closed. *(Batch 4A, Q2: the dialog says so, and an ordinary booking is never described as free of Outlook conflicts. Batch 4B: the always-failing option is replaced by "Let the officer schedule it", which turns the time into an appointment window that the officer's planner fills only in Outlook-verified free time.)*
5. Office-to-site travel legs, the out-of-hours capacity policy, and B019 progress-correction authority all await EMS confirmation. *(Batch 4A implements the Q3 assumption: the buffer is reserved before the first or only field visit. EMS still needs to confirm it. Sub-batch 4C keeps a recorded visit's travel in the same time-based way as Batch 2 keeps recorded time, which is also an assumption pending EMS.)*
6. The shared Railway database is not migrated to versions 7 and 8.
7. Category A features A002, A004, A005 and A006 are not implemented in the production app.

---

### 12. Prioritised remediation recommendations

Each item needs your approval before implementation (Phase 3D.2). Effort estimates are rough.

| Priority | Item | Findings | Est. effort | Regression risk |
|---|---|---|---|---|
| **P1** | Count same-day confirmed progress toward the daily limit, with a pure regression test. **Done in Batch 2 (§14)** | F-01 | S | Low. Changes capacity only for days with recorded progress |
| **P1** | Fix test infrastructure: accept `SYNCAI_TEST_DATABASE_URL` or `TEST_DATABASE_URL` with the local-only guard, move the email test dates to 2099, and document this in the README. CI then runs the Smart Planning DB suites | F-02, F-08, F-09 | S | Low (tests only). `ci.yml` is shared, so agree the change with the team |
| **P1** | General manager rejection with a rationale (plus optional officer withdraw), with DB tests. **Done in Batch 3 (§14); officer withdrawal deferred** | F-03 | M | Medium. Touches `dutyStore` and `EmailPlanningReview` |
| **P2** | Duplicate matcher correctness: block normalisation, asset overlap instead of exact set, lift lobby as a location | F-13, F-14 | S | Low. More warnings, never fewer |
| **P2** | One authoritative email eligibility check (server dry-run) | F-12 | M | Medium |
| **P2** | Graph 429/5xx mapping; sanitised logging in the email error handler; ROLLBACK error masking | F-18, F-21, F-20 | S | Low |
| **P2** | AI validator: Blk, units, deadline and SLA phrases | F-16 | S | Low |
| **P2** | Show the linked case for single-block duties; duplicate-check loading and error states | F-23, F-28 | S | Low |
| **P2** | Re-home or withdraw orphaned imports | F-17 | M | Medium |
| **P2** | Fixed bookings respect unavailable periods | F-04 | S | Low |
| **P3** | Focus restoration in dialogs; minimum event hit target; SyncAI-before-Outlook ordering in dense weeks | F-22, F-25, F-24 | S–M | Low–Medium (visual check needed; grouping and "+N more" unchanged) |
| **P3** | Outlook calls outside DB transactions, or transaction timeouts | F-19 | M | Medium. Concurrency-sensitive, so the DB suites must run first (P1) |
| **P3** | Per-day weekly capacity view; release an accepted block | F-07, F-06 | M | Medium |
| **P3** | Documentation pass; update tracker statuses and add a Category A section | F-10, §3, §4 | S | None |
| **P4** | Dark-theme tokens; UI component tests; Low polish items; code-splitting | F-26, F-29, Low items | M | Low |
| **Team decision** | Migrate Railway to versions 7 and 8 (after a backup, coordinated with teammates). *31 Dec 2026: now versions 12–14, after first verifying Railway's recorded history read-only (§16.5)* | F-30 | S | Shared database: needs explicit approval |
| **EMS decision** | Out-of-hours capacity policy; office travel legs | F-05, F-27 | — | — |

---

### 13. Final readiness assessment

| Dimension | Rating | Notes |
|---|---|---|
| Scheduling engine correctness | **Ready, with one fix** *(Batch 2: fix applied and verified locally)* | Hard constraints held across heavy fuzzing. F-01 is the only hard-constraint defect and has a small, contained fix |
| Concurrency and transactions | **Ready** | Advisory locks and atomic acceptance are verified. F-19 and F-20 are robustness improvements |
| Security and authorisation | **Ready** | No Critical or High security defects. The synthetic gate is server-side. Tests exist but do not run in CI (F-08) *(Batch 1 wired the DB suites into CI; Batch 3 added email-import route tests; other `/planning` route tests remain open)* |
| Database migrations | **Ready** (isolated DB) | Fresh, upgrade, rollback and guard all pass. Railway migration is pending a team decision |
| Email-to-Smart Planning integration | **Demo-ready for the synthetic pilot** | F-03 (no general rejection) and F-12 (HTML eligibility drift) should be fixed before a live manager demonstration *(Batch 3: F-03 resolved locally; F-12 remains, and a live Microsoft manager sign-in is still unverified)* |
| Category A claims | **Restate the scope** | Present A003, A007, A008, A009 and A010 as pilot-scope and Partial, and A002, A004, A005 and A006 as not implemented. *(Phase 5A: A001 is implemented and its live check was completed on 30 Dec 2026 (§15.8); approved as Fully implemented for the approved design on 30 Dec 2026. A010 stays Partial)* |
| UI and accessibility | **Good in the light theme** | Focus restoration and the linked-case display are the visible gaps. The dark theme needs tokens |
| Test evidence | **Needs work** | Fix F-02 so the documented "142 passing" is reproducible and runs in CI |
| Documentation accuracy | **Needs a pass** | The tracker overstates B011, B012, B016, B020 and A007, and the README is outdated |

**Verdict:** Category B is **functionally strong and close to assessment-ready**. Fixing the three P1 items (estimated small to medium effort, all low-to-medium regression risk) and correcting the tracker statuses would make the reported state and the actual state match. Then present the Category A work as supplementary pilot-scope intelligence rather than as A001–A010 being complete.

*End of Phase 3D.1. No code was changed in Phase 3D.1.*

---

### 14. Phase 3D.2 remediation log

#### Batch 1: database test safety (F-09) and CI reliability (F-02), 26 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes.**

**Changed files**

| File | Owner | Change |
|---|---|---|
| `server/test-support/databaseGuard.js` | new | Fail-closed guard: `testDatabaseTarget()` (configuration only, no connection) and `openGuardedPool()` (read-only server identity check before any SQL). It is outside `test/` so `node --test` does not treat it as a test file |
| `server/test/databaseGuard.test.js` | new | 10 pure tests, with injected production URLs and fake pools |
| `server/test/duties.test.js` | yours | Uses the guard. No change to test logic |
| `server/test/emailPlanning.test.js` | yours | Uses the guard. Scheduling fixtures moved to `PLAN_DAY = '2099-12-23'` (also a Wednesday) via `planAt()`. Email source timestamps and fixture fingerprints unchanged |
| `server/test/emailIntake.test.js` | yours | Uses the same guard. Its dedicated variable still takes precedence, then `SYNCAI_TEST_DATABASE_URL` |
| `.github/workflows/ci.yml` | shared (approved) | Three variables added to the *Run API tests* step: `SYNCAI_TEST_DATABASE_URL`, `SYNCAI_DB_TESTS_DISPOSABLE`, `SYNCAI_REQUIRE_DB_TESTS`. `TEST_DATABASE_URL` and the Postgres service are unchanged. The URL matches the service (`postgres:16-alpine`, user `postgres`, password `test`, database `syncai_test`, port 5432) |
| `docs/smart-planning-database-tests.md` | new | How to run the suites, what the guard enforces, its limitations, verification record |
| `SMART_PLANNING_FEATURE_TRACKER.md`, this report | yours | Status and evidence notes |

No production code, Case Action Centre file, teammate test or `src/dbTarget.js` was modified. `databaseHost()` is imported read-only from `src/dbTarget.js`; that module has no imports and no side effects.

**Guard rules.** All must pass. Unsafe configurations **fail**; they never skip.

1. **Source.** The URL comes only from `SYNCAI_TEST_DATABASE_URL` (or `SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL` for the intake suite). It never falls back to `DATABASE_URL`, `DATABASE_PUBLIC_URL` or `TEST_DATABASE_URL`.
2. **Declaration.** `SYNCAI_DB_TESTS_DISPOSABLE=true` is mandatory.
3. **No ambiguity.** `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGDATABASE`, `PGSERVICE` and `PGSERVICEFILE` must be unset, because node-postgres fills missing parameters from them. No query string or fragment, because a `?host=` parameter overrides the URL's host in `pg-connection-string`. Exactly one TCP host, no Unix socket.
4. **Host.** Loopback only, via `databaseHost()`. Railway hosts are refused explicitly.
5. **Credentials and name.** Explicit user, password and database. The name must contain `test` and must not be `postgres`, `railway` or a template.
6. **Production comparison.** The target is compared with `DATABASE_URL` and `DATABASE_PUBLIC_URL` from the environment **and from `server/.env`**, read in memory and never printed. It is refused if it is the same endpoint after normalisation (loopback aliases, default port, database-name case), or if it uses the same user and password, which a local tunnel to Railway would need.
7. **Server identity.** Before any other SQL, one read-only query checks that `current_database()` and `current_user` match the URL and that no database named `railway` exists on the server.
8. **Redaction.** Errors name only `host:port/database`.

**Assessment of the additional safeguards requested**

- **Test-only marker.** A server-side marker such as `COMMENT ON DATABASE … IS 'syncai:disposable'` would be the strongest identity proof. It is **not implemented**, because it needs an extra setup step in CI (beyond the approved environment-variable-only change) and in every local container. It is documented as an option.
- **Dedicated credentials.** Implemented as the production-credential comparison in rule 6.
- **Residual risk.** A local proxy to some other remote PostgreSQL (not Railway) that uses non-production credentials and a `*test*` database name would pass. It still requires the explicit disposable declaration.

**Verification (local)**

| Check | Result | Evidence (git-ignored) |
|---|---|---|
| Guard unit tests | 10/10 pass | `node --test test/databaseGuard.test.js` |
| Rejected configurations make no connection. All three suites were run under 7 unsafe configurations: missing declaration, reserved database name, `?host=` redirect, `PGHOST` set, production credentials through a "tunnel", non-loopback host, and required-but-missing. A local decoy TCP server counted connection attempts | Every case: 3 suites **fail**, 0 skipped, guard error in each, **0 connection attempts**, no password or URL in the output. A positive control (valid target aimed at the decoy) registered a connection, proving the counter works. The first version of the harness used `spawnSync`, which blocked the decoy and made the count meaningless; the positive control caught this and the harness was fixed before the result above | `.cache/phase-3d2-batch1/no-connection-check.mjs` and `.out`, `positive-control.mjs` and `.out` |
| No destructive SQL before the guard | Structural: each suite's first connection is `openGuardedPool()`, which constructs no pool for a non-ready target. Unit test: the identity query is the only query before hand-off, and a failed check closes the pool after exactly one query | `databaseGuard.test.js` |
| Default run (no database variables) | 103 tests: **100 pass, 0 fail**. Six PostgreSQL suites skip with explicit reasons. Phase 3D.1 baseline was 90 pass; the difference is the 10 guard tests | `default-run.log` |
| **Local CI-equivalent run** (the CI variables, disposable Docker `postgres:16-alpine` on `127.0.0.1:55432`; the real `server/.env` was present, so rule 6 was exercised) | 152 tests: **152 pass, 0 fail, 0 skipped**. All three guarded suites executed (duties 9.8 s, email planning 4.8 s, email intake 0.3 s). Teammate DB suites (Case API, webhook, WhatsApp) pass unchanged | `ci-equivalent-run.log` |
| Date independence | Email-planning suite at clock 2026-12-20, 2026-12-26, 2030-06-15 and 2098-12-31: 2/2 pass each | `clock-shift.out` |
| Frontend (unchanged code) | 194 pass, 2 fail: the same two Case Action Centre timeouts as the baseline | `client-run.log` |
| Lint | Client lint unchanged (19 warnings, all pre-existing). `oxlint` on the five new or changed server files: exit 0, no warnings | — |

**Deviations from the approved plan**

1. **`server/README.md` was not edited.** It is entirely teammate-authored, so the testing documentation went into the new `docs/smart-planning-database-tests.md`. Suggested follow-up, to agree with the README owner: a short pointer in the README's *Automated Tests* section to that doc. The README also contains one deliberate literal NUL character (line 128, describing a stream terminator), which makes `grep` treat it as binary. It is not corruption.
2. **Additions beyond the plan, made in response to the requested safeguards:** a production URL read from `server/.env`, the credential comparison, rejection of `PG*` variables and query strings, and the `railway` server-identity check.

**Remaining limitations**

- **GitHub Actions.** It has not run, so the CI result is unconfirmed until the change is pushed (needs your approval).
- **CI runner variables.** If a GitHub runner image ever sets `PG*` variables, the suites will fail loudly rather than skip.
- **F-08 route tests.** The fake-store route-level role tests in `app.test.js` are still open. *(Batch 3 added them for the email-import routes only.)*

#### Batch 2: daily workload limit after recorded progress (F-01), 26 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes.**

**Root cause.** Recording progress deactivated the block's entry (`dutyProgress.js:104`), and fixed office bookings with progress dropped out of `fixedCommitments` (`dutyStore.js:127-129`). Daily capacity (`smartSchedule.js:25-33`) is computed from current commitments only, so the block's minutes went back to the day. Reproduced at engine level (240 recorded + 240 new = 480 against 300) and end to end through the store (240 + 300 = 540 against 300). In the second run the block was on a future day, so new work also reused its calendar time.

**Accounting policy (Option A, time-based, approved).** This is the **current implementation assumption, not a confirmed EM Services policy**. EMS may define the limit as actual effort instead.

| Item | Calendar | Counts toward the daily limit | Duty effort |
|---|---|---|---|
| Completed or partially completed block | Its time stays reserved | Its full block time, on the day it occurred, whatever effort was confirmed (including zero) | Reduced by the confirmed minutes; the unfinished part returns to the backlog once |
| Confirmed actual effort | — | Not added, so the block is not counted twice | Used for the balance only |
| Remaining unfinished effort | — | Nothing until rescheduled; then it needs new capacity on whichever day it lands | Unchanged |
| Accepted blocks, travel buffers, fixed appointments, Outlook meetings | Blocked | Count (unchanged) | Unchanged |
| Proposed blocks | Within their own draft | Count within that generation or edit; rechecked at acceptance | Unchanged |
| Cancelled duty | Released if nothing was recorded | A recorded block still counts for the officer who recorded it | Unchanged |
| Unavailable periods, lunch | Blocked | Do not count (unchanged) | — |

**Changed files**

| File | Change |
|---|---|
| `server/src/dutyProgress.js` | New `completedBlocks()`: the officer's recorded blocks in the range, from progress history only, leaving out a block that is still the same current commitment |
| `server/src/planningAvailability.js` | `buildAvailability()` accepts `completed` and adds them as `kind: 'completed'` commitments. The existing capacity calculation, calendar blocking, edit validation, over-limit warning and draft fingerprint then include them. `capacity()` itself is unchanged |
| `server/src/scheduleWorkflow.js` | `snapshot()` loads recorded blocks. This covers daily and weekly generation, regeneration, manual edits and acceptance, which all rebuild through it |
| `server/src/dutyStore.js` | The read-only `availability()` endpoint passes recorded blocks too (2 lines) |
| `server/src/smartSchedule.js` | Warning reworded to "Protected commitments and recorded work already exceed a daily workload limit." |
| `server/test/smartSchedule.test.js` | `plan()` helper gains `completed`, `travel`, `date` and `at` options; 11 engine tests |
| `server/test/duties.test.js` | 1 database-free test of `completedBlocks()` and 5 PostgreSQL subtests, each with its own officers and December 2099 dates |

No migration, client change, Case Action Centre file, teammate file or prototype file was modified.

**Historical integrity.** `completedBlocks()` reads only `duty_progress`: `actor_id` (who recorded the work, always the assigned officer at the time) and the block's recorded `start_at` and `end_at`. It never reads the duty's current officer, type, times or cancellation. Progress rows are never updated or deleted. A recorded block is left out only when the very same block is still an active commitment for this officer: an active entry with the same id and times (field visits stay active), or a fixed booking with the same assignment and times. Any mismatch keeps the historical block, so the worst case is an overlap warning, never lost workload. The tests confirm this for:

- an edited duty and a cancelled duty;
- a reassigned duty: the new officer receives only the 30-minute remainder and none of the original officer's time;
- a split duty with recorded and active segments;
- a field visit whose entry stays active;
- fixed field and office bookings;
- a zero-minute record;
- a fixed appointment spanning Singapore midnight (60 minutes counted on each day).

**Concurrency.** The guarantee comes from the existing locking, not from rebuilding the snapshot alone:

1. Every writer of an officer's planning inputs takes `pg_advisory_xact_lock('planning:' + officer)`: drafts, progress, preferences, exceptions, assignment create, edit, cancel and reassign (both officers, in sorted order) and AI approval. No other module writes assignments, entries or progress.
2. Write transactions run at READ COMMITTED and read the snapshot after taking the lock, so they see every commit of the previous holder.
3. Acceptance compares the fingerprint, which includes recorded blocks and progress balances, and re-runs `proposalFits()` in the same locked transaction before activating entries.
4. Duplicate progress is prevented by `entry_id UNIQUE`, a unique fixed-booking index, and an idempotent retry. Overlapping records count their shared time once.

Test 11 forces both orders with a held lock: progress first makes acceptance return `stale_schedule`; acceptance first leaves the day exactly at 300 minutes.

*Observation (no correctness impact):* the sign-in upsert locks the user's row even when it changes nothing. A user's concurrent requests therefore wait at authentication while one of their planning writes holds its share lock on that row.

**Calendar and workload transparency.** Verified through API-level tests and the component code. Not checked visually in a browser, because that needs a Microsoft sign-in.

- Recorded blocks stay visible once in My Plan as "Completed block" or "Unfinished block" with "X of Y min confirmed" (accepted history). Fixed bookings show their recorded state on the booking itself, and `fixedHistory` adds no duplicate.
- *Protected workload* in the review dialog now includes recorded block time. The over-limit warning names recorded work.
- Gap: the dialog does not separate recorded time from other protected work (F-47; minimal UI proposal recorded there, not implemented).

**Acceptance tests**

| # | Requirement | Engine test | PostgreSQL test |
|---|---|---|---|
| 1 | Completed work still consumes capacity | 480 reproduction (capacity identical to the accepted block) | 540 scenario (protected 240 after progress) |
| 2 | Partial completion | Unfinished remainder | 540 scenario (120 of 240; weekly plan moves the remainder to Tuesday) |
| 3 | Remainder returns once | Unfinished remainder | 540 scenario (one unscheduled entry of 120) |
| 4 | Regeneration respects the remaining limit | 540 reproduction | 540 scenario (60 before and after) |
| 5 | Manual edits cannot bypass | Manual edits | — |
| 6 | Acceptance rechecks the limit | Acceptance rechecks | 540 scenario (`stale_schedule`, nothing activated) |
| 7 | Split duties | Split duties | Neutrality scenario |
| 8 | Travel buffers included | Recorded work and travel | Neutrality scenario (travel legs unchanged) |
| 9 | Weekly limits per day | Weekly planning | — |
| 10 | No effect on other days | Midnight split | Historical scenario (midnight appointment) |
| 11 | Concurrent progress and acceptance | — | Race scenario (both orders) |
| 12 | Original failures | 480 and 540 reproductions | 540 scenario |
| B | Zero capacity; over the limit | Boundaries | Boundaries (accepted entry and progress untouched) |

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch2/`) |
|---|---|---|
| Engine suite | 25/25 (14 existing + 11 new) | `engine-run.log` |
| Duties suite, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard | 11/11 | `duties-run-2.log` |
| Mutation check (scratch copies; working tree untouched) | Recorded blocks ignored: all 16 new scenario tests fail and every pre-existing test passes. De-duplication removed: the unit test and the neutrality scenario fail (false "commitments overlap" warning) | `mutation-*.log` |
| **Local CI-equivalent run** (CI variables) | **169/169 pass, 0 skipped** (Batch 1's 152 + 17 new), including the email-to-Smart Planning suite | `ci-equivalent-run.log` |
| Default run (no database) | 115 tests: 112 pass, 0 fail, 3 skipped (the database suites, as before) | `default-run.log` |
| Frontend (no client change) | Planning and email-planning: 119/119. Full run: 193 pass, 3 fail, all in the Case Action Centre `caseCrud.test.jsx` (5 s timeouts and a jsdom `NodeFilter is not defined` error); that file alone: 8/10 | `client-*.log` |
| Lint and build | Client lint unchanged (19 warnings). `oxlint` on the changed server files: exit 0, with 3 pre-existing warnings in untouched `smartSchedule.js` lines 170 and 193. Build passes; planning chunk 1,073 kB, unchanged | `client-lint.log`, `client-build.log` |

**Deviations**

1. The original F-01 recommendation said recorded progress should count "against the limit, not blocking slots". The implementation also blocks the recorded block's time. Without that, new work placed inside the recorded interval would not add to the combined interval time (the 540-minute reproduction). As a result, a block recorded early keeps its calendar time.
2. Two mistakes in my own new tests were fixed before the final run; neither was a product defect:
   - a reassignment request reused the fixture's 45-minute effort and was correctly refused (`progress_effort_locked`);
   - the race test assumed the second request waits on the planning lock, but it can wait at sign-in (see the observation above).

   No assertion was weakened and no timeout raised.
3. The same-day 480-minute reproduction is covered at engine level only, because the database tests run in real time. The 540-minute reproduction is covered end to end.

**Do the open findings undermine the F-01 fix?**

- **F-04** (fixed bookings ignore unavailable periods): no. Independent of accounting.
- **F-07** (no per-day view): no. Visibility only; per-day enforcement is tested.
- **F-33** (time-dependent fingerprint): no. It can cause extra `stale_schedule` refusals but never lets an over-limit plan through.
- **F-35** (progress before a block occurs): no. Early recording is still accepted (a data-quality issue), but it no longer frees time or capacity.
- **F-45** (manager bookings bypass the limit): partly, in scope. The planner never adds work beyond the limit, but manager bookings can push committed time over it. The limit is a planner guarantee, not a system-wide one.
- **F-46** (travel legs not historical): yes, in one narrow case. If a field visit with recorded progress is later edited, cancelled or reassigned, its travel leg stops counting, so that day can be under-counted by the leg's minutes.

**Remaining limitations**

- GitHub Actions has not run these changes.
- Option A needs EMS confirmation.
- F-45, F-46 and F-47 are open, alongside F-04, F-07, F-33 and F-35.
- No browser check of the calendar or dialog.

#### Batch 3: general manager rejection of email duty requests (F-03), 26 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes. Not verified in a browser with a real Microsoft manager sign-in.**

**Root cause.** Three layers allowed only duplicate rejection, so a request with no duplicate match could only be approved:

1. `recordDuplicateDecision(…, reject=true)` throws `409 duplicate_review_required` when there are no matches (`duplicateIssues.js:122`, unchanged).
2. `rejectEmailImport` required a full, valid duty body and a current duplicate review token.
3. The client passed `onReject` only when matches existed.

**Decision policy (approved).** There are three final states: Approved, Rejected by manager (`reject_general`, new) and Rejected as duplicate (`reject_duplicate`, unchanged rules). The first committed decision is final. Nothing moves out of a final state and nothing is overwritten.

| Situation | Response |
|---|---|
| General rejection of any pending request, with or without matches | `200 {id, rejected:true, rejectionType:'general'}`. No duty body or review token needed |
| Identical general retry (same trimmed reason) from any authorised manager | `200`, no write. The original manager and timestamp are kept |
| Different reason, or the other rejection kind, after a rejection | `409 import_decided` |
| Repeated duplicate rejection | `200`, no write (unchanged) |
| Any rejection after approval | `409 import_approved` |
| Approval after any rejection | `409 import_rejected` |
| Body without a `rejection` key (existing clients) | Existing duplicate path, unchanged |
| `rejection` present but malformed: not an object, a type other than `general`, or extra keys | `400 invalid_rejection`; never falls back to the duplicate path |
| Reason missing, not text, blank after trimming, over 500 characters, or with control characters other than newline and tab | `400 invalid_rejection_reason` |
| Manager of another team | `404`, the same body as an unknown ID, whatever the payload |
| Database failure | `503`, rolled back; the request stays pending and queued |

**Storage (no migration).** The decision uses the existing JSONB slot: `planning_email_imports.duplicate_review.manager = {decision:'reject_general', reason, actorId, reviewedAt}`.
- It is written with `duplicate_review || jsonb_build_object('manager', …)`, so the officer's decision, `reviewed`, `source_facts` and the source aliases are unchanged (tested).
- `reviewedAt` is the database `now()`. Duplicate rejection keeps its existing app-server timestamp (documented, not harmonised).
- Existing `reject_duplicate` records are untouched and still recognised.

**The nine rejection checks.** Every check that previously matched only `'reject_duplicate'` now uses one definition, `REJECTED_DECISIONS` (`duplicateIssues.js:8-15`). It has a JavaScript form (`rejectionType`) and SQL forms (`rejectedImportSql`, `rejectionColumnsSql`).

| # | Check | Where | Behaviour for a general rejection | Mutation |
|---|---|---|---|---|
| 1–2 | Status flag and reason | `emailImportStatus` (`dutyStore.js:362`) | Officer sees "Rejected by manager", the reason and the time | M10 (type) |
| 3 | Exact-task replay | `submitEmailImport` (`:381`) | Returns the rejected record; no new row or duty | M8 |
| 4 | Same email through a copied task (message hash) | `submitEmailImport` | Returns the rejected record | M8 |
| 5 | Manager queue | `emailImportQueue` (`:422`) | Hidden | M4 |
| 6 | Duplicates endpoint | `emailImportDuplicates` (`:438`) | `409 import_decided` | — |
| 7 | Approve | `approveEmailImport` (`:452`) | `409 import_rejected` | M1 |
| 8 | Reject | `rejectEmailImport` (`:466-495`) | Final-state rules above | M3 |
| 9 | Duplicate candidates | `duplicateIssues.js:103` | Excluded | M5 |

**Changed files**

| File | Change |
|---|---|
| `server/src/duplicateIssues.js` | Shared rejection definition (JavaScript and SQL). The candidate query excludes both rejection kinds. `recordDuplicateDecision` unchanged |
| `server/src/emailPlanning.js` | Pure `rejectionReason()` and `managerRejection()` validators (`:131-153`) |
| `server/src/dutyStore.js` | All nine checks use the shared forms. New general branch in `rejectEmailImport`. Status adds `rejectionType`, `rejectionReason` and `rejectedAt`. Replays return the rejection |
| `client/src/lib/emailPlanning.js` | `rejectionReasonProblem()` (mirrors the server rule), `emailImportState()` (officer status) and `importDecisionOutcome()` (`closed`, `stale` or `retry`) |
| `client/src/components/EmailPlanningReview.jsx` | New compact `RejectRequestDialog`. The queue handles success, a stale duplicate review, final decisions, retryable failures, notices and focus |
| `client/src/features/planning/AssignDutyDialog.jsx` | One "Reject…" button, shown only in manager review. It hands over a duty payload only when the form is valid. The old reject branch in `submit` is removed |
| `client/src/components/MicrosoftTaskDetails.jsx` | Status badge and the manager's reason as plain text |
| `client/src/styles/planning-task-ui.css` | Dialog width, counter, mobile button stacking, reason wrapping |
| `server/test/emailPlanning.test.js` | 1 pure test and 1 PostgreSQL test |
| `server/test/duplicateIssues.test.js` | 1 test |
| `server/test/app.test.js` | 1 additive test for the six email-import routes (approved) |
| `client/src/lib/emailPlanning.test.js` | 3 tests |
| `client/src/components/EmailPlanningReview.test.jsx` | New file, 12 jsdom tests |

`server/src/app.js` was not changed: the route already passes the body through. No migration, Case Action Centre, teammate, prototype, CI or Railway change was made. There is still no Microsoft write path: the To Do scope stays `Tasks.Read`, and the original task and email are never modified.

**Security**

- **Route.** `allow('manager')` refuses callers before the store. The route test covers the six email-import routes (seven method and route pairs): 401 for a missing or bad token, 403 for the wrong role or a pending user, 400 for an invalid ID. The store, the email reader and the AI advisor are never called for a refused request. An authorised rejection reaches the store once, with the body unchanged.
- **Team scope.** The row is locked and `authorisedTeam()` is checked *before* the payload is validated. A manager from another team therefore receives exactly the unknown-ID 404, with no hint of existence, status or reason (M7).
- **Roles.** The submitting officer, a teammate, a member of another team and an admin all get 403 on reject. Managers and admins get 403 on the officer status route. A teammate or another member gets `null` status for a task that is not theirs.
- **The reason.**
  - Validated on the server: CRLF normalised, trimmed, 1–500 characters, no control characters except newline and tab.
  - Visible only to the submitting officer, through their own source alias. Never in the queue response.
  - Rejected requests are not duplicate candidates, so a reason cannot reach Groq. The AI spy received no reason.
  - Not logged: the email error handler logs only "Email duty import failed." The forced-failure test checks that neither `console.error` nor the response contains the reason.
  - Rendered as React text, so it is escaped. The `<img onerror>` test reason shows as literal text.

**Concurrency.** A test transaction holds the row lock. The two requests are released only once both are waiting in `pg_stat_activity`, which forces a known order:

| Order | Result |
|---|---|
| Approve, then reject | `200`, then `409 import_approved`; one duty |
| Reject, then approve | `200`, then `409 import_rejected`; no duty |
| Identical rejections from two managers | Both `200`. The stored `actorId` and `reviewedAt` are the first manager's |
| Forced failure (a `NOT VALID` check constraint) | `503`. The row is unchanged, still queued and still pending. It succeeds once the constraint is dropped |

**Manager UI.** Only the review footer changed. Approval stays the single blue primary button. "Reject…" uses the existing red-text style and opens a compact dialog:

- **Options.** "Operational reason" is always available and needs only a reason, not unrelated duty fields. "Duplicate of a related duty" appears only while the duplicate review is current and the duty details are valid. When matches exist but the option is unavailable, a short note explains why.
- **Reason field.** A 500-character counter. Whitespace-only text cannot be submitted.
- **Submitting.** A double-submission guard; "Rejecting…" while saving.
- **Failures.** A failure keeps the typed reason. `Back` keeps both the form and the reason, and returns focus to "Reject…".
- **Outcomes.**
  - `409 import_decided`, `import_approved` or `import_rejected`, and `404`, remove the request with an explanatory notice.
  - A stale duplicate review (`409 duplicate_review_required`) keeps the request pending, refreshes the review and keeps the rationale.
  - Other failures stay open for a retry.
  - On success, focus moves to the queue heading with a polite notice.
- **Layout.** On screens under 480 px (30rem), the buttons stack full width.

**Officer status.** The To Do task details show "Pending manager review", "Imported to My Plan", "Rejected by manager" (red badge) or "Rejected as duplicate" (amber badge). Rejected states add "Manager reason: …" as escaped plain text, with line breaks kept. The status is read from the server every time the task is opened, so it stays correct after refresh, reopening and reauthentication. The component test covers reopening twice, with one fetch each time. Refresh and reauthentication follow from the server-side state; they were not tested separately in a browser. The manager's identity is stored but not shown to the officer, as before.

**Acceptance tests (numbering from the approved proposal)**

| # | Requirement | Evidence |
|---|---|---|
| 1 | General rejection with no matches: stored decision, trimmed reason, database time | DB: keys, trimmed reason, `actorId`, `reviewedAt` between two database clock readings, aliases unchanged |
| 2 | With matches, no token or justification needed | DB: request g3 |
| 3 | Duplicate rejection unchanged, plus `rejectionType:'duplicate'` | DB: g4 (stale token refused, idempotent retry, then 409s); existing duplicate tests unchanged |
| 4 | Approve after a general rejection returns `409 import_rejected` | DB; M1 |
| 5 | Reason validation; exactly 500 accepted | Unit (500 accepted; 501, blank and control characters refused); DB (row unchanged); client mirror; M2 |
| 6 | Officer and admin get 403; store not called | Route test; DB |
| 7 | Cross-team manager gets 404, even with an invalid reason | DB, identical to the unknown-ID 404; M7 |
| 8 | Concurrent approve and reject, both orders | DB race test |
| 9 | Identical retry is a no-op; a different one gets 409 | DB; M3 |
| 10 | Same task and copied task replay as rejected | DB; M8 |
| 11 | No duty, calendar or backlog entry; gone from queue, candidates and the duplicates endpoint | DB; M4, M5 |
| 12 | Officer sees type and reason; another officer gets `null`; queue has no reason | DB and component tests; M10, C7 |
| 13 | Status survives a new store and a repeat `migrate()` | DB (store and HTTP) |
| 14 | Source reader GET only; no reader, Outlook or AI call during decisions | DB and route tests |
| 15 | Full local runs | Verification table below |
| — | Malformed `rejection` gets 400, never the legacy path | Unit and DB; M9 |
| — | Unauthenticated requests refused | Route test (401); DB (expired token) |

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch3/`) |
|---|---|---|
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard) | **173/173 pass, 0 skipped** (Batch 2's 169 + 4 new) | `ci-equivalent-run.log` |
| Default run (no database) | 119 tests: 115 pass, 0 fail, 4 skipped (the new PostgreSQL test joins the three database suites) | `default-run.log` |
| Server mutations M1–M10 (working tree restored and hash-checked after each) | **All 10 caught**, each at the intended assertion (table below) | `mutation-m*.log` |
| Frontend planning, email, lib and component tests (17 files) | 146/146, three consecutive runs | `client-planning-email-*.log` |
| Client mutations C1–C7 | 6 caught; C6 is an equivalent mutant (see below) | `mutation-c*.log` |
| Full frontend | 209 pass, 2 fail. Both are 5 s timeouts in the teammate-owned `caseCrud.test.jsx` (lines 690 and 767). An earlier full run had 6 failures, all in that file. That file alone: 8/10, as in Batch 2 | `client-run-final.log`, `client-casecrud-isolated.log` |
| Client lint | Exit 0; 19 warnings, unchanged, all in teammate files | `client-lint-final.log` |
| `oxlint` on the changed server files (the client's local binary, as in Batch 2) | Exit 0; 1 pre-existing warning in untouched code (`duplicateIssues.js:91`, unused `facts`) | `server-oxlint.log` |
| Production build | Passes; planning chunk 1,073.12 kB (unchanged) | `client-build-final.log` |
| Visual check | Local synthetic harness: the real components with stubbed API and Graph responses, desktop and a 390 px frame. No authentication code was changed | `screenshots/` |

**Mutation evidence**

| Mutation | Caught by |
|---|---|
| M1 Approve ignores a general rejection | `emailPlanning.test.js:375` (late approval must be 409) |
| M2 No length or control-character validation | `:245` (pure) and `:333` (DB) |
| M3 A repeated rejection overwrites | `:383` |
| M4 Queue shows generally rejected requests | `:392` |
| M5 Rejected requests stay duplicate candidates | `:397` |
| M6 Reject route without the manager role check | `app.test.js:689` |
| M7 Payload validated before the team check | `:349` (cross-team response must equal the unknown-ID 404) |
| M8 Exact-source replay drops the rejection | `:224` (existing duplicate-replay assertion) and `:410` (general replay) |
| M9 Malformed `rejection` falls back to the duplicate path | `:242` and `:329` |
| M10 General rejections reported as duplicates (shared type mapping) | `:378` (the retry must report `general`) |
| C1 No double-submission guard | "prevents double submission…" |
| C2 Stale review treated as a final decision | "offers duplicate rejection only while the review is current…" and the lib outcome test |
| C3 General rejection requires valid duty details | "rejects for an operational reason without needing valid duty details" and "hides the duplicate option…" |
| C4 Whitespace-only reason accepted | Lib reason test and the operational rejection test |
| C5 No focus return after Back | "keeps the form values and the typed reason…" |
| C6 Duplicate option shown while the review is out of date (`!duplicate.dirty` removed) | **Survived: an equivalent mutant.** `invalidate()` clears the review result in the same update that marks it out of date, and stale responses are discarded by the generation check, so the guard never changes the outcome. It is kept as a defensive check |
| C7 Officer reason rendered as HTML | Both officer plain-text tests |

**Screenshots** (`.cache/phase-3d2-batch3/screenshots/`, each as `-desktop.png` and `-mobile-frame.png`): `manager-review`, `manager-reject`, `manager-reject-duplicate`, `manager-reject-error`, `manager-success`, `officer-rejected`, `officer-duplicate`, `officer-pending`.

**Deviations from the approved plan**

1. **The approve path also handles final decisions.** A `409` or `404` on approval now removes the request with a notice, as rejection does. This keeps the queue consistent.
2. **Responsive fix found by screenshots.** On mobile, the error message did not wrap and widened the dialog. It now uses a multiline message bar and a `minmax(0, 1fr)` grid column, re-checked by screenshot.
3. **Wording.** "Pending manager approval" became "Pending manager review" and "Manager rationale" became "Manager reason", to match the states in your approval. The success notice says "The officer can see your reason." The proposal said "will see".
4. **Stricter malformed check.** Besides an unknown `type`, a `rejection` object with extra keys is refused with `400 invalid_rejection`.
5. **Test split, no timeout change.** Under parallel load my first component test exceeded Vitest's default 5 s timeout and then disturbed the next test. It was split into two tests. No timeout was raised and no assertion was removed.
6. **Unplanned package download.** A first `npx oxlint` in `server/` downloaded `oxlint@1.99.0` from npm, because the server has no local copy. No project file changed. The reported result comes from the client's local binary, as in Batch 2.
7. **Section number.** The proposal referred to "§15"; this section sits in §14 with Batches 1 and 2.

**Deferred (not implemented; separate proposals)**

- **A.** Return for correction, so an officer can fix the same request. Needs EMS to confirm it is wanted.
- **B.** Showing previously rejected requests to managers as historical, non-selectable candidates.
- **C.** Officer withdrawal.
- **F-17.** A pending request orphaned after a team change still returns 404 to every manager, so it cannot be rejected either.
- No further Category A work.

**Remaining limitations**

- GitHub Actions has not run these changes.
- **No live browser verification with Microsoft authentication.** The manager and officer screens were checked only in the synthetic harness. MSAL sign-in, real Graph responses and a real manager account were not exercised.
- Rejection is final, so a mistaken rejection cannot be undone in the app. A correction needs a new email: `message_hash` is unique per user, so the same email cannot be resubmitted.
- A new email that repeats a rejected request is not flagged to the manager (proposal B).
- "Never both approved and rejected" relies on the row lock and the code, not on a database constraint (the accepted cost of no migration).
- General and duplicate rejections use different clocks for `reviewedAt` (database versus app server).
- F-08 is still partly open: the other `/planning/*` routes have no fake-store route tests. F-12 and F-17 are open.
- *Observation:* running a single jsdom test file on its own sometimes fails with "Vitest failed to find the runner". This happens with existing files too (for example `teamActivity.test.jsx`). Running the files together works. It is not caused by this batch.

#### Batch 4A: shared manager-booking validation (F-04, F-45, F-48, F-49, F-50; F-27 under Q3), 26 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes. Not verified with a live Microsoft manager sign-in. No database migration.**

**Root cause (RC-1 in the [Batch 4 gap analysis](#smart-planning-phase-3d2-batch-4-gap-analysis-and-completion-proposal)).** `verifyBooking` checked a manager's fixed booking only for overlaps with SyncAI commitments and, optionally, Outlook. It never built the officer's availability. Working days and hours, temporary hours, lunch, unavailable periods, the daily limit, travel and the no-window deadline were therefore not applied, although the planner applies all of them.

**Approved policy**

- **Q1.** Invalid bookings are refused. There is no override, override reason or exception workflow.
- **Q2.** No cross-mailbox Outlook access.
  - The dialog states that the officer's Outlook calendar can't be checked from the manager's account. No booking is described as free of Outlook conflicts.
  - A booking marked "Booking requires verified Outlook availability" is still refused, with `409 outlook_unverified`. The message now explains how to keep Outlook verification: save an appointment window as flexible work, so the officer schedules it against their own Outlook.
  - Sub-batch 4B will replace the option with that guidance.
- **Q3 (implementation assumption, pending EMS confirmation).**
  - When a field visit's configured buffer is above zero, the buffer is reserved in free working time immediately before the first or only visit of the day.
  - Legs between visits are unchanged: one leg of the larger buffer, skipped when consecutive visits are at the same location.
  - Travel uses calendar time and counts toward the daily limit. This applies to the planner as well as to bookings.
- **Q7.** A fixed booking must end by the earlier of its deadline and SLA, with or without an appointment window. This is the planner's existing hard end. Manual priority stays advisory. No new deadline semantics were added.

**Implementation**

| Area | Change |
|---|---|
| One assessment | New `server/src/planningBooking.js`. `assessFixedBooking()` returns every conflict for a booking. It uses the planner's own functions: `buildAvailability()` days, `travelLayout()` and `committedMinutes()`. There is no second scheduling engine. `requireBookingFits()` turns the conflicts into `409 {code, message, conflicts: [{code, message}]}`. The narrower `validateFixedAvailability` is removed, and its assertions moved to the new tests |
| Checks, in reported order | <ul><li>`non_working_day`</li><li>`outside_hours` (temporary hours honoured)</li><li>`unavailable`</li><li>`lunch` (per-weekday lunch honoured)</li><li>`outlook_busy`, only when Outlook is verifiably available</li><li>`protected_overlap`: other bookings, accepted work, recorded work, stored travel</li><li>`travel_gap` and `travel_overlap`</li><li>`daily_limit`: per Singapore day, split at midnight. Commitments, recorded work and travel are counted once. Equal to the limit is allowed</li></ul> |
| Shared workload count | `committedMinutes()` (`planningAvailability.js`) is now used by both the planner's `capacity()` and the booking check, so the two cannot count differently |
| Every write path | `verifyBooking` (`dutyStore.js`) runs on:<ul><li>create;</li><li>any edit that changes the booking, now including the field-visit flag, travel buffer and location;</li><li>reassignment;</li><li>email approval, which goes through `createAssignment`.</li></ul>It always runs while holding the officer's advisory lock. Reassignment locks both officers in sorted order |
| Edits | Only the booking's own reservation, and the travel legs that start or end at it, are left out. Its recorded work stays counted. The full replacement is checked |
| Reassignment | Checked against the receiving officer. Recorded work stays with the officer who did it (`completedBlocks` by actor, from Batch 2). A refused reassignment changes nothing |
| Q3 travel | `planningTravel.js`: the first visit of the day gets its own leg. A reserved leg superseded by a longer one is counted once, not twice. First-visit legs have no origin, so `acceptedEntries` (`scheduleWorkflow.js`) keeps a stored leg when its origin is empty or still matches |
| Q7 | `dutyInput()` in `duties.js`, which every path uses, including email approval. Mirrored on the client in `dutyPayload()` (`planning.js`) |
| UI (`AssignDutyDialog.jsx`, `planning.css`) | <ul><li>Several conflicts are listed under "This booking doesn't fit the officer's availability:". A single conflict shows as plain text.</li><li>The scheduling section opens, plus the travel section for travel conflicts. Form values are kept.</li><li>A one-line note under the booked times says what is checked, and that Outlook can't be.</li><li>The travel hint says the buffer is reserved before the visit, unless the previous visit that day is at the same location.</li><li>No layout change. Manager bookings had no alternative-time feature to reuse, and none was added.</li></ul> |

**Gap-analysis reproductions, now**

| Probe booking | Before | After 4A |
|---|---|---|
| In an unavailable period | 201 | 409 `unavailable`, on create, edit and reassignment |
| Over lunch | 201 | 409 `lunch` |
| A third hour beyond the 120-minute limit | 201 | 409 `daily_limit`. Exactly 120 is allowed |
| 20:00–21:00 | 201 | 409 `outside_hours` |
| Sunday | 201 | 409 `non_working_day` |
| Back-to-back fixed visits at different sites | 201 | 409 `travel_gap` |
| Over the officer's Outlook meeting | 201 | **Still 201, by policy (Q2).** The manager's sign-in cannot read another officer's calendar. The dialog says so, and requesting verified Outlook returns 409 `outlook_unverified` with guidance |
| Edit into an unavailable period | 200 | 409 `unavailable`. The booking is unchanged |
| F-49: no window, ends after the deadline | Accepted | 400 `invalid_duty`: "The appointment must end by its deadline or SLA." Ending exactly at it is allowed |

**Tests added**

| Suite | Coverage |
|---|---|
| `planningBooking.test.js` (new, 5 pure tests) | <ul><li>The shared helpers.</li><li>Working days, hours and temporary hours; default and per-weekday lunch; unavailable periods; commitments and Outlook; several conflicts at once.</li><li>The daily limit: exact boundary, recorded work, overlaps counted once, stored travel, midnight.</li><li>Field-visit travel: lone visit, start of day, zero buffer, lunch, absence, meeting, consecutive sites, larger buffer, same location, a booking before an existing visit, an office booking over travel, capacity at 90 and 89 minutes, a reused stored leg.</li><li>`requireBookingFits`, including the four assertions migrated from the removed function.</li></ul> |
| `smartSchedule.test.js` (2 new) | The Q3 planner rules:<ul><li>a lone visit, after office work, with zero buffer, against lunch, an unavailable period and booked time, at the exact limit of 90 and at 89;</li><li>one leg per visit, reused stored legs, legacy legs, and a superseded leg counted once.</li></ul> |
| `duties.test.js` (5 new PostgreSQL subtests, lines 961–1056) | <ul><li>Every reproduction above, Q7 and recorded work.</li><li>Travel buffers end to end, including the officer's own plan reserving the same legs without a warning.</li><li>Edits: self-exclusion, the stored leg to a later accepted visit, refused edits leave the booking unchanged, recorded work protected.</li><li>Reassignment.</li><li>Concurrency.</li></ul> |
| `emailPlanning.test.js` (new assertions) | An approval over lunch is refused with 409 `lunch`. No duty is created, and the request stays pending and queued |
| `planning.test.js` (1 new), `AssignDutyDialog.test.jsx` (new, 2) | <ul><li>The client Q7 mirror.</li><li>The conflict list, with the right sections opening and form values kept.</li><li>A single conflict shown as plain text.</li></ul> |

**Concurrency (PostgreSQL, through the real API; nothing relies on the client)**

| Race | Result |
|---|---|
| Two managers book the same slot | One 201, one 409 `protected_overlap` |
| Two non-overlapping bookings that together exceed a 90-minute limit | One 201, one 409 `daily_limit` |
| Booking against draft acceptance, both orders | Acceptance first: the booking is refused. Booking first: the acceptance returns `stale_schedule` |
| Booking against a preference change, both orders | Change first: the booking is refused (`outside_hours`). Booking first: both succeed. Flagging that booking afterwards is 4B (F-54) |
| Reassignment into an officer against a direct booking for the same time | Exactly one wins |
| Two opposite reassignments between two officers | No deadlock, because locks are taken in sorted order |

The booking-against-acceptance races hold the officer lock in a test transaction until `pg_stat_activity` shows both requests waiting. A failed email approval leaves the request pending (see above).

**Existing tests changed, and why.** No unrelated assertion was weakened and no timeout was raised.

1. **`smartSchedule.test.js` "field visits reserve one configured leg…":** Q3 adds the first visit's leg, so later times shift (00:45, 01:45, 03:10, 05:30 UTC) and travel totals grow. The assertion that a lone visit reserves nothing was removed and replaced by the explicit Q3 tests above.
2. **`smartSchedule.test.js` weekly travel:** Tuesday now starts at 09:00 Singapore time and travel is 60 minutes, for the same reason.
3. **`smartSchedule.test.js` F-01 "recorded work and travel buffers":** the exact-boundary pair moved from 300/289 to 305/304 minutes, because the first visit's leg now counts. It still pins "fits at N, fails at N − 1".
4. **`duties.test.js`:**
   - Travel totals rise by 15 minutes (the first leg).
   - A rebooking fixture moved out of lunch, where it is now refused.
   - The F-01 night booking (23:00–01:00) is inserted directly as pre-4A legacy data, since the API now refuses it.
   - The race helpers moved to shared scope, unchanged.
   - The test API restarts before the 4A scenarios, so they get their own rate-limit allowance. The limit (300 requests per 15 minutes) is unchanged.
5. **`emailPlanning.test.js`:** the anchor fixed visit moved from 08:30 to 10:30, because a visit at the start of the working day now needs travel time before it.

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch4a/`) |
|---|---|---|
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard) | **184/184 pass, 0 skipped** (Batch 3's 173, plus 11 net new) | `ci-equivalent-run.log` |
| Default run (no database) | 125 tests: 121 pass, 0 fail, 4 skipped | `default-run.log` |
| Planning suites (pure and PostgreSQL) | 54/54. The duties and email PostgreSQL suites: 20/20 in each of 6 runs | `server-full.tap` |
| Server mutations M1–M9 (each file restored and byte-compared after each) | **All 9 caught** (table below) | `mut-*.tap`, `mutants.sh` |
| Full frontend | 214/214 pass (26 files), in two runs. The jsdom `NodeFilter is not defined` message also appears with the new test file excluded, so it is not from this batch | `client-run.log` |
| Client lint | Exit 0; 19 warnings, unchanged, all in teammate files | `client-lint.log` |
| `oxlint` on the changed server files (the client's local binary) | Exit 0. The 3 pre-existing warnings in untouched `smartSchedule.js` code, now at lines 168 and 191 | — |
| Production build | Passes; planning chunk 1,074.12 kB (was 1,073.12) | `client-build.log` |
| Visual check | Local synthetic harness: the real dialog with a stubbed save, desktop and a 390 px frame. No authentication code was changed | `screenshots/` |

**Mutation evidence**

| Mutation | Caught by |
|---|---|
| M1: the first visit reserves no leg | 6 tests: `planningBooking.test.js:90`; `smartSchedule.test.js:125, 141, 166, 187, 395` |
| M2: lunch not checked | `planningBooking.test.js:37, 129` |
| M3: a booking exactly at the limit is refused (`>=`) | `planningBooking.test.js:73, 90` |
| M4: the booking's own travel legs not excluded on edit | `duties.test.js:1006` |
| M5: Q7 applied only with a window | `duties.test.js:961` |
| M6: no officer lock before the check on create | `duties.test.js:1056`, in 3 of 3 runs |
| M7: same-location rule removed | `planningBooking.test.js:90`; `smartSchedule.test.js:125` |
| M8: `requiresOutlook` ignored | `duties.test.js:195` (existing fail-closed assertion); `planningBooking.test.js:129` |
| M9: unavailable periods ignored | `duties.test.js:961, 1006, 1041` (create, edit, reassignment) |

**Screenshots** (`.cache/phase-3d2-batch4a/screenshots/`, each as `-desktop.png` and `-mobile-frame.png`): `assign-note`, `assign-conflicts`.

**Implementation decisions**

1. When several conflicts apply, `code` is the first in the order above, and all of them are listed in `conflicts`.
2. Travel is not checked for a booking outside working hours; the hours conflict is reported alone.
3. Past bookings are checked in the same way, with no "now" cut-off.
4. Edits that do not touch the booking (title, description and similar) do not re-run the check. Changes to time, officer, field visit, travel buffer or location do.
5. Q7 sits in `dutyInput()`, which validates every save. A legacy fixed booking without a window that already ends after its deadline must therefore have its time or deadline corrected at its next edit, whatever the edit.
6. Consequences of Q3:
   - A legacy accepted first visit with no stored leg now gets a live leg in the officer's plan.
   - A fixed visit at the very start of the working day now produces the officer's "insufficient travel time" warning.
   - A superseded shorter leg is counted once in capacity, but `travelMinutes` shows each leg's full length, a small display overlap.
7. Bookings made before 4A are not re-checked or flagged. They stay protected as they are.

**Deviations from the gap analysis's 4A scope**

1. **No override (Q1 = block).** AC-4A-7 and the history record of overrides do not apply.
2. **Named planner warnings (4A item 4, AC-4A-8, F-52) were not implemented.** The approved 4A requirements did not include them. Managers can no longer create invalid bookings, so the remaining sources of such conflicts are legacy bookings and changes made after booking. I propose to handle them with 4B's conflict marker.
3. **F-11 is only partly covered.** Temporary hours and per-weekday lunch are pinned in the booking-assessment tests, but not yet in generation tests.
4. **Deadline refusal code.** The gap analysis listed an `after_deadline` conflict. Q7 is instead enforced as `400 invalid_duty` in `dutyInput()`, the same response the windowed case already returned.
5. **Tooling.** As in Batch 3, the screenshot harness reached the client's existing `node_modules` through a temporary junction, removed afterwards. Nothing was downloaded. Vitest runs started from Git Bash failed before any test ran, with "failed to find the current suite", for untouched files too. The same commands pass from PowerShell, and all reported client results come from PowerShell. The likely cause is drive-letter casing in the path.

**Findings after 4A**

- **Resolved locally:** F-04, F-45, F-48, F-49, F-50. F-27 is implemented as the Q3 assumption, pending EMS confirmation.
- **Partly resolved:**
  - F-51: messaging and guidance are honest, but the option still cannot succeed (4B).
  - F-11: see deviation 3.
  - F-52: invalid bookings can no longer be created, but the officer's warnings stay generic (4B).
- **Unchanged:** F-46 (4C); F-54, F-06 and F-53 (4B); F-07 and F-47 (4D); F-05, F-12, F-17, F-44.

**Classification after 4A**

| Feature | After 4A | Reason |
|---|---|---|
| **B015** Repair appointment windows | **Partially implemented** | **Resolved:** every fixed-appointment write (create, edit, reassignment, email approval) is checked against unavailable periods, working hours and days, lunch, the daily limit, travel and the deadline, and violations are refused (F-04, F-48, F-49). **Remaining:** <ul><li>The officer's plan does not name a protected appointment that conflicts with their availability (F-52). This can still happen with pre-4A bookings, or after a later preference, unavailable-period or Outlook change (F-54, 4B).</li><li>Manager bookings cannot be checked against the officer's Outlook (Q2). The option that can never succeed is still shown (4B).</li></ul> |
| **B016** Field-visit travel buffers | **Partially implemented** | **Resolved:** fixed visits need their travel buffer at booking (F-50). First and lone visits reserve their buffer (F-27, Q3 assumption). **Remaining:** F-46. A recorded visit loses its leg after edit, cancellation or reassignment (4C). Not marked Fully while F-46 is open |
| **B020** Schedule preference controls | **Partially implemented** | **Resolved:** manager bookings now follow working days and hours, temporary hours, default and per-weekday lunch, unavailable periods, and the daily limit including recorded work and travel (F-04, F-45, F-48). They use the planner's own availability and workload functions. **Remaining:** <ul><li>A later preference or unavailable-period change is not checked against existing bookings and accepted blocks, and the officer cannot release them (F-54, F-06; 4B).</li><li>Temporary hours and per-weekday lunch have no generation test (F-11, partly).</li></ul> |
| **B014** Meeting protection | **Partially implemented** | 4A changed only the messaging. Meeting protection after acceptance and the Outlook option (F-06, F-51, F-53) are 4B. Not marked Fully |
| B011, B013, B017, B018, B019 (Fully); B012 (Partial) | Unchanged | Their regression tests pass. B013's availability now includes the Q3 first-visit leg. B012 still lacks per-day capacity (F-07, 4D) |

**Remaining limitations**

- GitHub Actions has not run these changes. No live Microsoft sign-in was used.
- A manager booking over the officer's Outlook meeting cannot be detected (Q2). The officer's own plan still treats the booking as protected and reports the overlap.
- Removing or cancelling a visit does not re-check the legs of the officer's other accepted visits (RC-2, 4B).
- Q3 and Batch 2's time-based workload are implementation assumptions pending EMS confirmation.

#### Batch 4B: meeting protection, post-booking conflicts and officer release (F-06, F-11, F-51, F-52, F-53, F-54), 26–27 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes. Not verified with a live Microsoft sign-in or live Outlook data. No database migration, no new Microsoft permissions, no Outlook or To Do writes.**

**Root causes**

- **F-06, F-54 (RC-2).**
  - Nothing re-checked an accepted block or a booking after a later change, such as:
    - a new Outlook meeting;
    - changed working hours, days or lunch;
    - temporary hours;
    - an unavailable period;
    - a lower daily limit.
  - The draft summary gave three generic warnings.
  - The officer had no way to give a block back.
- **F-52.** Those warnings did not name the commitment, day, time or constraint.
- **F-51.** Booking routes give `readOutlook` no token, so "Booking requires verified Outlook availability" could never succeed.
- **F-53.** `graph.js` mapped Outlook `showAs: 'unknown'`, and any unrecognised value, to `null`, so the client ignored it.
- **F-11.** No generation test covered temporary hours, per-weekday lunch, exceptions or changed preferences.

**Implementation**

| Area | Change |
|---|---|
| One check for existing commitments | <ul><li>New `commitmentConflicts()` in `planningBooking.js`. It uses the same `buildAvailability()` days, `travelLayout()`, `committedMinutes()`, rule codes and order as the 4A booking check. There is no second rule set.</li><li>`buildAvailability()` now also returns `bookings`: the bookings and accepted blocks starting in the range, with their ids, title, field-visit flag and recorded flag. It also returns `maxMinutes`.</li><li>`travelLayout()` now reports `protectedConflicts` (visits with no room for their buffer).</li><li>A test pins the three paths agreeing under changed preferences, for 8 slots: the booking check, this check and the planner's edit validation.</li></ul> |
| What it reports | <ul><li>Only commitments that have not ended and have no recorded progress are checked. Recorded work is history, not a conflict to resolve.</li><li>Codes: `non_working_day`, `outside_hours` (temporary hours honoured), `unavailable`, `lunch` (per-weekday honoured), `outlook_busy` (officer only), `protected_overlap` (another commitment or recorded work), `travel_gap` (a stored leg that no longer fits, or no room for the buffer) and `daily_limit` (per Singapore day, counting commitments, recorded work and live travel once).</li><li>A visit already outside the officer's time is not reported again for its travel.</li><li>One underlying conflict is reported once (code plus the commitments involved, or the day).</li><li>Each conflict is `{code, date, refs, message, action, actionRef, resolution}`. The resolution names who can act:<ul><li>"Return X to Unscheduled Tasks to plan it again."</li><li>"Ask your manager to move or reassign X."</li><li>For a manager: "Edit or reassign the booking."</li></ul></li></ul> |
| Where conflicts appear | <ul><li>**Officer's My Plan.** `GET /planning/calendar` returns `conflicts` for all the officer's upcoming commitments, from now to their last commitment. `officerConflicts()` in `dutyStore.js` computes them per Singapore day. This covers pre-4A legacy bookings too.</li><li>**Outlook overlaps** are added in the officer's own browser from their own Outlook calendar, for the blocks in the loaded period. The server does not read Outlook here, so `GET /planning/calendar` needs no token.</li><li>**Manager's Team Calendar.** Conflicts for the bookings the manager manages, in the visible range. The wording omits Outlook, absence times and the names of work the manager cannot see.</li><li>**Draft review.** `smartSchedule.summarize()` gives the same named warnings in place of the three generic ones (F-52).</li></ul> |
| Officer release (F-06) | <ul><li>New route `POST /planning/assignments/:id/release {entryId}`, for the member and manager roles, acting on their own plan only. Invalid ids return 404 before any store call.</li><li>`releaseEntry()` takes the officer's planning lock and a row lock, then refuses, in this order:<ul><li>another officer's block: `404 release_not_found`;</li><li>cancelled: `409 release_not_active`;</li><li>recorded progress: `409 release_not_allowed`;</li><li>inactive: `409 release_not_active`;</li><li>a fixed appointment: `409 release_not_allowed`;</li><li>a block that has started: `409 release_not_allowed`;</li><li>awaiting rebooking review: `409 release_not_allowed`.</li></ul></li><li>It deactivates the one entry and raises the assignment revision. It records a history row (`updated`, with `{source: 'officer_release', entryId, segmentIndex, startAt, endAt, minutes}`).</li><li>The duty stays assigned. The effort returns to Unscheduled Tasks once, through `effortBalance()` (future becomes unscheduled). For a split duty, only the released segment returns and its siblings stay.</li><li>The revision change makes open drafts stale and makes a manager's open editor return `409 assignment_changed`.</li><li>Field visits: the legs held by the block stop with it. If that would leave another visit that day without enough travel time, the release is refused with `409 release_travel_gap` and rolled back.</li><li>No 4C dependency: recorded blocks can never be released.</li></ul> |
| Manager Outlook option (F-51) | <ul><li>The checkbox is removed. The note under the booked times now ends with **Let the officer schedule it**. This turns the booking into flexible work, with the booked time (or an existing window) as its appointment window.</li><li>The officer's planner then places it only in Outlook-verified free time. This is the existing flexible workflow: acceptance requires confirmed Outlook. The conversion keeps the scheduling section open.</li><li>A legacy duty saved with the requirement shows a warning with an inline **remove the Outlook requirement**.</li><li>The server still refuses `requiresOutlook: true` on a fixed booking with `409 outlook_unverified`, for API compatibility.</li><li>No cross-mailbox access, no new permission, no change to authentication.</li></ul> |
| `unknown` Outlook status (F-53) | <ul><li>`graph.js` keeps `unknown`, and maps unrecognised values to `unknown`, instead of `null`. The calendar's overlap flag already treated `unknown` as protected time.</li><li>The conflict view reports it as **not verified**, not as a confirmed conflict.</li><li>New label `cal.show.unknown` in English, Chinese, Malay and Tamil.</li></ul> |
| Three Outlook states | <ul><li>Shown in a block's details:<ul><li>"Checked: no Outlook meetings at this time."</li><li>"Overlaps an Outlook meeting at 10:00–10:30." (also listed as a conflict)</li><li>"Can't be confirmed free: an Outlook event at … has no availability status."</li><li>"Not checked: connect Outlook…" or "…couldn't be read in full."</li></ul></li><li>Managers see "Not checked: SyncAI can't read another officer's Outlook calendar." When the booking demands verification, they see "Verification required but not verified: …".</li></ul> |
| UI (minimal) | <ul><li>A subtle marker on conflicting cards: a thin amber inset outline and a 12 px warning icon after the title. "Conflict: …" is added to the card's hidden description and tooltip.</li><li>One collapsed warning above the calendar: "N scheduling conflicts with your availability. Nothing has been moved." Each item has a **Show** button that opens the block or goes to its day.</li><li>The named conflicts appear inside the existing block and duty dialogs.</li><li>**Return to Unscheduled Tasks** asks for confirmation, and focus moves to the question. **Keep block** cancels.</li><li>Fixed appointments carry the guidance "Fixed appointments stay in your calendar until your manager moves or reassigns them."</li><li>Saving preferences says "Schedule preferences saved. Existing commitments were not changed."</li><li>No new cards, tabs, views or 4D weekly indicators.</li></ul> |
| Nothing is moved | No automatic cancellation, shortening, moving or deletion. Conflicting commitments stay visible until an authorised person acts |

**Privacy**

- Server conflicts never include Outlook.
- Outlook overlaps are computed only in the officer's own browser. Their messages carry meeting times, never subjects (tested).
- Managers' conflict wording has no Outlook, no absence times and no names of work they cannot see. This is pinned by a pure test and a PostgreSQL test.

**Tests added**

| Suite | Coverage |
|---|---|
| `planningBooking.test.js` (4 new, lines 161–254) | <ul><li>Every later change named with its commitment, day and time, constraint and remedy: hours, temporary hours, lunch, an unavailable period, Outlook and a reduced limit.</li><li>Overlaps and travel reported once. Recorded history alone is not a conflict.</li><li>The manager's privacy.</li><li>The booking check, the existing-commitment check and the planner agreeing on 8 slots.</li></ul> |
| `smartSchedule.test.js` (4 new F-11, lines 464–508) | Weekly generation with temporary hours, per-weekday lunch, a non-working day and exceptions, day by day. Daily limits per day, and a reduced limit. Travel under changed hours and lunch. Manual edits, acceptance and regeneration under changed preferences |
| `app.test.js` (1 new, line 711) | The release route: 401, 403 (pending and admin), 405, 404 before any store call for bad ids, both roles reach the store, and the store's 409 is passed through |
| `duties.test.js` (6 new PostgreSQL subtests, lines 1139–1320) | <ul><li>Release eligibility: split siblings kept, effort exactly once, history, stale draft, other officers, started block, repeated release.</li><li>Field-visit travel: legs dropped together; refused with no change when another visit would lose its leg; no orphaned legs.</li><li>Defensive refusals for rows the API never creates, inserted with SQL: a fixed booking with a plan block, and a field visit awaiting review.</li><li>Post-booking conflicts for the officer, the manager and a colleague, including a legacy booking inserted with SQL, and named draft warnings.</li><li>F-11: a draft made before a preference or exception change is stale, and the regenerated draft follows the change.</li><li>Concurrency (below).</li></ul> |
| `planningConflicts.test.jsx` (new, 6) | <ul><li>The three Outlook states, plus unreadable, truncated and disconnected calendars, with no meeting subjects.</li><li>Conflicts mapped to calendar blocks. Outlook adds confirmed conflicts only, on the officer's own upcoming blocks.</li><li>The card marker and its announcement.</li><li>The release confirmation, focus and error.</li><li>No release offered where the server would refuse it.</li><li>Guidance for fixed appointments.</li><li>The collapsed summary.</li></ul> |
| `AssignDutyDialog.test.jsx` (3 new) | <ul><li>No option that can never succeed.</li><li>The conversion sends `type: 'flexible'`, the window equal to the booked time and `requiresOutlook: false`, and keeps the section open.</li><li>A legacy requirement is explained and removable, and is not revived by switching back to a fixed time.</li></ul> |
| `graph.test.js` (extended) | `unknown` and unrecognised `showAs` values become `unknown`. Known values are unchanged |

**Concurrency (PostgreSQL, through the real API, using the existing officer lock)**

| Race | Result |
|---|---|
| Two releases of the same block | One 200, one 409. Effort returned once, one history row |
| Release, then progress on the same block | Release 200. Progress `409 progress_not_active`. 60 minutes unscheduled |
| Progress, then release | Progress 200. Release `409 release_not_allowed`. Progress kept (60 completed, 0 unscheduled) |
| Release, then the manager's edit | Release 200. The edit `409 assignment_changed` |
| The manager's edit, then release | Edit 200. Release `409 release_not_active`. Effort counted once in both orders |
| Cancellation and release, both orders | Cancellation first: release `409 release_not_active`. Release first: the stale cancellation is 409 |
| Release, then accepting a draft made before it | Release 200. Acceptance `409 stale_schedule` |
| Acceptance, then release | Both 200. The released effort is unscheduled once. The other duty stays scheduled. No duplicate active entries |
| Release after reassignment | The former officer gets 404. The new officer's copy is inactive, and its effort is unscheduled once |
| A failed release (travel gap) | Rolled back: no revision change, no history row, the block still active |

**Existing tests changed, and why.** No unrelated assertion was weakened and no timeout was raised.

1. **`smartSchedule.test.js` "F-01 boundaries":** the generic over-limit warning became the named one: "Mon 23 Nov: your committed work totals 420 minutes, 120 over your 300-minute daily limit. Return a planned block to Unscheduled Tasks." (F-52)
2. **`smartSchedule.test.js` "overlapping recorded blocks…":** two recorded blocks overlapping each other no longer warn, because recorded work is history. A new assertion pins an upcoming block over recorded work being named, with its remedy.
3. **`duties.test.js` F-01 boundaries:** the named daily-limit text, as in item 1.
4. **`duties.test.js` 4A preference-change race:** the note "flagging that booking afterwards is 4B" became an assertion. The booking made before the change is now flagged `outside_hours` (F-54).
5. **`graph.test.js`:** the `showAs` expectation for a missing value changed from `null` to `unknown` (F-53).

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch4b/`) |
|---|---|---|
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard; re-run after the last change) | **199/199 pass, 0 skipped** (4A's 184 plus 15 new). No connection string appears in the logs | `ci-equivalent-run.log` |
| Default run (no database) | 134 tests: 130 pass, 0 fail, 4 skipped | `default-run.log` |
| `duties.test.js` on the disposable database, after the last test was added | 22/22 | `duties-after-fixture.tap` |
| Server mutations (each file restored and byte-compared after each) | **All 34 caught**: 19 conflict rules, 13 release and store, 2 route. R4 and R7 first survived because no API path can reach those states. The fixture subtest now pins them | `mutants/` |
| Client mutations | **All 11 caught**. K7 first survived because the test duty had no stored requirement; the test was strengthened | `mutants/` |
| Full frontend (PowerShell) | <ul><li>Before the last UI fixes: 222/222.</li><li>After them, in three runs on a heavily loaded machine (Android Studio, an emulator, and another project's load test): 220/223, 220/223 and 221/223.</li><li>Every planning test passes in every run. The only failures are 2–3 tests in the teammate-owned `caseCrud.test.jsx`, which time out at 5.0–5.5 s.</li><li>That file's import graph was not changed after the 222/222 run, and it shares nothing with the 4B code except an append-only string table.</li><li>The same pattern is recorded in earlier batches (below). Timeouts were not changed.</li></ul> | `client-run.log`, `client-run-final.log`, `client-run-under-parallel-load.log` |
| Client lint | Exit 0. 19 warnings, unchanged, none in planning, graph or string files | `client-lint.log` |
| `oxlint` on the changed server files | Exit 0. The same 3 pre-existing warnings in `smartSchedule.js`, now at lines 165 and 188 | — |
| Production build | Passes. Planning chunk 1,080.94 kB (was 1,074.12); TeamCalendar 433.20 kB (was 426.21) | `client-build.log` |
| Visual check | <ul><li>A local synthetic harness renders the real My Plan calendar and Assign Duty dialog. The API is answered in the page.</li><li>The harness's conflicts come from the server's own `buildAvailability()` and `commitmentConflicts()` (`harness/gen-conflicts.mjs`).</li><li>The Outlook hook is replaced by a synthetic calendar. No network, Microsoft Graph or sign-in was used.</li><li>Shown at 1280 px and in a 390 px frame.</li></ul> | `screenshots/`, `harness/` |

**Mutation evidence**

| Mutation | Caught by |
|---|---|
| C1 to C19, the conflict rules: <ul><li>outside hours;</li><li>lunch;</li><li>Outlook shown to managers;</li><li>the manager filter;</li><li>names of work managers cannot see;</li><li>travel reported again for a misplaced visit;</li><li>the duplicate check;</li><li>recorded and ended commitments counted as upcoming;</li><li>a limit boundary at `>=`;</li><li>the buffer check;</li><li>the stored-leg check;</li><li>unavailable periods;</li><li>recorded overlaps;</li><li>pair overlaps;</li><li>release offered for a booking;</li><li>generic draft warnings;</li><li>the recorded flag dropped;</li><li>non-working days.</li></ul> | `planningBooking.test.js:161, 201, 232, 254` and `smartSchedule.test.js` F-01 tests (1 to 3 tests each) |
| R1 to R9: <ul><li>release allowed when recorded, started, another officer's, fixed, cancelled or under review;</li><li>no travel rollback;</li><li>no revision change;</li><li>no officer lock (R9a), and no locks at all (R9b).</li></ul> | `duties.test.js:1139, 1182, 1216, 1320` (2 to 4 subtests each) |
| S1: the manager gets officer wording. S2: no conflicts for the officer. S3: a fixed booking's recorded flag ignored | `duties.test.js:1182, 1249` |
| A1: no id validation. A2: no role check | `app.test.js:711` |
| K1 to K11: <ul><li>`unknown` shown as free;</li><li>tentative not busy;</li><li>`unknown` treated as verified;</li><li>a truncated calendar trusted;</li><li>ended blocks flagged;</li><li>release offered for a booking;</li><li>the conversion keeping the Outlook requirement;</li><li>release without confirmation;</li><li>no card marker;</li><li>no announcement;</li><li>the section collapsing on conversion.</li></ul> | `planningConflicts.test.jsx`, `AssignDutyDialog.test.jsx`, `graph.test.js` |

**Screenshots** (`.cache/phase-3d2-batch4b/screenshots/`, each as `-desktop.png` and `-mobile-frame.png`):

| Scene | Shows |
|---|---|
| `plan`, `plan-open` | Markers and the collapsed or expanded summary |
| `block`, `release-confirm`, `released` | A lunch conflict, the confirmation, and the result: notice, 5 → 4 conflicts, 1 unscheduled task |
| `outlook-block`, `unknown-block` | A confirmed Outlook conflict, and Outlook that can't be confirmed free |
| `booking`, `travel-booking` | Outside updated hours, and no room for the travel buffer, each with the fixed-appointment guidance |
| `assign-window`, `assign-legacy` | The F-51 conversion, and the legacy warning |

**Implementation decisions**

1. **Outlook conflicts are found in the officer's browser.** The server has no officer token when it lists the calendar, so they cover only the period loaded in My Plan. The summary count therefore combines all upcoming SyncAI conflicts with the Outlook overlaps in that period.
2. **An Outlook event with no availability status** is shown as "can't be confirmed free", not as a conflict. The planner still treats it as busy for new placements.
3. **Release goes through a new route.** The gap analysis listed it as "one route, approved separately"; the approved 4B scope (§4, officer release) covers it.
4. **Managers can release blocks in their own plan,** under the same rules. They cannot release anyone else's.
5. **Release is refused while a field visit awaits rebooking review,** so a release can never clear a manager's review. No API path currently produces that state with an unrecorded block, so the check is defensive and pinned by an SQL fixture.
6. **A manager's edit or cancellation is not blocked** if it leaves another visit short of travel time. It is flagged in the officer's plan as `travel_gap`. The pure tests cover the detection; this manager path has no separate PostgreSQL test.
7. **Two UI fixes found in the screenshots.**
   - The conversion no longer collapses the scheduling section. In the working tree that section's open state followed the current type rather than the initial one.
   - The legacy warning's inline action is a Fluent `Link` rendered as a button, because the transparent `Button` kept its padding.
8. **Line endings.** Five touched files with mixed endings were normalised to CRLF. Git stores LF (`core.autocrlf=true`), so the diff is unaffected.

**Findings after 4B**

- **Resolved locally:** F-06, F-11, F-51, F-52, F-53 and F-54, accepted as resolved locally on 27 Dec 2026. The Low "other quality items" row's `showAs='unknown'` item is F-53.
- **Partly resolved:** RC-2. Release re-checks other visits' travel atomically. Manager edits and cancellations are flagged rather than blocked (decision 6).
- **Unchanged:** F-46 (4C); F-07 and F-47 (4D); F-05, F-12, F-17, F-44.

**Classification after 4B (approved on 27 Dec 2026, with the documented limitations retained)**

| Feature | After 4B (approved) | Reason |
|---|---|---|
| **B014** Meeting protection | **Partially implemented** (unchanged) | **Resolved locally:**<ul><li>A meeting added after acceptance is named on the specific block, with a remedy.</li><li>The officer can return a flexible block (F-06). A fixed appointment explains who can move it.</li><li>`unknown` status is handled honestly (F-53).</li><li>The manager option that could never succeed is replaced by a working path (F-51).</li></ul>**Remaining:**<ul><li>Outlook overlaps are found only for the period loaded in My Plan.</li><li>Post-acceptance meeting detection has not been verified against live Outlook data. It is the one B014 path that uses real Graph data in a new way. A live check with the synthetic test account would need your approval, because it creates an Outlook meeting.</li><li>Manager bookings cannot be checked against the officer's Outlook (Q2). This is a documented policy, not a defect.</li></ul>Better warning text alone is not grounds for Fully |
| **B015** Repair appointment windows | **Fully implemented** (verified locally) | <ul><li>Both gaps left after 4A are closed: post-booking conflicts are named in the officer's and the manager's views (F-52, F-54), and the Outlook option is replaced by the appointment-window workflow (F-51).</li><li>Windows, deadlines and fixed-appointment protection were already enforced on every write path (4A).</li><li>Q2 remains a documented policy.</li></ul> |
| **B020** Schedule preference controls | **Fully implemented** (verified locally) | <ul><li>Later changes to preferences, temporary hours or unavailable periods are checked against existing bookings and blocks with the planner's own rules, and named. Nothing is silently changed, and the officer can release eligible blocks (F-54, F-06).</li><li>Generation tests now cover temporary hours, per-weekday lunch, non-working days, exceptions, per-day limits, travel, manual edits, and acceptance after a change (F-11).</li></ul> |
| **B016** Field-visit travel buffers | **Partially implemented** (unchanged) | F-46 (historical travel accounting) is 4C |
| **B012** Weekly workload plan | **Partially implemented** (unchanged) | Per-day weekly workload (F-07) is 4D |
| B011, B013, B017, B018, B019 | Fully (unchanged) | Their regression tests pass |

Approved: 7 Fully and 3 Partial (B012, B014, B016). Not all of Category B is complete.

**Remaining limitations**

- GitHub Actions has not run these changes. No live Microsoft sign-in or live Outlook data was used.
- Outlook conflicts cover only the loaded period. Managers never see Outlook conflicts (Q2).
- The manager's conflict list covers the visible range and the bookings they manage.
- The teammate-owned `caseCrud.test.jsx` timeouts recur under load (see below).
- Q3 and Batch 2's time-based workload remain assumptions pending EMS confirmation.

#### Sub-batch 4C: historical field-visit travel accounting (F-46), 27 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes. No database migration, no new Microsoft permissions, no Outlook or To Do writes, and no live Microsoft sign-in.** **Approved on 27 Dec 2026, with B016 kept Partial for L1 (addressed by Sub-batch 4C.1).**

**Root cause (reproduced before the fix)**

- A recorded field visit dropped out of the day's visit sequence as soon as it stopped being a current commitment:
  - `fixedCommitments()` reads only uncancelled bookings of the current officer;
  - `acceptedEntries()` reads only active blocks, and holds a stored leg only while its origin and destination are unchanged;
  - every manager edit or cancellation deactivates the duty's planned blocks (`dutyStore.update()`);
  - `completedBlocks()` (Batch 2) keeps the recorded block's time, but not its field-visit details.
- So the leg into the visit stopped counting and stopped being protected, and a leg that started at the visit's site lost its origin.
- The new tests reproduced this before the fix:
  - A flexible visit cancelled after completion: committed time fell from 180 to 150 minutes, and a 30-minute office task was placed at 10:00, in the old leg's slot.
  - The booked-visit test failed in the same way.
- All four of the gap analysis's variants are covered: a flexible visit cancelled, edited or reassigned, and a booked visit cancelled.
- **A second case was found while checking neighbouring visits (§6).** A recorded flexible visit still in the plan lost its stored leg when an earlier, unrecorded visit was cancelled, because the leg's origin had changed. It was then treated as the day's first visit, which shortened its travel or, after a same-site visit, created travel it never had. This is fixed in this sub-batch.

**Design: keep the visit and its travel when it leaves the plan (no migration)**

| Rule | How |
|---|---|
| What is kept | When a manager's change (cancellation, edit or reassignment) takes a recorded field visit out of the plan, the visit and the travel reserved before it are copied into that change's existing history row, as `duty_assignment_history.details.recordedVisits`. Each entry has `officerId`, `entryId`, `title`, `startAt`, `endAt`, `travelMinutes`, `location` and `travel` (`{startAt, endAt, durationMinutes}`, or null) |
| Where the values come from | <ul><li>A flexible visit takes its location and travel buffer from its accepted block's own copy (`schedule_entries.details`), not from the current duty.</li><li>A booking takes them from the duty, which the lock below keeps unchanged at the recorded time.</li><li>The travel is what was reserved just before the change: any stored leg and any laid-out leg into the visit, as one interval (`travelBefore()`).</li><li>Only SyncAI data is read, as in the booking check, because a manager cannot read the officer's Outlook.</li></ul> |
| Who keeps it | The officer who recorded the work (`duty_progress.actor_id`). After a reassignment, the visit and its travel stay with them. The receiving officer's booking is new work, with travel from their own availability |
| How it is read | <ul><li>`historicalVisits()` returns the kept visits for an officer and range.</li><li>Each stays in the day's visit sequence as a historical visit and is never laid out again: `travelLayout()` skips it.</li><li>Its travel is a reserved travel commitment, marked `recorded`.</li><li>The next visit at another site still needs travel from its site. A leg already stored from it stays held (`acceptedEntries()`).</li></ul> |
| Recorded visits still in the plan | <ul><li>**Flexible:** once work is recorded, the block keeps exactly the travel stored with it. The leg stays held if its origin is later cancelled, moved or reassigned, and no new leg is laid out before it.</li><li>**Booked:** its travel is laid out with the live rules until a manager's change keeps it (limitation L1).</li></ul> |
| Counted once | <ul><li>A copy of the same duty, block and start is counted once: the first one kept.</li><li>A kept visit whose block is again a current commitment is left out, as Batch 2 does for recorded time.</li><li>Minutes are counted as a union of intervals, so travel is never counted twice.</li></ul> |
| Nothing invented | <ul><li>A visit with no travel before it (at the same site as the visit before, or none reserved) is kept with `travel: null` and never gets travel later.</li><li>Recorded work that is not a field visit keeps only its time (Batch 2).</li></ul> |
| Why no migration | <ul><li>The history row and its `details` JSONB already exist. The API never reads them back, so nothing new is exposed. The `action` constraint is unchanged.</li><li>A history row cannot be written when progress is recorded, because `(assignment_id, revision)` is unique and recording does not change the revision. That is why a booking still in the plan is kept only when it leaves the plan (L1).</li></ul> |

**Accounting rules**

1. **Time-based (Batch 2).** Kept travel keeps its interval and minutes whatever effort was confirmed, including none. Like Batch 2, this is an implementation assumption, not a confirmed EMS policy.
2. **First-visit policy (Q3, 4A).** A visit kept as the day's first keeps the first-visit leg it had. Nothing is recalculated once it is kept.
3. **Every path.** Kept travel counts toward the officer's daily limit and blocks its time in every path that reads availability (table below).
4. **Travel that has already ended today.** It now counts toward today's limit in the planner as well (`dayCommitments()` in `smartSchedule.js`), as the booking check already did. This was found while testing kept travel: the planner laid out travel only from the current time, so a morning leg dropped out of the afternoon's capacity.

**Edit lock (§4)**

- **Refused (409 `progress_travel_locked`):** changing the field-visit setting, travel buffer or location of a booking that stays at the same time with the same officer, once that officer has recorded work there.
  - The booking is then the recorded visit itself.
  - The message reads: "Work at this appointment has been recorded, so its field-visit setting, travel buffer and location stay as they are. Rebook any remaining work at a new time to change them."
- **Allowed:**
  - other edits to that booking, such as its title;
  - any change to future remaining work: rebooking it at another time or for another officer, with a new site or buffer;
  - changes to flexible visits, whose recorded block keeps its own copy of the travel details.
- **Narrower than AC-4C-4.** The gap analysis's AC-4C-4 refused every travel or location edit after progress. Keeping the visit when it leaves the plan makes that unnecessary, and §4 asks not to block legitimate changes to future remaining work.

**Consistency (§5).** Every path reads the same commitments: `commitmentsOf()` in `dutyStore.js`, and the planning snapshot in `scheduleWorkflow.js`.

| Path | Effect of kept travel |
|---|---|
| Generation and regeneration | Protected time that counts toward the day. The kept visit comes before later visits. No work is placed in it |
| Manual draft edits | Moving a block into it is refused (`proposal_conflict`) |
| Acceptance | The same snapshot and validation, inside the locked transaction |
| Manager booking check (create, edit, reassignment, email approval) | <ul><li>`protected_overlap`: "overlaps recorded field-visit travel (span)".</li><li>`daily_limit` when it takes the day over the limit.</li><li>The visits the same change keeps are included before they reach history. So the rest of a half-done booking, rebooked straight after it at the same site, needs no new travel.</li></ul> |
| Officer availability | Listed as a recorded travel commitment |
| Post-booking conflicts | <ul><li>Never a conflict itself, and never attributed to a later booking of the same duty.</li><li>A commitment over it is named, for example: "Meter reading (Mon 11 Jan, 10:15–10:30) overlaps recorded field-visit travel (10:00–10:30)."</li></ul> |
| Officer release | A release never removes it. The release's travel re-check sees it |
| Daily workload | Counted once with the other commitments (interval union) |
| My Plan | `GET /planning/calendar` returns `recordedTravel` for the officer's own plan: kept travel, plus the travel laid out before a recorded visit still in the plan. Travel held by a block is listed with that block |

**Neighbouring visits (§6)**

| Change | Behaviour | Why it is consistent with 4A and 4B |
|---|---|---|
| A recorded visit is cancelled, edited or reassigned | It and its travel are kept. The next visit keeps the leg it holds from its site, and nothing is flagged | The work happened. Batch 2 keeps recorded time, and its travel is kept the same way |
| An unrecorded visit is cancelled, and the next visit is unrecorded | The leg from the cancelled visit is no longer held. The next visit's travel is recalculated with the first-visit rule (Q3) and flagged `travel_gap` if it no longer fits. Nothing is moved or shortened | Future travel follows the live 4A rules. 4B flags commitments rather than moving them |
| An unrecorded visit is cancelled, and the next visit is a recorded flexible visit | The recorded visit keeps its stored leg exactly. No first-visit leg is added, including when the earlier visit was at the same site | Recorded travel is history: reserved travel is not removed, and travel that was never reserved is not created |
| An unrecorded visit is cancelled, and the next visit is a recorded booking still in the plan | Recalculated with the live rules until a manager changes that booking (L1) | Not fully consistent: see L1 |

**UI (§8)**

- Kept travel, and travel before a recorded visit, appear in My Plan as **Recorded** travel.
  - The card keeps the existing travel styling, with a dashed left border.
  - "Recorded" is added to its hidden description and tooltip.
- The travel details dialog adds "Recorded work: Travel for a field visit with recorded progress. It stays in your calendar and daily workload and can't be moved or returned." The only action is **Close**.
- Like all travel, it cannot be dragged, returned or edited.
- It is shown only in the officer's own plan, filtered by category like other travel.
- No new cards, tabs, views, density selector or 4D weekly indicators.

**Other changes**

1. **A booking's `recorded` flag is now time-based.** It means work recorded at the booking's current time by its current officer, which is how the calendar and the lock match a block's progress. Before, it meant progress at the booking's revision, so a retitle made a recorded booking look unrecorded.
2. **A 4B test fix (flaky ordering).** "4B: releasing a field visit drops its travel legs…" depended on the planner's tie-break between two otherwise equal duties, which falls back to their random ids.
   - A pure check showed both visits placed in one order, and the far visit left unscheduled in the other.
   - The near visit now has `priority: 'High'`.
   - This is a test change only: the planner is unchanged, and no assertion was weakened.

**Tests added**

| Suite | Coverage |
|---|---|
| `planningBooking.test.js` (5 new, lines 295–384) | <ul><li>A kept visit keeps exactly its travel, is never laid out again, and still comes before the next visit: no leg at the same site, the larger buffer from another site. Its travel is protected and counted once. Later hours, absences and bookings around it neither move, drop nor recount it. A visit kept without travel gets none.</li><li>`travelBefore()` returns the stored and laid-out travel as one interval, or nothing.</li><li>Kept travel is not reported against a later booking of the same duty, and an overlap names it.</li><li>Travel that already ended today counts in the planner's generation and in manual edits and acceptance (`proposalFits()`), as in the booking check.</li><li>A recorded visit still in the plan keeps its stored travel, gets none laid out, and still comes first for the next visit.</li></ul> |
| `duties.test.js` (11 new PostgreSQL subtests, lines 1456–1783) | <ul><li>**F-46:** a completed flexible visit cancelled, retitled (then given a new site) and reassigned; a completed booked visit cancelled, then its unrecorded neighbour cancelled. In each, the 30-minute task stays unscheduled and committed time stays 180.</li><li>**Partial and zero effort:** a visit 30 of 60 done is rebooked at a new site. History keeps its site and 45-minute buffer, and the rest needs travel from it, held after acceptance. A lone visit with 0 minutes recorded keeps its time and first-visit travel.</li><li>**Lock:** location, buffer and field-visit changes are refused and a title change is allowed. The rest of a half-done booking goes to another officer, earlier and elsewhere: the history stays with the first officer, and the receiving officer's draft has their own first-visit travel.</li><li>**Nothing kept or invented:** an unrecorded visit's travel is released; non-field work keeps only its time; a same-site visit is kept with no travel and gets none later.</li><li>**Protections:** the next visit keeps its leg, with no conflicts. A booking over the kept travel, or over the limit, is refused; a manual edit into it is refused; a release and an unavailable period leave it as it was; a booking put over it by SQL is named.</li><li>**Neighbour cancelled:** the next unrecorded visit is recalculated with the first-visit rule, or flagged `travel_gap`, and never moved.</li><li>**Refused changes** (an unavailable officer, the lock) leave the revision, history and travel as they were.</li><li>**Counted once:** the booking check sees the visit the same change keeps. A duplicated history row is counted once, a block put back in the plan leaves its kept copy out, and cancelling the rest later keeps one copy.</li><li>**Recorded visits still in the plan:** the stored leg is kept after the earlier visit is cancelled, and none is created after a same-site visit. A recorded booking handed over at its own time is unrecorded work for the new officer, and stays kept once with the first.</li><li>**Concurrency** (below).</li></ul> |
| `calendarEvents.test.js` (1 new) | Recorded, accepted and protected travel statuses; kept travel shown once; no travel editable |
| `recordedTravel.test.jsx` (new, 2) | The card's marker and read-out status; the dialog note with only Close; no note for accepted travel |

**Concurrency (PostgreSQL, through the real API, using the existing officer lock)**

| Race | Result |
|---|---|
| Progress, then cancellation | Both 200. The visit and its travel are kept once |
| Cancellation, then progress | Cancellation 200. Progress `404 progress_target_not_found`. Nothing is kept |
| Progress, then an edit | Both 200. Kept once |
| An edit, then progress | Edit 200. Progress `409 progress_not_active`. Nothing is kept |
| Progress, then a reassignment | Both 200. Kept once, with the officer who recorded it |
| A reassignment, then progress | Reassignment 200. Progress 404. Nothing is kept for either officer |

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch4c/`) |
|---|---|---|
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard; re-run on a new container after the last change) | **215/215 pass, 0 skipped** (4B's 199 plus 16 new). No connection string appears in the logs | `ci-equivalent-run.log`, `ci-equivalent-run-final.log` |
| Default run (no database) | 139 tests: 135 pass, 0 fail, 4 skipped | `default-run.log`, `default-run-final.log` |
| Server mutations (each run against the guarded database, then restored; all sources byte-compared after each round) | **32 mutations: 30 caught, 2 equivalent** (detail below) | `mutants/` |
| Client mutations | **All 10 caught** | `mutants/` |
| Full frontend (PowerShell) | <ul><li>225/226 pass. Every planning test passes.</li><li>The one failure is the teammate-owned `caseCrud.test.jsx` "isolates drafts per contact…", which timed out at 5.05 s. It also timed out at 5.24 s when run alone.</li><li>Android Studio and an emulator were running throughout (CPU 56%, 4.2 GB of 31.4 GB free). They are not ours, so they were not stopped.</li><li>Neither `CaseActionCentre` nor `NotificationBell` imports any planning file, and no file in their import graph changed. This is the same load pattern recorded in earlier batches. Timeouts were not changed.</li></ul> | `client-run.log`, `client-caseCrud-alone.log` |
| Client lint | Exit 0. 19 warnings, unchanged, none in planning files | `client-lint.log` |
| `oxlint` on the changed server files | Exit 0. Only the same 3 pre-existing warnings in `smartSchedule.js` | — |
| Production build | Passes. Planning chunk 1,080.94 kB (unchanged); TeamCalendar 433.91 kB (was 433.20) | `client-build.log` |
| Visual check | <ul><li>A local synthetic harness renders the real My Plan calendar, shown at 1280 px and in a 390 px frame.</li><li>Its data comes from the server's own code (`harness/gen-calendar.mjs`): `generateSchedule()` plans the day, `travelBefore()` keeps the cancelled visit's travel, and `buildAvailability()` and `travelLayout()` list the recorded travel.</li><li>No network, Microsoft Graph or sign-in was used.</li></ul> | `screenshots/`, `harness/` |

**Mutation evidence**

| Mutation | Result |
|---|---|
| <ul><li>Laying out a kept visit again.</li><li>Dropping kept visits from the sequence.</li><li>Kept travel not counted as a commitment, or not returned as travel.</li><li>No freeze.</li><li>Freezing a booking that stays.</li><li>No duplicate check, and no check against the same active block.</li><li>No lock, or a lock that ignores location.</li><li>No hold for legs from a kept visit.</li><li>Conflicts matched by duty only.</li><li>No named overlap with recorded travel.</li><li>Ended travel ignored in generation, or in manual edits and acceptance.</li><li>`travelBefore()` without stored or without laid-out legs.</li><li>`recorded` by revision, or by any officer.</li><li>The booking check without the visits the change keeps, or with another officer's.</li><li>Kept or laid-out recorded travel missing from the calendar.</li><li>The planning snapshot or the store without historical visits.</li><li>Freezing non-field bookings, any-time progress, or another officer's progress.</li><li>A recorded flexible visit's leg dropped when its origin changes (A1), or laid out again (A2).</li></ul> | **30 caught**, by 1 to 8 tests each (not counting the PostgreSQL suite's wrapper test).<ul><li>The first round ran 30 mutations: 24 were caught.</li><li>Four survived and were caught after tests were added, in a second round that also covered A1, A2 and a re-check of the duplicate check:<ul><li>ended travel in manual edits: the planner's edit check was not pinned;</li><li>`recorded` for any officer: a booking handed over at its own time was not tested;</li><li>any-time progress, and another officer's progress: these only add a duplicate history copy, which the duplicate check hides. Tests now refuse duplicate rows.</li></ul></li></ul> |
| The lock without its field-visit clause; freezing active non-field blocks | **Equivalent:** <ul><li>A field visit needs a travel buffer of at least 1 minute and other work needs 0, so turning the field-visit setting on or off always changes the buffer too.</li><li>A non-field block is deactivated when progress is recorded, so it can never be active with progress.</li></ul> |
| K1–K10 (client): <ul><li>status never Recorded;</li><li>kept travel dropped;</li><li>wrong order;</li><li>no card marker;</li><li>no dialog note;</li><li>a booking's or a block's progress ignored;</li><li>an accepted or booked visit's leg not Recorded;</li><li>travel editable.</li></ul> | All caught by `calendarEvents.test.js` and `recordedTravel.test.jsx` |

**Screenshots** (`.cache/phase-3d2-batch4c/screenshots/`, each as `-desktop.png` and `-mobile-frame.png`):

| Scene | Shows |
|---|---|
| `week` | Wednesday 23 December (synthetic):<ul><li>a water-tank visit completed and then cancelled by the manager, with its kept 09:30 travel dashed;</li><li>the next visit's 11:00 leg from that site, held (solid);</li><li>a completed booked visit with its 13:30 travel dashed.</li></ul>The blue My Plan header and the week layout are unchanged |
| `kept-travel` | The travel details of the kept travel: status Recorded, the note, Close only |
| `held-travel` | The held leg: status Accepted, no note |

**Assumptions**

1. **Time-based accounting.** Kept travel follows Batch 2's time-based accounting and the Q3 first-visit rule. Both are implementation assumptions pending EMS confirmation.
2. **SyncAI data only.** The travel kept is what SyncAI had reserved when the change was made, read from SyncAI data only. A manager cannot read the officer's Outlook, which is the same rule as the booking check.

**Limitations**

- **L1. A recorded booking still in the plan.** Its travel is laid out with the live rules until a manager's change keeps it. Before that, it can change in three ways:
  - a later change to an earlier, unrecorded visit that day can shorten it or add one;
  - so can a change to working hours, lunch or unavailable periods;
  - a leg into it that is stored on another visit's block goes when that block goes.

  Recorded flexible visits and kept visits are not affected.
  - **Why it stays open.** Keeping it from the moment work is recorded needs somewhere to store it. `duty_progress` has no such column. The history row cannot be used, because `(assignment_id, revision)` is unique and recording progress does not change the revision.
  - **Proposed for approval, not implemented** *(approved in principle after 4C and implemented in Sub-batch 4C.1 as migration 10)*: one migration, `ALTER TABLE duty_progress ADD COLUMN IF NOT EXISTS travel JSONB` (nullable).
    - It would be filled when progress is recorded on a field visit, inside the existing officer lock, with the same `travelBefore()` value.
    - Availability would use it for recorded visits. Existing rows (NULL) would keep today's rule.
    - It could later replace the history-row copy as well.
- **L2. Earlier departures.** Visits that left the plan before this change have no kept travel. Rebuilding it from current duty fields is what §3 rules out.
- **L3. No index on the kept data.** `historicalVisits()` filters history rows by `details ? 'recordedVisits'`, which is fine at current volumes. An index would need a migration.
- **L4. Progress before the block (F-35).** A visit recorded early and then cancelled before it happened keeps its time and its travel. This is time-based, and F-35 stays open (gap analysis §5.3).
- **L5. Not yet run elsewhere.** GitHub Actions has not run these changes, and no live Microsoft sign-in was used.

**Findings after 4C**

- **Resolved locally:**
  - F-46, in its four variants;
  - the case found under §6, where a recorded flexible visit lost its stored travel when an earlier visit changed.
- **Partly resolved:** recorded bookings still in the plan (L1, migration proposed).
- **Unchanged:** F-07 and F-47 (4D); F-05, F-12, F-17, F-35, F-44.

**Proposed classification after 4C** *(decided 27 Dec 2026: 4C approved, B016 kept Partial for L1)*

| Feature | Proposed | Reason |
|---|---|---|
| **B016** Field-visit travel buffers | **Fully implemented** (verified locally) | The gap analysis's evidence for Fully is met:<ul><li>A recorded visit's travel keeps counting and keeps its time through edit, cancellation and reassignment, for flexible and booked visits (PostgreSQL tests). The 180-against-150 scenario no longer happens.</li><li>No booking path creates a visit without its travel (4A, Q1).</li><li>The first-visit rule follows Q3 and is documented.</li></ul>L1 is documented. If you consider L1 part of B016's requirement, B016 should stay Partial until the proposed migration is decided |
| **B014** Meeting protection | **Partially implemented** (unchanged, as instructed) | Loaded-period Outlook coverage, no live verification |
| **B012** Weekly workload plan | **Partially implemented** (unchanged, as instructed) | Per-day weekly workload (F-07) is 4D |
| B011, B013, B015, B017, B018, B019, B020 | Fully (unchanged) | Their regression tests pass. B011 and B013 now also count kept travel and travel that ended earlier in the day |

If approved: 8 Fully and 2 Partial (B012, B014). Not all of Category B is complete. *Decision: B016 stays Partial until L1 is closed, so Category B after 4C is 7 Fully and 3 Partial (B012, B014, B016).*

**Changed files**

| File | Change |
|---|---|
| `server/src/dutyStore.js` | <ul><li>`commitmentsOf()`: one source of commitments for every check.</li><li>`keptVisits()` freezes recorded visits when a change takes them out of the plan.</li><li>`recordedTravel()` for the calendar.</li><li>The narrow lock.</li><li>A booking's `recorded` flag is time-based.</li><li>The booking check includes the visits the same change keeps.</li></ul> |
| `server/src/dutyProgress.js` | `keptVisit()` and `historicalVisits()` |
| `server/src/planningAvailability.js` | Historical visits and their kept travel. Recorded accepted visits are not laid out again |
| `server/src/planningTravel.js` | `travelLayout()` skips historical visits. `travelBefore()` added. Gap reports carry the visit start |
| `server/src/planningBooking.js` | Recorded-travel overlap wording. Conflicts matched by duty and start |
| `server/src/scheduleWorkflow.js` | <ul><li>The snapshot includes historical visits.</li><li>A leg from a kept visit stays held.</li><li>A leg into a recorded block stays held when its origin changes.</li></ul> |
| `server/src/smartSchedule.js` | `dayCommitments()`: travel that already ended counts toward the day |
| `client/src/features/planning/calendarEvents.js`, `TeamCalendar.jsx`, `CalendarEventCard.jsx`, `ScheduleDraftDialog.jsx`, `planning.css` | The Recorded travel status, the dashed marker and the dialog note |
| Tests | `server/test/planningBooking.test.js`, `server/test/duties.test.js`, `client/src/features/planning/calendarEvents.test.js`, `client/src/features/planning/recordedTravel.test.jsx` (new) |

#### Sub-batch 4C.1: fixed-appointment historical travel preservation (L1), 27 Dec 2026

**Status: implemented and verified locally. Migration 10 (approved in principle) was applied only to guarded, disposable local PostgreSQL. Not applied to Railway or any shared database. GitHub Actions has not run these changes. No new Microsoft permissions, no Outlook or To Do writes, and no live Microsoft sign-in.**

**Sub-batch 4C approved on 27 Dec 2026**, with its local verification results. B016 stays **Partial** until this sub-batch closes L1: travel before a recorded appointment that is still in the plan must not depend on mutable working hours, exceptions or neighbouring visits once progress is recorded.

**Root cause (reproduced before the fix)**

- Under 4C, a recorded **booking** still in the plan had its travel laid out with the live rules. It was kept only when a manager's change took it out of the plan.
- Recording progress stored nothing about travel: `duty_progress` had no column for it.
- So until a manager changed the booking, the travel before it followed:
  - its neighbours: the earlier visit that day cancelled, or moved to the same site;
  - the officer's working hours, temporary hours, lunch and unavailable periods.
- When a manager did change it, the copy taken at that moment was the travel at the change, not the travel at recording.
- The new tests were run against the 4C code before the fix (a copy with soft assertions, so every variant reports):

| Variant | 4C result | Required |
|---|---|---|
| Earlier visit cancelled | 30 min from 10:30 (first-visit leg); committed 90 | 45 min from 10:15, as reserved at recording; committed 105 |
| | The planner laid out live travel for it (`fixedTravel`) | No travel laid out |
| | A booking at 10:15–10:30 was accepted (201); a forced one named "overlaps Meter reading" | Refused (`protected_overlap`); named "overlaps recorded field-visit travel" |
| Earlier visit moved to the appointment's site | No travel | 45 min kept |
| Later working hours, temporary hours, unavailable period or lunch | No travel (committed 60) | Travel kept (committed 75) |
| Unavailable period removed after recording | 30 min **invented** (committed 90) | None (it had none) |
| Retitled, then cancelled | History copy 30 min | 45 min |
| Cancelled | History copy 30 min | 45 min |
| Rest rebooked, rest reassigned, recorded with no effort | 30 min each | 45 min each |
| Same-site follow-up after the first visit is cancelled | 30 min **invented** (committed 90) | None (committed 60) |
| Daily limit (210 min) | A 120-min booking was accepted | Refused (`daily_limit`) |
| Flexible visit: the block holding its leg returned | 10:45–11:00 kept | 10:15–11:00 kept (protected 105, not 120) |
| A history copy disagreeing with the captured travel | The copy counted (30, committed 90) | Captured travel, once (45, committed 105) |

Evidence: `.cache/phase-3d2-batch4c1/reproduction-before-fix.log`, `reproduction-variants-before-fix.log`.

**Why a migration (§1)**

None of the existing records can hold the travel from the moment work is recorded:

| Record | Why not |
|---|---|
| `duty_progress` | No travel, location or buffer column |
| `duty_assignment_history` | <ul><li>`UNIQUE(assignment_id, revision)`, and recording progress does not change the revision.</li><li>Bumping the revision on progress would break the fixed-progress match (`assignment_revision = revision`) and its unique index (`duty_progress_fixed_booking`), and make open editors and drafts stale.</li><li>`action` allows only created, updated and cancelled.</li></ul> |
| `schedule_entries` | A booking has no entry. `draft_id` is `NOT NULL`, so a row would need a fabricated draft |
| `activity` | A retention job deletes its rows, and its `target_id` refers to users |
| `duties`, `duty_assignments` | Mutable: they are the current state, which is exactly what must not decide history |

So one nullable column on the progress row is the smallest reliable option. No other column, table or index was added.

**Migration 10, `planning_progress_travel_snapshot`**

```sql
ALTER TABLE duty_progress ADD COLUMN IF NOT EXISTS travel JSONB CONSTRAINT duty_progress_travel_snapshot
  CHECK (travel IS NULL OR (jsonb_typeof(travel) = 'object' AND COALESCE(jsonb_typeof(travel->'reserved') = 'array', false)));
```

| Item | Detail |
|---|---|
| Type | `JSONB`, nullable, no default. A `CHECK` constraint enforces the shape: null, or an object whose `reserved` is an array |
| Number | **10.** Version 9 is skipped deliberately. `origin/main` has 1–6. Teammate branch `origin/feature/whatsapp-webhook` (fetched read-only, as a remote-tracking ref) uses 7 `case_action_centre_v3_complete_crud`, 8 `whatsapp_persistent_conversation_routing` and 9 `whatsapp_shared_collaboration_v9`. No branch uses 10. See the deployment notes below for the existing 7/8 collision |
| Ledger | Recorded in `schema_migrations` like 1–8. `verifySchema()` lists it as pending until applied, and `REQUIRED_COLUMNS` now includes `duty_progress.travel`, so the API refuses to start against an unmigrated database |
| Backward compatibility | Adds a column only. Existing rows keep every value; their `travel` is NULL. Nothing that reads `duty_progress` changes behaviour for NULL rows (the 4C fallback below). No teammate table is touched |
| No backfill | Rebuilding travel for old records from today's duty, preferences and neighbours would record what the rules say now, not what was reserved then. §3 rules this out |
| Rollback | Runs inside the migrator's transaction. A failure leaves no column and no ledger entry (tested) |

**Stored structure**

| Value | Meaning |
|---|---|
| `NULL` | **Not captured.** Only progress recorded before migration 10. Every record written since captures something |
| `{"fieldVisit": true, "travelMinutes": 30, "location": "Block 1001", "reserved": [{"startAt": "…", "endAt": "…", "durationMinutes": 45}]}` | A field visit and the travel reserved before it when its progress was recorded |
| `{"fieldVisit": true, "travelMinutes": 30, "location": "Block 1001", "reserved": []}` | **Confirmed absence:** a field visit with no travel reserved before it (same site as the visit before, or no room) |
| `{"fieldVisit": false, "reserved": []}` | Work that is not a field visit |

Officer, visit identity and times are not copied into it: the progress row already has `actor_id` (the officer who recorded the work), `assignment_id`, `entry_id`, `title`, `start_at`, `end_at` and `recorded_at`. `travelMinutes` and `location` are the buffer and site the visit was planned with: an accepted block's own copy, or the booking's.

**Capture (§2)**

- **When:** in `recordDutyProgress()`, in the same transaction and the same `INSERT` as the progress row. Never at a later manager change.
- **Under which lock:** after the existing planner check (`activePlanner`) and the officer planning lock (`lockOfficer`). Every change to the officer's commitments, preferences and exceptions takes the same lock, so the snapshot is the travel committed at that moment.
- **What:** `travelSnapshot()` → `reservedBefore()` → `travelBefore()`, the same function 4C uses: any stored leg into the visit plus the leg the rules lay out, as one interval. SyncAI data only, like the booking check and 4C.
- **Once:** never updated. Confirming the same progress again returns the existing record unchanged. The existing unique indexes already allow one record per block (`entry_id`) and one per booking revision (`duty_progress_fixed_booking`).
- **Nothing orphaned:** the snapshot is a column of the progress row, so it exists only if the row commits.

**One source of historical travel: precedence and de-duplication (§3, §4)**

1. **Captured travel** (`travel` not NULL) is authoritative and never recomputed. A booking or accepted block still in the plan with captured travel is read through `capturedVisit()`: it is historical, nothing is laid out before it, and its travel, site and buffer come from the snapshot.
2. **Progress recorded before migration 10** (NULL) uses the 4C history copy, if a manager's change made one.
3. **Otherwise** it keeps exactly 4C's behaviour: a recorded flexible block keeps its stored legs; a recorded booking still in the plan follows the live rules until a change keeps it (L1, now legacy only).

| Rule | How |
|---|---|
| History copies agree with the capture | A manager's change still writes `recordedVisits` (4C). For captured progress it copies the snapshot verbatim (`keptVisits()`), instead of recomputing |
| Captured first, copies second | `historicalVisits()` lists captured visits before history copies. Its existing duplicate key (duty, block, start) keeps the first, so a copy of a captured visit is never counted, even if it disagrees |
| Booking check | `verifyBooking()` skips a visit the same change keeps when it is already among the historical commitments (captured) |
| Stored legs superseded | A leg stored on another block into a destination whose progress captured its travel is no longer held beside it (`acceptedEntries()`): the captured travel already contains it |
| Origin from a captured visit | A leg stored from a recorded visit that has left the plan stays held when that visit's progress shows it (`duty_progress.travel.fieldVisit`), as 4C does with the history copy |
| Counted once | Minutes are still a union of intervals (Batch 2 time-based model, unchanged) |

**4C behaviour preserved**

| Path | After 4C.1 |
|---|---|
| Flexible and fixed visits | Both read captured travel the same way. Flexible blocks recorded before migration 10 keep their stored legs (4C) |
| History at manager changes | Still written; for captured progress, a verbatim copy of the snapshot |
| Cancel, edit, reassign | The captured travel stays with the officer who recorded the work |
| Rest rebooked for another officer | New work, with travel from that officer's own availability |
| Officer release | Never removes captured travel; a released block's stored legs into a captured visit are already part of it |
| First-visit travel (Q3) | Captured as it was reserved, never recalculated |
| Daily workload, conflicts | Counted once; overlaps named as recorded field-visit travel |
| Edit lock (`progress_travel_locked`) | Unchanged |

**Tests added**

| Suite | Coverage |
|---|---|
| `server/test/duties.test.js` (10 new PostgreSQL subtests, lines 1787–2236) | <ul><li>**Neighbours:** the earlier visit cancelled, or moved to the appointment's site. A 15-minute task in the slot is not placed, a manual edit into it is refused (`proposal_conflict`), a booking is refused (`protected_overlap`), a forced booking is named as overlapping recorded travel, and a 210-minute daily limit refuses 120 more minutes and accepts 105.</li><li>**Preferences:** later working hours, temporary hours, an unavailable period added, lunch changed. An unavailable period removed after recording leaves the empty capture empty.</li><li>**The appointment itself:** retitled then cancelled (the history copy equals the capture), cancelled, its rest rebooked at the same site (no new travel), reassigned to another officer elsewhere (their own first-visit travel), and recorded with no effort.</li><li>**Edge cases:** zero travel at the same site; two progress records of one duty at different times, each with its own capture, unchanged by later preferences; a flexible visit whose leg was held by another block that is then returned keeps 10:15–11:00, counted once.</li><li>**Legacy:** progress with `travel` set back to NULL falls back to 4C; recording again does not fabricate a capture; captured progress confirmed again is unchanged; two disagreeing history copies lose to the capture, which counts once. A flexible block recorded before migration 10 keeps the leg stored with it when the earlier visit is cancelled (4C's behaviour).</li><li>**The capture alone (history copies removed with SQL, rows the API never creates):** a recorded visit that left the plan with an empty capture stays in the day's sequence, so the next visit still travels from its site and nothing is invented; a flexible visit's leg from a cancelled recorded appointment stays held.</li><li>**Attribution:** a completed appointment handed to another officer at its own time. The first officer's capture stays theirs: it does not replace the leg the new officer's block holds into it, and does not keep the new officer's leg from it after it is cancelled. Office work retitled at its own time captures `{fieldVisit: false}` and never joins the visit sequence.</li><li>**Failure:** a failing progress insert, and a failure after the insert while an office block is deactivated, leave no row; the next success captures `{fieldVisit: false, reserved: []}`.</li><li>**Concurrency** and **migration** (below).</li></ul> |
| `server/test/planningBooking.test.js` (2 new, lines 386–436) | <ul><li>A booking still in the plan keeps exactly its captured travel: historical, recorded, never laid out, 105 minutes, `protected_overlap`, unchanged by later hours, lunch or absence. An empty capture stays empty while an uncaptured booking falls back to the rules. A stored leg into it counts once, and the next visit travels from its site.</li><li>An accepted block keeps its captured travel too. Captured travel across Singapore midnight counts on each day (10 and 60 minutes).</li></ul> |
| `client/src/features/planning/calendarEvents.test.js` (1 new) | Travel captured with a recorded appointment is shown exactly like a recorded flexible visit's: status Recorded, not editable, once |

Two 4C assertions changed, because they encoded L1 itself: "h17" and "h18" expected a recorded booking still in the plan to get live travel (30 minutes, or a first-visit leg). They now expect the travel captured at recording (45 minutes, or none). The comments in the test explain each change. No assertion was weakened and no timeout changed. The test API is restarted before the subtest that removes history copies, as before the other blocks, so it gets its own allowance under the unchanged rate limit.

**Concurrency (§6, PostgreSQL through the real API, both orders each)**

| Race | Result |
|---|---|
| Progress, then the earlier visit's cancellation | Both 200. Captured 45 min from 10:15 (the travel committed when recorded) |
| The earlier visit's cancellation, then progress | Both 200. Captured 30 min from 10:30 (the travel committed by then) |
| Progress, then later working hours | Both 200. Captured 08:30–08:45 |
| Later working hours, then progress | Both 200. Captured `[]`: no travel fits before 08:45, and none is invented |
| Progress, then the appointment's cancellation | Both 200. Captured 45 min, and the history copy equals it |
| Cancellation, then progress | 200, then `404 progress_target_not_found`. No row, no copy |
| Progress, then an edit | Both 200. Captured 45 min, kept after the edit |
| An edit, then progress | 200, then `409 assignment_changed`. No row |
| Progress, then a reassignment | Both 200. Captured 45 min for the officer who recorded it; none for the new officer |
| A reassignment, then progress | 200, then 404. No row for either officer |

**Migration verification (§7)**

| Check | Result |
|---|---|
| Fresh install | Every PostgreSQL suite starts from an empty schema and migrates to 1–8 and 10 (local CI-equivalent run below) |
| Upgrade from the previous migration | The column is dropped and ledger row 10 deleted, reproducing a version-8 database with over 20 progress rows. `verifySchema()` then refuses: "Pending migrations: … 10 planning_progress_travel_snapshot". `migrate()` applies 10, and a second run is a no-op |
| Existing records preserved | Every row of `duties`, `duty_assignments`, `schedule_entries`, `duty_assignment_history` and `duty_progress` (except `travel`) is identical before and after. Every existing `travel` is NULL: no backfill |
| Existing records readable | An upgraded recorded appointment falls back to 4C (its live travel). New progress after the upgrade is captured |
| Failure and rollback | Migration 10 made to fail (`22012`): no column, no ledger entry, then a clean retry |
| Shape constraint | `[]`, `{"fieldVisit": true}` (no list) and `{"reserved": {}}` are refused (`23514`). The test found that an earlier version of the constraint accepted a missing list (SQL NULL logic); it was fixed with `COALESCE` |
| Email and planning compatibility | The email-planning suite (migrations 7 and 8 over existing data) passes on the same migrated schema, and its ledger count follows `MIGRATIONS.length` |

**UI (§8).** No client source changed. Travel captured with a recorded appointment reaches My Plan through the existing `recordedTravel` list, so it gets 4C's Recorded styling (dashed left border, "Recorded" in its description and tooltip, the dialog note, Close only), exactly like a recorded flexible visit. FullCalendar, the blue My Plan header and "+ more" are unchanged. No new cards, tabs, views, density selector or 4D indicators.

**Verification (local)**

| Check | Result | Evidence (git-ignored, `.cache/phase-3d2-batch4c1/`) |
|---|---|---|
| Reproduction before the fix | Every variant above failed against the 4C code | `reproduction-before-fix.log`, `reproduction-variants-before-fix.log` |
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard) | **227/227 pass, 0 skipped** (4C's 215 plus 12 new). No connection string appears in the log | `ci-equivalent-run.log` |
| Default run (no database) | 141 tests: 137 pass, 0 fail, 4 skipped | `default-run.log` |
| Server mutations (each run against the guarded database, then restored and byte-compared) | **36 mutations: 28 caught, 8 equivalent** (below) | `mutants/` |
| Relevant frontend tests (PowerShell) | `calendarEvents.test.js` and `recordedTravel.test.jsx`: 2 files, 11 tests pass | `client-planning-run.log` |
| Full frontend (PowerShell) | <ul><li>225/227 pass. Every planning test passes.</li><li>The two failures are teammate-owned Case Action Centre tests that timed out at 5 s: `caseCrud.test.jsx` "isolates drafts per contact…" and `createCase.test.jsx` "goes from an empty dashboard to a saved case…". Run alone, `createCase` passes and `caseCrud` times out again, as it did in 4C.</li><li>Android Studio and an emulator were running (CPU 45%, 5.3 GB of 31.4 GB free). They are not ours, so they were not stopped.</li><li>Neither test imports a planning file, and 4C.1 changed no client source. Timeouts were not changed.</li></ul> | `client-run.log`, `client-run-load.txt`, `client-cases-alone.log` |
| Client lint | Exit 0. 19 warnings, unchanged, none in planning files | `client-lint.log` |
| `oxlint` on the changed server files and tests | Exit 0. Only the same 3 pre-existing warnings in `smartSchedule.js` | — |
| Production build | Passes. Planning chunk 1,080.94 kB and TeamCalendar 433.91 kB, both unchanged from 4C | `client-build.log` |
| Visual check | A local synthetic harness renders the real My Plan calendar at 1280 px and in a 390 px frame. Its data comes from the server's own code (`harness/gen-calendar.mjs`): `generateSchedule()` plans the day, the capture is `travelBefore()` over the officer's availability at each recording, and `buildAvailability()` with `capturedVisit()` lists the recorded travel after the earlier visit is cancelled. No network, Microsoft Graph or sign-in was used | `screenshots/`, `harness/` |

**Mutation evidence**

| Class | Mutations | Result |
|---|---|---|
| Missing capture | No capture passed to progress; every capture empty; non-field work captures NULL; capture read for another officer | **All 4 caught** (2 to 19 tests each) |
| Captured travel overwritten or not read | Repeated progress recaptures; bookings, or recorded blocks, ignore their capture (in availability or in SQL); the site and buffer taken from the live duty | **All 5 caught** (1 to 13 tests each) |
| | The history copy recomputed instead of copied from the capture; the booking's record order reversed to prefer an uncaptured or newer record | **Equivalent:** <ul><li>Recomputing reads availability, where the visit is already read through its capture, so it returns the same interval.</li><li>One booking time can have only one progress record: partial progress requires rebooking at a new time (`rebooking_required`), and completed work leaves no effort to record.</li></ul> |
| Empty capture treated as unknown | Availability falls back to the live rules for an empty capture | **Caught** (4 tests) |
| | The out-of-plan reader skips empty captures | **Caught after a test was added** (the capture with history copies removed). It first survived because every departure also writes a history copy with the same empty travel |
| | History copy recomputed for an empty capture; stored legs superseded only by non-empty captures | **Equivalent:** recomputing returns the same empty travel; an empty capture means no leg was stored into the visit when it was recorded, and the planner stores none into a recorded visit afterwards |
| Duplicate accounting | History copy before the capture; no duplicate key; stored legs not superseded | **All 3 caught** (2 to 12 tests each) |
| | The booking check keeps a captured visit twice | **Equivalent:** the two copies are identical, and minutes are a union of intervals |
| Officer attribution | A booking reads any officer's capture; the out-of-plan reader reads any officer's | **Both caught** (3 and 15 tests) |
| | Superseding, or holding a leg from an origin, by another officer's capture | **Both caught after the handover test was added** |
| Other | Captured travel's own window ignored by the out-of-plan reader | **Equivalent:** it differs only for travel that crosses midnight, which the planner never lays out |
| | Origin hold by capture removed; non-field capture read as a visit; shape check without `COALESCE` | **All 3 caught** (2 tests each; the first two after the new tests) |
| 4C mutations re-checked | The eight 4C mutations that target this code, re-run on the 4C.1 code, plus one new legacy-block mutation | **7 caught, 2 equivalent.** The 4C mutation that drops a recorded flexible block's stored leg when its origin changes first survived: 4C's test now runs through the capture. It was caught after the legacy flexible-block test was added. 4C's two equivalent mutations (the lock's field-visit clause, freezing active non-field blocks) are unchanged |

Test counts are failing tests, including the PostgreSQL suite's wrapper test where it failed. One first-round mutation of the attribution filter removed a typed query parameter and failed PostgreSQL itself. It was re-run keeping the parameter typed, and was caught by 15 tests.

**Screenshots** (`.cache/phase-3d2-batch4c1/screenshots/`, each as `-desktop.png` and `-mobile-frame.png`):

| Scene | Shows |
|---|---|
| `week` | Wednesday 23 December (synthetic):<ul><li>a recorded flexible water-tank visit with its captured 09:30 travel;</li><li>a recorded pump-room appointment with its captured 15:00–15:45 travel, kept after the earlier meter-room visit was cancelled. Without the capture it would now be 30 minutes from 15:15 (`harness/gen-calendar.out`).</li></ul>Both legs have the same dashed Recorded card. The blue My Plan header and the week layout are unchanged |
| `booking-travel` | The appointment's travel details: status Recorded, the note, 45 min, Close only |
| `flexible-travel` | The flexible visit's travel details: the same treatment |

The mobile day view shows the morning; the appointment's travel appears in the `booking-travel` mobile dialog.

**Assumptions**

1. **Time-based accounting** (Batch 2) and the **Q3 first-visit rule** still apply, unchanged. Both are implementation assumptions pending EMS confirmation.
2. **SyncAI data only.** The capture reads the officer's SyncAI commitments, preferences and exceptions, not Outlook, the same as the booking check and 4C. Outlook busy time can never move captured travel, because captured travel is never recomputed.

**Remaining limitations**

- **Legacy records (separate from B016's requirement for new work).**
  - **LG1. Progress recorded before migration 10** has no capture (NULL). It keeps 4C's behaviour: a flexible block keeps its stored legs; a booking still in the plan follows the live rules until a manager's change copies its travel into history (the former L1, now legacy only). Nothing is fabricated for it.
  - **LG2. Visits that left the plan before 4C** have no kept travel (4C's L2).
- **Day boundary.** The planner never lays travel across midnight: travel stays within working hours. Captured travel that does cross Singapore midnight counts on each day (pure test). The out-of-plan reader also loads a captured visit whose travel starts before the range ends, but no API path can create such travel, so that filter is not exercised end to end (its mutation is equivalent).
- **Multiple records.** One booking time can have only one progress record: partial progress (including none) requires rebooking at a new time (`rebooking_required`), and completed work leaves no effort to record. Records at different times each keep their own capture (tested).
- **4C's L3–L5 still apply:** no index on history copies; progress recorded before the block (F-35); not run in GitHub Actions or with a live Microsoft sign-in.

**Findings after 4C.1**

- **Resolved locally:** L1 for all progress recorded from migration 10 on.
- **Legacy only:** LG1 and LG2, documented above.
- **Unchanged:** F-07 and F-47 (4D); F-05, F-12, F-17, F-35, F-44.

**Proposed classification after 4C.1 (awaiting approval)**

| Feature | Proposed | Reason |
|---|---|---|
| **B016** Field-visit travel buffers | **Fully implemented** (verified locally) | <ul><li>Recorded travel no longer depends on mutable working hours, exceptions or neighbouring visits once progress is recorded, for flexible and fixed visits (PostgreSQL tests, reproduced first).</li><li>It survives edit, cancellation, rebooking and reassignment, counts once, and refuses new work in its slot.</li><li>4A, 4B and 4C behaviour is unchanged.</li></ul>Legacy records (LG1, LG2) are documented separately and do not affect new work |
| **B014** Meeting protection | **Partially implemented** (unchanged, as instructed) | Loaded-period Outlook coverage, no live verification |
| **B012** Weekly workload plan | **Partially implemented** (unchanged, as instructed) | Per-day weekly workload (F-07) is 4D |
| B011, B013, B015, B017, B018, B019, B020 | Fully (unchanged) | Their regression tests pass |

If approved: 8 Fully and 2 Partial (B012, B014). Not all of Category B is complete.

**Changed files**

| File | Change |
|---|---|
| `server/src/db.js` | Migration 10; `duty_progress.travel` in `REQUIRED_COLUMNS` |
| `server/src/dutyProgress.js` | `recordDutyProgress()` takes a capture and writes it with the record; `recordedVisit()` and `capturedVisit()`; `historicalVisits()` reads captured visits first |
| `server/src/dutyStore.js` | `travelSnapshot()` and `reservedBefore()`; capture passed to progress; bookings read their captured travel; history copies taken from the capture; the booking check counts a captured visit once |
| `server/src/planningAvailability.js` | Bookings and recorded blocks with captured travel are read through `capturedVisit()` |
| `server/src/scheduleWorkflow.js` | Recorded blocks read their captured travel; stored legs into a captured visit are superseded; legs from a captured visit stay held |
| Tests | `server/test/duties.test.js`, `server/test/planningBooking.test.js`, `client/src/features/planning/calendarEvents.test.js` |
| Docs | This audit, `SMART_PLANNING_FEATURE_TRACKER.md`, `SMART_PLANNING_BATCH4_GAP_ANALYSIS.md`, `docs/smart-planning-database-tests.md` |

**Deployment readiness notes (migration 10)**

- **Not applied to Railway.** Only disposable local PostgreSQL was used.
- **The API will refuse to start** against a database without migration 10 (`verifySchema()` reports it pending), as it does today for 7 and 8 (F-30).
- **Applying it** is a deliberate, approved step by the team, never automatic (`server/README.md`, Migrations): `node --env-file=.env scripts/migrate.js --check` reports it pending (read-only); after a backup, `node --env-file=.env scripts/migrate.js --yes` with `MIGRATE_REMOTE_DATABASE=true` applies it. It adds one nullable column and one check constraint: no rewrite, no backfill, and every existing row stays as it is.
- **Rollback.** The change is additive: older code never reads the column and its progress inserts leave it NULL, which reads as not captured. Dropping the column would discard every capture, so keep it unless the team decides otherwise.
- **Migration numbers across branches.** This branch's 7 (`planning_email_imports`) and 8 (`planning_email_duplicate_review`) already share their numbers with `origin/feature/whatsapp-webhook`'s 7 and 8, which predates this sub-batch. The migrator refuses to start when a recorded version has a different name, so merging the two branches needs the team to renumber one side first. 10 was chosen so that this sub-batch adds no further collision. No teammate migration was changed.

#### Sub-batch 4D: weekly workload visibility (B012; F-07, F-47), 27 Dec 2026

**Status: implemented and verified locally. No database migration. No new Microsoft permissions, no Outlook or To Do writes, no live Microsoft sign-in, no external AI call. Railway was not accessed. GitHub Actions has not run these changes.**

**Approvals recorded on 27 Dec 2026**

- **Sub-batch 4C.1 is approved**, with its local verification results. **Migration 10 is approved for local development only.**
- **B016 is Fully implemented** (verified locally). Category B coverage after 4C.1: **8 Fully implemented, 2 Partial (B012, B014)**.
- The documented legacy-data limitations (LG1, LG2) are retained. Historical travel is not fabricated for older progress records.

**Mandatory pre-merge and deployment blocker: migration numbering**

- This branch's migrations 7 (`planning_email_imports`) and 8 (`planning_email_duplicate_review`) share their numbers with `origin/feature/whatsapp-webhook`'s 7 (`case_action_centre_v3_complete_crud`) and 8 (`whatsapp_persistent_conversation_routing`).
- The migrator refuses to start when a recorded version has a different name. A database migrated from one branch therefore cannot run the other.
- **Migration 10 does not resolve this.** It only avoids adding another collision.
- As instructed:
  - No teammate migration was renumbered, modified or reconciled.
  - The shared Railway database was not accessed or migrated.
- **The team must agree migration ordering and the applied migration history before either branch is merged or deployed.** See F-55 in §9.

**Root cause (reproduced before the fix)**

A probe was run against the code before 4D (`.cache/phase-3d2-batch4d/repro.mjs`):

| # | Observed before 4D | Required |
|---|---|---|
| R1 | A draft's summary had weekly totals only: no `days` | Committed, proposed, limit and remaining or excess for each day |
| R2 | 4B already names the day and excess when resolvable work exceeds the limit: "Tue 24 Nov: your committed work totals 300 minutes, 60 over your 240-minute daily limit…" | Reused, not duplicated (F-07 is partly resolved by 4B) |
| R3 | `GET /planning/availability` returned windows and commitments but no per-day workload. An accepted week had no workload view at all | The same per-day figures for accepted weeks (Q6) |
| R4 | A day at 300/240 from recorded work and Outlook alone produced no warning, and the weekly remaining read 900 minutes | The day shown 60 over. Weekly remaining never offsets an overloaded day |
| R5 | With temporary hours of 120 minutes and a 480-minute limit, one number served as both available and remaining capacity (120 and 120) | Limit, working time and free time kept apart |
| R6 | Recorded block time sat inside "Protected workload" (120) beside confirmed effort (60), with no explanation (F-47) | Recorded time and actual effort reported separately, with an explanation |

Evidence: `reproduction-before-fix.log`.

**What each figure means (§2 of the request)**

All figures are counted on the server, in minutes, for each Singapore day.

| Term | Field | Meaning |
|---|---|---|
| Daily limit | `limitMinutes` | The officer's configured limit. `null` on a non-working day. Temporary hours change working time, never the limit |
| Existing committed workload | `committedMinutes` | The **union** of bookings, accepted blocks, recorded work, reserved and recorded travel, the travel laid out before field visits, and Outlook busy time. It uses the planner's own `committedMinutes()`, the count the booking check and the 4B daily-limit conflict use, so overlaps count once |
| Recorded historical commitments | `recordedMinutes` | Recorded blocks and bookings at their **whole calendar duration** (Batch 2's time-based model) |
| Travel reservations | `travelMinutes`, of which `recordedTravelMinutes` | Live, reserved and captured travel (migration 10), or 4C's travel for legacy progress |
| Protected Outlook commitments | `outlookMinutes` | The officer's own busy time only, with no subjects or details |
| Bookings and accepted blocks | `bookedMinutes`, `plannedMinutes` | The rest of committed work. The five parts are attributed in that precedence and always sum to `committedMinutes` |
| Proposed additional workload | `proposedMinutes`, of which `proposedTravelMinutes` | What the open draft adds on top of committed work, with its own travel. Never counted as committed |
| Actual completed effort | `actualMinutes` | Confirmed effort recorded for blocks on that day. Reported beside recorded time, **never substituted for it** |
| Remaining capacity | `remainingMinutes`, `excessMinutes` | `max(0, limit − committed − proposed)`, and how far the day is over. Each day stands alone |
| Confirmed schedulable free time | `freeMinutes` | Confirmed free working time from now, after lunch, unavailable periods, meetings, commitments and the draft. `null` when Outlook could not be verified. It can be smaller than the remaining capacity, and the planner places at most the smaller of the two |
| Unscheduled duty effort | `summary.unscheduledMinutes` | Existing draft figure, shown in the review's details |

Period totals (`workloadTotals()`):

- `remainingMinutes` adds each working day's non-negative remaining minutes.
- `excessMinutes` and `overLimit[]` list excess day by day, so excess is never netted.
- `freeMinutes` is `null` if any working day is unverified.

**Implementation decisions**

1. **One server helper, no second engine.** `server/src/planningWorkload.js` computes each day from `buildAvailability()`, `committedMinutes()`, `freeIntervals()` and `travelLayout()`. It lays travel out exactly as 4B's daily-limit check does:
   - in confirmed free time;
   - or in unverified working time when Outlook is unknown, which the day then reports.
2. **Drafts.** `summarize()` adds `summary.days` and `summary.period`, stored with the draft. The planner's per-day placement limit equals the day's remaining capacity or free time, whichever is smaller (AC-4D-2, tested at the exact boundary).
3. **Accepted weeks (Q6).** The existing `GET /planning/availability` gains `workload: { days, period, outlookStatus, proposal }`. There is no new route or permission.
   - It covers whole Singapore days.
   - The officer's open draft's blocks in the period are overlaid as proposed, and `proposal` names that draft's id and revision.
   - The route is the officer's own: a colleague or manager sees only their own workload (tested).
4. **Actual effort by day.** `actualByDay()` groups confirmed effort by the Singapore date of its block. The draft's existing `periodCompletedMinutes` is now its sum, with the same value.
5. **Client formats only.**
   - `workload.js` formats the server's numbers and chooses a state; it counts nothing.
   - `NEAR_LIMIT = 0.85` is a presentation threshold, not an EMS rule.
   - Components (`DailyWorkload.jsx`): `DayLoad` (header), `DailyWorkloadTable` (review) and `WorkloadDetails` (inside the existing collapsed "Capacity and workload").
6. **Header.**
   - Shown only in the officer's own time-grid views (Work Week, Week, Day). Never in Team Calendar, Month or Agenda.
   - Reads "5h 30m / 8h", or "2h + 4h 20m / 6h 30m" with a draft, using the configured limit. There is a 3 px meter, with proposed time striped.
   - Over the limit: a warning icon, red text and a red meter. Approaching: amber. Non-working days read "Non-working", or "Non-working · 2h" when they hold work, with no meter. Unknown Outlook: a "?" marker and a dashed meter.
   - Words carry every state, so colour is never the only signal. The full sentence is in a visually hidden span and the tooltip.
   - A container query switches to a short form ("6h 20m", "30m over") in narrow columns. Extra detail ("30m over · Temporary hours") appears only where there is room (the Day view on desktop).
7. **Refresh.** The header refetches when the period, the calendar refresh counter, or the draft id or revision changes. That covers:
   - week navigation;
   - generating and regenerating;
   - editing a proposal;
   - accepting and discarding;
   - recording progress;
   - returning a block;
   - changing preferences or exceptions.

   While a reload for the same period is pending, the last figures stay.
8. **Review dialog.**
   - A compact "Daily workload" table: Day, Committed, Proposed, Limit, Remaining, with a Total row.
   - "Over the daily limit: Tue 29 Dec by 30m. Remaining capacity on other days doesn't offset it."
   - An Outlook-unverified note.
   - One line, "Committed and proposed times include travel before field visits", when any day has travel.
   - The live figures are used when they cover exactly the draft's days and revision; otherwise the figures stored with the draft. Drafts made before 4D keep the old rows.
9. **F-47 explanation, never per event:**
   - In "Capacity and workload": "Recorded work keeps its original calendar reservation. Actual effort determines how much of the duty remains unfinished. Travel before field visits also uses the daily limit."
   - In a day's tooltip and screen-reader text when the day has recorded work: "Recorded work keeps its calendar reservation; actual effort was 1h 45m."
   - In the progress dialog, when the outcome is partial or unfinished: "The block keeps its calendar time, which still counts toward that day's workload."
10. **Warnings (F-07).** 4B's named warnings are reused unchanged and nothing is duplicated.
    - 4B names only resolvable commitments. A day that is over only because of recorded work or Outlook therefore gets no warning, by 4B's design.
    - Its excess is shown in the header, the table and the "Over the daily limit" line.
11. **Outlook (§7).** The officer's own calendar is read through the existing on-behalf-of path, as the planner reads it, with no cross-mailbox access and no new permission.
    - Unknown or incomplete Outlook is shown as unverified, and free time as "Not confirmed", never as free.
    - B014 is not changed.

**Regression coverage (§9 of the request)**

| Case | Test |
|---|---|
| Empty day, non-working day, different limits, temporary hours | Pure 1; PostgreSQL d1 (limit changed to 420, temporary hours) |
| Partially used, exactly full, over the limit; weekly totals can't hide an overloaded day | Pure 2 (remaining 600, not the netted 540), AC-4D-2 boundary (exactly 100 placed, 101 refused); client table test |
| Recorded work with lower actual effort | Pure 3 (120 recorded, 60 actual); d1 (30 of 60 recorded: the hour and its travel still count) |
| Recorded fixed and flexible visits; migration-10 captured travel; legacy uncaptured travel | Pure 4; d1 (capture cleared to NULL: the 4C fallback gives the same leg) |
| Active and historical travel overlapping | Pure 5 (counted once; parts add up) |
| Outlook commitments, unknown Outlook | Pure 6; d3 (`freeMinutes` null when Outlook can't be trusted) |
| Lunch and unavailable periods | Pure 7; d1 |
| Work over midnight | Pure 8 |
| Split duties, carry-over, edit | Pure 9 (AC-4D-1/2) |
| Proposed field-visit travel | Pure 11 (added after mutation S8 survived) |
| Accepted vs proposed, edit, other week, discard, accept, release | d2 (live days deep-equal `summary.days`; accept turns proposed into planned; release returns the minutes) |
| Manager booking and cancellation, preference change, exceptions, week navigation, own data only | d1 |
| Actual effort on the block's Singapore day | d1, booking at 07:00 Singapore time (23:00 UTC the day before) (added after mutation S15 survived) |
| Over-limit day named with its excess | d3 (4B message "Tue 16 Feb: your committed work totals 300 minutes, 60 over your 240-minute daily limit.") |
| Displayed values agree with the backend | Pure 12 (committed equals the 4B daily-limit count); d2 (live view equals the stored summary); client tests use server-shaped data and only format it |
| Header, table, details, legacy drafts, live vs stored figures, progress-dialog note | `dailyWorkload.test.jsx` (10 tests) |
| My Plan mounts for an active officer and shows each day's workload | `teamCalendarWorkload.test.jsx` (added after the defect below) |

**Defects found during verification, fixed before this report**

| Defect | How found | Fix |
|---|---|---|
| **My Plan crashed on first render for every active officer.** `TeamCalendar` read `workload.error` while both the workload and the period were still empty | The screenshot harness: the real calendar rendered blank | Require a known period first. New mount test; with the old line it fails with the same `TypeError` (mutant m0) |
| Recorded travel was matched to its visit's end instead of its start, so legacy recorded legs were not marked recorded | Pure test 4 during development | Match on the visit start |
| At 390 px the review table broke "Remaining" mid-word and wrapped figures | Mobile screenshot | The table no longer inherits the review section's `overflow-wrap: anywhere`. A narrow layout tightens padding |
| Non-working day headers sat 3 px lower than working days | Desktop screenshot | Off days keep the meter's space |
| "Planned effort 480 min" beside "+9h 20m proposed" was unexplained (travel); "Temporary hours, 4h" read oddly | Screenshot review | The travel line under the table; "Working time 4h (temporary hours)" |

**Mutation checks** (`.cache/phase-3d2-batch4d/mutants/`; each mutant applied to one exact snippet, then restored and byte-compared)

| Side | Mutants | Result |
|---|---|---|
| Server (pure suites, and the guarded PostgreSQL suite where needed) | Remaining netted weekly; excess not computed; proposed counted as committed; actual effort replacing recorded duration; overlaps counted twice; free time claimed when Outlook is unknown (daily and weekly); leg matched to the visit end; proposed travel ignored; remaining ignoring the draft; temporary flag; recorded work not named; summary without days; accepted-week view ignoring the open draft; actual effort grouped by UTC date; workload read for another officer | **16/16 caught.** S8 (proposed travel) and S15 (UTC date) first survived and were caught after Pure 11 and the d1 07:00 booking were added |
| Client (PowerShell, the project's own Vitest) | Approaching state ignoring proposed work; small excess not shown as over; live figures for an older revision; table total netting excess; proposed shown as committed; recorded note dropped; meter overflowing; empty non-working days listed; live figures ignored; progress note for completed work; travel note without travel; unknown Outlook not marked; the first-render guard | **13/13 caught.** C1 and C7 first survived and were caught after precise assertions were added |

**Verification (actual results, all local)**

| Check | Result | Evidence (`.cache/phase-3d2-batch4d/`) |
|---|---|---|
| Reproduction before the fix | R1–R6 above | `reproduction-before-fix.log` |
| **Local CI-equivalent run** (CI variables, fresh disposable PostgreSQL 16 on `127.0.0.1:55432` through the Batch 1 guard) | **242/242 pass, 0 skipped** (4C.1's 227 plus 15 new: 12 pure tests and 3 PostgreSQL subtests). Run again on a new container after the last test was added. No connection string or password appears in the log | `ci-equivalent-run.log` |
| Default run (no database) | 153 tests: 149 pass, 0 fail, 4 skipped | `default-run.log` |
| PostgreSQL duties suite alone | 46/46 pass, 0 skipped | `duties-run3.log` |
| Relevant frontend tests (PowerShell) | 9 planning files, 49 tests pass (five consecutive runs). One earlier run launched from Bash reported 2 failures that did not reproduce in four reruns, including the same launch path, and whose detail was not captured | `client-planning-run*.log` |
| Full frontend (PowerShell) | <ul><li>236/238 pass. Every planning test passes.</li><li>The two failures are teammate-owned Case Action Centre tests in `caseCrud.test.jsx` that timed out at 5 s (5.08–5.36 s): "isolates drafts per contact…" and "refreshes new incoming messages…". Run alone, the same two time out again.</li><li>Neither imports a file 4D changed: every 4D client change is under `features/planning`. Timeouts were not changed.</li><li>The jsdom `NodeFilter is not defined` message is the pre-existing one, seen in every full run since Phase 3D.1. Android Studio and an emulator were running; they are not ours and were not stopped.</li></ul> | `client-full.log`, `client-cases-alone.log` |
| Client lint | Exit 0. 19 warnings, unchanged, none in planning files | `client-lint.log` |
| Server lint (the client's installed `oxlint` 1.92.0, run from `server/`) | Exit 0. 8 warnings, all pre-existing (at HEAD `9d3ee8d` or in teammate files), none in a 4D file | `server-lint.log` |
| Production build | Passes. TeamCalendar JS 443.50 kB (433.91 before 4D); planning chunk 1,080.94 kB, unchanged; planning CSS 43.65 kB | `client-build.log` |
| Visual check | A local synthetic harness renders the real My Plan calendar at 1280 px and in a 390 px frame. Every API answer comes from the server's own `buildAvailability()`, `generateSchedule()`, `dailyWorkload()`, `workloadTotals()` and `commitmentConflicts()` (`harness/gen-data.mjs`). The live draft days equal `summary.days`. No network, database, Microsoft Graph or sign-in was used | `screenshots/`, `harness/` |

**Screenshots** (`.cache/phase-3d2-batch4d/screenshots/`, each as `-desktop.png` and `-mobile.png`; synthetic officer, limit 6h 30m)

| Scene | Shows |
|---|---|
| `accepted` | Accepted week of 28 Dec: headers with the officer's limit, Tuesday over (warning icon, "7h / 6h 30m", red), New Year's Eve with temporary hours, New Year's Day unavailable ("0m / 6h 30m") |
| `proposed` | The same week with a weekly draft: "2h + 4h 20m / 6h 30m" with striped proposed meters. Wednesday is exactly full (390/390). Also `proposed-mobile-workweek.png`: the compact header in 390 px Work Week columns ("6h 20m", "30m over") |
| `review` | The review: the named 4B warning for Tuesday, the daily table, total remaining 12h 10m (not netted), the over-limit line, the travel line |
| `breakdown` | "Capacity and workload" expanded: the F-47 note, confirmed free time 7h 10m (less than the 12h 10m remaining), and each day by kind, including temporary hours and the unavailable day |
| `recorded` | This week (21–25 Dec): Wednesday "3h 45m / 6h 30m" = 2h recorded work + 1h 15m captured travel + 30m Outlook. Actual effort 1h 45m is in the tooltip |
| `over` | Tuesday in the Day view: "7h / 6h 30m · 30m over" |
| `nonworking` | The full Week view: Saturday "Non-working · 2h" (an Outlook event), Sunday "Non-working", aligned with the weekdays |
| `unknown` | Outlook incomplete: every header has the "?" marker and a dashed meter. Tuesday reads 5h 30m because the meeting could not be read, and no free time is claimed |

**Assumptions**

1. `NEAR_LIMIT = 0.85` is a presentation threshold for "approaching", not an EMS rule. An exactly full day shows as approaching with "0m" remaining.
2. Outlook is the officer's own calendar, read as the planner reads it. A failed or incomplete read is unknown, never free.
3. 4B's warnings are unchanged. A day over only from recorded work or Outlook is shown as over, without a named warning, because nothing in it can be resolved by the officer or manager.
4. Free time is counted from the current time: time already past is not free.
5. Batch 2's time-based accounting and the Q3 first-visit rule are unchanged. Both are still implementation assumptions pending EMS confirmation.

**Remaining limitations**

- **Booking travel in accepted weeks.** The live travel leg before a booking that is not yet recorded counts toward the day (as the planner and booking check count it), but is drawn as a card only when a draft is open (4A's presentation). In an accepted week it appears in the day's tooltip and in the review breakdown. Seen in the `accepted` and `over` screenshots (Tuesday 08:30–09:00). Not changed in 4D.
- **Touch screens.** The day tooltip is not shown on touch devices. The F-47 explanation is then visible in the progress dialog and the draft review; screen readers always get the full sentence.
- **Views.** Month and Agenda show no workload (AC-4D-6).
- **B014 unchanged.** Outlook overlaps are found only for the loaded period, with no live verification.
- **Legacy data.** LG1 and LG2 are retained. No historical travel is fabricated for older progress records.
- **Not run in GitHub Actions**, not run with a live Microsoft sign-in, and only synthetic data was used.

**Tooling notes (for transparency)**

- **Vitest download, now removed.** Earlier in this sub-batch, `npx vitest` was run from the wrong working directory. It downloaded vitest 5.1.2 into the npm cache (`%LOCALAPPDATA%\npm-cache\_npx\69c381f8ad94b576`, 48 MB).
  - It was removed.
  - `package.json` and the lock files are unchanged.
  - Every later client run used the project's own `client\node_modules\.bin\vitest.cmd` (5.1.0) from PowerShell, after a directory check.
- **Linter cache.** Early in this sub-batch, the server lint used `npx oxlint`, which reused an npm cache entry (`35625a6d79362d8c`, oxlint ^1.99.0) created in an earlier session on 26 Dec. The final server lint used the client's installed `oxlint` 1.92.0 instead.
- **Vite dependency cache.** The screenshot harness's first start rewrote Vite's generated dependency cache in `client/node_modules/.vite/deps`.
  - A client dev server that is not ours was running on port 5173 and may share that cache. Vite rebuilds it automatically; at worst a browser reload is needed.
  - The harness was then given its own cache directory. That server was not touched.

**Findings after 4D**

- **Resolved locally:** F-07 (each day's workload, remaining capacity and excess, for drafts and accepted weeks, with over-limit days named) and F-47 (recorded time and actual effort separated and explained).
- **Recorded:** F-55, the migration numbering blocker (§9).
- **Unchanged:** F-05, F-12, F-17, F-35, F-44.

**Proposed classification after 4D (awaiting approval)**

| Feature | Proposed | Reason |
|---|---|---|
| **B012** Weekly workload plan | **Fully implemented** (verified locally) | <ul><li>Every day of a daily or weekly draft, and of an accepted week, shows committed, proposed, limit and remaining or excess. The figures are counted by the planner's own rules and equal what generation, edits and acceptance enforce (AC-4D-1/2, boundary tested).</li><li>Recorded work, travel and Outlook time are separated and counted once (AC-4D-3).</li><li>An over-limit day is named and flagged in the warning, table and header, and weekly totals never offset it (AC-4D-4).</li><li>Unknown Outlook is shown as unverified, never as free (AC-4D-5).</li><li>The indicator appears only in own-plan time-grid views, is accessible, and leaves the header, Work Week default and "+ more" grouping unchanged (AC-4D-6). Screenshots at 1280 px and 390 px show no layout regression (AC-4D-7).</li></ul> |
| **B014** Meeting protection | **Partially implemented** (unchanged, as instructed) | Loaded-period Outlook coverage, no live verification |
| B011, B013, B015, B016, B017, B018, B019, B020 | Fully (unchanged) | Their regression tests pass |

If approved: **9 Fully implemented and 1 Partial (B014)**. Not all of Category B is complete.

**Changed files**

| File | Change |
|---|---|
| `server/src/planningWorkload.js` (new) | `dailyWorkload()`, `workloadTotals()`, `entriesWithin()` |
| `server/src/planningAvailability.js` | Days carry `temporary`; `recordedWork` names recorded blocks and bookings |
| `server/src/smartSchedule.js` | `summary.days` and `summary.period` |
| `server/src/dutyProgress.js` | `actualByDay()` |
| `server/src/scheduleWorkflow.js` | Per-day actual effort in the snapshot; `openDraftEntries()` |
| `server/src/dutyStore.js` | `workload` on `GET /planning/availability` |
| `client/src/features/planning/workload.js`, `DailyWorkload.jsx` (new) | Formatting and the three components |
| `client/src/features/planning/TeamCalendar.jsx` | Header indicator and workload loading |
| `client/src/features/planning/ScheduleDraftDialog.jsx` | Daily table and details in the review |
| `client/src/features/planning/DutyProgress.jsx` | One line on the block keeping its calendar time |
| `client/src/features/planning/planning.css` | Header indicator and table styles |
| Tests | `server/test/planningWorkload.test.js` (new, 12), `server/test/duties.test.js` (3 subtests), `client/src/features/planning/dailyWorkload.test.jsx` (new, 10), `teamCalendarWorkload.test.jsx` (new, 1) |
| Docs | This audit, `SMART_PLANNING_FEATURE_TRACKER.md`, `SMART_PLANNING_BATCH4_GAP_ANALYSIS.md`, `docs/smart-planning-database-tests.md` |

**Deployment notes**

- No migration, so nothing to apply for 4D.
- **F-55 (migration numbering) is a mandatory pre-merge and deployment blocker.** The team must agree ordering and applied history first. F-30 (Railway not migrated for 7, 8 and 10) is unchanged.

#### Sub-batch 4E: Outlook meeting protection and integration verification (B014), 27 Dec 2026

**Status: implemented and verified locally. Live Microsoft verification has not been done. A guarded runbook is ready (see "Live verification" below).**
- No database migration and no new Microsoft permissions.
- No Outlook or To Do writes, and no external AI call.
- Railway was not accessed. GitHub Actions has not run these changes.

**Approvals recorded on 27 Dec 2026**

- **Sub-batch 4D is approved**, with its local verification results. F-07 and F-47 are resolved locally.
- **B012 is Fully implemented** (verified locally). Category B coverage after 4D: **9 Fully implemented, 1 Partial (B014)**.
- These limitations are retained:
  - the migration collision F-55, a mandatory pre-merge and deployment blocker;
  - legacy travel records (LG1, LG2);
  - the teammate frontend regression failures;
  - incomplete live Microsoft verification.
- The 85% approaching-limit threshold is a UI convention only, not an EMS business rule.

**Workflow traced (§2 of the request)**

Sign-in uses MSAL with the delegated scopes that were already granted. Outlook is read in two places:

- **The officer's browser** reads `/me/calendarView` with Calendars.Read (`graph.js` `listEvents`) to draw meetings and to check accepted blocks (`useOutlookEvents.js`, `calendarEvents.js`).
- **The server** reads the same `/me/calendarView` through on-behalf-of (OBO) authentication (`planningOutlook.js`). It uses only `start, end, isAllDay, isCancelled, showAs`, in Singapore time. The read is only for the signed-in officer: `auth.officerId === officerId`, otherwise nothing is read. The server's reading is used for:
  - daily and weekly generation;
  - manual edits;
  - acceptance;
  - the workload figures.

Release and the conflict list use SyncAI data on the server and Outlook data in the browser, as designed in 4B. No route reads another person's mailbox. SyncAI has no Outlook write scope, so meetings cannot be edited or removed through it.

**Root causes found (reproduced by the new tests before each fix)**

| # | Finding | Effect |
|---|---|---|
| R1 | The server treated a zero-length timed event as an unreadable response | One reminder made the whole period unplannable, while the browser ignored it |
| R2 | The server treated a missing or unrecognised `showAs` as an unreadable response. The browser read it as `unknown`, which counts as busy (F-53) | Browser and server disagreed. Planning was blocked for the whole period instead of just that time |
| R3 | The browser forced every private event to busy. The server read a private "free" event as free | The browser flagged a conflict that the server never enforced |
| R4 | The browser accepted an all-day event whose boundaries were not midnight. The server rejects it as unreadable | Inconsistent interpretation of the same calendar |
| R5 | The post-acceptance check used only the blocks the category filter was showing | Filtering My Plan hid an Outlook conflict on a filtered-out block |
| R6 | The travel reserved before an accepted field visit was never checked against Outlook | A meeting during that travel went unnoticed |
| R7 | **Refresh Outlook** re-read Outlook but not the server's calendar, workload and conflicts | The workload and server conflicts stayed stale until the page was reloaded |
| R8 | The message area's auto grid column took the width of the longest unwrapped message | "Outlook data is incomplete…" ran past the right edge at 390 px |

Smaller corrections:
- Zero-length meetings no longer mark other events as overlapping.
- Blocks that have already ended are not reported.
- The title of a private event shows only its status, such as "Free" or "Busy", never its subject.

**Event interpretation (§4): the same on the server and in the browser, checked against one shared fixture**

| Graph data | Treatment |
|---|---|
| `busy`, `tentative`, `oof`, `workingElsewhere` | Busy: holds time. These are the existing policy (B014 tracker row); no new EMS policy was added |
| `unknown`, missing or unrecognised status | Busy, never free (F-53) |
| `free`, or `isCancelled: true` | Holds no time. A private free event is also free |
| All-day and multi-day all-day events | Busy for whole Singapore days, from midnight to midnight |
| Non-midnight all-day boundaries | Read is incomplete: no confirmed free time |
| Timed events over several days, or crossing Singapore midnight | Busy across each day they cover |
| Recurring occurrences and modified occurrences | Each occurrence is read at its own time, because `calendarView` expands series |
| Overlapping events | The union is counted once (the test shows 90 minutes, not 120) |
| Zero-length timed event | Holds no time, and the read stays complete |
| End before start, unsupported time zone, missing start | Read is incomplete: no confirmed free time |
| A later page cut off, a link outside `/me/calendarView`, or a non-list page | Read is incomplete: no confirmed free time |

Not changed:
- The server reads at most 12 pages of 100 events; the browser at most 12 pages of 50.
- Anything beyond those limits is reported as incomplete, never as free.

**Post-acceptance protection: what B014 requires and what was built (§3)**

B014 asks SyncAI to:
- never schedule over Outlook meetings;
- protect existing commitments;
- warn when commitments overlap, keeping their original times.

None of that requires watching Outlook while SyncAI is closed. **SyncAI checks Outlook only while My Plan is open**, for the period on screen. It does not monitor Outlook in the background, and this audit does not claim it does. Within that scope:

- **Every accepted duty in the loaded period is checked.** That covers every own unrecorded accepted block and its travel, and every own protected booking without progress, whatever the category filter shows. (R5, R6, K6–K9)
- **Navigation checks the new period.** Returning to My Plan remounts and reads again. Refresh Outlook reads Outlook and the server figures again. (R7, K10)
- **Meetings are tracked through each refresh.** A meeting added or moved into a block is named on the block. A removed, cancelled or free meeting clears the warning.
- **Stale reads and account changes are handled safely.**
  - An older read never replaces a newer one.
  - A read for another account or period is discarded.
  - Changing account never shows the previous account's events. (K11–K13)
- **Unknown, truncated or failed reads are never shown as free.**

Broader monitoring is not implemented. Each option below needs your decision:
- **Server check on each My Plan load.** On every load, the server would check all upcoming accepted blocks through OBO. This needs no new permission or service, but adds code and Graph reads.
- **Background monitoring.** A background service with stored refresh tokens (`offline_access`) or Graph change subscriptions would be a new architecture with a new permission.

**Draft and acceptance (§5): PostgreSQL subtests in `duties.test.js`, officers e1–e4**

- **e1: acceptance against a changed or unavailable Outlook.**
  - A meeting added, moved or removed after generation makes acceptance fail with `stale_schedule`, and the draft is unchanged.
  - Outlook unavailable gives `outlook_unverified`, with nothing accepted.
  - Once Outlook is back, the same draft is accepted.
- **e2: manual edits.**
  - An edit into a meeting gives `proposal_conflict` with clear suggestions, and the draft is unchanged.
  - An edit while Outlook is unverified gives `outlook_unverified`.
  - An edit into free time is accepted.
- **e3: an accepted block that a meeting now overlaps.**
  - The block keeps its time. Its workload is committed 90 = planned 60 + Outlook 30.
  - Releasing it gives 0 planned and 90 Outlook.
  - Replanning and accepting gives committed 150 = planned 60 + Outlook 90.
  - The result persists. A fixed booking cannot be released (`release_not_found`).
- **e4: Outlook requirements and the appointment-window workflow.**
  - A manager booking that requires Outlook gives `outlook_unverified`.
  - "Let the officer schedule it" (an appointment-window duty) gets no entries while Outlook is unknown.
  - With Outlook confirmed, it is planned inside the window, clear of the meeting, and accepted.

The deterministic engine is unchanged. Nothing moves, cancels, shortens or deletes an accepted duty.

**Conflict resolution and UI (§6, §7)**

- The 4B warnings and release are unchanged. A travel overlap is now named, for example: "Travel before Lift visit (Tue 29 Dec, 09:30–10:00) overlaps an Outlook meeting at 09:40–09:50."
- The remedy depends on the block:
  - a flexible block offers **Return to Unscheduled Tasks**;
  - a fixed appointment tells the officer to ask their manager.
- The message area now has a `minmax(0, 1fr)` column, so messages wrap at 390 px. This is a one-line CSS change.
- Everything else in the layout is unchanged:
  - the FullCalendar My Plan, the blue header and toolbar, and the Work Week default;
  - event styling and the 4D workload indicators;
  - the dialogs and the Unscheduled Tasks drawer.

**Regression coverage (§9)**

| Test | What it covers |
|---|---|
| `server/test/fixtures/outlook-graph-events.json` (new) | 25 synthetic Graph cases ("SYNCAI-TEST …"), each with its expected busy time, completeness and browser result. Read by both server and client tests |
| `server/test/planningOutlook.test.js` (new, 29) | One test per case. Multi-page reads with `$select` and the time-zone header, and overlap counted once. Paging cut short, links leaving `/me/calendarView` or carrying credentials, and non-list pages. 401, 403, 404, 503 and network failure, with nothing secret logged. Officer scoping |
| `client/src/features/planning/outlookInterpretation.test.js` (new, 28) | Each case through `listEvents` and `outlookCheck`, with the exact interval checked ±30 minutes. Multi-page reads. Private events. Zero-length events |
| `client/src/features/planning/outlookProtection.test.js` (new, 4) | Which commitments are checked, travel-leg conflicts, clearing, the manager remedy, travel already past |
| `client/src/features/planning/useOutlookEvents.test.jsx` (new, 5) | Stale periods, refresh adding and removing events, late responses, account switches, truncation and errors, hidden views |
| `client/src/features/planning/teamCalendarOutlook.test.jsx` (new, 2) | Conflicts on blocks the category filter hides; Refresh Outlook reloads the server figures and clears removed meetings |
| `server/test/duties.test.js` (4 subtests) | e1–e4 above |

**Mutation checks**

**Server: 12/12 killed.** Sources were restored byte for byte, checked with SHA-1.

| Mutant | Change |
|---|---|
| S1 | Zero-length event makes the read incomplete |
| S2 | Unrecognised status makes the read incomplete |
| S3 | Unrecognised status read as free |
| S4 | Zero-length all-day event accepted |
| S5 | Cancelled meeting counted |
| S6 | Free event counted |
| S7 | Paging may leave the officer's calendar |
| S8 | Page limit treated as complete |
| S9 | A colleague's calendar read |
| S10 | Acceptance ignores changed inputs |
| S11 | Draft fingerprint ignores Outlook commitments |
| S12 | Planner ignores Outlook busy time |

**Client: 13/13 killed.** Sources were restored, checked with SHA-1. K11–K13 were run again after the last test change, and were killed again.

| Mutant | Change |
|---|---|
| K1 | Private event forced busy |
| K2 | Non-midnight all-day event accepted |
| K3–K5 | Zero-length meeting treated as a conflict or overlap |
| K6 | Travel before a visit not checked |
| K7 | Travel already over still flagged |
| K8 | Recorded blocks checked |
| K9 | Category filter hides conflicts |
| K10 | Refresh Outlook leaves server figures stale |
| K11 | Result shown for another account or period |
| K12 | Late response replaces a newer one |
| K13 | Account left out of the request key |

**Verification (actual results, all local)**

Evidence for every row is in `.cache/phase-3d2-batch4e/`.

| Check | Result | Evidence |
|---|---|---|
| **Local CI-equivalent run.** CI variables, a fresh disposable PostgreSQL 16 on `127.0.0.1:55432`, through the Batch 1 guard | **275/275 pass, 0 skipped** (4D's 242, plus 29 Outlook reader tests and 4 PostgreSQL subtests). No connection string or password appears in the log | `ci-equivalent-run.log` |
| Default run, no database | 182 tests: 178 pass, 0 fail, 4 skipped | `default-run.log` |
| PostgreSQL duties suite alone | 50/50 pass. The first run stopped on a `SyntaxError`: two helpers in my new block reused existing names. The log was kept, the helpers were renamed, and the suite was run again | `duties-run1.log`, `duties-run2.log` |
| Planning and Graph frontend (PowerShell) | 16 files, 152/152 pass | `client-planning-run.log` |
| Full frontend (PowerShell) | 275/277 pass; every planning test passes. The 2 failures are the same teammate-owned `caseCrud.test.jsx` tests that time out at about 5 s in 4D, with the same `NodeFilter` message. No timeout was changed | `client-full.log` |
| Client lint | Exit 0. 19 warnings, unchanged, none in planning or Graph files | `client-lint.log` |
| Server lint | Exit 0. 8 warnings, all pre-existing | `server-lint.log` |
| Production build | Passes. TeamCalendar JS is 444.22 kB (443.50 kB after 4D); the planning chunk is 1,081.01 kB; planning CSS is 43.68 kB | `client-build.log` |
| Visual check | The 4D synthetic harness, with an isolated Vite cache on port 5303, renders the real My Plan. Its data comes from the server's own code. No network, database, Graph or sign-in was used. The harness server was stopped afterwards; the user's development servers were not touched | `screenshots/`, `harness/` |

**Screenshots** (`.cache/phase-3d2-batch4e/screenshots/`, each saved as `-desktop.png` at 1280 px and `-mobile.png` at 390 px)

| Scene | Shows |
|---|---|
| `meeting` | Two meetings added after acceptance. Each conflict is named and its block marked: the feedback block, and the travel before the hydrant visit. "Nothing has been moved" |
| `meeting-travel` | The travel card and the visit are both marked |
| `meeting-private` | A private free reminder is titled "Free", with no subject. There is no conflict, and Thursday's workload is unchanged at 1h |
| `unknown` | The incomplete-Outlook warning now wraps inside 390 px |
| `accepted` | The accepted week with no meeting changes; unchanged from 4D |

**Live verification (§8): not done; runbook prepared**

**Finding:** `server/.env` points `DATABASE_URL` at the **shared Railway database** (secret values were not read or printed), and the browser's `/api` proxy goes to port 3000. An API started normally from `server/` would therefore write synthetic duties into Railway, which this batch forbids, so no live check was attempted through it. *(Corrected on 28 Dec 2026: the process then on port 3000 (PID 5508) was not a normal API. It was the email-import pilot test server from 22–23 Dec, whose second env file switches it to a local database on `127.0.0.1:56432`, so it did not use Railway. The guarded launcher is needed all the same, because port 3000 must belong to the live-check API on `syncai_live`.)*

A guarded route is prepared in `.cache/phase-3d2-batch4e/live/` (git-ignored):

- **`start-live-api.ps1`**
  - It refuses to start while port 3000 is busy, or if the local container is missing.
  - It starts the API with `DATABASE_URL` pointed at `syncai_live` on the local disposable container. Node's `--env-file` never overrides values already in the environment, so `server/.env` is neither used for these settings nor changed.
  - It was meant to blank the AI, email-intake and WhatsApp settings for that process. *(Corrected on 28 Dec 2026: it did not. In PowerShell, `$env:NAME = ''` removes the variable, so Node loaded those values from `server/.env`. Fixed in 4E.1 by `live-api.mjs`; see 4E.1 §3.)*
  - The API must print `Database: local`.
- **`seed-live.mjs`**
  - It refuses any database other than `127.0.0.1:55432/syncai_live`, and refuses to run twice.
  - It activates the one signed-in account as an officer.
  - It adds a seeded local manager, named as **not Microsoft-verified**, and four synthetic duties, including an appointment-window duty.
  - It was dry-run against a scratch `syncai_live` with a placeholder account, which was then dropped.
- **`RUNBOOK.md`** covers:
  - sign-in;
  - Outlook events in My Plan;
  - daily and weekly scheduling around meetings;
  - a new meeting invalidating a draft;
  - a new meeting overlapping an accepted duty;
  - the named conflict after refresh;
  - return to backlog;
  - a conflict-free replacement;
  - workload;
  - persistence;
  - the officer side of the appointment-window workflow;
  - evidence E1–E11, with no tokens, `.env` values or HAR files.

The manager side of that workflow is verified locally only (e4). A seeded manager is not a live Microsoft manager.

**Remaining B014 gaps**

1. **Live evidence E1–E11 is outstanding.** This is the only blocker to proposing Fully.
2. **Checking is limited to the loaded period while My Plan is open.** There is no background monitoring; the options above need your decision. In my reading B014 does not require it.
3. **Manager bookings cannot verify another officer's Outlook.** This is a documented policy (Q2), not a defect.
4. **Travel before an unrecorded fixed booking is not checked against Outlook in accepted weeks.** The browser receives those legs only while a draft is open, the same 4A presentation noted in 4D. *(Resolved locally in Sub-batch 4E.1: the calendar listing now returns those legs, and they are drawn and checked outside a draft.)*
5. **Tentative and working-elsewhere count as busy**, under the existing policy. EMS may decide otherwise; no new policy was invented. Out-of-hours meetings (F-05) are unchanged.

**Proposed classification after 4E (awaiting approval)**

| Feature | Proposed | Reason |
|---|---|---|
| **B014** Meeting protection | **Partially implemented** (pending live evidence) | The functional gaps found in 4E (R1–R8) are fixed and verified locally. Live end-to-end evidence with your Microsoft account has not been collected. Fully would be proposed only after E1–E11 match the runbook, and only if you accept loaded-period checking as meeting B014 |
| B011–B013, B015–B020 | Fully (unchanged) | Their regression tests pass |

Category B stays at **9 Fully implemented and 1 Partial (B014)**. Not all of Category B is complete.

**Changed files**

| File | Change |
|---|---|
| `server/src/planningOutlook.js` | Interprets events exactly as the browser does: zero-length events hold no time, and an unknown or missing status counts as busy (R1, R2) |
| `client/src/lib/graph.js` | A private event keeps its `showAs`; non-midnight all-day events are unreadable (R3, R4) |
| `client/src/features/planning/calendarEvents.js` | `ownCommitments()`; travel legs checked; zero-length and past entries ignored; private titles (R5, R6) |
| `client/src/features/planning/TeamCalendar.jsx` | Checks all own commitments, not only filtered ones; Refresh Outlook reloads the server figures (R5, R7) |
| `client/src/features/planning/planning.css` | `minmax(0, 1fr)` message column (R8) |
| Tests | The fixture and the six test files above |
| Docs | This audit, `SMART_PLANNING_FEATURE_TRACKER.md`, `SMART_PLANNING_BATCH4_GAP_ANALYSIS.md`, `docs/smart-planning-database-tests.md` |

**Deployment notes**

- There is no migration in 4E, so nothing needs to be applied.
- F-55 is still a mandatory pre-merge and deployment blocker. F-30 is unchanged.

#### Sub-batch 4E.1: travel before accepted fixed bookings (B014), 28 Dec 2026

**Status: implemented and verified locally. Live Microsoft verification is still outstanding, and the runbook is updated.**
- No database migration and no new Microsoft permissions.
- No Outlook or To Do writes, and no external AI call.
- Railway was not accessed. GitHub Actions has not run these changes.

**Approvals recorded on 28 Dec 2026**

- **Sub-batch 4E is approved**, with its local implementation and verification results.
- B014 stays Partial. Category B stays at **9 Fully implemented, 1 Partial**.
- These decisions are approved:
  - Outlook is checked while My Plan is open, provided this meets the original B014 requirement.
  - Checking the currently loaded planning period is acceptable.
  - There is no background monitoring service.
  - There are no persistent Microsoft tokens and no additional Microsoft permissions.
  - The existing tentative and working-elsewhere policies are retained.
  - There is no cross-mailbox access.
- Live verification was not accepted as the only remaining gap. The travel before an accepted, unrecorded fixed booking was not checked against Outlook outside a draft, and this sub-batch closes that gap.

**Root cause**

The authoritative workload (`dailyWorkload`) lays out the travel before every booking with the planner's own `travelLayout`. The browser, however, received travel only from two sources:
- the accepted blocks' own legs (`accepted[].travel`);
- the recorded-travel listing (`recordedTravel`), which lays out the same legs from SyncAI data but then kept only those into recorded visits.

The legs into unrecorded bookings were computed and discarded. The browser saw them only in a draft's `summary.fixedTravel`, so with no draft open they were neither drawn nor checked. The reproduction is `.cache/phase-3d2-batch4e1/reproduction-before-fix.log`: both new database subtests fail on the missing field, and the other 49 pass.

**Fix: reuse, no new rules**

- **Server.** `dutyStore.js` renames `recordedTravel()` to `visitTravel()`. It lays the officer's own legs out once, exactly as before, from SyncAI data, and returns two lists:
  - `recorded`, which is unchanged;
  - `booked`: the legs into the officer's own unrecorded field-visit bookings, matched by booking and start time.

  The calendar listing (`GET /planning/calendar`) returns both lists, as `recordedTravel` and `bookingTravel`. Nothing new is counted. The workload, generation, edits, acceptance and booking checks are unchanged.
- **Browser** (`calendarEvents.js`, `TeamCalendar.jsx`):
  - **Display.** The legs are drawn as the existing "Protected" travel cards, together with their booking.
  - **Duplicates.** While a draft is open, `fixedTravelShown()` draws the draft's own layout on the days the draft covers, and the accepted layout only on other days. A draft covers its day, or Monday to Sunday of its week, by Singapore date. The event map also drops a repeated id.
  - **Conflict check.** `ownCommitments()` attaches each booking's leg to the booking for the Outlook check, whatever the category filter shows. A meeting during that travel is named as "Travel before <booking> (<day, time>) overlaps an Outlook meeting at <time>." It marks both cards and leaves the remedy to the manager ("Ask your manager to move or reassign <booking>"). The officer gets no Return action, and travel cards and bookings cannot be dragged.
- **Also fixed: a 4E wording bug.** A leg that an accepted block holds into a later booking was named after the block. It is now named after the booking it leads to.
- **Preserved:**
  - Recorded and migration-10 travel stays recorded travel, with its own styling.
  - Unknown, incomplete or removed Outlook confirms no conflict.
  - Only the signed-in officer's own legs are listed: the manager and colleagues get none.

**Regression coverage**

| Requirement (§2 of the request) | Test |
|---|---|
| Outlook overlapping travel before an accepted fixed booking, without a draft | `outlookProtection.test.js` (message, marks, manager remedy); `teamCalendarOutlook.test.jsx` (the travel card drawn with no draft; a meeting added, then Refresh Outlook; the named warning, with no Return) |
| Outlook overlapping the appointment itself | `outlookProtection.test.js`: named once, on the appointment |
| Travel hidden by a category filter | `teamCalendarOutlook.test.jsx`: the card is hidden and the warning stays |
| Unknown Outlook availability | `outlookProtection.test.js`: unknown status, an incomplete read, a removed meeting and travel already past give no conflict |
| First or only field-visit travel; same-location visits without travel | `duties.test.js` 4E.1 (g1): the first visit gets 30 min, the next visit at the same site none, and another site 30 min |
| Recorded fixed-appointment travel; historical travel from migration 10 | g1: recording moves the leg to `recordedTravel` with its capture. With the capture cleared (legacy progress), the leg is still recorded only. Never listed twice |
| Accepted versus proposed travel | g2: an open draft adds nothing to the listing. After acceptance, the leg into the booking is held by the accepted block and is not listed again. `outlookProtection.test.js`: draft and accepted layouts are never both drawn |
| No duplicate workload accounting | g1 and g2: the listed legs equal the workload's travel minutes (60, counted once), before and after recording |
| Refresh and calendar navigation | `teamCalendarOutlook.test.jsx`: Refresh Outlook reloads the listing. g1: a day or week listing has only its own legs |
| Authorisation | g1: the manager and a colleague get no `bookingTravel` |

**Mutation checks**

**Server: 4/4 killed.** The source was restored and checked with SHA-1. S1 and S4 first survived. The legacy-progress assertion was added, and both were then killed.

| Mutant | Change |
|---|---|
| S1 | Recorded bookings listed |
| S2 | Booking travel omitted |
| S3 | Booking travel listed as recorded |
| S4 | Every laid-out leg listed |

**Client: 10/10 killed.** Sources were restored and checked with SHA-1.

| Mutant | Change |
|---|---|
| K1 | Booking travel drawn only inside a draft |
| K2 | Booking travel not checked |
| K3 | Booking travel matched by booking only |
| K4 | Draft and accepted layouts both drawn |
| K5 | Accepted layout dropped during a draft |
| K6 | Draft days read as UTC dates |
| K7 | Draft week starting on Sunday |
| K8 | Only filtered travel checked |
| K9 | Old wording |
| K10 | Recorded bookings checked |

**Verification (actual results, all local)**

Evidence for every row is in `.cache/phase-3d2-batch4e1/`.

| Check | Result | Evidence |
|---|---|---|
| **Local CI-equivalent run.** A separate fresh PostgreSQL 16 container on `127.0.0.1:55433`, removed afterwards, so the kept live-check container was not touched | **277/277 pass, 0 skipped** (4E's 275 plus 2 subtests). No connection string or password appears in the log | `ci-equivalent-run.log` (`ci-equivalent-run1.log` is the run before the legacy assertion, also 277/277) |
| Default run, no database | 182 tests: 178 pass, 0 fail, 4 skipped | `default-run.log` |
| PostgreSQL duties suite | Before the fix: 49 pass, 2 new tests fail (reproduction). After the fix: 52/52 | `reproduction-before-fix.log`, `duties-run1.log`, `duties-run2.log` |
| Planning and Graph frontend (PowerShell) | 16 files, 157/157 (4E's 152 plus 5) | `client-planning-run.log` |
| Full frontend (PowerShell) | **282/282 pass.** The teammate `caseCrud.test.jsx` timeouts did not occur in this run | `client-full.log` |
| Client lint / server lint | Exit 0. 19 and 8 warnings, unchanged, none in a 4E.1 file | `client-lint.log`, `server-lint.log` |
| Production build | Passes. TeamCalendar JS 444.75 kB (444.22 after 4E); planning chunk 1,081.01 kB; planning CSS 43.68 kB | `client-build.log` |
| Visual check | The 4E harness, copied with an isolated Vite cache on port 5304, junction removed and server stopped afterwards. `bookingTravel` is generated with the server's own `buildAvailability()` and `travelLayout()`, as `visitTravel()` lays it out | `screenshots/`, `harness/` |

**Screenshots** (`.cache/phase-3d2-batch4e1/screenshots/`, each `-desktop.png` at 1280 px and `-mobile.png` at 390 px)

| Scene | Shows |
|---|---|
| `booking-travel`, `booking-travel-day` | No draft open:<ul><li>the "Travel · 30 min" card (08:30–09:00) before the accepted lift inspection booking;</li><li>both marked;</li><li>"Travel before Lift lobby inspection, Block 118 (Tue 29 Dec, 08:30–09:00) overlaps an Outlook meeting at 08:40–08:50. Ask your manager to move or reassign Lift lobby inspection, Block 118."</li></ul>The meeting's title is not in the warning |
| `accepted` | The same week with no meeting: the booking travel card now appears outside a draft. Tuesday reads "7h / 6h 30m", the travel the workload counts |
| `proposed` | A weekly draft is open: Tuesday still shows one travel card, the draft's own, with no duplicate |

*(Corrected on 29 Dec 2026: the `booking-travel` capture also shows the "+1 more" overlap pill on the travel card cut in half, and this review missed it. The user then saw it live in E13. It is fixed in "My Plan UI fixes" below.)*

**New finding F-56 (pre-existing engine behaviour, found during 4E.1, not fixed)**

When an Outlook meeting overlaps part of the travel before a booking, the planner's `travelLayout` cannot fit the leg in confirmed free time. It reports a protected conflict, and the draft warns ("There isn't enough free working time for the 45-minute travel buffer…"). The rest of that travel, however, is then treated as free:
- generation can place work in it;
- the 4D workload counts it as 0.

Probe `.cache/phase-3d2-batch4e1/probes/booking-travel-capacity.mjs` (pure, synthetic):
- **No meeting:** a 30-minute task allowed only inside the 45-minute travel is not placed; the workload counts 45 minutes of travel.
- **A 15-minute meeting over the start of that travel:** the task is placed at 09:30–10:00, inside the travel. The workload counts travel 0 and committed 75 instead of 105.

The harness shows the same effect: Tuesday reads 6h 40m instead of 7h. This affects B014 ("protect existing commitments") and B016 (travel buffers) under an Outlook conflict.

Fixing it changes the shared travel and capacity rules used by generation, edits, acceptance, booking checks, conflicts and workload. That is an engine change, so it is **not implemented and needs approval**. The likely fix keeps a conflicting leg reserved as travel while still naming the conflict.

**Proposed classification after 4E.1 (awaiting approval)**

| Feature | Proposed | Reason |
|---|---|---|
| **B014** Meeting protection | **Partially implemented** | The travel before accepted bookings is now shown and checked (locally verified). Still outstanding:<ul><li>live evidence (E1–E14);</li><li>F-56, if it is to be fixed rather than documented.</li></ul> |
| **B016** Field-visit travel buffers | Fully (approved), **with F-56 flagged for decision** | A meeting that overlaps a booking's travel releases the rest of it for planning. Either fix F-56, or record it as a documented limitation |
| Others | Unchanged | Their regression tests pass |

Category B: **9 Fully, 1 Partial (B014)**. Not all of Category B is complete.

**Changed files**

| File | Change |
|---|---|
| `server/src/dutyStore.js` | `visitTravel()` returns recorded and booked legs; the calendar listing gains `bookingTravel` |
| `client/src/features/planning/calendarEvents.js` | `ownCommitments({ bookingTravel })`, `fixedTravelShown()`, the leg named by its destination |
| `client/src/features/planning/TeamCalendar.jsx` | Draws and checks `bookingTravel` |
| Tests | `server/test/duties.test.js` (2 subtests), `client/src/features/planning/outlookProtection.test.js` (+4), `teamCalendarOutlook.test.jsx` (+1) |
| Docs | This audit, the tracker, the gap analysis, `docs/smart-planning-database-tests.md` |

**Live verification preparation (§3)**

Everything is in `.cache/phase-3d2-batch4e/live/`; the container `syncai-batch4e-pg` is kept.
- **`check-target.mjs` (new).** It resolves the database as the API does, using the server's own `dbTarget.js`. It refuses:
  - today's `server/.env`, because it points at Railway;
  - a local but wrong database.

  It accepts only `127.0.0.1:55432/syncai_live`, and prints no secret or remote host.
- **`start-live-api.ps1`.** It runs that check, and refuses when:
  - port 3000 is busy;
  - `VITE_API_BASE_URL` is set;
  - the container is missing.

  It prints the API's process ID. Its pre-flight steps were dry-run with the port check moved off 3000, and it was refused for real while the user's API held port 3000.
- **`live-api.mjs` (new, 28 Dec 2026).** The launcher now starts the API through this wrapper.
  - **The defect it fixes.** The launcher's `$env:GROQ_API_KEY = ''` and `$env:EMAIL_INTAKE_SECRET = ''` remove those variables in PowerShell rather than emptying them, so `--env-file-if-exists=.env` loaded them from `server/.env`.
  - **What it does.** After `server/.env` loads, it removes the Groq key and the email-intake and WhatsApp settings. It sets `WHATSAPP_ENABLED=false`, forces the `syncai_live` URL, runs `check-target.mjs` again in the API process, and then imports `server/src/index.js`. The Outlook sign-in settings (`ENTRA_CLIENT_ID`, `ENTRA_PLANNING_CLIENT_SECRET`) stay, because the API needs them to read the signed-in officer's own calendar.
  - **Dry run.** On port 3999, with the user's API left on 3000: it printed the switch-off line, the database check, `Database: local (127.0.0.1), migrated` and `GROQ_API_KEY is not set`, and `/api/health` returned `ok`. It was then stopped by its own process ID.
  - **Exposure.** The user's first live API (process 43128, started with the old launcher) had the Groq key loaded, but sent nothing. Every AI request starts from a button (`PlanningAdvice`, `EmailTaskAdvice`) or from Ask SyncAI, and the live database had no users. The duty and email advisers accept only approved synthetic fixtures. The draft reviewer sends only opaque signals (`duty-1`, `slot`).
- **`syncai_live` database.** Migrated (1–8 and 10) and checked with `verifySchema`; it has no users.
- **`seed-live.mjs`.** It adds an accepted field-visit booking on Thursday, so the listing returns its 30-minute travel. A dry run confirmed it; the database was then reset.
- **`RUNBOOK.md`.** Covers the week of 4 Jan 2027, the checks above, and steps 12–14 for the booking travel.

#### Live Microsoft verification (B014), 29 Dec 2026: completed

Run by the user in their own browser, against the local API on `syncai_live`. No Railway, no AI service, no email intake, no WhatsApp: every start printed `GROQ_API_KEY is not set`.

**Account**
- **The school account could not be used for Outlook.** Its tenant requires administrator approval before any app may read calendars, so **Connect Outlook** was refused. Sign-in itself worked (SyncAI API and profile only). The consent page's "Request approval" was not used, so no request went to the school's administrators.
- **The check used the user's own personal Microsoft account instead.** SyncAI's sign-in accepts personal accounts. `syncai_live` was dropped and recreated, which removed the school account's row and its seeded data. The API migrated it on start (1–8 and 10), and the personal account was seeded as the only officer. Only its calendar was read, through **Calendars.Read**, and only synthetic `SYNCAI-TEST` meetings were created in it.
- **The manager was seeded locally and is not Microsoft-verified.** It is not presented as a live Microsoft manager.

**Results** (from the user's screenshots, plus read-only queries of `syncai_live`)

| Step | Result |
|---|---|
| E1 Sign-in | Pass: Team member, Work Week, Unscheduled Tasks 4 |
| E2 Outlook in My Plan | Pass. "Outlook loaded". Meetings A (Mon 10:00–11:00) and E (Wed 09:00–11:00) are shown, and Tuesday's header counts B's 1h 30m. The Thursday booking at 10:00–11:00 has "Travel · 30 min" at 09:30–10:00 with **no draft open** (the 4E.1 fix). Thursday reads 1h 30m: the travel is counted once |
| E3a and E3b Daily and weekly scheduling | Pass. Day: nothing proposed during Meeting A. Week: nothing proposed during A, B, E or the booking and its travel. The appointment-window duty is at Wed 11:00–12:00, inside its window and after E |
| E4a A new meeting invalidates the draft | Pass. With Meeting C at Mon 11:00–11:45, acceptance was refused: "Duty progress, tasks, preferences, commitments or time have changed. Regenerate before accepting." The regenerated draft moved Feedback follow-up to 11:45–12:30 |
| E4b Accept | Pass. "Schedule accepted." Mon 5h, Wed 3h, Unscheduled 0 |
| E6 Named conflict after refresh | Pass. With Meeting D at Mon 13:45–14:15: "SYNCAI-TEST 4E Pump room inspection (Mon 4 Jan, 13:30–14:30) overlaps an Outlook meeting at 13:45–14:15. Return SYNCAI-TEST 4E Pump room inspection to Unscheduled Tasks to plan it again." "Nothing has been moved." The meeting's title is not shown. Whether the warning stays after moving to the next week and back was not reported |
| E7 Return | Pass. History records `officer_release` for Mon 13:30–14:30, and the warning cleared |
| E8 and E9 Replan and workload | Pass. The duty was replanned at Mon 14:15–15:15 (database) and accepted with no warning. Mon reads 5h 30m: D's 30 minutes now count separately |
| E10a and E10b Persistence | Pass. After F5 nothing changed. With D deleted and Outlook refreshed: Mon 5h, no warning |
| E11 Appointment window | Pass. Accepted at Wed 11:00–12:00 |
| E12 Booking travel shown, not draggable | Pass. No draft open; the user confirmed neither card can be dragged |
| E13 Meeting during the travel | Pass. With Meeting F at Thu 09:40–09:50, the travel card and the booking are both marked, and "1 scheduling conflict with your availability. Nothing has been moved." Thursday reads 1h 10m: **F-56 confirmed live**. The first run showed the "+1" overlap pill cut off and shifted. After the fix (below), the user's screenshot shows it whole inside the travel card. The user then reported the expanded wording, a still pill and the dark theme as "all good"; no screenshots of those three were sent |
| E14 Filtered out, still checked | Pass. With a filter, the booking and its travel are hidden, the warning stays, and Meeting F shows as an Outlook event. With the filter cleared and F deleted, there is no warning and Thursday reads 1h 30m |

**Restore.** The user is to stop the live API and delete the `SYNCAI-TEST` meetings. The container `syncai-batch4e-pg` is kept until the user approves its removal.

**Proposed classification:** B014 **Fully implemented** (verified locally and live with a personal Microsoft account), giving Category B ten Fully implemented. This awaits the user's approval. Caveats on record:
- an EMS tenant may, like the school's, require administrator consent for **Calendars.Read** before deployment;
- the manager side is verified locally only;
- F-56 stays open as a documented limitation unless the user asks for it to be fixed.

**Approved on 29 Dec 2026** by the user: Sub-batches 4E and 4E.1, these live results and the UI fixes below. B014 is **Fully implemented for the verified personal Microsoft account workflow**. All ten Category B features are recorded as functionally implemented, with the documented limitations and deployment blockers retained. Not verified, and not to be presented as verified: the school or EMS Microsoft tenant, and a live Microsoft manager sign-in. The user then asked for F-56 to be investigated before A001 (below).

#### My Plan UI fixes: overlap pill and dark theme (F-26), 29 Dec 2026

Requested by the user during the live check: "the ui for e13 needs to be improved the +1 is jumping", and the dark-mode My Plan issue (F-26). There is no server change, no migration, and no change to teammates' files.

**Overlap pill ("+1 more")**
- **Root cause, measured in headless Edge.** FullCalendar gives the pill only the hidden events' height. A 10-minute meeting is 15 px tall, which is shorter than the pill.
  - The pill was shrunk to 12 px of its 20 px and clipped (`overflow: hidden`).
  - FullCalendar's utility class `fc-vH` (`position: sticky !important; top: 0 !important`) made it sticky, so it could shift.
  - It also ended 3 px past the card's edge (537 against 534).
- **Fix.** One rule in `planning.css`, for the week and day views only: `.planning-calendar-grid[data-view^="timeGrid"] .planning-more-events > div { position: relative !important; flex-shrink: 0; margin-inline-end: 4px; }`. The pill keeps its own height where the hidden event starts, stays put, and ends inside the card (533 against 534). Month view and the "+ more" grouping are unchanged.

**Dark theme (F-26)**
- **Root cause.** About 45 hard-coded colours in `planning.css` do not follow the theme. In dark mode they gave:
  - a light page around the calendar;
  - a dark-blue period heading on dark;
  - light segment and Outlook-status pills with light text;
  - a white "today" column;
  - bright grid lines;
  - glaring pastel cards.
- **Fix.** A dark-theme section at the end of `planning.css`. Every light rule is unchanged.
  - The app records the theme it resolves (light, dark, or the system setting) as the root element's `color-scheme` (`lib/preferences.jsx`, a teammate's file, not changed). The dark rules key on `:root[style*="color-scheme: dark"]`.
  - Every dark value is a Fluent token, as in Case Action Centre.
  - Cards keep their accents. Their fill becomes `color-mix(in srgb, accent 24%, colorNeutralBackground1)`, with light text.
- **Light theme unchanged.** Before and after were captured with the same clock and compared pixel by pixel:
  - all 7 mobile captures and the review dialog are identical;
  - the 6 other desktop captures differ only where overlap pills sit.
- **My tasks: the To Do duplicates panel, approved by the user.** `MicrosoftToDo.css:133, 145` get two dark rules keyed the same way. Light is unchanged at 4.43:1 and 5.56:1 on white. Contrast on the dark card (#292929):

  | Element | Before | Token | After |
  |---|---|---|---|
  | Icon | 3.28:1 | `colorPaletteMarigoldForeground1` | 9.02:1 |
  | Duplicate-AI label | 2.62:1, the F-26 figure | `colorPalettePurpleForeground2` | 7.44:1 |

  This panel needs Microsoft To Do data, so the harness does not render it. It is checked by the stylesheet test and in the built CSS.

**Verification** (evidence in `.cache/phase-3d2-myplan-ui/`)

| Check | Result |
|---|---|
| New `planningTheme.test.js` | 5/5 across both stylesheets. Every fixed light colour has a dark value for the same selector and property, except two theme-neutral ones; dark values use tokens only; the pill rule overrides sticky and does not shrink |
| Its mutations (`mutants/mutants.log`) | 8/8 caught, and the control passed. The mutations:<ul><li>a dark rule removed;</li><li>a dark literal;</li><li>the pill made sticky again;</li><li>the original stylesheet;</li><li>a new light colour with no dark value;</li><li>the dark page background removed;</li><li>the To Do AI label's dark rule removed;</li><li>the original To Do stylesheet.</li></ul>The dark page background was caught only after a parser fix: the test's first version swallowed the rule after an `@import` |
| Planning plus Graph frontend | 17 files, 160/160 (before the To Do change) |
| Full frontend | 35 files, 287/287 |
| Client lint | Exit 0, 19 warnings (unchanged, none in planning or To Do) |
| Build | Passes. Planning CSS 47.00 kB (was 43.68). The built CSS keeps all 26 My Plan dark selectors, the pill rule and both To Do dark rules |
| Screenshots | `screenshots/before` and `screenshots/after`: 7 scenes, light and dark, desktop and mobile. Checked visually; the light theme was also diffed (`pngdiff.mjs`) |

**Harness** (a copy of the 4E.1 harness, git-ignored)
- `?theme=dark` renders the scenes in the dark theme.
- The clock is pinned to Mon 28 Dec 2026, 18:00 SGT. The scenes are dated that week, and on 29 Dec their travel overlap was already past, so no conflict showed.
- A second server (`PLANNING_CSS=before`) served the saved original stylesheet for the before captures.
- Both servers were stopped and the `node_modules` junction was removed; the client's packages were checked intact.

**Changed files:** `client/src/features/planning/planning.css`, `client/src/components/MicrosoftToDo.css`, `client/src/features/planning/planningTheme.test.js` (new).

#### F-56: travel kept reserved when something overlaps it, 29 Dec 2026

Requested by the user before A001: investigate why live step E13 showed 70 minutes where 90 were expected, keep the approved time-based accounting, count no interval twice, and never remove, shorten or recalculate away accepted travel because an Outlook meeting conflicts with it. No migration, no new Microsoft permission and no client change.

**The E13 intervals** (Thursday 7 Jan 2027, Singapore time)

| Interval | Time | Minutes |
|---|---|---|
| Booking *SYNCAI-TEST 4E.1 Pump room booking* | 10:00–11:00 | 60 |
| The travel the rules require before it | 09:30–10:00 | 30 |
| Meeting F (Outlook, busy) | 09:40–09:50 | 10, inside the travel |
| Their union, as the approved model counts it | 09:30–11:00 | **90** |
| What My Plan showed | the booking and the meeting | **70** |

**Root cause: a genuine defect.** `travelLayout` laid out a protected visit's leg only when all of it was confirmed free. Meeting F made part of it busy, so the leg failed. The conflict was named, which is correct, but nothing was reserved. What remained was the booking and the meeting, 60 + 10 = 70. The 20 minutes of travel either side of the meeting (09:30–09:40 and 09:50–10:00) became free time.

| Candidate cause | Finding |
|---|---|
| Travel incorrectly removed or shortened | **Yes, the cause.** The whole leg was dropped, not shortened |
| Intentional interval-union accounting | No. The union of the three intervals is 90 |
| Different travel calculations for the workload and the calendar | **Yes, as a consequence.** The calendar's card is laid out from SyncAI data only, so it still showed 09:30–10:00. The workload used the Outlook-aware layout, which dropped it |
| Another inconsistency in the accepted booking's snapshot | Not with Outlook: progress captures travel from SyncAI data only. But the same drop happened there under a SyncAI conflict: a booking recorded while an absence overlapped its travel captured none |

The probe `.cache/phase-3d2-f56/probes/e13-intervals.mjs` showed the other effects before the fix:
- remaining capacity and free time were 410 minutes instead of 390;
- generation placed a 10-minute task at 09:30–09:40, inside the travel;
- an edit or a manager's booking could use that time;
- the daily-limit check counted 20 minutes too few.

Accepted planned blocks were not affected: their stored travel is a commitment, and it stayed counted (now tested).

**Fix: one place, `travelLayout` in `planningTravel.js`, which every path uses.** When the leg before a booking or accepted visit no longer fits, it stays reserved, and the conflict is still named:
- it keeps its full length when an Outlook meeting, lunch, an absence or other work overlaps it;
- as before, nothing is reserved outside working hours. A leg that would start before them is reserved from their start, and a visit that starts after them gets none;
- like every leg, it begins after the previous visit ends;
- the planner adds only the minutes no other commitment already holds, so a meeting inside the leg counts once;
- other work in the leg is refused by generation, edits, acceptance and the manager booking check.

A proposed visit is unchanged: its own travel still has to fit. The paths now in agreement are:
- My Plan's workload (`GET /planning/availability`);
- drafts (generation, edits and acceptance);
- the named conflicts and the daily-limit check;
- the manager booking check;
- the calendar's booking travel;
- progress capture (4C.1).

**E13 after the fix** (probe and PostgreSQL subtest)
- **Workload:** committed 90 (booked 60 and travel 30; the meeting lies inside the travel); remaining 390; free 390. All the same as the day without the meeting.
- **Travel:** the calendar card and the counted leg are both 09:30–10:00.
- **Conflict:** named once: "There isn’t enough free working time for the 30-minute travel buffer before … Ask your manager to move or reassign …".
- **Planning:** no work is placed in the travel.

**What changes for other conflicts** (the warnings are the same in every case)

| Case | Travel before | Travel after |
|---|---|---|
| An Outlook meeting inside or over a booking's travel | 0 | The whole leg, counted once |
| An absence, lunch or other work over it | 0, and progress captured none | The whole leg, which progress captures |
| A leg that would start before working hours (a visit at 08:45 with 30 minutes) | 0 | The part inside working hours (08:30–08:45) |
| A visit at the start of working hours | 0 | 0 (unchanged) |
| Two visits closer together than their travel | 0 | The time between them |

The draft dialog's *Additional field-visit travel* adds the legs' durations, so on the E13 day it reads 30 min, as it does without the meeting. It is a duration, not a workload figure.

**Two existing tests changed.** Both are the user's own, and both change expected values for the new behaviour; no assertion was weakened:
- **`planningBooking.test.js`, 4C `travelBefore`.** An absence over the travel now keeps the 45-minute leg instead of nothing. Added: a visit at 08:30 keeps none.
- **`duties.test.js`, 4C.1 (officer `q6`).** Recorded during an absence, the visit now captures and keeps its 30-minute leg (committed 90, not 60). The check that travel never reserved is never created later moves to a new officer, `q6n`: working hours start at 09:00 when the work is recorded, then return to 08:30. Still none, and 60.

**New tests**
- **`server/test/planningTravelConflicts.test.js` (7 tests):**
  - E13 exactly;
  - partial and complete overlaps: the start, the end, the whole leg, two meetings, and a wider meeting into the booking (105, with 15 Outlook minutes);
  - generation, edits, acceptance and capacity: exactly the remaining minutes can be placed, and one more cannot;
  - an accepted block's stored travel, proposed workload and a proposed visit's own travel;
  - recorded travel (in the plan and taken out of it) under a later meeting, and capture during a conflict;
  - a manager's booking in the rest of the leg (refused), and the daily limit at 150 and 149;
  - the working-hours and previous-visit bounds.
- **`duties.test.js`: a new PostgreSQL subtest** for the My Plan path: the workload endpoint, the calendar's `bookingTravel`, generation, the warning, a refused drag and acceptance.

**Verification (actual results, all local).** Evidence is in `.cache/phase-3d2-f56/`.

| Check | Result | Evidence |
|---|---|---|
| E13 probe | Before: 70, a task placed at 09:30, remaining 410. After: 90, nothing placed, remaining 390 | `probes/e13-before.out`, `probes/e13-after.out` |
| The new pure tests against the committed engine | 0/7 pass (reproduction) | `mutants/mutants.log` |
| Their mutations | 5/5 caught: a full leg outside working hours, no previous-visit bound, a meeting counted twice, the conflict not named, work allowed in the leg | `mutants/mutants.log` |
| PostgreSQL duties suite, before the fix | 50/53. The new subtest fails with the live figures (booked 60, travel 0, Outlook 10, committed 70, remaining 80, free 410), the updated 4C.1 subtest fails too, and so does their parent | `logs/duties-before-fix.log` |
| PostgreSQL duties suite, after the fix | 53/53 | `logs/duties-run2.log` |
| Default run, no database | 189 tests: 185 pass, 0 fail, 4 skipped | `logs/default-run.log` |
| **Local CI-equivalent run.** CI variables, and a separate fresh PostgreSQL 16 container on `127.0.0.1:55433`, removed afterwards. The live-check container was not touched | **285/285 pass, 0 skipped** (4E.1's 277, plus 7 tests and 1 PostgreSQL subtest). No connection string or password appears in the log | `logs/ci-equivalent-run.log` |
| Server lint | Exit 0. The same 8 pre-existing warnings, none in a changed file | `logs/server-lint.log` |
| Full frontend (no client change). Three runs, with Android Studio and an emulator running | <ol><li>286/287: an `AssignDutyDialog.test.jsx` timeout at 5.2 s (that file alone: 5/5).</li><li>286/287: a teammate `caseCrud.test.jsx` timeout.</li><li>287/287.</li></ol>Timeouts were not changed | `logs/client-full.log`, `logs/client-full-run2.log`, `logs/client-full-run3.log`, `logs/client-assignduty-alone.log` |
| Client lint | Exit 0, 19 warnings (unchanged) | `logs/client-lint.log` |
| Build | Passes, sizes unchanged (planning CSS 47.00 kB, TeamCalendar JS 444.75 kB) | `logs/client-build.log` |

**Live retest needed (E13 only).** The fix changes what My Plan shows with live Outlook. The live API has to be restarted to load it.
1. Re-create Meeting F (Thu 7 Jan 2027, 09:40–09:50, busy) and refresh Outlook. Expected:
   - Thursday reads 1h 30m (live it read 1h 10m);
   - the travel card and the booking are marked;
   - "1 scheduling conflict with your availability. Nothing has been moved."
2. Delete F and refresh. Expected: 1h 30m and no warning.

The container `syncai-batch4e-pg` stays until then.

**Live E13 repeat, 29 Dec 2026: passed (user-reported).**
- **The run:** the user restarted the guarded live API (process 55124 on port 3000, launcher `live-api.mjs`, database `127.0.0.1:55432/syncai_live`; Groq, email intake and WhatsApp off), with the corrected code including the shortfall wording.
- **Reported by the user:**
  - with Meeting F, Thursday read 1h 30m;
  - the booking and its travel were protected and marked;
  - the conflict was named;
  - nothing was moved;
  - after F was deleted, the warning cleared and Thursday still read 1h 30m.
- **Evidence:** the user checked every item and reported it; no screenshots were kept.
- **Server-side check:** the booking is still Thu 7 Jan 2027 10:00–11:00 at revision 1, last changed at 18:20 before the restart. `syncai_live` has no history row since the restart.

**Classification.** B014 and B016 stay Fully implemented. **F-56 is resolved, verified locally and in the live E13 repeat** (the personal Microsoft account workflow; the repeat was confirmed by the user, without screenshots). Category B is frozen from here at the user's instruction.

**Cleanup status** *(removed on 30 Dec 2026, after the user stopped the live API; see §15.6)*
- **Not removed yet.** When this check ended, the live API (process 55052) still held port 3000, and E13 needs repeating. After the repeat, the restarted live API (process 55124) still held port 3000, so removal waits until the user stops it.
- **Identity, confirmed:**
  - container `syncai-batch4e-pg` (`46409e5ef5f7`), `postgres:16-alpine`, on `127.0.0.1:55432`;
  - databases `syncai_live` and `syncai_test`;
  - one anonymous volume, `7a1b70a0f939…`.
- **Nothing else depends on it:**
  - `server/.env` points at the shared Railway database, which was not contacted;
  - the old pilot server's `.cache/syncai-local/local.env` uses `127.0.0.1:56432/syncai_local`;
  - no other script names port 55432.
- **Volumes:** the two anonymous volumes this check's own test containers left were removed. 30 older dangling volumes from earlier sessions were left.

**Changed files**

| File | Change |
|---|---|
| `server/src/planningTravel.js` | The fix |
| `server/test/planningTravelConflicts.test.js` | New |
| `server/test/planningBooking.test.js` | One test updated |
| `server/test/duties.test.js` | One subtest updated, one added |

**Follow-up on approval: shortened travel is named as short (29 Dec 2026).** The user approved the correction, subject to the live E13 repeat, and asked that travel limited by working hours or a preceding visit still produce an explicit insufficient-travel conflict, so a shortened reservation is never treated as the full travel.
- **Already true:** the conflict was raised in both cases. Proposed work and new bookings were refused, as before:
  - the planner leaves such a visit unscheduled;
  - the booking check refuses it.
- **Missing:** the warning did not say how much travel was reserved or why, so a 15-minute leg before a visit needing 30 read the same as an Outlook overlap.
- **Change:** `travelLayout` gives each such conflict the minutes it could reserve and what limited it, working hours or the previous visit. `commitmentConflicts` then names the shortfall:
  - "Only 15 of the 30 minutes of travel needed before … fall within your working hours.";
  - "None of the 30 minutes … fall within your working hours.";
  - "Only 10 of the 30 minutes … fit after the previous field visit ends.";
  - the manager's version reads "the officer’s working hours".
- **Unchanged:**
  - a full-length leg that something overlaps, as in E13, keeps the existing warning;
  - the workload, the layout and every refusal are unchanged;
  - a stored shorter leg is still not taken as enough.

| Check | Result | Evidence |
|---|---|---|
| Boundary test in `planningTravelConflicts.test.js` | Extended: the three messages, the manager's wording, a stored 15-minute leg, the booking check's refusal and the planner leaving the visit unscheduled | — |
| Two of the user's tests | Message updated to the explicit wording: `planningBooking.test.js` (none of 30) and `duties.test.js` (*Valve follow-up*, only 30 of 45). No assertion was weakened | — |
| Planning unit tests | 68/68 | — |
| 4 mutations, through the same redirect | 4/4 caught: the shortfall not explained, a short leg claimed as full, the wrong limit named, a short leg not flagged | `mutants-short/mutants.log` |
| Local CI-equivalent run on a new fresh container on `127.0.0.1:55433`, removed afterwards with its volume | **285/285, 0 skipped**, no connection string in the log | `logs/ci-equivalent-shortfall.log` |
| Default run | 189 tests: 185 pass, 4 skipped | `logs/default-shortfall.log` |
| Server lint | Exit 0, the same 8 warnings | `logs/server-lint-shortfall.log` |

The client is unchanged, as it shows the message it is given. Added to the changed files: `server/src/planningBooking.js` (the wording).

#### Additional findings recorded for later review (not in Batches 1–4E.1)

- **A007 location normalisation.** "Blk 12" vs "Block 012" and "Blk 120A" vs "Block 120 A" are hard-excluded (F-13). Asset matching uses exact sets (F-14).
- **Synthetic-data restrictions.** Email AI and import accept only the 7 approved fixtures. Duty AI accepts only the approved duty fixtures. Real EMS data needs EMS approval.
- **Live manager login.** A separate live Microsoft manager sign-in is still unverified.
- **Bundle size.** The planning bundle is 1,073 kB (280 kB gzip), and `index-*.js` is 769 kB. *(After Batch 4B: 1,081 kB (283 kB gzip) and 773 kB. Unchanged after Sub-batches 4C and 4C.1. After Sub-batch 4D: the planning chunk is unchanged, and the TeamCalendar chunk grows from 433.91 to 443.50 kB. After Sub-batch 4E: the TeamCalendar chunk is 444.22 kB, and the planning chunk is 1,081.01 kB. After Phase 5A (A001): the TeamCalendar chunk is 479.67 kB (130.78 kB gzip), and the planning chunk is 1,081.06 kB. After the 30 Dec follow-up: 479.93 kB (130.89 kB gzip), with the planning chunk unchanged.)*
- **Teammate tests and lint.** The Case Action Centre frontend failures in `caseCrud.test.jsx` and the 17 Case Action Centre lint warnings are teammate-owned. The failures vary with load: 10/10 in isolation in Phase 3D.1, 2 failing in the Batch 1 full run, 3 failing in the Batch 2 full run (2 when run alone), and 2 failing in the final Batch 3 full run (6 in an earlier one; 2 when run alone). Both Batch 4A full runs had no failures. In Batch 4B: no failures in the first full run, then 3, 3 and 2 failing on a heavily loaded machine (2 when run alone, in two runs). In Sub-batch 4C: 1 failing in the full run and 1 when run alone, with Android Studio and an emulator running. In Sub-batch 4C.1: 2 failing in the full run (`caseCrud` and `createCase` timeouts), and 1 (`caseCrud`) when run alone, again with Android Studio and an emulator running. In Sub-batch 4D: 2 failing in the full run and the same 2 when run alone (`caseCrud` timeouts at 5.08–5.36 s), with Android Studio and an emulator running. In Sub-batch 4E: the same 2 failed in the full run (`caseCrud` timeouts at about 5.04 s); they were not run alone. In the F-56 check: 1 `caseCrud` timeout in one of three full runs, with Android Studio and an emulator running. In Phase 5A (A001): 1 `caseCrud` timeout in the first full run; the next two full runs on a heavily loaded machine (Android Studio and an emulator) had 6 and 20 timeouts spread across planning, email-review and team tests, none importing an A001 file; all eight affected files pass together on their own (63/63), the whole suite passes with four workers (301/301), and the final default full run passes 301/301. In the 30 Dec follow-up, the default full run passed 302/302 with Android Studio and an emulator running. The causes are 5-second timeouts and a jsdom `NodeFilter is not defined` error.
- **Railway migration.** The shared database still needs migrations 7, 8 and 10, after a backup, coordinated with the team and with explicit approval (F-30). The 7/8 number collision with `origin/feature/whatsapp-webhook` is a **mandatory pre-merge and deployment blocker** (F-55): the team must agree the ordering and applied history before merging or deploying.
- **Booking travel in accepted weeks (seen during 4D).** The travel before an unrecorded booking counts toward the day but is drawn as a card only while a draft is open (4A's presentation). The 4D tooltip and breakdown include it. Drawing it in accepted weeks would need the calendar listing to return those legs. *(Resolved locally in Sub-batch 4E.1: `bookingTravel`.)*
- **Outlook message at 390 px (seen during 4D, predates it).** "Outlook data is incomplete for this period. Availability is unknown." runs past the right edge of a 390 px screen (`unknown-mobile.png`). A multiline message bar would fix it. *(Fixed in Sub-batch 4E (R8): the message column is now `minmax(0, 1fr)`, so the text wraps inside 390 px.)*

---

### 15. Phase 5A: A001 Quick Task Capture (Category A), 29 Dec 2026

**Approval and scope.** The user approved design option A: officers add their own flexible tasks straight to their Unscheduled Tasks, with no manager approval queue. Managers keep visibility and their existing edit and cancellation rights. This is an approved product design decision for the current implementation, **not a confirmed EMS business policy**. The user added a further requirement: a case-linked mode and a manual case breakdown.

Scope limits:
- no migration, no new Microsoft permissions and no Railway contact;
- no change to the Case Action Centre, teammate features, the prototype or the stashes;
- Category B stays frozen, and F-55 stays a blocker;
- nothing is committed.

#### 15.1 What was built

The existing duty model is reused: an officer's task is a flexible duty assigned to themselves. There is no new task table and no second scheduling engine.

| Part | What it does |
|---|---|
| **Add task** in the My Plan header (officers only) | Opens a compact dialog in Assign Duty's visual language.<ul><li>**Main fields:** title, category and estimated effort are required. Priority and deadline are optional, and description is free text.</li><li>**More options** (collapsed): appointment window, focus preference, splitting with a minimum segment (office work), field visit with travel buffer and location, and remarks.</li><li>Effort starts at 60 minutes, the same editable default as Assign Duty. No priority, deadline, SLA or EMS priority factor is ever filled in for the officer.</li></ul> |
| **Two modes** | *Standalone task*, or *Linked to case*.<ul><li>The case picker searches the officer's own open cases (number, title and stage), read from the existing Case Action Centre list. Closed cases are left out.</li><li>In case mode, **Add another task for this case** adds drafts, up to 10. The dialog shows "N tasks · X estimated in total", and all of them are saved in one transaction.</li></ul> |
| **Where tasks appear** | The officer's Unscheduled Tasks, immediately.<ul><li>Each item shows "Case TEST-W1" and "Added by you".</li><li>A **Case** filter appears in the backlog when tasks have linked cases.</li><li>Task details show the linked case, and a badge reads "Added by you" (officer) or "Added by officer" (manager).</li><li>Calendar cards are unchanged.</li></ul> |
| **Scheduling** | The tasks are ordinary flexible duties for the planner: focus, deadlines, windows, travel, splitting, daily limits and bookings all apply. A new or edited task makes an open draft out of date. Nothing is scheduled or accepted automatically, and no Outlook, To Do or AI is needed. |
| **Officer edit and delete** | **Edit task** and **Delete task** are offered only on the officer's own unscheduled task that has no recorded progress.<ul><li>A scheduled task must first go back through the existing **Return to Unscheduled Tasks**.</li><li>Deleting is the existing cancellation: the duty and its history stay, and a linked case is not changed.</li></ul> |
| **Future AI prefill** | The dialog takes a `prefill` of editable drafts and keeps only the fields an officer may set. **No AI is called in Phase 5A.** There is no natural-language intake, voice, templates, recurrence or new duplicate detection. |

**Server (no migration).**

| Function or endpoint | What it does |
|---|---|
| `POST /planning/tasks` | Member-only. Takes `{ tasks, caseId }` with 1–10 tasks |
| `PATCH /planning/tasks/:id` | Member-only. Takes the revision and either the changes or `cancel: true` |
| `ownTaskInput` | An allowlist of the fields an officer may set. Any other field gives 400 `task_field_not_allowed` and saves nothing: officer, type, booked time, SLA, priority factors, Outlook, location sharing, rebooking approval or AI fixture. The existing duty rules then apply unchanged |
| `ownTeam` | Reads the officer's active member account and membership under a share lock |
| `verifyOwnCase` | Checks the case is on the officer's team, owned by them and not archived, under a share lock. Otherwise 404 `task_case_unavailable`; a closed case gives 409 `duty_case_closed` |
| `createOwnTasks` | One transaction: membership → case → officer planning lock → one insert per task, through the same SQL as manager assignment (extracted unchanged as `insertDuty`). History records `source: officer_task` |
| `changeOwnTask` | Membership → officer planning lock → the task row `FOR UPDATE`, then each check in turn:<ul><li>the task is the officer's own (below);</li><li>the revision is current;</li><li>the task is on the officer's current team and flexible;</li><li>no progress is recorded;</li><li>it is not in an accepted schedule.</li></ul>A changed case link is checked again |
| Calendar listing | `addedByOfficer` (for anyone with full details) and `taskRevision`, which only the creator receives. *30 Dec 2026:* also `ownTask`, the creator's own state: `own`, `changed` or `other_team`. `taskRevision` is now given only while it is `own` (§15.6) |

#### 15.2 Ownership and permissions (decisions)

- **Ownership comes from stored data only:** the authenticated user, the assignment's `assigned_by` (the creator, never updated) and its history. A task is the officer's own only while they created it for themselves **and no other person has changed it since**. A request's fields are never trusted for ownership.
- **A manager's change ends the creator's rights.** After a manager edits, cancels or reassigns the task, the creator gets 403 `task_not_own`, or 404 once it is reassigned, and the new assignee gains no officer-route rights either.
- **A team move ends them too.** An officer who moves team keeps no rights over a task left on the old team's plan.
- *30 Dec 2026:* **exception found.** A manager's change of only the case link is not recorded, so it does not end the creator's rights (F-57, §15.6). *Fixed locally the same day: it is now recorded and ends them, unless work is recorded (§15.7).*
- *30 Dec 2026:* **the officer is told why.** When a manager's change or a team move has ended their rights, the task details say so, in place of Edit task and Delete task (§15.6).
- **Officers cannot:**
  - assign work to anyone else;
  - book fixed times;
  - set an SLA or EMS priority factors;
  - approve rebooking;
  - touch manager-assigned duties through these routes;
  - change recorded progress or an accepted schedule.
- **Managers:**
  - see the tasks in their own team's view with "Added by officer";
  - keep their existing edit and cancel rights;
  - cannot use the officer routes, which are member-only.
- **Other teams and colleagues see nothing**, and there is no approval queue.
- **Case linking grants nothing on the case.** It uses the Case Action Centre's existing member scope (owner, team and not archived), and the server checks it on every create and relink. Completing or deleting a task never changes the case. Deleting a case only unlinks its tasks, through the existing `ON DELETE SET NULL`. The Case Action Centre code was not changed.
- **Each breakdown takes one case.** Mixing cases in one save isn't supported, and isn't needed for the manual breakdown.

#### 15.3 Verification (all local; GitHub Actions has not run)

| Check | Result | Evidence (`.cache/phase-5a-a001/`) |
|---|---|---|
| A001 PostgreSQL suite on a guarded disposable Docker PostgreSQL (`127.0.0.1:55433`) | **13/13** (2 pure tests and 10 database subtests). See below for what it covers | `logs/a001-run2.log` |
| 18 mutations of `dutyStore.js`, `duties.js` and `app.js`, run through a module redirect without editing the source | **18/18 caught.** Controls (unchanged copies) 13/13. The first round found gaps (store-level account checks, team move, route-level refusal), and the test was strengthened, not weakened | `mutants/logs-run1/summary.txt` (round 1), `mutants/mutants.log` (round 2) |
| Local CI-equivalent run (all backend suites, database required) | **298/298, 0 skipped**, before the A001 test was strengthened. The rerun after it was **interrupted** when Docker Desktop stopped; it is outstanding | `logs/ci-equivalent-run1.log`, `logs/ci-equivalent-run2.log` (partial) |
| Backend default run, no database | 192 tests: 187 pass, 0 fail, 5 skipped (the database suites) | `logs/default-run2.log` |
| Server lint | Exit 0, the same 8 warnings, none in changed files | `logs/server-lint-2.log` |
| Client A001 tests (`quickTaskCapture.test.jsx`) | **14/14**. See below for what it covers | `logs/client-a001-run7.log` |
| Full frontend | **301/301** in the final default run. Earlier runs under heavy load are recorded in "Additional findings" | `logs/client-full-run1–4.log`, `logs/client-full-maxworkers4.log`, `logs/client-failed-files-alone.log` |
| Client lint | Exit 0, the baseline 19 warnings. A new one in `AddTaskDialog.jsx` (a ref read while rendering) was fixed | `logs/client-lint-3.log` |
| Production build | Passes. The TeamCalendar chunk is 479.67 kB | `logs/client-build-3.log` |
| Screenshots | 56 PNGs (14 scenes, desktop and mobile, light and dark), synthetic data only, from an isolated Vite harness on `127.0.0.1:5307` | `screenshots/`, `harness/`, `capture.sh` |

*The results with the final code and tests, from the 30 Dec 2026 follow-up, are in §15.6.*

The A001 PostgreSQL suite covers:
- creation without Outlook or AI, persisting across a reconnect;
- refused fields and roles, with nothing saved;
- a 5-task case breakdown;
- every unauthorised case: a colleague's, another team's, a random id, archived and closed;
- case access removed just before submission;
- atomic rollback, forced by a database trigger;
- manager visibility, and no visibility for other teams;
- the planner's rules, drafts and acceptance;
- weekly generation;
- editing, deleting and the release path;
- progress and the case left unchanged;
- case deletion only unlinking;
- concurrency through the officer lock;
- AI and email imports staying restricted.

The client A001 tests cover:
- the payload allowlist;
- validation opening More options;
- case search with closed cases excluded;
- a breakdown with its total;
- a server error naming one task;
- prefill and edit;
- the details actions and their reasons;
- the backlog's case filter;
- the header button for officers but not managers.

**Found and fixed during the screenshots:** the "Added by you" / "Added by officer" badge in task details used Fluent's `outline` + `subtle`, whose text is `colorNeutralForegroundStaticInverted` (white) in both themes. It was invisible on the dialog, though the jsdom tests passed because they read only the text. It now uses `outline` + `informative`, which uses theme tokens.

**Screenshot scenes:** My Plan with Add task, the default dialog, More options, a field visit, a validation error, a case breakdown (top and end), a task just added in the backlog, the backlog filtered by case, the generated schedule, an accepted officer task, the officer's task details, Edit task, and the manager's view. The breakdown shows TEST-W1 split into three tasks. In the generated weekly draft, two of them are planned, and the third stays unscheduled with the planner's own reason (not enough continuous travel time within the 6h 30m limit).

#### 15.4 Classification

- **A001: implemented, pending final verification** *(the user's wording, 30 Dec 2026)*. It is built for the approved design (option A) and verified locally. This covers officer self-capture, standalone and case-linked, which was the gap the audit recorded. Managers already capture through Assign Duty.
  - Differences from the prototype reference, all by the approved design: priority and deadline are optional, officers cannot book fixed times, and there are no tags (tags are A008).
  - "Quick" here means a short form with three required fields, not one-line natural-language intake, which is A002.
  - **Outstanding:** a live check in the running app (runbook ready, §15.6; the F-57 scenario A12c was added, §15.7), and GitHub Actions. *The CI-equivalent rerun passed on 30 Dec 2026, and F-57 was fixed locally the same day (§15.7). The live check was completed that evening (§15.8); GitHub Actions has still not run.*
  - **Proposed** (for approval, not yet applied): Fully implemented for the approved design once those pass. *Approved on 30 Dec 2026, after the live check (§15.8).*
  - **Direct-to-backlog capture is an approved product design decision, not a confirmed EMS policy.**
- **A010: stays Partially implemented.** The manual breakdown contributes: one case becomes several independent tasks, each with its own effort, scheduling, progress and carry-over. The original criteria remain unmet: AI-suggested steps for real cases, and steps tracked within a single task. Nothing about the AI path changed.
- **Category B:** frozen, and unchanged by this phase except for the shared duty fields the listing returns.

#### 15.5 Limitations and open items

- **Not EMS policy.** Officer self-capture without approval is an approved design decision, not EMS policy.
- **Officer routes are member-only.** A manager adds work for themselves through Assign Duty, as before.
- **Case breakdowns:** one case per save, and at most 10 tasks at a time.
- **A visit too long for its travel stays unscheduled**, as for any flexible duty (see the TEST-W1 example).
- **Docker Desktop stopped during this phase**, and so did the live API. *30 Dec 2026:* restarted with the user's approval. The CI-equivalent rerun passed, `syncai-batch4e-pg` is removed, and `syncai-a001-pg` is kept for the live check (§15.6).
- **The user's SYNCAI-TEST Outlook meetings** A, B, C and E from the live check remain to be deleted by the user.
- **Merge blockers unchanged:** F-55 remains a mandatory pre-merge and deployment blocker, and the Railway migrations still need a decision (F-30).

#### 15.6 Follow-up after approval in principle, 30 Dec 2026

**Approval.**
- The user approved Phase 5A in principle, pending the final backend regression and a live check in the running app.
- They approved the F-56 resolution and the Category B freeze, with one qualification kept: the E13 live repeat was
  confirmed by the user, without screenshots.
- The direct-to-backlog model is recorded as an approved product design decision, not a confirmed EMS policy.
- Still in force: no Category B development, no further Category A implementation, no migrations or migration
  reconciliation, F-55 a mandatory blocker, nothing committed.

**Backend verification.** This is the local CI-equivalent; GitHub Actions has not run.

| Check | Result | Evidence (`.cache/phase-5a-a001/`) |
|---|---|---|
| Full backend suite, database required, with the final code and tests | **298/298, 0 failed, 0 skipped**, in 143 s.<ul><li>It ran against `syncai_test` on the guarded disposable container `syncai-a001-pg` (`127.0.0.1:55433`), after Docker Desktop was restarted with approval.</li><li>Every database-gated test ran: the Case API, duties, both email-import suites, email intake, A001, the standalone webhook server and WhatsApp.</li><li>The migration tests passed: re-running is a no-op, migrations 5 and 6 upgrade without rewriting records, migration 10 upgrades and a failure leaves no trace, and the health check spots a missing migration.</li></ul> | `logs/ci-equivalent-run3.log` |
| No shared Railway connection | The test guard refuses any non-loopback host, any Railway host name and a server that hosts a `railway` database. The run loads no `.env`, and its only database was `127.0.0.1:55433`. No connection string or Railway host appears in any log of this follow-up | the guard in `server/test-support/databaseGuard.js` |
| A001 PostgreSQL suite alone, with the new assertions | 13/13 | `logs/a001-run3.log` |
| Mutation round 3: D12 re-pointed at the new expression; D16–D18 added for the new state (a manager's change ignored, a team move ignored, the state given for duties the officer did not add) | **21/21 caught**. The three controls pass 13/13 | `mutants/mutants-run3.log`, `mutants/logs-run3/` |
| Client A001 tests | 15/15 | `logs/client-a001-run8.log` |
| Full frontend, default settings, with Android Studio and an emulator running | **302/302** (36 files) | `logs/client-full-run5.log` |
| Client and server lint | Exit 0. The same 19 and 8 warnings as before, line for line, none in changed files | `logs/client-lint-4.log`, `logs/server-lint-3.log` |
| Production build | Passes. The TeamCalendar chunk is 479.93 kB (130.89 kB gzip) | `logs/client-build-4.log` |

**Ownership policy: what the stored history can tell apart.**

The user asked: if a manager only corrects a typo in an officer-created task, should the officer lose the right to
edit it? The answer depends on what the existing data records. The policy itself was not changed.

| What happened | Where it is recorded | Can it be told apart? |
|---|---|---|
| A manager's edit through Edit duty: a typo fix, a priority or deadline change, or a save with no changes at all | One history row: `updated`, by the manager. `details` holds only the travel of recorded visits it takes out of the plan | **No.** There is no list of the fields changed, and the row keeps no previous values, so a typo fix, a priority change and a deadline change look the same. A save with no changes is recorded the same way too (probe: revision 1 to 2, and the officer's rights ended). *Since §15.7, a save that changes nothing records nothing and changes nothing* |
| A manager-approved AI recommendation (priority, focus or splitting) | `updated`, `source: planning_ai`, with before and after values | Yes, but only for that path |
| Reassignment | The history row's `previous_officer_id` and `officer_id`; the assignment's officer against `assigned_by` | Yes |
| A manager's cancellation | `cancelled`, by the manager | Yes |
| A manager's change of only the case link | **Nothing**: no history row and no revision change. *Since §15.7: one `updated` row by the manager, `source: case_link`, with the case before and after, unless work is recorded* | **No** (F-57). *Since §15.7: yes* |
| A team move | Not in the duty history. The admin activity log records it (`team_member_removed`, `team_member_added`), and the task's team no longer matches the officer's membership | Yes, from the current state |
| Scheduling | Active `schedule_entries`. The officer's own returns are recorded with `source: officer_release` | Yes, from the current state |
| Recorded progress | `duty_progress` | Yes |

**Conclusion.**
- **With today's data, the conservative rule is necessary.** A minor edit cannot be told apart from a change to
  priority or deadline, so "a manager's edit ends the officer's rights" is the only rule the data supports safely.
- **A finer rule would be possible later, without a migration.** From then on, a manager's edit could record the
  fields it changed in the existing `details` column. It would need decisions:
  - which fields count as minor, for example title, description and remarks;
  - whether the officer may then reverse the manager's correction;
  - whether a save with no changes should record anything (that is in the frozen manager path).

  Edits made before such a change would stay conservative. **Not implemented**; the ownership model is unchanged.

**F-57 (new; found by a probe; fixed locally later the same day, §15.7).**
- **What happens.** A manager's change of only a duty's case link is saved without a history row or a revision
  change. So, for a task an officer added, the officer keeps Edit task and Delete task, and can replace or remove the
  manager's link.
- **The probe.**
  - It ran on a throwaway schema in the guarded test database, dropped afterwards.
  - A manager linked an officer's standalone task to a colleague's case: 200, revision still 1, history only `created`.
  - The officer's view still said `own`. They could not see the colleague's case.
  - The officer relinked the task to their own case: 200.
  - The script is `scratchpad/probe-ownership/ownership-probe.test.mjs`. It is not in the repository.
- **Limits.**
  - The ordinary edit form leaves an unseen link alone. Only an explicit choice of another case replaces it, and a
    direct request can remove it.
  - Nothing reaches another officer's work, and the case itself is never changed.
- **The fix needs a decision, because both options leave this phase's scope.**
  - (a) Record the manager's case-only change in the history. This is the frozen manager path: the history has one
    row per revision, so the revision would change too, and an open draft would go out of date.
  - (b) Have A001 remember the case each officer save set, in the existing `details` column, and treat a different
    case as a manager's change. This stays within A001, but it is less direct.
- **Recommendation:** (a). It also puts the manager's change in the duty's history, which is missing today.

**Officer guidance (implemented; the policy is unchanged).**
- **The problem.** Before this, when a manager's change ended the creator's rights, Edit task and Delete task simply
  disappeared, with no reason. The officer's own task was also labelled "Added by officer". After a team move, Edit
  task was still offered, and the refusal came only after saving.
- **Server.** The listing now returns `ownTask` for tasks the viewer added to their own plan, and `null` for every
  other duty:
  - `own` while it is still theirs, as `ownTask()` checks;
  - `changed` once anyone else has changed it;
  - `other_team` once they are no longer on its team (for their own rows, `scope.team_access` is exactly that
    membership).

  `taskRevision` is given only while the state is `own`, so Edit task is no longer offered after a team move. The
  server's own checks are unchanged.
- **Client.**
  - Both badges read `ownTask`, so the officer's own task always says "Added by you".
  - Task details explain the state in place of the two buttons:
    - "Your manager has changed this task, so only they can edit or delete it now."
    - "You added this task while on another team, so it can no longer be edited or deleted from your plan."
- **Tests.**
  - The server suite asserts each state: own after the officer's edits and return, changed after a manager's edit,
    null for a manager's duty, for the manager's view and for a reassigned task, and other_team after a move.
  - The client suite asserts both reasons and the badge.
  - Mutants D16–D18 cover the new logic.
- **Seen, not changed (Category B).** After a team move, the old team's manager cannot change the task either, because
  the officer is no longer on that team. This is the existing duty behaviour for any duty.

**Live verification environment (prepared; not yet run).**
- **Where:** `.cache/phase-5a-a001/live/`, adapted from the 4E kit.
  - `RUNBOOK.md`: steps A1–A13 for the user's 13 checks.
  - `start-live-api.ps1`, with `-NoOutlook` for steps 1–7.
  - `check-target.mjs` and `live-api.mjs`.
  - `seed-live.mjs`: the officer, a seeded colleague and four fictional cases.
  - `make-manager.mjs`: a locally given manager role for a second account, step 12.
  - `verify-live.mjs`: a read-only summary.
- **The database:** `syncai_live`, a second database inside `syncai-a001-pg`. The tests only use `syncai_test` and
  never touch another database, so no new container was needed.
- **Checked:**
  - the guard refused `server/.env` alone (a remote database), `syncai_test`, and the old 4E port;
  - the API started on a spare port in both modes: migrations 1–8 and 10 applied, no AI key, and no Outlook planning
    secret with `-NoOutlook`;
  - an end-to-end dry run with two stand-in accounts worked, after which `syncai_live` was dropped, so the user starts
    empty.
- **Not checked live yet:**
  - The manager in step 12 is a role given locally to a second account the user signs in with. It is not a verified
    Microsoft manager account.
  - With `-NoOutlook`, the browser can still read the user's own meetings for display; only the API is cut off.

**Container clean-up.**
- **`syncai-batch4e-pg` removed** on 30 Dec 2026, with its anonymous volume `7a1b70a0f939…`. Confirmed first:
  - id `46409e5ef5f7…`, `postgres:16-alpine`, created 27 Dec 2026, bound only to `127.0.0.1:55432`;
  - stopped, and its volume used by no other container;
  - the old live API (55124) gone, and port 3000 free.
- **Kept:**
  - its evidence under `.cache/phase-3d2-batch4e/` (97 files, including the runbook);
  - no copy of its database, which held the user's own account record from the live sign-in.
- **`syncai-a001-pg` is kept** for the A001 live check and as the test database, until the user confirms.
- **Untouched:** `gifted_rosalind` and every other volume.

**Changed files in this follow-up.**

| File | Change |
|---|---|
| `server/src/dutyStore.js` | `ownTask` in the listing; `taskRevision` only while it is `own` |
| `server/test/quickTaskCapture.test.js` | Assertions for each state |
| `client/src/features/planning/ownTasks.js` | The reasons |
| `client/src/features/planning/DutyDetails.jsx`, `UnscheduledTasks.jsx` | The badge reads `ownTask` |
| `client/src/features/planning/quickTaskCapture.test.jsx` | Fixtures and one new test |

**Classification (unchanged, at the user's instruction).**
- **A001:** implemented, pending final verification: the live check, GitHub Actions and a decision on F-57. *The decision was option (a); F-57 is fixed locally (§15.7).*
- **A010:** Partially implemented. The manual breakdown is built; the AI-assisted breakdown is not.
- **Category B:** frozen. F-55 stays a mandatory pre-merge and deployment blocker.

#### 15.7 F-57 correction and the no-op save, 30 Dec 2026

**Approval and scope.**
- The user approved option (a) for F-57: fix the manager's edit path. This is a narrowly scoped exception to the
  Category B freeze, because it corrects an integration defect affecting A001 ownership and managerial oversight.
- With it, the closely related question: does a manager's save that changes nothing end the officer's rights?
- Not in scope: new Category B enhancements, migrations, Railway, migration reconciliation, Case Action Centre,
  teammate features, the prototype or the stashes. F-55 stays a mandatory pre-merge and deployment blocker. Nothing is
  committed, and Phase 5B has not started.

**Root cause.**
- The manager's `update` had a shortcut for a change of only the case link. `sameDuty` compares every field except the
  case, so when only the case differed, it saved the new case and returned.
- That shortcut wrote no history row and kept the same revision.
- Ownership (`ownTask`) ends when someone else has a history row on the task. So nothing ended the creator's rights,
  and the officer could replace or remove the manager's link.

**Why a plain revision change was not enough.** The history keeps one row per revision
(`UNIQUE (assignment_id, revision)`), so recording the change needs a new revision. But the revision is more than a
version number:
- **Recorded progress at a fixed booking** is tied to the revision it was recorded at (`fixed_resolved`, the
  one-row-per-revision index, `recordDutyProgress`). A new revision would show the booking as unrecorded, and its
  progress could be recorded a second time.
- **A field visit's rebooking review** depends on unfinished progress at the current revision (`current_unfinished`).
  A new revision would clear the review.
- **Stored travel legs** name the visits they join at a revision (`destinationRevision`, `originRevision`). A leg is
  held only while that revision is current, so a new revision would drop the travel either side of an accepted field
  visit, and lower the workload.

Option (a), as first described, mentioned only that an open draft goes out of date. These effects were found while
implementing it, and the fix below avoids them.

**Expected effects, as after any manager change:**
- an open draft goes out of date and must be regenerated (accepted under option (a));
- a pending AI recommendation for the duty must be requested again;
- an officer who has a fixed booking's progress form open is asked to reopen it.

**The fix (`server/src/dutyStore.js`, the manager `update` only).**

| Situation | Behaviour now |
|---|---|
| Change of only the case link, **no recorded work** | In one transaction, under the existing officer planning lock and row lock:<ul><li>the case is saved;</li><li>the revision changes;</li><li>`record(… 'updated', …)` writes one history row by the manager, with `{ source: 'case_link', caseLink: { before, after } }`;</li><li>`keepTravelRevision` moves the officer's active stored legs that name the duty at the old revision to the new one.</li></ul>The duty stays in the plan, with the same travel. Linking, replacing and removing a link all work this way |
| Change of only the case link, **work recorded** | Saved as before: no history row, no revision change. This is a documented residual (below) |
| Case changed **together with other fields** | The existing full edit: a new revision, one history row, and the block goes back to the backlog. The history row now also has `caseLink: { before, after }` |
| A save that **changes nothing** | After the existing refusals (stale revision, case changed elsewhere, effort locked by recorded work, rebooking required), the current revision is returned. Nothing is recorded, the officer keeps their rights, and accepted blocks stay in the plan. A save that approves rebooking is never treated as a no-op |

**Unchanged.**
- Which cases a manager may link (`verifyCaseLink`: the assignment's team, not closed), and every refusal.
- The officer routes, the client and the schema. There is no migration.
- Creator attribution: `assigned_by` never changes. The officer still sees "Added by you", with the existing
  explanation: "Your manager has changed this task, so only they can edit or delete it now."

**The recording mechanism.** "The existing activity and edit-history mechanisms" was taken to mean the duty's own
history, `duty_assignment_history`, written by `record()`. A001 ownership already reads it, and the release, AI approval
and 4C changes already write to it. The admin `activity` table was not used: it is purged after 365 days, and its
entries are labelled for the admin log, so it cannot carry ownership.

**Residual (documented, not fixed).**
- Once work is recorded on a duty, a manager's change of only its case still leaves no history row.
- Recording it would need history rows that do not take a new revision, which is a schema change, and none is approved.
- For an officer's own task this changes nothing: recorded work already ends their rights (`task_progress_locked`).

**No-op investigation.**
- **Before:** a manager's save that changed nothing took a new revision and recorded `updated` by the manager, which
  ended an officer's rights. It also **returned the duty's accepted blocks to the backlog**.
- **Now:** such a save changes nothing at all. No audit requirement in the project documents asks for a save with no
  changes to be recorded, and the history still records every change.
- **Not implemented:** field-level ownership, or any wider policy on managers' edits. A manager's real edit still ends
  the officer's rights, however small.

**Verification (local CI-equivalent; GitHub Actions has not run).**

| Check | Result | Evidence (`.cache/phase-5a-a001/`) |
|---|---|---|
| A001 PostgreSQL suite, with three new F-57 subtests | **16/16**, in five consecutive runs | `logs/f57-a001-run2.log` to `run6.log` |
| Duties PostgreSQL suite, with two updated tests (below) | **53/53** | `logs/f57-duties-run1.log` |
| Full backend suite, database required, guarded container `syncai-a001-pg` | **301/301, 0 failed, 0 skipped**, in 141 s. No connection string or Railway host in the log | `logs/ci-equivalent-run5.log` |
| The first full run after the change | **298/301**. The three failures were two older tests in `duties.test.js` asserting the previous behaviour, plus their parent test. The log is kept | `logs/ci-equivalent-run4.log` |
| Mutation round 4: D19–D25 added for the new logic | **28/28 caught**. The three controls pass 16/16 | `mutants/mutants-run4.log`, `mutants/logs-run4/` |
| Full frontend | **302/302** (36 files) | `logs/client-full-run6.log` |
| Client and server lint | Exit 0. The same 19 and 8 warnings, none in changed files | `logs/client-lint-5.log`, `logs/server-lint-4.log` |
| Production build | Passes. The TeamCalendar chunk is 479.93 kB (130.89 kB gzip), unchanged | `logs/client-build-5.log` |

**The new A001 subtests.**
1. **Recording and ownership.**
   - Linking a standalone task, replacing a link (with a colleague's case the officer cannot see), removing one, and
     changing the case with other fields.
   - After each: one history row by the manager, with the case before and after. `assigned_by` is unchanged,
     `ownTask` is `changed` and `taskRevision` null. Every officer edit, relink, unlink and delete gets 403
     `task_not_own`, including from an out-of-date form.
   - Refused, with nothing changed: another team's case, an unknown case, a closed case, a stale previous case, a stale
     revision, and another team's manager.
   - The parent cases are unchanged. Deleting a case the manager linked still only unlinks the task.
   - A manager's own duty is recorded the same way.
   - An officer's edit and a manager's case link, queued in both orders on the officer's planning lock: the first
     applies, and the second is refused.
2. **Plan, travel, workload and progress.**
   - Two officer field visits, accepted, with travel into the first and from the first into the second.
   - If the history row cannot be written (a trigger forces it), nothing is saved: the case, the revision and the
     stored travel are unchanged.
   - After the manager links the first visit to a case, these are identical, apart from revision numbers:
     - the accepted blocks;
     - the conflicts;
     - the availability commitments, travel included;
     - the workload.
   - The stored legs then name the new revision.
   - Progress is recorded at the linked visit.
   - A scheduled task the manager relinked stays the manager's after the officer returns it to Unscheduled Tasks.
   - Residuals: an officer task with recorded work, and a manager's fixed booking awaiting rebooking review, keep their
     revision, progress and review, and a no-op save on the booking is still refused with `rebooking_required`.
   - A manager's fixed booking with no recorded work is recorded under a new revision at the same time, and the officer
     records progress at it from the new revision.
3. **No-op saves.**
   - Unchanged saves of an unscheduled task, a linked task (the same case sent), a scheduled task and a manager's own
     duty: the same revision, no history row, the officer's rights kept, and the accepted block kept.
   - A stale revision is still refused. A real change is still recorded and still returns the block to the backlog.

**Two existing tests updated (Category B, the user's own `duties.test.js`; no assertion removed).**
- *Only same-team cases can be linked:* the first save changed nothing and was expected to take revision 2. It now
  asserts that it keeps revision 1. A real edit (new remarks) shows that a left-out case keeps the link, and the later
  steps run on revision 2 as before.
- *Case lifecycle does not change accepted work:*
  - The case-only unlink now asserts revision 3 and its history row (`case_link`, before and after).
  - The duplicate unlink still gets `duty_case_changed`, now at the current revision.
  - The accepted block must be identical apart from its revision number.

**Seen during testing (pre-existing planner behaviour, not changed).**
- The planner orders flexible tasks by due time, then priority, then **id** (`smartSchedule.js:84`). Ids are random, so
  two otherwise equal tasks are placed in a random order.
- When one placement blocks another, identical inputs can give different plans. In the first travel fixture, the
  travel between two visits would have run into lunch, so one visit was sometimes left unscheduled.
- The fixture gives the visits deadlines, which fix their order. No assertion was weakened.
- Not filed as a finding: the planner's rules were met either way, and Category B is frozen.

**Not affected.** The tests above show it, and the full suite passes:
- **scheduling calculations:** the planner is unchanged, and the plan is identical before and after;
- **Outlook protection:** the conflicts are identical, and the Outlook reading is untouched;
- **travel:** the stored legs and the travel held are identical;
- **workload:** the availability workload is identical;
- **progress recording:** progress is recorded as before, and recorded progress and reviews are kept.

**Live verification (prepared; not yet run).** `RUNBOOK.md` now has:
- **identity checkpoints:** before signing in, and again after the Outlook restart, the user sends the API process ID,
  and I confirm the container, the database and the process before anything is created;
- **A12c:** the manager changes only the linked case of the officer's scheduled task. The task stays in place, the
  officer loses Edit task and Delete task with the explanation, and stays locked out after returning it to Unscheduled
  Tasks;
- **A12d (optional):** a manager's save that changes nothing leaves the task scheduled and the officer's own.

**The real Edit duty payload, checked (30 Dec 2026, after Docker Desktop was restarted).**
- **How:** a scratch check, not in the repository. It built the manager's save with the client's own `initialDuty` and
  `dutyEditPayload`, as the dialog does, and sent it to the API. The data was the runbook's synthetic tasks, in a
  throwaway schema in `syncai_test`, dropped afterwards. It passed.
- **A12d:** an unchanged save of a scheduled linked task, and of the unscheduled standalone one, kept the revision and
  added no history row. The task stayed scheduled and the officer's own.
- **A12b:** the title fix ended the officer's rights, as before.
- **A12c:** changing only the case, W1 to W2, gave one `case_link` row by the manager, and the task stayed scheduled.
  After the officer returned it, edit and delete were refused with 403 `task_not_own`, and the link stayed W2.

**Changed files.**

| File | Change |
|---|---|
| `server/src/dutyStore.js` | The case-only change recorded; `keepTravelRevision`; the no-op return; `caseLink` in the full edit's history |
| `server/test/quickTaskCapture.test.js` | Three F-57 subtests |
| `server/test/duties.test.js` | Two tests updated for the approved behaviour |
| `.cache/phase-5a-a001/live/RUNBOOK.md` | Identity checkpoints, A12c and A12d |
| `.cache/phase-5a-a001/mutants/make-mutants.cjs` | D19–D25 |

**Classification (unchanged).**
- **A001:** implemented, pending final live verification.
- **A010:** Partially implemented.
- **Ownership:** the conservative officer ownership policy is kept, as an approved implementation decision, not a
  confirmed EMS requirement.
- **Category B:** frozen, apart from this approved exception. F-55 remains a mandatory pre-merge and deployment blocker.

#### 15.8 A001 live check in the running app, 30 Dec 2026

Run by the user, following `.cache/phase-5a-a001/live/RUNBOOK.md`, steps 1–13 with A12c and A12d. I checked the
database read-only after each part. The final summary is saved as `.cache/phase-5a-a001/live/verify-live-final.txt`.

**Set-up.**
- **Database:** `syncai_live`, a second database in the local container `syncai-a001-pg` (`postgres:16-alpine`, bound to
  `127.0.0.1:55433`). The shared Railway database was not used or contacted.
- **API:** the guarded launcher `live-api.mjs`, run from the working tree, so it included the F-57 fix.
  - Steps 1–7 ran with Outlook off. The first start (PID 22752) stopped when its window was closed, while
    `syncai_live` was still empty; the restart was PID 45212.
  - Steps 8–13 ran with Outlook on, PID 46964, started 19:51.
  - Before any record was created, and again after the Outlook restart, I confirmed the container, the database and
    the process on port 3000.
- **Accounts:** two of the user's personal Microsoft accounts, both signed in for real. The officer used the main
  window and the manager a private window. Their access in `syncai_live` was set locally by `seed-live.mjs` (the officer:
  an active member of the synthetic team) and `make-manager.mjs` (the manager role). Neither script changes how the app
  approves accounts.
- **Not verified:** a live Microsoft manager sign-in (the manager role was given locally) and the school or EMS tenant.
- **Data:** synthetic only. Cases TEST-A001-W1 (open), W2 (in progress), X1 (closed) and C1 (a colleague's). Planning
  date Monday 4 Jan 2027.

**Evidence.** Screenshots were received for A11b, A12a (the manager's backlog) and A12b. The rest is the user's report.
Where the database can show a result, my read-only check matched it.

| Step | Checked | Result |
|---|---|---|
| 1–3 | A standalone task, the case search (only W1 and W2 offered), and a breakdown of W1 into three tasks in one save | Passed (user report; database: four tasks, three linked to W1) |
| 4–6 | All four in Unscheduled Tasks, marked Added by you; the case filter; still there after a reload | Passed (user report) |
| 7 | Edit task on Contact repair contractor: effort 30 → 40 min | Passed (database: 40 min, revision 2). The user also corrected the third task's title, first saved as "Contact repair contractor", through Edit task |
| Restart | The four tasks and the seeded cases still there after the API restarted with Outlook on | Passed (database: 2 accounts, 4 cases, 4 tasks, no drafts) |
| 8–9 | Generate and accept the day's schedule | Passed (database: one accepted draft; all four tasks placed on Monday, 2 h 40 min) |
| 10 | Return Prepare inspection report to the backlog, then rename it with the deliberate typo | Passed (database: officer release, then an officer edit; still the officer's own) |
| 11 | Return and delete Follow up with resident; its case unchanged | Passed (database: cancelled by the officer; W1 unchanged; screenshot A11b) |
| 12, A12a | The manager's team view shows the officer's tasks, "Added by officer", Edit duty and Cancel duty | Passed (screenshot A12a, user report). The manager's My calendar view lists only the manager's own tasks, as designed |
| 12, A12b | The manager corrects the typo; the officer sees Added by you, no Edit task or Delete task, and the manager note | Passed (screenshot A12b; database: `updated:manager`, changed by the manager) |
| 12, A12c | **F-57:** the manager changes only the case link of a task still the officer's own (Contact repair contractor, W1 → W2) | Passed (database: `updated:manager(case_link)`, revision 4, changed by the manager; user report: the officer was locked out with the manager note and Case W2) |
| 12, A12d | A manager's save that changes nothing (Inspect affected area, while scheduled) | Passed (user report: still scheduled and the officer's own, with the usual note; database: no manager entry on it) |
| 13 | Dark, light, and about 390 px wide in both: Add task, the dialog with More options, Unscheduled Tasks | Passed (user report) |
| All | Linking, unlinking or deleting tasks changed none of the four cases | Passed (database: every case unchanged since seeding) |

**How A12c actually ran.**
- **First attempt.** The manager's case change went to Prepare inspection report, which A12b had already locked. It was
  recorded correctly, as its own `case_link` entry by the manager, but it did not show the main F-57 case.
- **Same attempt, scheduled block.** The officer returned Inspect affected area before any manager change was saved on
  it, so no manager change is recorded there. The user reported no error message, and none was investigated.
- **Repeat.** Done on Contact repair contractor, an unscheduled task still the officer's own, and it passed.
- **Not shown live:** a scheduled block keeping its time after a case-only change, and the officer staying locked out
  after returning it. Both are covered by the automated F-57 subtests and the Edit duty payload check (§15.7).

**Observations.**
- No new finding.
- The block times shown in the browser (for example Inspect affected area, 11:45 am–12:15 pm) matched the database.

**Housekeeping.**
- **The live API:** still listening on port 3000 (PID 46964) at the final check. With the user's approval, I stopped it
  by its process ID, and port 3000 is free.
- **For the user:** sign out of the private window, and delete any leftover SYNCAI-TEST 4E and 4E.1 Outlook meetings.
  This check created no meetings.
- **`syncai-a001-pg` removed** with its volume, with the user's approval, once the live API had stopped. It also held
  `syncai_test`, so a later database test run needs a new disposable container. No other container or volume was touched.

**Classification (approved by the user on 30 Dec 2026).**
- **A001: Fully implemented for the approved design (option A)**, on the evidence of the local verification (§15.3,
  §15.6, §15.7) and this live check.
  - **Not verified:** the school or EMS Microsoft tenant, and a live Microsoft manager sign-in.
  - **GitHub Actions has not run.**
  - **Merge and deployment:** F-55 remains a mandatory pre-merge and deployment blocker, and the Railway migrations still
    need a decision (F-30).
- **A010:** stays Partially implemented.
- **The conservative ownership policy** remains an approved implementation decision, not a confirmed EMS requirement.
- **Category B:** stays frozen.

### 16. Merge of `main` into `feature/smart-planning`, 31 Dec 2026

**Status: merge resolved and staged, not committed, for the user's review. GitHub Actions has not run.**

*Update, 31 Dec 2026: after this review the user committed the merge locally as `3b1babe` (parents `6fc7e65` and `ae8abf6`). It is not pushed, and GitHub Actions has not run. The rest of this section describes the state before that commit.*

#### 16.1 What is merged

- **`main` at `ae8abf6`.** Since the merge base (`a1f8d60`), three pull requests:
  - #35 (`b726d4e`, 16 Dec): this branch, squash-merged;
  - #36 (`add4542`, 20 Dec): ripple and attendance;
  - #39 (`ae8abf6`): Case Action Centre, WhatsApp and assessment documentation, 70 files.
- **31 add/add conflicts** were in files that #35 had put on `main` and `main` had not changed since. This branch's version was kept: on `main` each is byte-identical to the #35 version.
- **3 files** changed on `main` but not on this branch since #35 take `main`'s version: `AdminPortal.jsx`, `server/src/index.js` and `server/test/cases.test.js`.
- **Merged by hand:**
  - `server/src/app.js`: `main`'s `database_unavailable` handling, plus this branch's `req.identity` (the email source reader needs it);
  - `.github/workflows/ci.yml`: `main`'s workflow, plus `SYNCAI_DB_TESTS_DISPOSABLE` and `SYNCAI_REQUIRE_DB_TESTS`, which this branch's database suites need;
  - `server/src/db.js`: see §16.2.
- **Clean three-way merges:** `MemberPortal.jsx` and `strings.js`.

#### 16.2 Migration renumbering (F-55), approved by the user

| Version | Name | Origin |
|---|---|---|
| 1–11 | unchanged | `main` (teammates) |
| 12 | `planning_email_imports` | this branch, was 7 |
| 13 | `planning_email_duplicate_review` | this branch, was 8 |
| 14 | `planning_progress_travel_snapshot` | this branch, was 10 |

- **Only the numbers changed.** The names, SQL and order are identical to the old 7, 8 and 10. Versions, names and SQL of `main`'s 1–11 are identical to `main` (checked in code, §16.3).
- **The required-schema check** is `main`'s list, plus this branch's two tables and two columns.
- **This branch's tests** (`duties`, `emailPlanning`, `planningBooking`) now refer to 12–14. Four source files had comments updated; no code changed.
- **Teammate tests, changed with the user's approval:**
  - `cases-crud-unit.test.js`: 12–14 appended to its three pinned migration lists;
  - `cases.test.js`: 12–14 appended to its seven pinned lists, and three full-rerun counts changed from 11 to 14;
  - `cases.test.js`, the V8 upgrade test's expected message (approved after the first run, §16.4): the four planning items and 12–14 added. It still checks every missing item, in order, and every pending migration.

#### 16.3 Migration verification (throwaway PostgreSQL 16, 21/21)

- **Where.** A throwaway container, `syncai-merge-pg` (`postgres:16-alpine`, loopback port 55433). One new database per scenario, each dropped afterwards. With the user's approval, the container was removed with its volume after the final verification.
- **Evidence.** `.cache/merge-2026-12-31/logs/migration-check.log`.

| Scenario | Result |
|---|---|
| Registry | Versions 1–14 in order, unique; `main`'s 1–11 identical; the old 7, 8 and 10 are now 12–14 with identical names and SQL |
| Fresh database | Applies 1–14 in order; the ledger matches; `verifySchema` passes; a rerun applies nothing and skips 14 |
| Upgrade from `main` (1–11, with rows) | `verifySchema` first reports 12–14 as pending; the upgrade applies exactly 12–14 and skips 11; existing rows unchanged; a rerun is idempotent |
| Upgrade from #35 (1–6) | Applies 7–14 and skips 6; `verifySchema` passes |
| A database migrated by this branch before the merge (1–8 and 10) | Refused: "Migration version conflict detected", at exactly 7, 8 and 10. The ledger is unchanged and no column is added. The read-only start-up check also refuses it |

- **PostgreSQL 18:** not run locally; deferred to the CI matrix.

#### 16.4 Tests, lint and build (local CI-equivalent)

- **Backend, full suite, CI settings:**
  - First run: 319 tests, **318 pass, 1 fail**, 0 skipped, 0 cancelled.
  - Evidence: `.cache/merge-2026-12-31/logs/backend-run1.log`, kept as it was.
  - **The failure.** `cases.test.js:1292`, *upgrades an existing V8 PostgreSQL database cleanly to V9…*. Its expected message hard-codes `main`'s full "Missing:" list. The merged check correctly adds this branch's four items in the middle of that list, so the pattern no longer matches.
  - **Not a product defect.** The database state and the error are both correct, and no reordering of the list can satisfy the pattern.
  - **Fix, approved by the user:** the four items, and 12–14, added to that one expected message. Tried first in a scratch copy, where `cases.test.js` passed 46/46 (`cases-proposed-regex.log`).
  - **Full rerun after the fix: 319/319 pass, 0 fail, 0 skipped, 0 cancelled** (`backend-run2.log`). CI's own "skipped 0" check passes on that log, and it contains no connection string.
- **Frontend:** 40 files, **320/320 pass**, 0 skipped.
- **Lint:** 0 errors.
  - Client: 32 warnings (19 before the merge; `main` has 32).
  - Server: 11 warnings (8 before; `main` has 10).
  - Every warning in the merged tree is already in one of the two parents.
- **Build:** passes. The 500 kB chunk advisory was already there. Chunk sizes, compared with the A001 build:

| Chunk | A001 build | Merged |
|---|---|---|
| TeamCalendar | 479.93 kB | 491.62 kB |
| index | 773.40 kB | 852.95 kB |
| planning | 1,081.06 kB | 1,161.06 kB |

- **Other checks:**
  - no conflict markers in any file;
  - package and lock files unchanged;
  - the only teammate files that differ from `main` are the two approved test files.

#### 16.5 Railway: the recorded migration history is unverified

- **Not accessed,** as instructed. **What Railway has recorded in `schema_migrations` is unverified.**
- **Why the old numbers are unlikely, but not ruled out:**
  - Since 7 Dec 2026 (`97d3fe7`), the API only checks a remote database read-only at start-up, and the migrate script refuses a remote database unless `MIGRATE_REMOTE_DATABASE=true` is set. Starting this branch's API against Railway would have refused to start, not recorded anything.
  - The old 7, 8 and 10 were never on `main`, and no deployment configuration for this branch exists.
  - A teammate's test notes Railway's ledger as V1–V6.
  - Railway would hold the old numbers only if someone deliberately ran the migrate script with `--yes` against it from this branch.
- **Prerequisite for any future deployment.** Before deploying anything that uses this code, someone with approved access must check Railway's ledger read-only, for example with `node --env-file=.env scripts/migrate.js --check`. Every recorded version must match the merged registry by name, with no conflicts reported.
  - **If the old numbers are recorded:** the merged API will refuse to start against Railway (as §16.3 shows). The team must decide the repair. Nothing here repairs a ledger.
  - **After verification:** F-30 still applies. Back up Railway, then migrate with team agreement.
- **Local databases.** Any database migrated by this branch before the merge is refused by the merged code: the email-import pilot database in `.cache/syncai-local/pg`, and any teammate's local database built from this branch. It was not touched. Recreating or repairing it needs the user's approval.

#### 16.6 Staging and what stays open

- **Staged:** every merge resolution, `db.js`, the renumbering edits, the approved teammate test edits and these documentation updates. No path is unmerged, and the index has no conflict markers.
- **Checked in the index:**
  - the only teammate files that differ from `main` are the two approved test files;
  - files changed only on `main` since #35 have `main`'s version;
  - package files, `preferences.jsx` and the prototype match `main`;
  - the three stashes are untouched.
- **Not in the merge:** `MY_TASKS_PROPOSAL.md` stays untracked. The outdated Ask SyncAI description ("the full planning engine is coming", `server/src/assistant.js`) is left for a separate fix.
- **Not committed or pushed:** the user commits after review. GitHub Actions, including PostgreSQL 18, has not run.
- **Deployment safeguards:** F-55 and F-30 stay open until Railway's recorded history is verified (§16.5) and the team approves.
- **Committed afterwards (31 Dec 2026):** by the user, locally, as `3b1babe`. It is not pushed. `MY_TASKS_PROPOSAL.md` stayed out of it.

---

### 17. Pull request review of `30d2a82`, 1 Jan 2027

**Status: changed and checked locally, not committed or pushed. GitHub Actions has not run on these changes.**

An independent review of the pull request from `feature/smart-planning` at `30d2a82` requested changes. The user approved fixes for both blocking findings and four of the additional ones, as narrow exceptions to the Category B freeze, and later the same day one follow-on correction: the case pickers use the server's case-link rule. The work was done in a separate worktree (`SyncAI-1-pr-review`, detached at `30d2a82`), so the open pull request's branch and the My Tasks branch were not touched. What changed, and the follow-up items for the team to agree, are in [SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md](SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md). Evidence is in `.cache/pr-review-2027-01-01/logs/`.

#### 17.1 Changes

| Finding | Change | Files |
|---|---|---|
| **Blocking:** Team Calendar cards no longer name the officer (a regression from `9d3ee8d`, 27 Dec 2026) | The officer is on the card's time line again, in semibold. The location, or else the category, follows as secondary detail where the card has room | `CalendarEventCard.jsx`, `planning.css` |
| **Blocking:** tasks can be linked to cancelled cases (also on `main` for the manager path) | `refuseInactiveCase`, used by `verifyCaseLink` (manager) and `verifyOwnCase` (officer), for new or changed links only: 409 `duty_case_archived` (manager; an officer still gets 404 `task_case_unavailable`), 409 `duty_case_cancelled` (a cancellation time or the cancelled stage, as in Case Action Centre), 409 `duty_case_closed` (unchanged) | `dutyStore.js` |
| Focus lost on the Cancel duty / Delete task confirmation | Focus moves to the question, as when a block is returned from a draft | `DutyDetails.jsx` |
| F-42: duplicate comparisons have no AI limit | 12 comparisons that would call Groq per person in 10 minutes. Past that, `busy`, not cached; the review still opens | `planningAdvisor.js` |
| F-21: email-import failures log nothing useful | `emailImportFailure`: method, route pattern, `errorName`, `errorCode`. Never the message, detail, stack or import id. The response is unchanged, so F-21 is only partly resolved | `app.js` |
| Outdated documentation references | Eight intake-document links fixed. `docs/architecture.md:365` proposed to Fel (§3 of the proposal). The API documentation, OpenAPI file and use cases gain the new codes and the limit | Category B docs |
| Follow-on to the case-link fix (approved by the user the same day): the case pickers filtered by stage only | `linkableCase`, the server's rule on the client: archived, cancelled (time or stage) and closed cases are not offered. Case Action Centre's list already leaves out archived and cancelled cases, so this is a safeguard. `DutyCasePicker` now keeps the cancellation and archive times the check needs. An existing link to an inactive case is still shown and kept on other edits | `planning.js` (end of file), `TaskCasePicker.jsx`, `DutyCasePicker.jsx` |

- **Line numbers kept.** The new helpers sit at the end of `app.js` and `dutyStore.js`, and the changed functions keep their length, so the API documentation's line references to those files stay correct. `planningAdvisor.js` moves by one line after line 95 and three after line 127; its 29 references in `api-documentation.md` and `openapi.yaml` were remapped from the diff and spot-checked.
- **Why the new tests are in new files.** `quickTaskCapture.test.js` already makes nearly 300 requests from one address, the API's limit per 15 minutes. Adding the case-link subtests there made later requests fail with 429. The regression tests therefore run with their own app and limiter in `caseLinkRules.test.js`; the limit was not raised and `quickTaskCapture.test.js` is unchanged.

#### 17.2 Verification (local CI-equivalent)

| Check | Result | Evidence |
|---|---|---|
| New regression tests, on the final code | Case links: 7 of 7 subtests. Email-import review: 3 of 3. Team Calendar officer: 4 of 4. Confirmation focus: 3 of 3. Case pickers: 7 of 7 | `server-full-run3.log`, `client-full-default-run1.log`, `case-picker-run3.log` |
| The same tests against the code at `30d2a82` | Case links: 5 of 7 subtests fail (the two that pass check active cases and unchanged parent cases). Team Calendar officer: 3 of 4 fail. Confirmation focus: both focus tests fail. Duplicate limit: both limit tests fail. Log line: its test fails. Case pickers: 4 of 7 fail, every test of what the pickers offer; the three that pass cover behaviour that was already right (the rule on its own, showing the server's refusal, and keeping a link on an unrelated edit) | `case-rule-against-original.log`, `officer-against-original.log`, `focus-against-original.log`, `email-review-original-advisor.log`, `email-review-old-log-line.log`, `case-picker-original-pickers-run2.log` |
| Mutants | Case rule: 3 of 3 caught (cancellation time only, cancelled stage only, archived check removed). Focus effect removed: caught (focus stays on the dialog surface) | `case-rule-mutant1.log` to `mutant3.log`, `focus-mutant-no-effect.log` |
| Backend, full suite, CI settings, final code | 330 tests: **329 pass, 1 fail**, 0 skipped, 0 cancelled. CI's "skipped 0" check passes, and the log holds no connection string. Before the restructuring in §17.1, run 1 gave the same result. Run 2 was stopped because the code changed during it, and its log is kept as partial | `server-full-run3.log`, `server-full-run1.log` |
| The backend failure | `cases.test.js:1292`, the V8 upgrade test (Fel's), fails at its expected "Missing:" message. The same 14 items appear in a different order. **Not caused by these changes:** it fails the same way on an unchanged export of `30d2a82` (2 of 2 runs) and on `cases.test.js` alone. `verifySchema`'s column query (`db.js`, on `main` since `97d3fe7`) has no `ORDER BY`, so PostgreSQL may return the list in any order, and the test hard-codes one. The same test passed on 31 Dec in this container, and the reviewer's CI passed on fresh databases. Not changed: the test is Fel's and `db.js` is shared. A fix (`WITH ORDINALITY` and `ORDER BY` in both queries) is for Fel to agree | `baseline-30d2a82-cases-run1.log`, `run2.log`, `diag-cases-alone.log` |
| Frontend, full suite, default parallelism | Before the picker correction: 42 files, **327 of 327** pass. After it: 43 files, 334 tests, **332 pass, 2 fail**. The two are Fel's `caseCommsRedesign.test.jsx` and `caseV5Crud.test.jsx`, which timed out at 15 s under full parallel load and pass alone (11 of 11); they are not changed. In the run before, one new picker test also timed out under load, so it was split into smaller tests with the same assertions. No timeout was raised | `client-full-default-run1.log`, `client-full-default-run3.log`, `client-full-default-run2.log`, `fel-cases-alone-run1.log` |
| Lint | Client: 0 errors, 32 warnings, none in a changed file. Server: 0 errors, 11 warnings, the same as after the merge; the one in `planningAdvisor.js` is the existing unused `dutyId`, 3 lines lower. Client rerun after the picker correction: the same | `client-lint.log`, `server-lint.log`, `client-lint-run2.log` |
| Build | Passes. TeamCalendar 491.81 kB, index 852.86 kB, planning 1,160.97 kB (merge build: 491.62, 852.95, 1,161.06). After the picker correction: 491.80, 852.75, 1,161.09 kB | `client-build.log`, `client-build-run2.log` |
| Documentation | OpenAPI parses, with no problems. Links and anchors in the Category B documents resolve | `openapi-check.log`, `docs-check.log` |

- **Caught by the new tests.** The first version of the picker correction filtered `DutyCasePicker`'s list after it had dropped each case's cancellation and archive times, so a case cancelled by time only, or archived, was still offered. Two of the new tests failed on it (`case-picker-run1.log`), and the picker now keeps those two fields.
- **Databases.** Tests used `syncai_test` in the local container `syncai-mytasks-pg`, through the guard (`SYNCAI_DB_TESTS_DISPOSABLE=true`). `syncai_live` and Railway were not touched.
- **Not run locally:** the prototype rules-engine tests, which CI runs under `faketime` (the prototype is unchanged), and PostgreSQL 18.

#### 17.3 What stays open

- **F-55 and F-30** stay mandatory pre-merge and deployment blockers until Railway's migration ledger is confirmed and the team approves. Railway was not accessed.
- **Follow-up items** (the follow-up document, §2): the Outlook wording, Accept on an outdated draft (also on `main`), My Plan translations, F-35, F-44 and date formatting.
- **Not committed or pushed.** The changes were copied into the main folder, on `feature/smart-planning`, for the user to review and commit. They reach `feature/my-tasks` when that branch next takes in `feature/smart-planning`. GitHub Actions has not run.

---

## Smart Planning: Phase 3D.2 Batch 4 gap analysis and completion proposal

*Part 4 of 11. Original: `SMART_PLANNING_BATCH4_GAP_ANALYSIS.md`.*

| | |
|---|---|
| Date | 26 December 2026 |
| Branch | `feature/smart-planning` (uncommitted working tree, Batches 1–3 applied) |
| Scope | The five Partially implemented Category B features: B012, B014, B015, B016 and B020. The five Fully implemented features (B011, B013, B017, B018, B019) are checked for regression impact only |
| Method | Read-only analysis of the proposal, prototype, tracker, parity report, audit, code and tests. One reproduction probe ran against a guarded, disposable local PostgreSQL 16 (Batch 1 guard). No production code, Case Action Centre, teammate code, prototype or Railway database was changed |
| Status | Approved with policy decisions Q1–Q7. **Sub-batch 4A is implemented and verified locally** (GitHub Actions not yet run): see [audit §14, Batch 4A](#14-phase-3d2-remediation-log). It follows Q1 (block, no override), so AC-4A-7 does not apply. The named planner warnings (4A item 4, AC-4A-8, F-52) were not part of the approved 4A requirements and are proposed for 4B. 4A was approved. **Sub-batch 4B is implemented, verified locally and approved (27 Dec 2026)** (GitHub Actions not yet run): see [audit §14, Batch 4B](#14-phase-3d2-remediation-log). It includes the named warnings (F-52) moved from 4A. For Q2 it uses Option 1, extended: the always-failing option is replaced by a conversion to the existing appointment-window workflow, with no new permission. Two differences from §10's expected coverage:<ul><li>B014 is proposed to stay Partial, because Outlook overlaps after acceptance are found only for the loaded period and have not been verified against live Outlook data.</li><li>B015 and B020 are proposed as Fully implemented.</li></ul>**Sub-batch 4C is implemented, verified locally and approved (27 Dec 2026), with B016 kept Partial** (GitHub Actions not yet run): see [audit §14, Sub-batch 4C](#14-phase-3d2-remediation-log). Two differences from §10's 4C scope:<ul><li>The lock is narrower than AC-4C-4: only a booking kept at the same time and officer after work there is recorded. A recorded visit is kept with its travel when it leaves the plan, so remaining work can still be rebooked with a new site or buffer.</li><li>A recorded booking still in the plan followed the live travel rules until a manager changed it (L1). That is why B016 stayed Partial, and it became Sub-batch 4C.1.</li></ul>**Sub-batch 4C.1 (fixed-appointment historical travel) is implemented, verified locally and approved (27 Dec 2026). B016 is Fully implemented, and migration 10 is approved for local development only** (GitHub Actions not yet run): see [audit §14, Sub-batch 4C.1](#14-phase-3d2-remediation-log). It adds Batch 4's only migration, version 10 (a nullable `duty_progress.travel` JSONB column), approved in principle and applied only to disposable local PostgreSQL. Progress on a field visit captures the travel reserved before it in the same transaction, so a recorded appointment keeps it whatever changes later. Progress recorded before migration 10 keeps 4C's behaviour. This documented legacy limitation is retained, and no historical travel is fabricated for older progress records. **Mandatory pre-merge and deployment blocker (audit F-55).**<ul><li>This branch's migrations 7 and 8 have the same numbers as different migrations on `origin/feature/whatsapp-webhook`. Migration 10 does not resolve this.</li><li>No teammate migration was renumbered, modified or reconciled. The shared Railway database was not accessed.</li><li>The team will agree migration ordering and the applied migration history before merging or deploying.</li></ul>**Sub-batch 4D (weekly workload visibility) is implemented and verified locally, and was approved on 27 Dec 2026: B012 is Fully implemented, giving 9 Fully and 1 Partial (B014). The 85% approaching-limit threshold is a UI convention only** (GitHub Actions not yet run): see [audit §14, Sub-batch 4D](#14-phase-3d2-remediation-log). There is no migration. Differences from §6 and §7:<ul><li>**Day fields.** Each day reports `committedMinutes`, which is the union of all commitments, together with its parts: recorded, travel, booked, planned and Outlook. It also reports `proposedMinutes`, `actualMinutes`, `remainingMinutes` and `excessMinutes`, in place of `protectedMinutes` and an `overLimit` flag. `outlook` replaces `availability`. A new `freeMinutes` field gives confirmed free time, which can be smaller than the remaining capacity.</li><li>**Helper.** A new module, `server/src/planningWorkload.js`, builds each day from the planner's existing `buildAvailability()`, `committedMinutes()`, `freeIntervals()` and `travelLayout()`. `capacity()` was not extracted. The figures match what generation, the edit check and 4B's daily-limit conflict enforce, and tests pin this.</li><li>**Warnings.** 4B already names the day and its excess, so its warnings are reused and none are added. A day that is over only because of recorded or Outlook time gets no 4B warning. It is named in the header, the table and the review's "Over the daily limit" line.</li><li>**Header.** Narrow columns show a short label ("6h 20m", "30m over") beside the meter, not the meter alone. Amber marks a day approaching its limit. This uses a presentation threshold, not an EMS rule. Unknown Outlook shows its figures with a "?" marker and a dashed meter, not "–". The header also appears in the Week view.</li><li>**Data source.** The header always uses the live per-day figures from `GET /planning/availability`, with the open draft overlaid as proposed. The review dialog uses those figures when they match the draft's days and revision, and otherwise the figures stored with the draft.</li><li>**Review dialog.** The daily table is visible in the review. The breakdown by kind sits inside the existing collapsed "Capacity and workload".</li></ul>**Sub-batch 4E (Outlook meeting protection, B014) is implemented and verified locally; live Microsoft verification is outstanding** (GitHub Actions not yet run): see [audit §14, Sub-batch 4E](#14-phase-3d2-remediation-log). There is no migration and no new permission. Beyond §4.2 and 4B:<ul><li>**One reading of Outlook.** The browser and the server interpret every Graph state identically, against a shared fixture of 25 synthetic cases. Zero-length events hold no time, an unknown or missing status is busy, a private free event is free, and unreadable responses are never free.</li><li>**Every own commitment is checked.** The officer's accepted blocks, the travel before accepted visits, and their bookings without progress, whatever the category filter shows. Refresh Outlook also reloads the server figures.</li><li>**Scope.** Checking happens only while My Plan is open, for the loaded period. Broader monitoring was not built and needs a decision.</li><li>**Live check.** `server/.env` points at the shared Railway database, so the live check needs a separate local API on the disposable database. A guarded runbook is ready. **Proposed:** B014 stays Partial until the live evidence is collected.</li></ul>**Sub-batch 4E was approved on 28 Dec 2026** (B014 stays Partial; checking while My Plan is open is accepted). **Sub-batch 4E.1 is implemented and verified locally:**<ul><li>The travel before accepted bookings is listed with the calendar (`bookingTravel`) from the server's own layout.</li><li>It is drawn and checked against Outlook outside a draft, with the manager as the remedy.</li><li>New finding F-56: a meeting that overlaps a booking's travel releases the rest of that travel for planning. It is not fixed and needs approval.</li></ul>**Approved on 29 Dec 2026:** 4E, 4E.1, the live Microsoft check (E1–E14, a personal Microsoft account) and the UI fixes. B014 is Fully implemented for the verified personal Microsoft account workflow. **F-56 was then resolved locally:** the travel stays reserved and named. E13 is to be repeated live. |


---

### 1. Executive summary

None of the five features is missing. Each one schedules correctly on its happy path, and the automated planner enforces every hard constraint. The remaining gaps fall in two places:

1. **Paths that do not go through the planner.** Manager fixed bookings and blocks that were already accepted are not checked against the same constraints.
2. **What the officer and manager can see.** Per-day workload and specific conflicts are not shown.

Five root causes explain all of it.

| Feature | Main gap | Root cause | Reproduced |
|---|---|---|---|
| **B012** Weekly workload plan | Totals only. There is no per-day workload, capacity or overload view, and the over-limit warning does not name the day (F-07). Recorded time is hidden inside "Protected workload" (F-47) | RC-3: per-day capacity is computed but never returned | Yes (probe F-07) |
| **B014** Meeting protection | Manager bookings are never compared with the officer's Outlook. The "requires verified Outlook" option can never succeed (F-51). A meeting added after acceptance only produces a generic warning, and the officer cannot re-plan the block (F-06) | RC-1, RC-2, RC-5 | Yes |
| **B015** Repair appointment windows | Fixed appointments are not checked against the officer's availability: unavailable periods (F-04), working hours, days and lunch (F-48). A booking without a window can end after its deadline (F-49) | RC-1 | Yes |
| **B016** Field-visit travel buffers | Travel legs are not historical (F-46, now reproduced in 4 variants). Fixed visits can be booked with no travel gap (F-50). A single visit gets no buffer at all (F-27, a policy question) | RC-4, RC-1 | Yes |
| **B020** Schedule preference controls | All controls exist and the planner honours them. Manager fixed bookings bypass unavailable periods (F-04), working hours and lunch (F-48) and the daily limit (F-45). Temporary hours and per-weekday lunch scheduling have no tests (F-11) | RC-1 | Yes |

**Root causes**

- **RC-1. Manager bookings use a narrower check than the planner.** `verifyBooking` (`dutyStore.js:174-182`) checks overlaps with SyncAI commitments and, optionally, Outlook. It never builds the officer's availability (`buildAvailability`, `planningAvailability.js:110-147`). **One shared booking assessment fixes the booking-side gaps of B020, B015, B016 and B014 together.**
- **RC-2. Accepted blocks are final for the officer.** Nothing re-validates them when Outlook or availability changes, and only a manager edit can return them to the backlog (F-06).
- **RC-3. Per-day capacity is not exposed.** `capacity()` (`smartSchedule.js:25-34`) computes it per day, but `summarize()` returns weekly totals only (`smartSchedule.js:191-207`).
- **RC-4. Travel legs are held only by active entries** (`scheduleWorkflow.js:27-40`). Recorded visits that are later edited, cancelled or reassigned lose their legs.
- **RC-5. No cross-mailbox availability.** The server can read Outlook only with the signed-in user's own delegated token (`planningOutlook.js:45`). Booking routes do not pass even that (`app.js:389-395`).

**Proposed sequence (four sub-batches, each reviewed separately)**

| Sub-batch | Features | Root causes | Complexity |
|---|---|---|---|
| 4A | B020 and B015, plus B016's booking-side travel check | RC-1 | L |
| 4B | B014 | RC-2, RC-5 | M |
| 4C | B016 | RC-4, plus F-27 if approved | M |
| 4D | B012 | RC-3 | M |

**No database migration is needed for any recommended option.** *(Sub-batch 4C.1 later added one, migration 10, approved separately to close 4C's limitation L1: see the 4C.1 note in §7 (4C).)*

**Expected result:** all ten Category B features Fully implemented, verified locally. This depends on seven policy decisions (§9). It still excludes GitHub Actions, and live Microsoft verification where noted (§10).

---

### 2. Requirement baseline

#### 2.1 Sources and what they actually say

**Original proposal (Team 24 slides; transcribed from page images, with p19 checked directly).** The feature register lists Category B as **titles only**: "012 Weekly workload plan", "014 Meeting protection", "015 Repair appointment windows", "016 Field-visit travel buffers", "020 Schedule preference controls". The only descriptive wording is:

| Page | Exact wording | Bears on |
|---|---|---|
| p19 | "Weekly Workload - Provides a weekly overview of scheduled tasks, remaining capacity and potential scheduling conflicts" | B012 |
| p19 | "Daily Schedule - Automatically organises tasks around protected meetings, appointments and breaks while respecting officers' availability." | B014, B015, B020 |
| p19 | "Schedule Preferences - Enables officers to personalise their schedules based on working hours, lunch breaks and preferred focus periods." | B020 |
| p19 | "Generated Schedule - Allows officers to review, accept or discard proposed schedules before committing to them." | B011, B012 |
| p6 | "02 · Capacity-Aware Planning" / "Build achievable schedules around actual availability, meetings and travel." | B012, B014, B016 |
| p5 | "Durations, meetings and urgent work collide." / "Can today's work fit?" | B012, B014 |
| p4 | "Deadlines & Commitments" / "Meet SLAs, statutory deadlines and fixed appointments." | B015 |
| p7 | In scope, Property Officer: "Generate daily/weekly plans" / "Resolve scheduling conflicts". Supervisor: "Monitor team capacity and attendance" / "Identify workload risks" | B012, B014 |
| p9 | "Outlook Calendar" / "Read-only via Graph · tested locally" | B014 (no calendar writes) |
| p11 | M2 Smart Planning: "Calendar-aware schedule UI (M)" / "Daily/weekly planning (M)" / "Conflict handling & testing (S–M)" | all |

**Nothing in the proposal describes:** appointment windows, travel-buffer rules, manager booking or override authority, cross-mailbox checks, or the daily limit beyond an "8 h daily limit" visible in a screenshot. The proposal states no success criteria.

**Original prototype (business-logic reference only).** From `prototype/README.md:213-215`:

> "B014 and B015 · Protected commitments. The scheduler fits flexible work around fictional Outlook meetings, fixed repair appointments, and lunch. Expand **Why unavailable?** to see what reserves a time slot. Overlapping commitments produce a warning and retain their original times."
>
> "B011 and B012 · Daily and weekly planning. Generate a daily draft or a Monday–Sunday draft. The weekly view shows scheduled workload and remaining capacity for each day."
>
> "B020 · Schedule preferences. Configure working days, start and end times, lunch, preferred focus periods, and a daily hours limit. Set different lunch windows under **Lunch times by day**."

Business rules in the prototype code:

- **Per-commitment warnings.** `prototype/js/smartSchedule.js:71-93` warns, for each protected commitment, when it overlaps another, falls outside working availability (hours, working days, unavailable dates), overlaps lunch, extends past the task deadline, or is shorter than the remaining estimate. It also warns when protected time exceeds the daily limit. All of these are *warnings*. The commitment keeps its time.
- **Weekly view.** For every day, draft or accepted, `prototype/js/pages/smartPlan.js:77-112` shows scheduled and available hours, a meter, task and protected counts, and day-specific flags ("Over daily limit", "Deadline risk", warning count).
- **Travel.** The active My Plan scheduler has **no travel logic**. Only the older demo planner (`prototype/js/planner.js:44`) applied a flat 10-minute buffer after meetings. B016 therefore has no prototype business rule to follow.

**Parity report.**

- `SMART_PLANNING_PARITY.md:23` (B012): "Show per-day and weekly workload and capacity. Flag overload and distinguish unknown from confirmed availability."
- `SMART_PLANNING_PARITY.md:24` (B014 and B015): "Reject conflicting create and edit operations. Confirm how a manager can validate Outlook availability without seeing colleague meeting details, and define what happens when availability is unknown."

**Tracker, audit and Batches 1–3.** The tracker still lists B012, B016 and B020 as Fully or "Implemented". The audit reclassified them Partial on the evidence (§3 of the audit), and this analysis confirms that classification.

#### 2.2 Classification legend used below

- **E**: explicit requirement (proposal, prototype README or parity wording).
- **I**: implemented and evidenced.
- **G**: genuine requirement gap.
- **D**: technical defect.
- **O**: optional usability improvement.
- **P**: unconfirmed EM Services policy.

---

### 3. Reproduction evidence

Probe: `.cache/phase-3d2-batch4/probes/batch4-probe.mjs` (git-ignored). Output: `.cache/phase-3d2-batch4/probe-run.log`.

The probe ran through the real API and store against a disposable `postgres:16-alpine` on `127.0.0.1:55432`, behind the Batch 1 guard. Outlook was simulated as trusted own-account coverage, which is the production rule: OBO with the officer's own token. All dates are in December 2099. Times below are Singapore time.

| Probe | Set-up | Result |
|---|---|---|
| **F-46**, flexible visits, B **cancelled** | 150-min limit. Accepted: visit A 08:30–09:30 (Block 301), leg 09:30–10:00, visit B 10:00–11:00 (Block 302). A 30-min office task waits in the backlog. B completed (60/60), then cancelled | Before: protected 150, task unscheduled. After cancel: protected **120**, the leg is gone from the commitments, and the task is **placed at 09:30–10:00, inside the old travel slot**. Real committed time is 180 against a 150 limit |
| **F-46**, B **edited** | Same set-up; B retitled after completion | Identical: protected 120, task placed 09:30–10:00 |
| **F-46**, B **reassigned** | Same set-up; B reassigned after completion | Identical |
| **F-46**, fixed visits, B **cancelled** | Fixed bookings A 08:30–09:30 and B 10:00–11:00 at different sites, with a live leg of 30. B completed, then cancelled | Before: travel 30 and the task unscheduled. After: travel **0** and the task placed 09:30–10:00 |
| **Manager bookings** (officer: 120-min limit; unavailable 09:00–12:00; Outlook meeting 16:00–17:00) | Bookings: in the unavailable period; over lunch; a third hour beyond the limit; 20:00–21:00; Sunday; over the Outlook meeting; back-to-back fixed visits at different sites | **All accepted with 201.** Only a booking that overlaps another SyncAI booking is refused (409 `protected_overlap`). Requesting Outlook verification **always** returns 409 `outlook_unverified`, even for free time. Moving a booking into an unavailable period by edit: **200** |
| Officer's view of those bookings | The officer plans Tuesday and Wednesday | Generic warnings only: "Existing protected commitments overlap…", "Protected commitments and recorded work already exceed a daily workload limit.", "Some protected field visits have insufficient travel time…". No warning names the booking, the day or the constraint. Out-of-hours and lunch bookings get no warning at all |
| **F-06** | Accepted block 08:30–09:30, then an Outlook meeting appears at the same time | Generic overlap warning only. The block carries no conflict flag in the API, and the officer's attempt to release it returns **403** (manager-only route) |
| **F-07** | Weekly draft with a 300-min booking on a 240-limit Tuesday | The summary has no per-day fields (keys: totals, warnings, unscheduled, progress). The warning says "a daily workload limit" without naming Tuesday |
| **F-49** | `dutyInput()` called directly | A fixed booking with **no window** that ends a day after its deadline is **accepted**. The same booking **with a window** is refused |
| **F-53** | Code reading | `client/src/lib/graph.js:126,162` maps Outlook `showAs: 'unknown'` to `null`, so the calendar's overlap flag ignores it. The server treats `unknown` as busy (`planningOutlook.js:3`) |

---

### 4. Requirement traceability

#### 4.1 B012: Weekly workload plan

| Field | Detail |
|---|---|
| Original wording | Register title "Weekly workload plan" (E). p19: "Provides a weekly overview of scheduled tasks, remaining capacity and potential scheduling conflicts" (E). Prototype: "The weekly view shows scheduled workload and remaining capacity for each day" (E). Parity: "Show per-day and weekly workload and capacity. Flag overload and distinguish unknown from confirmed availability" (E) |
| Implemented (I) | <ul><li>Monday–Sunday generation over working days, with each day's limit enforced independently (`smartSchedule.test.js` weekly tests, Batch 2 F-01 tests).</li><li>Move or return proposals.</li><li>Weekly totals: available, planned, protected, travel, remaining, unscheduled and deadline risks (`ScheduleDraftDialog.jsx:126-137`).</li><li>Unscheduled reasons.</li><li>Unknown Outlook produces no bookable plan and a warning.</li></ul> |
| Missing or incorrect | <ul><li>**G:** no per-day workload or remaining capacity. The Work Week calendar shows blocks, not totals.</li><li>**G:** potential conflicts are not tied to a day.</li><li>**D (F-07):** the over-limit warning does not name the day.</li><li>**D (F-47):** recorded block time sits inside "Protected workload" with no explanation.</li><li>**G:** no workload view once the plan is accepted. The prototype and p19 show accepted days too; see Q6.</li></ul> |
| Findings | F-07, F-47, F-52 (new), F-33 (usability only) |
| Reproduction | Probe F-07 |
| Files | `server/src/smartSchedule.js` (summarize), `server/src/dutyStore.js` (`availability`, only if Q6 = yes), `client/src/features/planning/ScheduleDraftDialog.jsx`, `TeamCalendar.jsx` (`dayHeaderContent` at :467-471), `planning.css` |
| Remediation | Sub-batch 4D: a shared per-day workload helper feeding `summary.days[]`; day-named warnings; a compact per-day table in the review dialog; a small capacity indicator in the Work Week day header (§6.1). *(Implemented in 4D: one server helper on the planner's functions feeds `summary.days` and, for accepted weeks, `GET /planning/availability`. 4B's named warnings are reused, and the review has a daily table. The Work Week, Week and Day headers show the indicator. F-07 and F-47 are resolved locally; see §7, 4D.)* |
| Migration | None |
| Acceptance criteria | AC-4D-1 … AC-4D-7 (§7) |
| Regression tests | Engine: per-day values for daily and weekly drafts, midnight split, recorded and travel time, unknown Outlook, edits. DB: per-day values after progress, cancellation and acceptance. Component: header indicator states and the review table. Rendering: desktop and 390 px |
| Complexity | M |
| External dependencies | None. Outlook state is shown as given; no live access is needed beyond existing own-account behaviour |
| **Evidence for Fully implemented** | <ul><li>Every day of a weekly draft shows planned, limit and remaining minutes, and the numbers equal what the planner enforces.</li><li>Recorded and travel time are visible.</li><li>An over-limit day is named, and unknown Outlook is shown as unverified rather than as free.</li><li>Tests pin the numbers.</li><li>Screenshots show the Work Week view unchanged apart from the indicator.</li></ul> |

#### 4.2 B014: Meeting protection

| Field | Detail |
|---|---|
| Original wording | Register title "Meeting protection" (E). p19: "organises tasks around protected meetings, appointments and breaks" (E). p6: "around actual availability, meetings and travel" (E). Prototype: "fits flexible work around … Outlook meetings … Overlapping commitments produce a warning and retain their original times" (E). Parity: "Confirm how a manager can validate Outlook availability without seeing colleague meeting details, and define what happens when availability is unknown" (**P**) |
| Implemented (I) | <ul><li>Generation, manual edit and acceptance re-read the officer's own Outlook through OBO, using only busy metadata. Tentative, OOF, working-elsewhere and unknown count as busy. Free and cancelled events are skipped. Incomplete pages fail closed.</li><li>The draft fingerprint includes Outlook, so a meeting added after generation makes acceptance stale (`duties.test.js:295-300`).</li><li>All-day events are covered (`smartSchedule.test.js:216`). `calendarView` expands recurring occurrences.</li><li>Team mode shows no Outlook data.</li><li>Live-verified previously (tracker).</li></ul> |
| Missing or incorrect | <ul><li>**D (F-51):** `verifyBooking` calls `readOutlook` without a token, so "Booking requires verified Outlook availability" can never succeed. Without that option, a manager booking is never compared with the officer's meetings. Inherent: the manager cannot read another mailbox (RC-5, **P**).</li><li>**G (F-06):** a meeting added after acceptance leaves the accepted block in place with only a generic warning, and the officer cannot return the block to the backlog.</li><li>**D (F-52):** overlap warnings do not name the meeting or block.</li><li>**D (F-53):** the client ignores `showAs: unknown`.</li><li>The calendar does flag "Overlaps protected time", but only inside the "+N more" popover (`CalendarEventCard.jsx:126-134`).</li></ul> |
| Findings | F-06, F-51, F-52, F-53 (new), parity row 24 |
| Reproduction | Probes "Manager bookings" and F-06 |
| Files | `server/src/dutyStore.js` (`verifyBooking`; new release operation), `server/src/app.js` (one route, only if Q5 = yes), `server/src/smartSchedule.js` (named warnings), `client/src/lib/graph.js`, `CalendarEventCard.jsx`, `DutyDetails.jsx` or the accepted-block details, `AssignDutyDialog.jsx` (Outlook option per Q2) |
| Remediation | Sub-batch 4B: <ul><li>An owner-scoped "Return to backlog" for the officer's own future accepted flexible blocks with no recorded progress.</li><li>The conflict marker shown on the block itself.</li><li>Named overlap warnings.</li><li>Treat `unknown` as busy in the client.</li><li>The manager-booking Outlook policy per Q2: Option 1 (recommended) needs no new integration; Option 2 uses free/busy via Graph `getSchedule`.</li></ul> |
| Migration | None (both options) |
| Acceptance criteria | AC-4B-1 … AC-4B-7 |
| Regression tests | <ul><li>Engine: named overlap warnings; cancelled and free events ignored; `unknown` busy.</li><li>DB: release succeeds only for the owner's future, unrecorded, active block. It is refused for recorded, past, fixed or other officers' blocks. The effort balance returns to the backlog exactly once. Release races acceptance safely.</li><li>Route: release role gating.</li><li>Component: marker and release action.</li></ul> |
| Complexity | M (Option 1); L (Option 2) |
| External dependencies | <ul><li>**Local:** all engine, DB, route and component behaviour with simulated Outlook.</li><li>**Live:** OBO exchange, paging, recurrence expansion and all-day time zones were verified before for the officer's own calendar and are unchanged by Option 1. Option 2 needs a live work or school tenant with two accounts and organisation free/busy sharing. It cannot be verified locally beyond mocks</li></ul> |
| **Evidence for Fully implemented** | <ul><li>No path can place SyncAI work over a known meeting without a visible, named flag.</li><li>After acceptance, the officer can see the specific conflicting block and return it to the backlog.</li><li>The manager-booking behaviour matches the approved Q2 policy and the UI offers no option that cannot succeed.</li><li>Tests cover every path in the investigation list.</li><li>Under Option 2, live free/busy verification is also needed before claiming it.</li></ul> |

#### 4.3 B015: Repair appointment windows

| Field | Detail |
|---|---|
| Original wording | Register title "Repair appointment windows" (E, title only). p4: "Meet SLAs, statutory deadlines and fixed appointments" (E). Prototype: "fits flexible work around … fixed repair appointments … Overlapping commitments produce a warning and retain their original times" (E). Prototype rules: an appointment outside working availability, over lunch, past its deadline, or shorter than the remaining estimate gets a warning (E, prototype) |
| Implemented (I) | <ul><li>Flexible duties: placement, edits and acceptance all stay inside the window and before the deadline or SLA (`smartSchedule.js:75, 238-241`). The window must fit the duration before the deadline (`duties.js:94-96`).</li><li>Fixed bookings: protected; inside their window and before the deadline when a window exists (`duties.js:97-99`); never shorter than the estimate; rebooking required after partial progress.</li><li>Carry-over keeps the window. A manager edit returns accepted blocks to the backlog.</li></ul> |
| Missing or incorrect | <ul><li>**G (F-04, F-48):** a fixed appointment is not checked against the officer's unavailable periods, working hours, working days or lunch, on create, edit or reassignment. No warning is shown to the manager. The officer sees a generic warning, or none for hours and lunch.</li><li>**D (F-49):** a fixed booking without a window can end after its deadline or SLA. With a window it is refused.</li><li>**P:** cross-mailbox Outlook for bookings, shared with B014.</li></ul>The appointment-window model itself is complete. The missing requirement is **validation of fixed appointments against the officer's availability and deadline**, not a redesign |
| Findings | F-04, F-48, F-49 (new), F-44 (date bounds, optional) |
| Reproduction | Probe "Manager bookings" (create and edit); `dutyInput` check |
| Files | Shared with 4A: `planningAvailability.js` (assessment), `dutyStore.js` (`verifyBooking`), `duties.js` (override input), `AssignDutyDialog.jsx` |
| Remediation | Sub-batch 4A: one shared booking assessment (§7, 4A) |
| Migration | None |
| Acceptance criteria | AC-4A-1 … AC-4A-9 |
| Regression tests | Pure assessment tests per constraint, with boundaries (touching endpoints, midnight split, temporary hours, per-weekday lunch). DB tests for create, edit and reassign. Existing window and deadline tests unchanged |
| Complexity | S on top of 4A |
| External dependencies | None for availability. Outlook per Q2 |
| **Evidence for Fully implemented** | <ul><li>Every fixed-appointment write (create, edit, reassign, email approval) is assessed against unavailable periods, working hours and days, lunch, the daily limit, travel and the deadline.</li><li>Each violation is refused or explicitly overridden per Q1, never silently accepted.</li><li>The officer's plan names any protected appointment that conflicts with their availability.</li><li>Windows stay enforced through generation, edit, acceptance, carry-over and reassignment (existing tests plus the new DB tests).</li></ul> |

#### 4.4 B016: Field-visit travel buffers

| Field | Detail |
|---|---|
| Original wording | Register title "Field-visit travel buffers" (E, title only). p6: "Build achievable schedules around actual availability, meetings and travel" (E). No prototype rule (the active scheduler has no travel) |
| Implemented (I) | <ul><li>One configured leg (the larger of the two visits' buffers) between consecutive visits at different sites, placed before the destination. Same-site pairs are skipped.</li><li>Legs avoid Outlook, lunch, exceptions and other work, and count toward the limit.</li><li>Manual edits recalculate linked legs. Acceptance persists legs on the anchoring entry.</li><li>Fixed–fixed legs are recomputed live. A leg disappears when either end is cancelled or changed without progress, which is correct.</li><li>Covered by `smartSchedule.test.js:122-168`, DB persistence tests, and live checks with two visits.</li></ul> |
| Missing or incorrect | <ul><li>**D (F-46, reproduced):** after a visit with recorded progress is edited, cancelled or reassigned, its leg stops counting and its time is freed. New work is then placed inside the travelled slot and the day exceeds its limit by the leg's minutes. This happens for both flexible and fixed visits.</li><li>**G (F-50):** fixed visits can be booked back to back at different sites. Only the officer's review warns, generically.</li><li>**P (F-27):** a visit's configured buffer is reserved only when another visit at a different site precedes it. A single visit, or the first visit of the day, reserves nothing, although the manager entered a buffer for it.</li></ul> |
| Findings | F-46, F-50 (new), F-27, F-35 (interaction, see §5.3) |
| Reproduction | Four F-46 probe variants; "Manager bookings" (back-to-back visits) |
| Files | `server/src/dutyProgress.js` (`completedBlocks` or a sibling), `planningAvailability.js` (`buildAvailability` visits), `planningTravel.js` (only if Q3 changes the leg rule), `scheduleWorkflow.js` (snapshot), `dutyStore.js` (`availability`; edit lock per §7 4C) |
| Remediation | <ul><li>Sub-batch 4C: keep recorded field visits in the day's visit sequence, so their legs stay counted and protected with no migration. Flexible visits use the travel settings snapshotted in their accepted entry; fixed visits use the duty's values. Lock a field visit's travel buffer and location once progress is recorded, so the fixed reconstruction stays exact.</li><li>Implement F-27 per Q3.</li><li>Sub-batch 4A adds the booking-side travel check (F-50).</li></ul> |
| Migration | None for the recommendation. A migration is needed **only** for the alternative of storing exact travel on `duty_progress` without the edit lock. Not recommended. *(Sub-batch 4C.1: after 4C, exact travel on `duty_progress` was approved in principle as migration 10, in addition to 4C's narrow lock rather than instead of it, to close L1 for recorded bookings still in the plan.)* |
| Acceptance criteria | AC-4C-1 … AC-4C-6, and AC-4A-5 |
| Regression tests | <ul><li>Engine: historical visits create legs; no double counting while the visit is still active; same-site skip; the Q3 rule.</li><li>DB: the four probe variants become regression tests; a neutrality check that recording alone changes nothing; edit lock refusals.</li><li>Existing travel tests unchanged, unless Q3 changes the rule on purpose.</li></ul> |
| Complexity | M |
| External dependencies | None. No maps, routing APIs or AI estimates are proposed |
| **Evidence for Fully implemented** | <ul><li>A recorded visit's travel keeps counting and keeps its time through edit, cancel and reassignment (DB tests for flexible and fixed).</li><li>No booking path creates visits without travel or an explicit override.</li><li>The single-visit and first-visit behaviour follows the approved Q3 rule and is documented.</li><li>The probe's 180-against-150 scenario is impossible.</li></ul> |

#### 4.5 B020: Schedule preference controls

| Field | Detail |
|---|---|
| Original wording | Register title "Schedule preference controls" (E). p19: "Enables officers to personalise their schedules based on working hours, lunch breaks and preferred focus periods" (E). Prototype: "working days, start and end times, lunch, preferred focus periods, and a daily hours limit … Lunch times by day" (E). Prototype rules: commitments outside availability or over lunch get a warning (E, prototype) |
| Implemented (I) | <ul><li>Every control exists and is validated: working days and hours, default and per-weekday lunch, focus periods, a daily limit of 1–1440 minutes, unavailable periods, and temporary hours.</li><li>Preferences are saved under the officer lock and persisted, and drafts go stale when they change.</li><li>The planner honours all of them, including recorded work since Batch 2.</li><li>Managers cannot edit officers' preferences (an `officerId` field is refused).</li></ul> |
| Missing or incorrect | <ul><li>**G (F-04, F-48, F-45):** manager fixed bookings ignore unavailable periods, working hours and days, lunch, and the daily limit. The planner then schedules nothing more, but committed time already breaks the preferences.</li><li>**G (F-54):** an officer can add an unavailable period over an accepted block. The block stays, with only a generic flag, and cannot be released (fixed by 4B).</li><li>**D (F-11):** no tests for temporary hours or per-weekday lunch in scheduling.</li></ul> |
| Findings | F-04, F-45, F-48, F-54 (new), F-11, F-05 (**P**, out-of-hours Outlook) |
| Reproduction | Probe "Manager bookings" (create and edit) |
| Files | Shared with 4A |
| Remediation | Sub-batch 4A (shared booking assessment, override per Q1, F-11 tests). Sub-batch 4B (release, for F-54) |
| Migration | None. An override is recorded in the existing `duty_assignment_history.details` JSONB |
| Acceptance criteria | AC-4A-1 … AC-4A-9; AC-4B-2 |
| Regression tests | As B015, plus: temporary hours replace the window for that date; per-weekday lunch is honoured in generation, edits and assessment; preference changes still make drafts stale |
| Complexity | M (shared 4A) |
| External dependencies | None |
| **Evidence for Fully implemented** | <ul><li>Every scheduling write path (planner generation, edit and acceptance; manager create, edit and reassign; email approval) evaluates the same preference constraints through one shared function.</li><li>Violations are either refused or explicitly overridden and logged per Q1.</li><li>Temporary hours and per-weekday lunch have pinned tests.</li></ul> |

---

### 5. Cross-feature consistency

#### 5.1 Shared logic

| Shared piece | Used by today | Proposed reuse |
|---|---|---|
| `buildAvailability()`: windows, lunch, exceptions, commitments, visits | Planner snapshot; the unused `GET /planning/availability` | Also the booking assessment (4A) and per-day display (4D). One source of truth |
| `capacity()`: per-day protected, available and remaining minutes | Generation and the edit/acceptance validator | Extract it as a per-day workload helper. Use it for the daily-limit check on bookings (4A) and `summary.days[]` (4D). The number shown is then the number enforced |
| `travelLayout()` | Planner, edits, acceptance | Booking travel-gap check (4A); historical visits (4C) |
| Named per-commitment warnings | — | One helper produces them for planner warnings, booking refusals and the officer view (4A, 4B, 4D). This is the prototype's pattern |

**No feature gets its own constraint check.** RC-1 is fixed once, in 4A, and 4B to 4D build on it.

#### 5.2 Batch 2 distinctions preserved

| Concept | Where it lives | Change |
|---|---|---|
| **Calendar availability** (time blocked) | Commitments and slots | 4C adds historical visit legs. 4A only reads |
| **Committed workload** (minutes counted against the limit) | `capacity()` | Extracted, not altered. 4C adds legs that were wrongly dropped |
| **Actual completed effort** | `duty_progress.completed_minutes` | Unchanged. Shown separately from recorded block time (F-47) |
| **Remaining unfinished effort** | `effortBalance()` | Unchanged. 4B's release moves an unrecorded block's minutes from "future" back to "unscheduled" through the existing balance |

#### 5.3 Open findings that affect these features

- **F-33 (time-dependent fingerprint).** Usability only: extra `stale_schedule` refusals, never an invalid plan. It does not block completion. Recommend a separate fix later.
- **F-35 (progress before a block occurs).** It interacts with 4C. A visit recorded early and then cancelled before it happened keeps its block and leg. That follows Batch 2's time-based policy, and the data-quality issue is F-35. Fixing F-35 would change B019 and the Batch 2 test set-up, so it stays open and is documented.
- **F-46.** Fixed in 4C.
- **F-47.** Fixed in 4D.
- **F-05 (out-of-hours Outlook reduces capacity).** An EMS policy question, still open. The per-day display will make it visible rather than hide it.

#### 5.4 Impact on the five Fully implemented features

| Feature | Affected by | Expected effect | Regression evidence |
|---|---|---|---|
| B011 Daily auto-schedule | 4C (legs, Q3), 4D (additive summary) | Placement changes only on days with recorded visits (correct) or under the Q3 rule (deliberate) | All `smartSchedule.test.js` and F-01 DB tests unchanged |
| B013 Calendar-aware blocks | 4A reads availability; 4B release | No planner change from 4A. Released blocks become free time | `planningAvailability.test.js`, edit and acceptance tests unchanged |
| B017 Focus periods | Q3 only | None unless field visits are focus-marked (rare) | Focus tests unchanged |
| B018 Task splitting | 4C (layout capacity) | Splitting excludes visits; capacity changes only with visits on the day | Split tests unchanged |
| B019 Carry-over | 4B release, 4C lock | Release returns only unrecorded blocks. Progress rules unchanged | `effortBalance` and carry-over DB tests unchanged, plus new release balance tests |

---

### 6. Proposed UI changes

Only where a requirement gap needs one. FullCalendar, the blue header, the toolbar, the Work Week default, filters, the drawer and the dialogs are unchanged.

#### 6.1 B012: day-header capacity indicator (Work Week and Day views, own plan only)

```
 ┌──────────────┬──────────────┬──────────────┐
 │ MON          │ TUE          │ WED          │   ← existing header (weekday + date)
 │ 14           │ 15           │ 16           │
 │ 5h 30 / 8h   │ ⚠ 9h / 8h    │ –  / 8h      │   ← new compact line (caption size)
 │ ▬▬▬▬▬▬▭▭     │ ▬▬▬▬▬▬▬▬     │ ▭▭▭▭▭▭▭▭     │   ← 3 px meter, neutral fill; attention colour only when over
 └──────────────┴──────────────┴──────────────┘
   Tooltip / aria-label: "Mon 14 Dec: 330 of 480 min. 150 protected
   (60 recorded), 30 travel, 150 proposed. 150 min remaining."
   "–" = Outlook unverified (not shown as free).
```

- **Data source.** The draft's `summary.days[]` when a draft covers the day. Otherwise, if Q6 = yes, `GET /planning/availability`, extended with the same helper.
- **Hidden** in team mode, Month view and when no data is available.
- **Under 40rem width** only the meter shows; the numbers stay in the tooltip.

#### 6.2 B012: review dialog, inside the existing "Capacity and workload" disclosure

```
 Day        Planned   Limit   Remaining
 Mon 14     330       480     150
 Tue 15     540 ⚠     480     0        Over by 60: protected work exceeds the limit
 Recorded blocks kept in the limit: 60 min   (F-47)
```

#### 6.3 B015 and B020: manager booking refused for constraints (Q1 = B)

```
 ⚠ This booking conflicts with the officer's availability:
   • Tue 22 Dec 10:00–11:00 is in an unavailable period
   • Tue 22 Dec would reach 180 of 120 min
 [ Change time ]   [ Book anyway… ]   → reason field (required, 500 chars), recorded in history
```

This uses a compact MessageBar inside the existing Assign Duty dialog, with no new dialog. The officer's unavailability reason is never shown; the system does not store one.

#### 6.4 B014: conflict marker and release

- The accepted, proposed or fixed card shows the existing "Overlaps protected time" text as a small warning icon on the card itself, not only in the "+N more" popover.
- The accepted-block details gain a secondary "Return to backlog" button, available only for the officer's own future, unrecorded, flexible blocks.

---

### 7. Implementation sub-batches

**Order rationale.** Your provisional order was B020 → B014 → B015 → B016 → B012.

- **B020 and B015 merge into 4A,** because they share RC-1. 4A also builds the per-day workload helper that 4D reuses.
- **4C must precede 4D,** so the displayed numbers include historical travel.
- **4B is independent** and keeps its place.

#### 4A: Shared manager-booking assessment (B020, B015; booking side of B016)

**Scope**

1. A new pure function `assessFixedBooking()` built on `buildAvailability()` for each Singapore day the booking touches. Outlook is left out (RC-5). It returns:
   - **hard conflicts** (unchanged, 409 `protected_overlap`): overlap with other fixed bookings, accepted blocks or their travel, plus recorded blocks (new, consistent with Batch 2);
   - **constraints** (Q1): `unavailable`, `outside_hours` (hours or non-working day; temporary hours honoured), `lunch`, `daily_limit` (per day, split at midnight, including recorded time and travel), `travel_gap` (F-50, via `travelLayout`), `after_deadline` (F-49, no window).
2. `verifyBooking` uses it on create, on booking-changing edits and reassignments (`dutyStore.js:558-561`), and on email approval, which goes through `createAssignment`.
3. If Q1 = B: an optional `constraintOverride: { codes, reason }`.
   - The codes must equal the current violations exactly; a stale override gets 409 again.
   - The reason is validated like Batch 3's: 1–500 characters, no control characters.
   - It is recorded in `duty_assignment_history.details`.
4. Planner warnings name the commitment, day and constraint (F-52). For example: "“Lift check” (Tue 22 Dec, 10:00–11:00) falls in an unavailable period. It stays protected."
5. Client: the constraint list and the override path in `AssignDutyDialog` (§6.3).
6. F-11: pure tests for temporary hours and per-weekday lunch in generation, edits and assessment.

**Files:** `server/src/planningAvailability.js` (or new `planningBooking.js`), `smartSchedule.js`, `dutyStore.js`, `duties.js`, `client/src/features/planning/AssignDutyDialog.jsx`, `planning.js`, `planning.css`, and tests. `app.js` is not expected to change, because the body already passes through `dutyInput`.

**Acceptance criteria**

- **AC-4A-1:** a booking in an unavailable period is refused (or overridden per Q1) on create, edit and reassignment.
- **AC-4A-2:** the same applies outside working hours or days, respecting temporary hours.
- **AC-4A-3:** the same applies to a booking that overlaps that weekday's lunch.
- **AC-4A-4:** the same applies when the day's committed workload, including recorded time and travel, would exceed the limit. The boundary is exact: equal to the limit is allowed.
- **AC-4A-5:** a fixed visit without enough travel gap to an adjacent visit at another site is refused or overridden.
- **AC-4A-6:** a fixed booking with no window that ends after its deadline or SLA is refused or overridden.
- **AC-4A-7:** an override needs the manager role, exact current codes and a valid reason. It is recorded in history, a stale override is refused, and an officer cannot override.
- **AC-4A-8:** the officer's plan names each protected booking that breaks their availability. No unavailability reason or Outlook detail is disclosed.
- **AC-4A-9:** existing behaviour is unchanged for compliant bookings. The planner, all existing tests and the windowed-booking rules are untouched.

**Verification:** pure, DB (guarded), route (override role), component (the dialog's constraint list and override, keeping form values), and desktop and mobile screenshots.

**Complexity:** L.

#### 4B: Meeting protection after acceptance (B014)

**Scope**

1. Owner-scoped "Return to backlog" for an accepted flexible block that is the officer's own, in the future, active and unrecorded. Taken under the officer lock; it deactivates the entry. Fixed bookings stay manager-only.
2. The conflict marker on the card (§6.4).
3. Named overlap warnings (Outlook versus block; exception versus block).
4. The client treats `showAs: unknown` as busy (F-53).
5. Manager-booking Outlook per Q2:
   - **Option 1:** replace the always-failing checkbox with a one-line note ("SyncAI can't check this officer's Outlook; the officer will see any overlap"). The server keeps refusing `requiresOutlook: true` for API compatibility.
   - **Option 2:** fail-closed free/busy through Graph `getSchedule`, using the manager's existing OBO token (delegated `Calendars.Read`) and `users.email`, keeping start and end times only.

**Files:** `server/src/dutyStore.js`, `scheduleWorkflow.js`, `app.js` (one route, approved separately), `smartSchedule.js`, `client/src/lib/graph.js`, `CalendarEventCard.jsx`, `TeamCalendar.jsx` or the accepted-block details, `AssignDutyDialog.jsx`, and tests. Option 2 adds `planningOutlook.js`.

**Acceptance criteria**

- **AC-4B-1:** release works only for the owner's future, unrecorded, active, flexible block. Every other case is refused with 404 or 409 and no write.
- **AC-4B-2:** after release, the effort returns to the backlog exactly once and an open draft goes stale. Release racing acceptance yields one consistent state.
- **AC-4B-3:** a block that overlaps a busy meeting or an unavailable period shows the marker on the card.
- **AC-4B-4:** warnings name the overlapping items.
- **AC-4B-5:** cancelled and free events are ignored, and `unknown` is busy, in both client and server (tests).
- **AC-4B-6:** no UI option can never succeed.
- **AC-4B-7 (Option 2 only):** free/busy verification fails closed and stores or returns no meeting detail. **Live verification is required** before claiming it.

**Verification:** pure, DB, route (release gating; Outlook routes unchanged), component, screenshots. Live: Option 2 only.

**Sub-batch 4E (follow-up, B014):**
- **What was found.** The browser and the server interpreted Outlook differently: zero-length events, missing or unrecognised statuses, private free events and non-midnight all-day events. The category filter hid conflicts. Travel before accepted visits was not checked. Refresh Outlook left the server figures stale.
- **What was fixed.** All of these, with tests and mutation checks. The 390 px message overflow is also fixed.
- **Live verification.** Prepared, not done; see the [audit §14, Sub-batch 4E](#14-phase-3d2-remediation-log).

**Complexity:** M (Option 1); L (Option 2).

#### 4C: Historical travel and the travel-buffer rule (B016)

**Scope**

1. Recorded field visits stay in the day's visit sequence, with no migration.
   - Flexible visits take `fieldVisit`, `travelMinutes` and `location` from their accepted entry's `details`, which are exact.
   - Fixed visits take them from the duty.
   - A visit is left out while the same block is still an active commitment (the Batch 2 de-duplication rule).
2. Lock a field visit's `travelMinutes` and `location` once progress is recorded: 409, mirroring `progress_effort_locked`.
3. Apply the Q3 rule for single and first visits.

**Files:** `server/src/dutyProgress.js`, `planningAvailability.js`, `scheduleWorkflow.js`, `dutyStore.js`, `planningTravel.js` (Q3 only), and tests.

**Acceptance criteria**

- **AC-4C-1:** in all four probe scenarios, the leg keeps counting and keeps its time, and the 30-minute task stays unscheduled.
- **AC-4C-2:** recording alone changes nothing (neutrality).
- **AC-4C-3:** a new visit placed after a recorded visit at another site still needs a leg.
- **AC-4C-4:** an edit to travel buffer or location after progress is refused; other edits succeed.
- **AC-4C-5:** the Q3 rule is applied and tested, and single-visit behaviour is documented.
- **AC-4C-6:** existing travel tests pass, or are updated only where Q3 deliberately changes the rule, with the change listed.

**Complexity:** M.

**Sub-batch 4C.1 (added after 4C was approved with B016 kept Partial).** Recorded travel must not depend on mutable working hours, exceptions or neighbouring visits once progress is recorded.

- **Scope:** capture the travel reserved before a field visit when its progress is recorded, in the same transaction and under the officer lock, in a nullable `duty_progress.travel` column (migration 10). NULL means not captured (legacy), and an empty list means no travel. No backfill.
- **Precedence:** captured travel, then 4C's history copy for older progress, then 4C's behaviour. Each visit's travel is counted once.
- **Acceptance:** the remaining limitation is reproduced first; captured travel survives neighbour, preference, edit, cancellation, rebooking and reassignment changes; nothing is invented; failed transactions leave nothing; migration upgrade, rollback and compatibility are tested.
- **Result:** see [audit §14, Sub-batch 4C.1](#14-phase-3d2-remediation-log).

#### 4D: Weekly workload visibility (B012)

**Scope**

1. A shared per-day workload helper feeds `summary.days[]`, one entry per day: `date`, `limitMinutes`, `protectedMinutes`, `recordedMinutes`, `travelMinutes`, `proposedMinutes`, `remainingMinutes`, `overLimit`, `availability` (`confirmed` or `unknown`).
2. Day-named warnings (F-07).
3. The review dialog table and the recorded row (§6.2, F-47).
4. The day-header indicator (§6.1).
5. If Q6 = yes, the same `days[]` on `GET /planning/availability` for weeks without a draft.

**Files:** `server/src/smartSchedule.js`, `dutyStore.js` (Q6), `client/src/features/planning/ScheduleDraftDialog.jsx`, `TeamCalendar.jsx`, `planning.css`, and tests.

**Acceptance criteria**

- **AC-4D-1:** every working day of a daily or weekly draft has a `days[]` entry whose numbers sum to the existing totals.
- **AC-4D-2:** per-day remaining capacity equals what generation and the edit validator enforce. This is tested by placing exactly the remaining minutes, then one more.
- **AC-4D-3:** recorded and travel minutes are reported separately and counted once.
- **AC-4D-4:** an over-limit day is named in the warning and flagged in the table and header.
- **AC-4D-5:** unknown Outlook shows as unverified, never as free capacity.
- **AC-4D-6:** the header indicator appears only in own-plan time-grid views, is accessible (aria-label breakdown), and leaves the header layout, Work Week default and "+ more" grouping unchanged.
- **AC-4D-7:** desktop and 390 px screenshots show no layout regression.

- **Result:** implemented and verified locally; **approved on 27 Dec 2026** (B012 Fully). See [audit §14, Sub-batch 4D](#14-phase-3d2-remediation-log).
  - AC-4D-1 to AC-4D-7 are covered by 12 pure tests, 3 PostgreSQL subtests and 11 frontend tests.
  - All 16 server and 13 client mutations were caught.
  - Desktop and 390 px screenshots were taken of seven scenes.
  - Local CI-equivalent run: 242/242 pass.
  - AC-4D-4 is met through 4B's existing named warning plus the table and header. No second warning was added.

**Complexity:** M.

---

### 8. Test plan

| Requirement area | Pure engine | DB (guarded) | Route auth | Component | Desktop and mobile rendering | Live Microsoft |
|---|---|---|---|---|---|---|
| Booking assessment (B015, B020, B016 booking side) | ✓ each constraint and boundary | ✓ create, edit, reassign, email approval, override record, officer-lock race with exception save | ✓ override is manager-only | ✓ constraint list and override | ✓ | — |
| F-11 temporary hours and per-weekday lunch | ✓ | ✓ (exception persistence already covered) | — | — | — | — |
| Release accepted block (B014, B020) | ✓ balance | ✓ ownership, recorded, past, fixed, races | ✓ new route | ✓ action and marker | ✓ | — |
| Outlook edge cases (B014) | ✓ cancelled, free, unknown, all-day, overlap | ✓ stale after a meeting change (exists) | — | ✓ `unknown` busy | — | Own account: re-check optional (unchanged code). Option 2: **required** |
| Historical travel (B016) | ✓ | ✓ four probe variants, neutrality, edit lock | — | — | — | — |
| Q3 travel rule (B016) | ✓ | ✓ persistence | — | ✓ calendar travel event | ✓ | — |
| Per-day workload (B012) | ✓ daily, weekly, midnight, recorded, travel, unknown | ✓ after progress, cancellation, acceptance | ✓ availability route unchanged | ✓ header and table | ✓ | — |
| Fully implemented features | Existing suites | Existing suites | Existing | Existing | — | — |

**Verification rules (unchanged from Batches 1–3)**

- Guarded disposable PostgreSQL only.
- No raised timeouts and no weakened assertions.
- Mutation checks for each new rule.
- Local CI-equivalent results reported separately from GitHub Actions, which has not run.
- No new tools or dependencies without approval; existing Vitest, Testing Library, `node:test`, oxlint and headless Edge are enough.

---

### 9. Business-policy questions

| # | Question | Alternatives | Recommendation (conservative default, not an EMS policy) |
|---|---|---|---|
| **Q1** | Should manager fixed bookings follow the officer's availability (unavailable periods, working hours and days, lunch, daily limit, travel gap, deadline)? | **A.** Hard block. **B.** Block by default; the manager may override with a recorded reason. **C.** Allow with a visible warning to manager and officer. **D.** Status quo (silent) | **B.** It never silently breaks the officer's declared availability, keeps manager authority for genuine operational needs, is auditable, and matches the prototype's "warn, keep protected" behaviour. Nothing in the original material establishes an override authority, so B keeps the decision with the manager rather than inventing a rule |
| **Q2** | How should manager bookings handle the officer's Outlook? | **1.** No cross-mailbox check: say so honestly in the UI, flag any overlap to the officer, and keep both protected (prototype behaviour). **2.** Free/busy through Graph `getSchedule` with the manager's delegated `Calendars.Read`, failing closed. Needs a live tenant | **1** now (no new integration; locally verifiable). **2** as an optional later step after live access is confirmed |
| **Q3** | Should a visit's configured travel buffer apply when no other visit precedes it (first or only visit)? | **a.** Status quo: legs only between visits; documented as an assumption awaiting EMS (F-27). **b.** Reserve the buffer before every visit, unless the previous commitment is a visit at the same site. **c.** As b, plus a return leg after the last visit | **b.** The manager-entered buffer is currently ignored for isolated visits, which conflicts with "achievable schedules around … travel". c invents an end-of-day destination. With **a**, B016 can only be marked Fully implemented "under a documented assumption" |
| **Q4** | Should a recorded visit's travel keep counting after the visit is edited, cancelled or reassigned? | Yes, consistent with Batch 2 Option A / No | **Yes**, plus the edit lock (4C). This is time-based accounting, the same assumption as Batch 2 |
| **Q5** | May officers return their own accepted, unrecorded, future flexible blocks to the backlog? | Yes / No (manager only) | **Yes.** Their own unrecorded work only. Fixed bookings stay manager-only |
| **Q6** | Should the weekly capacity indicator also show for weeks without a draft (the accepted plan)? | Yes / Draft only | **Yes.** p19 and the prototype show accepted weeks. It costs one extra request per week change in own-plan time-grid views |
| **Q7** | Is a fixed appointment ending after its deadline or SLA a hard error or a constraint? | Hard (like the windowed rule) / Constraint per Q1 | **Constraint per Q1.** An overdue duty may still need a booking. The existing windowed rule is unchanged |

Still with EMS and out of scope here: F-05 (out-of-hours Outlook and capacity); whether the daily limit is time-based (Batch 2 Option A); B019 correction authority.

---

### 10. Expected final Category B coverage

| Feature | Now | After approved sub-batches | Conditions and remaining limitations |
|---|---|---|---|
| B011 | Fully | Fully | Regression suites pass |
| B012 | Partial | **Fully** (4D) | *Approved Fully after 4D (27 Dec 2026)* |
| B013 | Fully | Fully | — |
| B014 | Partial | **Fully** (4B, Q2 = 1) | Policy: no cross-mailbox check, documented. With Q2 = 2, Fully only after live verification. *After 4B it stayed Partial (approved): overlaps after acceptance are found only for the loaded period, and they have not been verified against live Outlook. After 4E (approved): still Partial. After 4E.1 (proposed): booking travel is also checked. Still Partial, pending live evidence and the F-56 decision* |
| B015 | Partial | **Fully** (4A) | — |
| B016 | Partial | **Fully** (4A, 4C, 4C.1, Q3 = b) | With Q3 = a: "Fully under a documented assumption". After 4C it stayed Partial for L1, which 4C.1 addresses. *Approved Fully after 4C.1 (27 Dec 2026), with the legacy-data limitations retained* |
| B017 | Fully | Fully | — |
| B018 | Fully | Fully | F-34 remains a minor form issue |
| B019 | Fully | Fully | F-35 stays open (documented) |
| B020 | Partial | **Fully** (4A, 4B) | — |

**Result:** 10/10 Fully implemented, verified locally.

*Actual, 27 Dec 2026:* 9 Fully and 1 Partial (B014) after the approval of 4D. After 4E (approved) and 4E.1, B014 stays Partial until live Microsoft evidence is collected and F-56 is decided. Category B is not complete. Merging or deploying is also blocked until the team resolves the migration numbering (F-55).

*Actual, 29 Dec 2026:* after the live check, the user approved B014 as **Fully implemented for the verified personal Microsoft account workflow**. All ten Category B features are recorded as functionally implemented, with the documented limitations and deployment blockers retained. The school or EMS tenant and a live Microsoft manager sign-in are not verified. F-56 is resolved locally, and E13 is to be repeated live. F-55 still blocks merging and deploying.

**Not claimed:** GitHub Actions (pending an approved push), a live Microsoft manager sign-in, the Railway migration (F-30), and any EMS policy confirmation.

---

### 11. New findings recorded by this analysis

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| F-46 | Low → **Medium** | *(Updated.)* Reproduced for flexible visits (cancel, edit, reassign) and fixed visits (cancel). New work is placed inside the travelled slot and the day exceeds its limit by the leg's minutes | Probe |
| F-48 | Medium | Manager fixed bookings ignore the officer's working hours, working days and lunch (extends F-04). Edits too | Probe |
| F-49 | Medium | A fixed booking without an appointment window can end after its deadline or SLA. With a window it is refused | `duties.js:94-99`; direct check |
| F-50 | Medium | Fixed field visits at different sites can be booked with no travel gap. Only the officer's review warns, generically | Probe |
| F-51 | Medium | "Booking requires verified Outlook availability" can never succeed: booking routes give `readOutlook` no token, so it returns `null`. Without the option, bookings are never compared with Outlook | `dutyStore.js:181`, `app.js:389-395`, `planningOutlook.js:45`; probe |
| F-52 | Low | Plan warnings about protected commitments are generic. They do not name the commitment, day or constraint, unlike the prototype | Probe |
| F-53 | Low | The client treats Outlook `showAs: unknown` as not busy, while the server treats it as busy, so the overlap flag misses it | `graph.js:126,162`; `planningOutlook.js:3` |
| F-54 | Low | An officer can add an unavailable period over an accepted block. The block stays, flagged generically, and cannot be released (see F-06) | `planningExceptions.js:22-49` |

The audit and tracker will be updated with these findings and the sub-batch outcomes as each sub-batch is approved and implemented. They are not updated yet, because this stage is a proposal.

---

## Smart Planning PostgreSQL tests

*Part 5 of 11. Original: `smart-planning-database-tests.md`.*

Four backend suites exercise Smart Planning against a real PostgreSQL database:

| Suite | What it covers |
|---|---|
| `server/test/duties.test.js`, *PostgreSQL duties persist, enforce team scope and protect against stale writes* | Team scope and authorisation, draft generation, stale detection, atomic and concurrent acceptance, travel persistence, splitting, carry-over, exceptions. From Phase 3D.2 Batch 2, five F-01 subtests check that recorded work keeps consuming the daily workload limit: regeneration, edits, cancellation, reassignment, Singapore midnight, every kind of block, racing progress and acceptance. From Sub-batch 4C, eleven subtests check that a recorded field visit's travel is kept, counted once and protected after cancellation, edits and reassignment, including concurrency, and over-limit days. Each uses its own officers and December 2099 dates. From Phase 3D.2 Sub-batch 4A, five more subtests (`4A: …`) cover the shared manager-booking check:<ul><li>each reproduced invalid booking refused with its code (unavailable, lunch, outside hours, non-working day, daily limit, travel gap), the deadline or SLA rule, and recorded work;</li><li>travel buffers end to end;</li><li>edits that leave out only the booking's own reservation, and refused edits that change nothing;</li><li>reassignment against the receiving officer;</li><li>concurrency: two managers, a combined daily limit, booking against acceptance and against a preference change in both orders, reassignment against a direct booking, opposite reassignments without deadlock.</li></ul>From Phase 3D.2 Sub-batch 4B, six more subtests (`4B: …` and `F-11: …`, in the week of 28 Dec 2099) cover officer release and post-booking conflicts:<ul><li>release rules: other officers, recorded, started, repeated, split siblings kept, effort returned once, history row, stale draft;</li><li>field-visit release: legs dropped together, and refused with no change when another visit would lose its travel time;</li><li>defensive refusals for rows the API never creates, inserted with SQL (a fixed booking with a plan block, a field visit awaiting review);</li><li>post-booking conflicts named for the officer, the manager and a colleague, including a legacy booking inserted with SQL;</li><li>a draft made before a preference or exception change is stale, and the regenerated draft follows it;</li><li>concurrency: two releases, release against progress, a manager's edit, cancellation and draft acceptance in both orders, and release after reassignment.</li></ul>From Sub-batch 4C.1, eight more subtests (`4C.1: …`, in January and February 2100) cover travel captured with progress (migration 10, `duty_progress.travel`):<ul><li>a recorded appointment keeps its captured travel when the visit before it is cancelled or moves site, when working hours, temporary hours, unavailable periods or lunch change, and when it is edited, cancelled, rebooked or its rest reassigned;</li><li>an empty capture stays empty (nothing invented), several records keep their own travel, and a flexible visit keeps travel another block held;</li><li>progress without a capture (legacy) falls back to 4C, and captured travel wins over a disagreeing history copy, counted once;</li><li>failed progress transactions leave no row and no capture;</li><li>concurrency: progress against the earlier visit's cancellation, a working-hours change, and the appointment's cancellation, edit and reassignment, in both orders;</li><li>last, the migration itself: an upgrade from a version-8 database with every existing row preserved and nothing backfilled, a failure inside migration 10 rolled back completely, and the column's shape check.</li></ul>From Sub-batch 4D, three more subtests (`4D: …`, in the weeks of 15 and 22 February 2100, each with its own officers) check the per-day workload on `GET /planning/availability`:<ul><li>an accepted week's figures follow a manager booking and its travel, recorded progress, cancellation, a changed limit, temporary hours, unavailable periods and week navigation. Recorded time keeps its whole reservation while actual effort is reported beside it, including the legacy fallback with the capture cleared. Effort recorded at 07:00 Singapore time counts on that Singapore day. Each officer sees only their own workload;</li><li>a draft's blocks are proposed, never committed. The live figures deep-equal the draft's stored `summary.days` through editing, another week, discarding, acceptance (proposed becomes planned) and release (the minutes come back);</li><li>an over-limit day is named with its excess in 4B's existing warning, and Outlook that can't be verified gives no confirmed free time.</li></ul>From Sub-batch 4E, four more subtests (`4E: …`, in the week of 1 March 2100, officers e1–e4) check Outlook meeting protection with simulated Outlook. Each restores the simulated calendar afterwards:<ul><li>a meeting added, moved or removed after generation makes acceptance `stale_schedule` with the draft unchanged. Outlook that can't be verified gives `outlook_unverified` with nothing accepted. Once Outlook is back, the same draft is accepted;</li><li>an edit into a meeting gives `proposal_conflict` with clear suggestions and the draft unchanged. An edit while Outlook is unverified is refused. An edit into free time is accepted;</li><li>an accepted block that a meeting now overlaps keeps its time, and its workload counts the overlap once. Release, replanning clear of the meeting, and acceptance update the workload, which persists. A fixed booking cannot be released;</li><li>a manager booking that requires Outlook is refused. An appointment-window duty gets no entries while Outlook is unknown, and with confirmed Outlook it is planned inside its window, clear of the meeting, and accepted.</li></ul>From Sub-batch 4E.1, two more subtests (`4E.1: …`, in the week of 8 March 2100, officers g1 and g2) check the travel before accepted bookings in the calendar listing (`bookingTravel`):<ul><li>The day's first visit lists its buffer, the next visit at the same site none, and another site one. The listed minutes equal the workload's travel, counted once.</li><li>A day or week lists only its own legs. The manager and a colleague get none.</li><li>Recording the work moves the leg to recorded travel with its migration-10 capture. With the capture cleared (legacy progress) it is still recorded only.</li><li>An open draft adds nothing to the listing. After acceptance, the leg into the booking is held by the accepted block and is not listed again.</li></ul>Before each block of subtests (4A, 4B and 4C.1) the test API is restarted, so they get their own allowance under the unchanged rate limit |
| `server/test/emailPlanning.test.js`, *email imports upgrade safely, require manager approval, deduplicate, and use existing scheduling* | Migrations 7 and 8 (numbered 12 and 13 since the merge of `main`, 31 Dec 2026) over existing data, email-import submission and idempotency, duplicate review, manager approval and rejection, backlog to draft to acceptance. From Sub-batch 4A: an approval over lunch is refused by the shared booking check and leaves the request pending, with no duty created |
| `server/test/emailPlanning.test.js`, *managers can reject any pending email request with a reason; the first decision is final* (Phase 3D.2 Batch 3) | General rejection (F-03), in its own random schema with the planning dates from `planAt()`:<ul><li>payload and reason validation;</li><li>401, 403 and a cross-team 404 identical to an unknown ID;</li><li>stored fields and database time;</li><li>late approval;</li><li>identical and conflicting retries;</li><li>queue, candidate and duplicates-endpoint exclusion;</li><li>replay of the same and a copied task;</li><li>officer status;</li><li>approval and rejection racing in both orders, and two identical rejections racing;</li><li>a forced failure that leaves the request pending;</li><li>persistence after re-migration;</li><li>no Microsoft, Outlook or AI call during decisions.</li></ul>The race subtests hold the row lock in a test transaction and release it once `pg_stat_activity` shows both requests waiting. This needs no extra privilege, because every connection uses the same database user |
| `server/test/emailIntake.test.js`, *synthetic Outlook intake preserves reported concerns and a pending receipt across API restart* | Email intake receipts across an API restart |
| `server/test/quickTaskCapture.test.js`, *PostgreSQL: A001 officer tasks and case breakdowns* (Phase 5A) | Officer self-capture and case breakdowns (13 subtests; three added for F-57 on 30 Dec 2026):<ul><li>creation without Outlook or AI;</li><li>refused fields and roles, and the store's own account checks;</li><li>own-case linking, every unauthorised case, and access changing before submission;</li><li>atomic rollback;</li><li>manager visibility;</li><li>planner rules, drafts and acceptance;</li><li>weekly limits;</li><li>edit, delete and release;</li><li>team moves and manager changes ending officer rights;</li><li>linked progress, with the case unchanged and its deletion only unlinking;</li><li>concurrency through the officer lock;</li><li><b>F-57:</b> a manager linking, replacing or removing a case link, or changing it with other fields, is recorded and ends the officer's rights, with the creator kept; refused cases, another team's manager and stale revisions change nothing; rollback when the history row cannot be written; officer and manager changes queued in both orders; case deletion only unlinking; the plan, travel, conflicts, workload and progress unchanged by a case-only change; the residual once work is recorded; saves that change nothing record nothing and keep accepted blocks</li></ul> |

They create and drop schemas and tables, so they may only run against a **disposable, local** database. A shared guard, `server/test-support/databaseGuard.js`, enforces this before any connection is made.

### Running them locally

```bash
docker run -d --name syncai-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=syncai_test \
  -p 127.0.0.1:55432:5432 postgres:16-alpine

cd server
SYNCAI_TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test \
SYNCAI_DB_TESTS_DISPOSABLE=true \
npm test
```

| Variable | Purpose |
|---|---|
| `SYNCAI_TEST_DATABASE_URL` | The disposable database. It is never taken from `DATABASE_URL`, `DATABASE_PUBLIC_URL` or `TEST_DATABASE_URL`. `emailIntake.test.js` also accepts `SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL`, which takes precedence |
| `SYNCAI_DB_TESTS_DISPOSABLE=true` | **Mandatory.** An explicit declaration that the database may be destroyed |
| `SYNCAI_REQUIRE_DB_TESTS=true` | Optional locally, set in CI. A missing URL then **fails** the suites instead of skipping them |

The Case Action Centre suites (teammate-owned) still read `TEST_DATABASE_URL` and keep their own checks. CI sets both variables to the same throwaway service database. The suites run one after another, and the Smart Planning suites work in random schemas that they drop afterwards.

### What the guard enforces

`testDatabaseTarget()` checks the configuration **without connecting**:

1. **Source.** The URL comes only from the variables above. There is no fallback to the application database.
2. **Declaration.** `SYNCAI_DB_TESTS_DISPOSABLE=true` must be set.
3. **No ambiguity.** `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGDATABASE`, `PGSERVICE` and `PGSERVICEFILE` must be unset, because node-postgres fills missing parameters from them. The URL must have no query string or fragment, because `?host=` overrides the host. Exactly one TCP host is allowed, with no Unix sockets.
4. **Host.** It must be loopback (`localhost`, `127.0.0.1` or `::1`, via the existing `databaseHost()` utility). Railway hosts (`*.railway.app`, `*.rlwy.net`, `*.railway.internal`) are refused explicitly.
5. **Credentials and name.** The URL must have an explicit user, password and one database. The name must contain `test` and must not be `postgres`, `railway` or a template database.
6. **Production comparison.** The target is compared with every `DATABASE_URL` and `DATABASE_PUBLIC_URL` found in the environment or in `server/.env`. That file is read in memory and never printed. The target is refused if it is the same endpoint after normalisation (loopback aliases, default port 5432, database name case), or if it uses the same user and password, which is what a local tunnel to Railway would need.

`openGuardedPool()` refuses to construct a pool unless steps 1–6 passed. It then runs **one read-only query** before any other SQL. The server must report the URL's database and user, and must not host a database named `railway`, which a tunnel or proxy to the shared Railway server would expose. On failure the pool is closed and the suite fails.

Unsafe configurations **fail**. They never skip. Error messages name only `host:port/database`, never passwords or full connection strings.

#### Limitations

- **Loopback only.** A disposable database on another host, such as a docker-compose service name, is refused by design.
- **What the identity check can and cannot catch.** A local proxy to some other remote PostgreSQL that has no `railway` database, uses credentials that don't match any configured production URL, and has a database name containing `test` would pass. It would still need the explicit disposable declaration. A stronger option is a server-side marker (for example `COMMENT ON DATABASE syncai_test IS 'syncai:disposable'`) checked by the guard. It is not implemented, because it needs an extra setup step in CI and in every local container.

### Date independence

The email-planning suite schedules on a fixed far-future Wednesday (`PLAN_DAY = '2099-12-23'`, with times derived by `planAt()`). The past-period rule in production stays as it is. The synthetic email timestamps (`2026-12-14`) are left unchanged, because they are part of the approved fixture and its Graph version.

### Verification record (Phase 3D.2, Batch 1, 26 Dec 2026, local)

| Check | Result |
|---|---|
| `server/test/databaseGuard.test.js` (pure, no network) | 10/10 pass |
| Seven rejected configurations run against all three suites, with a local decoy server counting TCP connections. A positive control confirmed the decoy detects real attempts | All suites fail. 0 connection attempts. No password or URL in the output |
| Default run, no database variables | 103 tests: 100 pass, 0 fail. The six PostgreSQL suites skip with explicit reasons |
| Local CI-equivalent run (the CI variables, against a disposable Docker PostgreSQL on port 55432) | 152 tests: **152 pass, 0 fail, 0 skipped** |
| Email-planning suite with the clock shifted to 2026-12-20, 2026-12-26, 2030-06-15 and 2098-12-31 | 2/2 pass at every date |
| Phase 3D.2 Batch 2 (F-01): default run, no database variables | 115 tests: 112 pass, 0 fail, 3 skipped |
| Phase 3D.2 Batch 2 (F-01): local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 169 tests: **169 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Batch 3 (F-03): default run, no database variables | 119 tests: 115 pass, 0 fail, 4 skipped (the new PostgreSQL test joins the three database suites) |
| Phase 3D.2 Batch 3 (F-03): local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 173 tests: **173 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Batch 3 (F-03): ten server mutations, each run against the guarded database and then restored and hash-checked | All 10 caught by the new tests |
| Phase 3D.2 Sub-batch 4A: default run, no database variables | 125 tests: 121 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4A: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 184 tests: **184 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4A: nine server mutations, each run against the guarded database and then restored and byte-compared | All 9 caught |
| Phase 3D.2 Sub-batch 4B: default run, no database variables | 134 tests: 130 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4B: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 199 tests: **199 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4B: 34 server mutations (19 pure conflict rules; 13 release and store mutations against the guarded database; 2 route), each restored and byte-compared | All 34 caught. Two (a fixed booking, and review pending) first survived because no API path can reach those states. An SQL-fixture subtest now pins them |
| Phase 3D.2 Sub-batch 4C: default run, no database variables | 139 tests: 135 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4C: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 (re-run on a new container after the last change) | 215 tests: **215 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4C: 32 server mutations (historical travel, its duplicate checks, the lock and the planner paths), each run against the guarded database, then restored, with all sources byte-compared after each round | 30 caught; 2 equivalent (states that validation or the progress rules make impossible). Four first survived and were caught after tests were added: duplicate history rows and a same-time handover are now tested |
| Phase 3D.2 Sub-batch 4C.1: default run, no database variables | 141 tests: 137 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4C.1: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 (migrations 1–8 and 10) | 227 tests: **227 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4C.1: migration 10 inside the duties suite (a version-8 database rebuilt in the disposable schema) | Reported pending until applied; every existing row preserved and nothing backfilled; a failure rolls back completely; the shape check refuses three malformed values |
| Phase 3D.2 Sub-batch 4C.1: 36 server mutations (capture, overwriting, empty captures, duplicate accounting, officer attribution, and the 4C mutations re-checked), each run against the guarded database, then restored and byte-compared | 28 caught; 8 equivalent. Six first survived and were caught after tests were added: captured travel with its history copies removed, a same-time handover between officers, retitled office work, and a flexible block recorded before migration 10 |
| Phase 3D.2 Sub-batch 4D: default run, no database variables | 153 tests: 149 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4D: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 (migrations 1–8 and 10; 4D adds no migration). Re-run on a new container after the last test was added | 242 tests: **242 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4D: 16 server mutations (13 pure workload, availability and summary rules; 3 against the guarded database: the open-draft overlay, actual effort by Singapore date, own-officer scope), each restored and byte-compared | All 16 caught. Two first survived and were caught after tests were added: proposed field-visit travel (a pure test) and actual effort grouped by UTC date (a booking at 07:00 Singapore time) |
| Phase 3D.2 Sub-batch 4E: default run, no database variables | 182 tests: 178 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4E: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 (migrations 1–8 and 10; 4E adds no migration) | 275 tests: **275 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4E: PostgreSQL duties suite alone. The first run stopped on a `SyntaxError` (two new helpers reused existing names); the log was kept, the helpers were renamed and the suite run again | 50/50 pass |
| Phase 3D.2 Sub-batch 4E: 12 server mutations (9 in the pure Outlook reader; 3 against the guarded database: acceptance ignoring changed inputs, a draft fingerprint without Outlook commitments, a planner ignoring Outlook busy time), each restored and byte-compared | All 12 caught |
| Phase 3D.2 Sub-batch 4E.1: default run, no database variables | 182 tests: 178 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4E.1: before the fix, PostgreSQL duties suite | 49 pass, the 2 new subtests fail (`bookingTravel` missing): reproduction |
| Phase 3D.2 Sub-batch 4E.1: local CI-equivalent run, a separate fresh disposable Docker PostgreSQL on port 55433 (removed afterwards; the live-check container was not touched) | 277 tests: **277 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4E.1: 4 server mutations against the guarded database (recorded bookings listed, booking travel omitted, booking travel listed as recorded, every laid-out leg listed), each restored and byte-compared | All 4 caught. Two (recorded bookings listed; every laid-out leg listed) first survived and were caught after the legacy-progress assertion was added |

| F-56 (29 Dec 2026): default run, no database variables | 189 tests: 185 pass, 0 fail, 4 skipped |
| F-56: before the fix, PostgreSQL duties suite (the committed `planningTravel.js`, loaded through a module redirect) | 50/53. The new F-56 subtest fails with the live figures (committed 70), and so does the updated 4C.1 subtest: reproduction |
| F-56: local CI-equivalent run, a separate fresh disposable Docker PostgreSQL on port 55433 (removed afterwards; the live-check container was not touched) | 285 tests: **285 pass, 0 fail, 0 skipped** |
| F-56: 5 mutations of the travel layout, through the same redirect, without editing the source | All 5 caught by the new pure tests |
| F-56 follow-up (shortened travel named as short): local CI-equivalent run, a new fresh disposable Docker PostgreSQL on port 55433, removed afterwards with its volume | 285 tests: **285 pass, 0 fail, 0 skipped** |
| F-56 follow-up: default run, no database variables | 189 tests: 185 pass, 0 fail, 4 skipped |
| F-56 follow-up: 4 mutations of the shortfall reporting, through the same redirect | All 4 caught |
| Phase 5A (A001): the A001 suite on a disposable Docker PostgreSQL on port 55433 (`syncai-a001-pg`), after the final test change | 13 tests: **13 pass, 0 fail, 0 skipped** |
| Phase 5A: local CI-equivalent run, the same container, before the final A001 test change | 298 tests: **298 pass, 0 fail, 0 skipped** |
| Phase 5A: local CI-equivalent rerun after the final A001 test change | **Interrupted**: Docker Desktop stopped mid-run. *Rerun on 30 Dec 2026: passed (below)* |
| Phase 5A: default run, no database variables | 192 tests: 187 pass, 0 fail, 5 skipped |
| Phase 5A: 18 mutations of `dutyStore.js`, `duties.js` and `app.js`, through a module redirect | All 18 caught after the suite was strengthened (round 1 missed 3: store-level account checks, team moves and the route-level role refusal). Controls 13/13 |
| Phase 5A follow-up (30 Dec 2026): the A001 suite with the `ownTask` assertions, same container | 13 tests: **13 pass, 0 fail, 0 skipped** |
| Phase 5A follow-up: local CI-equivalent rerun with the final code and tests, same container (`syncai_test`) | 298 tests: **298 pass, 0 fail, 0 skipped**. Every database-gated suite ran, and the migration tests passed. No connection string in the log |
| Phase 5A follow-up: mutation round 3 (21 mutants, including D16–D18 for `ownTask`) | All 21 caught. Controls 13/13 |
| F-57 correction (30 Dec 2026): the A001 suite with three F-57 subtests, same container | 16 tests: **16 pass, 0 fail, 0 skipped**, in five consecutive runs. The travel fixture gives its visits deadlines: without them the planner orders equal tasks by random id, and one early run differed |
| F-57 correction: the duties suite, with two tests updated for the approved behaviour (a save that changes nothing keeps its revision; a case-only unlink takes a new revision and a history row) | 53 tests: **53 pass, 0 fail, 0 skipped** |
| F-57 correction: the first local CI-equivalent run after the change | 301 tests: 298 pass, **3 fail**: the two duties tests above, still asserting the previous behaviour, and their parent test. The log is kept (`ci-equivalent-run4.log`) |
| F-57 correction: local CI-equivalent run after updating those tests, same container (`syncai_test`) | 301 tests: **301 pass, 0 fail, 0 skipped**. No connection string in the log |
| F-57 correction: mutation round 4 (28 mutants, including D19–D25 for the case-only recording, travel re-stamping, the progress residual and the no-op) | All 28 caught. Controls 16/16 |
| A001 live check (30 Dec 2026): the running app against `syncai_live`, a separate local database in the same container, with two personal Microsoft accounts. Not an automated test; the database was read with the read-only `verify-live.mjs` | Steps 1–13 with A12c (F-57) and A12d: **all passed**. The database confirmed each result it can show, and all four synthetic cases were unchanged. See [audit §15.8](#158-a001-live-check-in-the-running-app-30-dec-2026) |
| Merge of `main` (31 Dec 2026, not committed): local CI-equivalent run, throwaway Docker PostgreSQL 16 on port 55433 (migrations 1–14; this branch's 7, 8 and 10 renumbered 12, 13 and 14) | First run: 319 tests, 318 pass, **1 fail**, 0 skipped. The failure was a teammate test's hard-coded expected message (audit §16.4). After the user approved updating it: **319 pass, 0 fail, 0 skipped**. The container was then removed |
| Merge of `main`: commit (31 Dec 2026, added afterwards) | The user committed the merge locally as `3b1babe` after reviewing the results above. It is not pushed, and GitHub Actions has not run |
| Merge of `main`: migration verification, one new database per scenario in the same container | 21/21. A fresh database; upgrades from `main` (1–11) and from #35 (1–6); reruns; a database migrated under the old numbers is refused with its ledger unchanged (audit §16.3). PostgreSQL 18 deferred to CI |

The CI-equivalent runs were **local** runs. GitHub Actions has not run these changes.

---

## Microsoft To Do email task details (Phase 3C.2)

*Part 6 of 11. Original: `microsoft-todo-email-details.md`.*

The personal Microsoft account workflow is a proof of concept using approved synthetic estate-management emails. Power Automate creates an Outlook-derived task in Microsoft To Do. SyncAI reads the signed-in individual's task and interprets the source text locally when the person opens its details.

### Graph contract and access

The task list uses delegated `Tasks.Read` and `/me/todo/lists/{listId}/tasks`. Opening an individual task triggers a separate read:

```http
GET /me/todo/lists/{listId}/tasks/{taskId}
```

The Graph response supplies the task ID, title, body content and type, creation and modification times, status, importance and optional due date. The list ID is retained from the selected list. Both identifiers are encoded in the request path. Microsoft documents delegated `Tasks.Read` for work/school and personal accounts. [Microsoft Graph get todoTask](https://learn.microsoft.com/en-us/graph/api/todotask-get?view=graph-rest-1.0)

During live personal-account testing, adding a field selection to the task list returned HTTP 400 `invalidRequest`. The original list request and standard single-task GET worked, so the implementation uses those supported request forms.

The UI uses the existing MSAL account and token provider. Detail requests are aborted when the dialog closes, and the task panel is keyed to the signed-in SyncAI and Microsoft accounts. Graph requests go to the signed-in person's `/me` endpoints.

### Email envelope and extraction

The parser identifies a leading metadata envelope with an explicit `Email Body:` boundary, distinct metadata labels, and sufficient evidence of the expected format. An ordinary task title or a matching subject prefix alone is insufficient. Missing or malformed fields remain visible for review. The metadata is source-reported.

The browser extracts labelled issue, location, concern and requested action fields. Conservative patterns can identify literal maintenance descriptions, explicit block/level phrases and direct operational requests in unstructured text. A suggested duty title is derived from the subject or extracted issue. Ambiguous or absent facts are shown as missing information. Recognisable external-sender notices and explicit signature/legal footers can be excluded from extraction while the original email and full task body remain available.

The server's existing pending case intake extraction follows similar labelled-field conventions. This browser feature does not call that API. The original server utility lives within the server intake module and handles its own validation and persistence contract.

### Data handling and limitations

- All Graph actions are GET requests using existing delegated access. Task content is held in browser memory while the selected task is open.
- Untrusted HTML is parsed in a detached template and converted to text. Active markup, scripts, links and embedded resources are never rendered as live content.
- Extraction uses deterministic local text parsing. There are no LLM calls, case or duty creation requests, or database writes for task details.
- The personal Microsoft account demonstration uses synthetic email. Production EMS tenant permissions, retention policies, email template variations and operational review remain separate deployment considerations.
- Review broad or ambiguous unstructured messages manually. The parser cannot authenticate claims, infer missing operational deadlines, determine priority or estimate effort.

### Synthetic acceptance example

For the handrail test email, the expected issue is “Loose and damaged staircase handrail.”, the location is “Block 120, Level 3.”, the concern is the reported safety risk to elderly residents, and the requested action is inspection and repair coordination. The suggested title is “Damaged handrail at Block 120”. All five fields were recovered in the synthetic browser fixture.

On 22 December 2026, the same approved test task was opened from the real **SyncAI Email Intake** list using the previously connected personal Microsoft account. Microsoft Graph returned a plain-text body, task and list identifiers, creation and modification timestamps, normal importance, not-started status and no due date. The actual body contained a flattened NYP unfamiliar-sender warning, external-email notice, greeting and inline labelled fields. The browser removed the known warning prefixes for extraction and recovered the five expected fields from the live body. Original email text remained inspectable. No source email addresses or task identifiers are recorded here.

Phase 3C.3 adds a separately initiated, synthetic-fixture-only AI review. See [email task intelligence](#phase-3c3--my-tasks-email-intelligence) for its API and data boundary.


---

## Phase 3C.3 — My Tasks email intelligence

*Part 7 of 11. Original: `email-task-intelligence.md`.*

My Tasks uses the existing delegated Microsoft Graph read flow. Opening an email-generated task extracts the source-reported fields locally. The new AI review is explicitly triggered with Analyse with SyncAI and is advisory. It presents an editable suggested title, priority, initial effort, category, duty type and focus preference, followed by actions, missing information, concerns and expandable reasoning. Edits last only for the current dialog.

### API and AI infrastructure

The existing planning advisor, Groq structured JSON response adapter (openai/gpt-oss-120b), rate limiting, validation and in-memory request deduplication are reused.

| Method | Endpoint | Contract |
| --- | --- | --- |
| GET | /api/task-intelligence/ai-fixtures | Active authorised member or manager. Returns configured and digests (approved SHA-256 values). Does not call Groq. |
| POST | /api/task-intelligence/ai-review | Active authorised member or manager. Accepts exactly one JSON key, digest. Successful response has status available and recommendation. Other outcomes report restricted, disabled, busy, timeout, invalid or unavailable. |

The recommendation contains title, category, priority, priorityExplanation, effortMinutes, effortScope, effortExplanation, dutyType, requiresFocus, steps, missingInformation and operationalConcerns. Effort is an estimate for initial inspection, assessment or administrative follow-up. Reviewers must determine the eventual resolution effort, urgency and operational policy.

### Synthetic-only data boundary

The browser compares a digest of the complete normalized email subject and body against the approved fixture registry. The server validates the digest and selects its own static synthetic facts. Browser-provided text, email sender, message identifiers, Graph tokens and task identifiers never reach Groq. Added instructions, altered content, unknown digests and extra API fields are rejected. An authenticated user could manually submit a known fixture digest, but this can only select canonical synthetic facts. The digest is not independent proof of Graph task ownership or provenance. Real resident email analysis would require a separately approved design.

The UI reads the source task again immediately before and after analysis. If the task changes, the response is discarded and details refreshed. Closing the dialog or changing accounts cancels the browser request and clears review state. Cached server results are in memory and scoped to the actor and fixture. No changes to Graph tasks, duties, cases or database records occur during review.

### Live synthetic examples

The existing live Microsoft To Do handrail task was recognised and analysed through the My Tasks interface. Groq suggested High priority for review and 45 minutes of initial inspection, explained the potential fall risk to elderly residents, and requested further details about site access and repair needs.

A subsequent live run using the final prompt produced these validated recommendations. These are model suggestions and can vary across calls.

| Fixture | Category | Priority | Initial minutes | Scope |
| --- | --- | --- | --- | --- |
| Damaged handrail | Inspection | Medium | 30 | Initial inspection |
| Routine common-area inspection | Inspection | Low | 30 | Initial inspection |
| Water leakage | Inspection | Medium | 30 | Initial assessment |
| Unspecified resident complaint | Resident Feedback | Requires review | 30 | Administrative follow-up |
| Maintenance records | Admin | Medium | 30 | Administrative follow-up |
| Unverified safety concern | Resident Feedback | Requires review | 30 | Initial assessment |

The handrail was classified as Maintenance in the live UI and Inspection in the subsequent run. Both describe plausible review classifications, and users can edit the category locally. No model-generated result is an approved EM Services priority or schedule. The full structured outputs are available in the ignored local verification artifact .cache/syncai-email-ai/live-examples.json.

### Regression and rollout

No database migration, new Microsoft permission, scheduler change or Case Action Centre change is needed. The existing Groq configuration is required to enable the explicit analysis action. Phase 3C.4 import remains a separate review decision.

Verification results:

- Frontend default run: 189 passed, two existing Category C workflows exceeded the 5-second timeout.
- Frontend repeat with 15-second timeout and two workers: 191 passed. The existing jsdom/Tabster NodeFilter console warning was observed.
- Lint and production build completed with existing lint and bundle-size warnings.
- Backend: 137 passed against isolated local PostgreSQL.
- Synthetic browser verification: desktop and 390px mobile, explicit request, local edit, invalid or busy provider response, changed task, account switch and restricted email.
- Server-side fixture tests confirm unknown digests, modified or injected messages, unexpected fields and unauthorised accounts produce zero provider calls. Concurrent duplicate requests produce one call.

Phase 3C.4 adds manager-reviewed import to the existing Smart Planning backlog. See [Email-to-Smart Planning import](#phase-3c4--email-to-smart-planning-import).


---

## Phase 3C.4 — Email-to-Smart Planning import

*Part 8 of 11. Original: `email-to-smart-planning.md`.*

### Workflow and permissions

My Tasks shows the live, read-only Microsoft To Do task and deterministic email extraction. An officer may optionally request a Groq review of an approved synthetic fixture. The revised recommendation panel retains editable cards, prioritises missing information, and defers detailed action steps, operational concerns and reasoning to expandable sections.

The existing duty creation endpoint permits active managers to assign duties to active officers in their own teams. This phase preserves that permission model. Officers submit reviewed duty details for manager approval via Add to My Plan. Managers open Email duty requests in My Tasks, review the same Assign Duty form, and approve the duty through the existing assignment creation transaction. The officer cannot choose another assignee. An imported flexible duty enters the existing backlog, and accepted calendar blocks and progress use the original scheduling lifecycle.

Manual import is available without Groq. The review requires a category and confirmed initial effort; field visits also require a visit location and travel buffer. Initial inspection or assessment effort is distinct from total repair effort. Flexible and fixed appointment settings remain separate from work location. Existing fixed booking, split eligibility, focus, travel, deadline and working-hour rules remain in effect. Email import is standalone and creates no case.

### API

Every endpoint requires the existing authenticated SyncAI access token and an active account.

| Method | Endpoint | Role | Contract |
| --- | --- | --- | --- |
| GET | /api/planning/email-imports/status?listId=...&taskId=... | Officer | Source-account scoped request status. Returns import ID, imported state, and authorised assignment ID and fixed start when available. |
| POST | /api/planning/email-imports | Officer | Accepts source with delegated Graph token, listId, taskId and version, and duty with reviewed fields from the existing duty schema. Returns pending or existing import ID and assignment reference. |
| GET | /api/planning/email-imports | Manager | Pending requests from active officers currently in the manager's authorised submission team. Returns reviewed duty fields and canonical source facts. |
| POST | /api/planning/email-imports/:id/approve | Manager | Existing validated duty payload. The authorised manager explicitly confirms the reviewed data. Returns request ID and assignment ID. |

Submission re-reads Microsoft Graph /me, /me/todo/lists/{listId} and the individual task using the same delegated read token. The server compares the Graph account against the verified SyncAI identity, requires an owned list, compares the source modification timestamp, and recognises only approved synthetic fixture content. Account comparison uses exact GUID matching for organisational accounts. For the personal Microsoft tenant, the verified zero-prefixed Entra GUID and the exact 16-hex-digit Graph CID form of the same identifier are accepted; all other mismatches are rejected.

The Graph token is transmitted to the SyncAI API over the existing authenticated connection for this action and is used only for immediate read-only Microsoft Graph calls. It is never stored or sent to Groq. The application uses existing User.Read and Tasks.Read delegated permissions. [Microsoft Graph permissions](https://learn.microsoft.com/graph/permissions-reference), [Microsoft Graph user endpoint](https://learn.microsoft.com/graph/api/user-get), [Microsoft identity token claims](https://learn.microsoft.com/entra/identity-platform/access-token-claims-reference).

### Migration 7 — planning_email_imports

Two additive tables are required.

- planning_email_imports stores authenticated source user, original list/task IDs, hashed email Message ID, source version, reviewed duty JSON, minimal canonical source facts, team reference, and manager approval metadata. A unique assignment foreign key references the existing duty assignment. Unique keys enforce source-account-scoped task and Message ID uniqueness.
- planning_email_import_sources stores each verified list/task alias and source version with a primary key on source account, list ID and task ID. Its composite foreign key keeps aliases tied to their source-account import.

Submission serializes requests for the same account in PostgreSQL. Exact task repeats and multiple tasks representing the same email resolve to the original import. Manager approval locks the pending record and performs duty creation, assignment history, and approval state update atomically. Failed transactions roll back. Changed source content requires a new review before submission; existing duties are never overwritten by a repeated import.

No original raw email, sender address, Graph access token or Groq result blob is stored in these tables. The officer's reviewed operational description, including any selected AI suggestion wording, is stored only as duty content. Existing migrations 1–6 are retained. Migration 7 was tested on a fresh schema and in an upgrade from migration 6 with an existing duty. Only isolated local PostgreSQL databases were migrated. Railway needs coordinated migration 7 before using this version.

### Verification

Live synthetic Microsoft To Do handrail task (22 December 2026, Singapore time):

- Read the task and extracted the reported issue, explicit location and potential resident safety risk through Microsoft Graph.
- Requested Groq analysis using approved fixture facts. The AI suggested Medium priority, Inspection, 30 minutes initial effort and a flexible duty. The reviewer confirmed 45 minutes and a 20-minute travel buffer for a field visit.
- Submitted via live source ownership verification. The local pilot had the previously approved personal test officer and a seeded synthetic manager solely for the test.
- Approved as the synthetic manager through the same duty store transaction. One flexible assignment was created; approval retry returned the same assignment.
- Reopened the Microsoft task and verified Imported to My Plan state; opened the backlog and saw the 45-minute duty.
- Generated the next-day draft through the live Outlook-aware workflow. It offered 08:30–09:15 SGT on 23 December with one duty, zero unscheduled duties and zero blocking conflicts. Explicit acceptance succeeded. After refresh the accepted event retained its date and time.
- The original Microsoft To Do item remained read-only. The live account was used only for the approved test fixture. Manager approval was exercised through the seeded test manager in the isolated store, while manager API permission checks were exercised with synthetic authenticated test identities.

Isolated backend tests include mismatched personal and organisational accounts, unowned lists, malformed or altered fixture content, expired access, stale version, unlawful officer assignment, cross-team permission denial, concurrent duplicate submission and approval, repeated email alias, atomic rollback on a simulated database failure, travel-buffer-aware scheduling around a protected synthetic Outlook meeting, accepted duty progress, and the existing regression suite.

Screenshots under .cache/syncai-email-import show the compact recommendation interface, mobile view, import review, travel controls, pending confirmation, and the calendar before and after acceptance. Calendar screenshots replay the sanitized verified local database record. The on-screen live calendar was also checked separately.

### Limitations

Only approved synthetic fixtures can be imported in this pilot. The server cannot establish the provenance of a real original Outlook email solely from editable To Do metadata; expanding the intake boundary requires separate agreement. Manager approvals remain necessary for officer-created proposals. The original source account retains its import history, but a duty reassigned or cancelled later may no longer be directly accessible to that account. Imported reviewed duty content is not automatically designated as a Groq planning fixture because managers and officers can edit it. It participates in deterministic scheduling and progress tracking. Phase 3C.5 adds [semantic duplicate review across different messages](#a007-smart-duplicate-issue-detection).

### Regression results

- Final frontend normal configuration: 193 tests passed across 23 files. An earlier concurrent run timed out in an existing Category C workflow at five seconds; the rerun passed.
- Final frontend extended configuration: 193 tests passed with a 15-second timeout and two workers. The existing jsdom/Tabster NodeFilter console diagnostic remains.
- Backend full isolated PostgreSQL suite: 139 tests passed. Focused import tests additionally cover injected transaction failures, travel buffers, progress and source alias persistence.
- Frontend lint and production build completed with existing lint and bundle-size warnings.
- Live source, approval persistence, accepted schedule and the direct authorised My Plan duty link were verified in the local application.

The final synthetic browser run verified manual import with the AI service disabled, manager review and approval, pending confirmation, retention of reviewed AI values on returning from the duty form, and mobile layouts. The final focused backend rerun also verified that a source account retains imported history without receiving a duty link after reassignment.


---

## Phase 3C.4.1 — Smart Planning and Task Intelligence UI polish

*Part 9 of 11. Original: `planning-task-ui-polish.md`.*

### Audit and decisions

| Area | Observed inconsistency | Refinement |
| --- | --- | --- |
| Calendar cards and overflow | Timed cards, travel blocks and overflow rows used different accent widths and padding. | Consistent 3px accent, 8px corners, compact internal padding with extra breathing room for tall blocks, equal overlap row padding. Event dimensions and positioning are retained. |
| Header and toolbar | Mixed sizes between primary, secondary, segmented and icon actions. | Standard 36px labelled controls and 8px corners while compact segmented navigation remains appropriate for the calendar. |
| Assign Duty, Add to My Plan, manager approval and preferences | Pill-shaped inputs and buttons contrasted with rectangular selectors and textareas. Dialogs repeated separate layout rules. | Standard 40px inputs, rounded rectangles, shared dialog title/content/footer grid, responsive widths and fixed action footer. |
| Draft review, duty details and progress | Different title and action alignment, compact metric and recommendation cards. | Shared dialog frame, consistent padding and typography, wrapped footer actions and readable review cards. |
| Email task details and AI recommendations | Different card radii, field heights and label spacing. | Equal card space and aligned controls, visible missing information, consistent disclosure and footer. |
| My Microsoft To Do and manager requests | Due date and status positions varied, rows had uneven gutters. | Aligned title, date and status columns, wrapping mobile layout, consistent row padding, hover and keyboard focus treatment. |
| Unscheduled Tasks | Compact drawer cards had tighter spacing and smaller corner radius. | Consistent row padding, metadata hierarchy and corner radii, while the drawer remains collapsed on load. |

### Shared stylesheet

The feature-scoped stylesheet at client/src/styles/planning-task-ui.css declares 4/8/12/16/24/32px spacing, radius targets of 8/12/16px, 36px buttons and 40px inputs, 16px content-card padding and responsive dialog padding up to 24px. Colours, font sizes, weights, shadow, disabled states and primary/secondary appearances continue to use Fluent UI theme tokens. Selectors apply only to explicitly named planning and task intelligence containers and portaled surfaces. The shared site theme and other modules need no changes.

Calendar events continue to use the original category/status pastel palette. A 3px accent and adaptive inner padding keep short events selectable and preserve their duration. Large events use equal 6px inner padding where available. The overlap indicator retains reserved space and existing accessible interaction.

### Verification evidence

Synthetic screenshots from the identical fixtures are in .cache/syncai-design-polish. Each before/after pair includes the dense Work Week, short and long events, overlap, backlog, task list, AI recommendations, import review, manager review, draft review, preferences and mobile layouts. Additional after screenshots cover compact/spacious density, short-event details, Assign Duty, and a zoom-equivalent CSS viewport.

Measured 21 distinct event geometries before and after; the observed heights and top positions match. Browser checks covered 1440px, 1024px, 768px and 390px widths with no page or calendar toolbar horizontal overflow, keyboard Tab focus, short event selection, compact/spacious density and 125% zoom-equivalent reflow at 819px. Task review, AI-assisted and manual submission, manager approval and mobile dialogs were checked in the synthetic browser. Regression tests cover the real backend import, permissions, acceptance, duplicate prevention and progress workflow against isolated local PostgreSQL.

The synthetic-only browser control labelled Switch test account belongs to the ignored fixture harness. Production bundle inspection found no test-account switch or synthetic-token markers. Existing browser ResizeObserver diagnostics occurred in both baseline and polished captures; they did not prevent the checked interactions.

### Scope

Presentation changes are restricted to planning-task-ui.css, planning.css, MicrosoftToDo.css, MicrosoftToDo.jsx and MicrosoftTaskDetails.jsx. No scheduling, AI, import, manager approval, Graph, Case Action Centre or database implementation changes were introduced in this phase.

### Regression outcomes

Frontend default configuration: 191 passed, two pre-existing Category C workflows exceeded the 5-second timeout. The same suite passed all 193 tests with a 15-second timeout and two workers. The familiar jsdom/Tabster NodeFilter diagnostic was reported. Backend isolated PostgreSQL suite: 139 passed. Lint and final production build passed with existing warnings. The final product bundle contains no synthetic-account-switch markers.

### Final refinement (same phase)

The former Comfortable slot height (44px) is now the sole calendar scale. The density dropdown, component state, local-storage reads/writes and density-specific presentation rules were removed; legacy saved preferences are ignored. Navigation, scope and view controls form the left group, and fullscreen, filters and more options form the right group. The mobile toolbar reflows into compact rows.

Timed event cards use adaptive container-query spacing: short events prioritise a single title line and time where width permits, medium cards show time separately, and taller cards have greater inner padding and room for metadata. The outer event dimensions remain tied to FullCalendar time geometry. Short tasks remain keyboard-selectable and overlap popovers remain available. Planning textareas use bounded content sizing, retaining the ability to scroll or manually resize when a description is unusually long. Scrollbars are scoped and respect forced-colour mode.

The read-only isolated pilot database check confirmed the imported damaged handrail assignment has a 45-minute estimate, field-visit type and a configured travel buffer of 20 minutes. Its one accepted entry has zero linked travel minutes because the existing scheduler reserves travel only between field visits at different or unknown locations. The existing PostgreSQL email-import regression test now also asserts 20 minutes of travel in the two-location scenario, exactly 20 minutes deducted from remaining capacity and a persisted accepted travel block. The review and backlog show the configured buffer separately from the work estimate.

Final screenshot evidence is stored under .cache/syncai-final-refine. The handrail screenshots replay the sanitized stored pilot record; the database check itself was read-only. No scheduling business logic or database migration was changed.

Final verification: 193 frontend tests passed with an extended timeout (192 passed and one existing Category C workflow timed out at the default five seconds); 139 backend tests passed. Lint and final production build passed with existing warnings. Browser checks passed at 320, 390, 768, 1024 and 1440px, including keyboard short-event selection, overlap, legacy density preference and textarea growth from 64px to 192px. Production bundle inspection found no obsolete density selector or storage key.


### AI-specific visual polish (same phase)

The AI Task Intelligence section now uses the normal Fluent neutral surface, without a surrounding blue panel. Shared scoped AI accent and warning tokens mix into theme-neutral colours so light and dark themes retain readable text. Lavender sparkle indicators and recommendation icons identify AI content; amber-tinted missing-information panels and warning indicators highlight operational concerns. Analyse again and the other AI review actions use secondary outlined buttons; Add to My Plan, manager approval and schedule acceptance retain their existing primary action styling.

Editable recommendation cards remain two-column where space permits, with aligned labels, values and equal padding. Collapsed suggested steps, concerns and reasoning use simple divider rows. Smart Planning duty review and draft insights use the same accent and warning treatment. These changes are presentation-only; provider requests, eligibility, fields, approvals, source verification and scheduling remain unchanged.

Synthetic review screenshots are under .cache/syncai-ai-polish, including desktop and mobile email intelligence, duty review and draft insights. The reviewed task import, manual import and manager queue browser scenarios passed. Manager recommendation selections start unchecked.

AI styling regression results: 193 frontend tests passed with the 15-second timeout and two workers (191 passed and two existing Category C workflows exceeded the default timeout). All 139 backend tests passed against isolated local PostgreSQL. Lint and build passed with the existing warnings. Desktop and mobile email intelligence, flexible-duty AI review, draft insights, unselected approvals, import and manual review browser checks passed.


---

## A007 Smart duplicate issue detection

*Part 10 of 11. Original: `email-duplicate-review.md`.*

### Workflow

An officer submits a Microsoft To Do email duty through the existing verified synthetic source workflow. Exact source task or Message ID replays still return the existing import before semantic matching. For a new report, the server compares reviewed fields against authorised recent duties and pending requests. A match triggers a review within the same form. The officer can inspect timing, status, location and matching reasons, or close the review. Continuing requires a short justification. Managers see the officer's decision, retrieve current candidates and recheck on approval. Candidate changes invalidate the review token. A successful approval uses the existing duty creation transaction.

### Matching and permissions

Rules normalise `Blk` and `Block`, numeric levels and ordinal floors, plus asset synonyms including handrail/railing, lift/elevator and leak/leaking pipe. A shared asset or issue is required. Explicitly different blocks, floors or dissimilar assets are excluded. Missing location remains an uncertainty signal. Identical categories add a secondary explanation. These are potential related reports and can represent separate incidents. Active duties are prioritised and completed or cancelled matches are identified as historical. Each request examines up to 120 assignments and 80 pending requests ordered by recency. The same team membership restrictions apply, with private peer descriptions and non-shared locations excluded. Flexible peer duties and private Microsoft tasks are excluded from officer candidate retrieval.

Groq comparison is optional when configured. At most three matching pairs whose stored source data exactly matches the server-owned synthetic fixture registry are submitted using only canonical facts. Structured responses contain one of three advisory labels. Unavailable or invalid results leave deterministic findings intact. The model receives no duty text, employee details, Graph credentials or arbitrary email content. The detector has limited vocabulary and bounded history, and it cannot establish incident identity, inspect all real-world email or infer unstated location. It requires human judgement before further action.

### API

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/planning/email-imports` | Existing officer request accepts optional `duplicateReview: { reviewToken, justification }`. A potential match requiring review returns HTTP 409 and `code: duplicate_review_required`, `matches`, `reviewToken`, and optional `ai`. Exact source replay retains prior behaviour. |
| `GET /api/planning/email-imports/status` | Existing officer status includes their recorded `duplicateDecision`, allowing a concise no-match confirmation after submission. Since Batch 3 it also returns `rejectionType` (`general` or `duplicate`), `rejectionReason` and `rejectedAt` for a rejected request. |
| `GET /api/planning/email-imports` | Authorised manager queue includes the persisted `duplicateReview` officer decision. |
| `GET /api/planning/email-imports/:id/duplicates` | Authorised manager retrieves current potential matches and review token. |
| `POST /api/planning/email-imports/:id/duplicates` | Authorised manager rechecks edited reviewed duty fields without creating or changing a duty. |
| `POST /api/planning/email-imports/:id/approve` | Existing duty fields plus optional `duplicateReview`. The server validates the current candidates before creating a duty. Returns `409 import_rejected` once the request has been rejected in either way. |
| `POST /api/planning/email-imports/:id/reject` | Authorised manager rejects a request. With `{ rejection: { type: 'general', reason } }` it is rejected for an operational reason (see [General rejection](#general-rejection-phase-3d2-batch-3)). Without a `rejection` key it is rejected as a duplicate, as before, using current reviewed fields, a current duplicate review token and a short rationale. Existing duties remain untouched. |
| `GET /api/planning/duplicate-duties/:id` | Authorised officer or manager retrieves a permitted existing assignment for the inline read-only detail view. Peer visibility follows the calendar's fixed-duty and shared-location restrictions. |

Match records include an authorised identifier, kind, title, category, permitted location, status, scheduling times, historical flag and matching reasons. Review tokens are recomputed server-side for the current actor, team, duty details and candidate list. No existing duty is modified as a result of a duplicate finding.

Editing the duty title, description, category or location clears the review token and previous rationale in the form. Officers receive a fresh review on submission; managers can explicitly recheck edits without making a decision. Both final approval and rejection re-run server-side matching. A rejected request retains its original source protection, leaves the pending queue, and cannot subsequently be approved. Exact-source replay returns the recorded rejected state, and the submitting officer can see the manager's rationale. Rejection uses the existing migration-8 JSONB decision storage with `decision: reject_duplicate`, `actorId`, matching reasons, rationale and timestamp. No additional migration is needed. The inline existing-duty details remain in the same form, with independent permission checks on every fetch.

### General rejection (Phase 3D.2, Batch 3)

Before Batch 3, a request could be rejected only as a duplicate, so a request with no match could only be approved (audit finding F-03). A manager can now reject **any** pending request for an operational reason. Duplicate rejection is unchanged and is still offered only when matches exist.

#### Decisions

A request ends in one of three final states: approved, rejected by manager, or rejected as duplicate. The first committed decision is final. Nothing moves out of a final state and nothing is overwritten.

| Request | Body | Result |
| --- | --- | --- |
| General rejection | `{ "rejection": { "type": "general", "reason": "…" } }` | `200 { id, rejected: true, rejectionType: "general" }`. No duty body, review token or justification is needed, with or without matches |
| Duplicate rejection (existing clients) | Duty fields plus `duplicateReview: { reviewToken, justification }`, and no `rejection` key | Unchanged; the response adds `rejectionType: "duplicate"` |
| Malformed `rejection`: not an object, a type other than `general`, or extra keys | — | `400 invalid_rejection`. It never falls back to the duplicate path |
| Invalid reason: missing, not text, blank after trimming, over 500 characters, or containing control characters other than newline and tab | — | `400 invalid_rejection_reason` |
| Identical general retry (same trimmed reason, any authorised manager) | — | `200`, no write. The first manager and timestamp are kept |
| A different reason, or the other rejection kind, after a rejection | — | `409 import_decided` |
| Repeated duplicate rejection | — | `200`, no write (unchanged) |
| Any rejection after approval | — | `409 import_approved` |
| Approval after any rejection | — | `409 import_rejected` |
| Manager of another team | Any | `404`, identical to an unknown ID, whatever the payload |
| Member, admin or pending user | Any | `403` from the route, before the store is called |
| Database failure | — | `503`; the transaction rolls back and the request stays pending |

The server checks in this order: lock the row (`SELECT … FOR UPDATE`), check the team (404), validate the payload (400), check for an existing decision (409), then write. Approval takes the same row lock, so concurrent approval and rejection produce exactly one committed decision.

#### Storage

There is no new migration. The decision is written into the existing `duplicate_review` column, under the `manager` key:

```json
"manager": { "decision": "reject_general", "reason": "<trimmed text>", "actorId": "<manager id>", "reviewedAt": "<database now()>" }
```

- The update uses `duplicate_review || jsonb_build_object('manager', …)`. The officer's decision, `reviewed`, `source_facts` and the source aliases are unchanged.
- `reviewedAt` comes from the database clock. Duplicate rejection still records the app server's time.
- Existing `reject_duplicate` records are unchanged and still recognised.
- One shared definition, `REJECTED_DECISIONS` in `server/src/duplicateIssues.js`, recognises both decisions everywhere: officer status, both replay paths, the queue, the duplicates endpoint, approval, rejection and candidate retrieval.

#### Replay, resubmission and candidates

| Scenario | Behaviour |
| --- | --- |
| The same To Do task is resubmitted | Returns the rejected record (`rejected: true` with its `rejectionType`); no new row or duty |
| The same email arrives through a copied To Do task | The new alias links to the rejected record, which is returned |
| A corrected request | Must come as a new email. The same message cannot be resubmitted, because `message_hash` is unique per user |
| Duplicate candidates | Rejected requests of both kinds are excluded. They cannot be the basis of a duplicate rejection, and a reason never appears as a candidate or reaches the AI comparison |

#### Privacy

- The reason is shown only to the submitting officer, through their own source alias. The manager queue never contains it.
- The manager's identity is stored but not shown to the officer.
- The reason is not logged: the email error handler logs a fixed message only.
- The Microsoft To Do task and Outlook email are not changed; the To Do scope stays `Tasks.Read`.

#### Interface

- **Manager.** The review dialog's footer has one "Reject…" button in the existing red-text style; approval stays the blue primary action. "Reject…" opens a compact dialog:
  - "Operational reason" is always offered.
  - "Duplicate of a related duty" is offered only while the duplicate review is current and the duty details are valid.
  - The reason field has a 500-character counter. Whitespace-only text cannot be submitted, and double submission is blocked.
  - Closing the dialog, or a failed request, keeps the typed reason and the form.
- **Conflicts.** A final decision (`import_decided`, `import_approved`, `import_rejected`) or a `404` removes the request from the queue with a notice. A stale duplicate review (`409 duplicate_review_required`) keeps the request pending and refreshes the review without losing the rationale.
- **Officer.** The To Do task details show "Pending manager review", "Imported to My Plan", "Rejected by manager" or "Rejected as duplicate". A rejected state adds the manager's reason as plain text.

#### Not included

These are recorded as separate proposals:

- returning a request for correction;
- showing previously rejected requests to managers as historical candidates (a new email that repeats a rejected request is not flagged);
- officer withdrawal;
- re-homing requests orphaned by a team change (F-17). Such a request still returns 404 to every manager, so it cannot be rejected either.

### Database migration 8

`planning_email_duplicate_review` adds a non-null JSONB `duplicate_review` column with `{}` as the default to `planning_email_imports`. Existing import history remains intact. New records contain the officer decision, candidate identifiers, statuses, reasons, justification and timestamp. Approval atomically adds the manager decision. The existing import row records the source officer and approving manager IDs. Migration 8 must follow migration 7. Apply through the standard migration runner on an approved target after backup. Removing the column would discard the review history, so retain it in rollback unless an explicit data-retention decision has been made.

No Case Action Centre changes or shared Railway migrations were made. The source task and message uniqueness constraints remain in place.

### Verification

The isolated PostgreSQL integration test covers exact task replay and aliases, separate canonical handrail reports, pending and completed candidates, officer continuation with justification, manager review, a candidate introduced before approval, cross-team exclusion, transactional approval and audit persistence. It also checks migration 8 applied over a pre-existing version-7 import, with its reviewed duty and source preserved. Matching unit cases cover different blocks, floors and issues, incomplete location, synonym handling and rejected or stale acknowledgements. AI tests cover exact canonical data, hostile content rejection, malformed structured output and unconfigured provider operation.

The full regression run passed 142 backend tests including local PostgreSQL integration and 194 frontend tests. Lint and production build completed with existing warnings. The frontend console includes the existing jsdom/Tabster `NodeFilter` diagnostic. Local synthetic browser verification exercised officer continuation and manager review at 1280×900 and 390×844 without horizontal page overflow. Screenshots are in `.cache/syncai-duplicates/` with the `review-officer-*` and `review-manager-*` names. Microsoft To Do and Groq were simulated for these browser checks; a new live mailbox flow was not exercised during Phase 3C.5.

#### Final refinements

196 frontend tests and 142 backend tests passed, including the isolated PostgreSQL rejection and authorised duty-detail flow, stale token refusal, exact-source replay of a rejected request, and edits that change potential matches. Lint passed with existing warnings, and the production build succeeded. The synthetic desktop and mobile browser checks opened an existing duty, returned to the retained form, rechecked edits and rejected a duplicate. The updated captures are in `.cache/syncai-duplicates-final/`.

A live Groq comparison of the two approved server-owned canonical synthetic handrail fixtures returned `potentially related`. The same comparison with the provider disabled and malformed-response tests retained deterministic matching.

#### Live end-to-end verification (23 December 2026, Singapore time)

The user sent the two approved synthetic fixtures separately from her approved sender account to the Outlook mailbox watched by the existing Power Automate flow. Both distinct email-derived tasks appeared in the personal Microsoft To Do `SyncAI Email Intake` list via Microsoft Graph. Both passed source eligibility and returned live AI task recommendations for an initial inspection. The first was submitted while a previous local backend process was still listening. The pilot backend was restarted using the current checkout and the verified local database override before testing the second, newly approved fixture. No eligibility restrictions were changed.

The second report triggered a live warning identifying two candidates: the previously scheduled handrail inspection and the newly submitted pending report. Deterministic signals identified the same asset, block and floor; live Groq returned `potentially related` for both canonical fixture comparisons. The signed-in officer opened the authorised scheduled duty, returned to the form with both the title and 20-minute travel buffer retained, and submitted a separate report justification. The local seeded synthetic manager then used the actual review store to recheck both requests and reject them as duplicates of the scheduled inspection. Both manager decisions and the second officer's justification persisted. The first request predates the restarted duplicate-review backend and consequently has no officer duplicate-review audit entry. The manager recheck still recorded its current match and rejection rationale.

After rejection, both exact source references were replayed through the local store, returning their original rejected import IDs. The import count remained three (including the earlier pilot import), the assignment count remained one, and neither rejected request could be approved. The officer's live browser displayed `Rejected as duplicate` and the manager rationale. Manager decisions used the seeded local manager store because a separate live manager Microsoft login was not provisioned; manager UI and API permissions were independently covered by synthetic browser and backend tests. The cross-team, different-floor/block/issue and historical completed-duty scenarios were verified in isolated regression tests, and the disabled Groq scenario was verified through the deterministic fallback tests. There was no shared Railway access or deployment.

#### General rejection verification (Phase 3D.2 Batch 3, 26 December 2026, local)

- **PostgreSQL.** A new PostgreSQL test in `server/test/emailPlanning.test.js` runs on a guarded, disposable local database. It covers:
  - validation and malformed payloads;
  - 401, 403 and the cross-team 404;
  - stored fields and database time;
  - late approval;
  - identical and conflicting retries;
  - removal from the queue, candidates and the duplicates endpoint;
  - replay of the same and a copied task;
  - officer status;
  - both orders of concurrent approval and rejection, and concurrent identical rejections;
  - a forced database failure that leaves the request pending;
  - persistence after re-migration;
  - no Microsoft, Outlook or AI call during decisions.
- **Other server tests.** Pure tests check the payload rules and the shared rejection definition. A route test in `server/test/app.test.js` covers role gating for the six email-import endpoints.
- **Frontend.** 15 new tests: the manager dialog, conflicts, focus, stale reviews and the officer status.
- **Results.** Local CI-equivalent backend run: 173/173 pass, 0 skipped. Default run without a database: 119 tests, 115 pass, 4 skipped. Frontend planning and email tests: 146/146. All ten server mutations were caught. Six of seven client mutations were caught; the seventh is equivalent.
- **Browser.** The screens were checked with synthetic data in a local harness with stubbed API and Microsoft responses, at desktop width and in a 390 px frame (`.cache/phase-3d2-batch3/screenshots/`). Live verification with a Microsoft manager sign-in was not performed, and GitHub Actions has not run these changes.

Details are in [audit §14, Batch 3](#14-phase-3d2-remediation-log).

---

## My Tasks: pre-implementation review and proposal

*Part 11 of 11. Original: `MY_TASKS_PROPOSAL.md`, a proposal awaiting approval; not implemented.*

**Date:** 30 Dec 2026. **Branch:** `feature/smart-planning`. **Status:** for approval. No implementation code has been
written, and nothing is committed.

This review applies the decisions of 30 Dec 2026: the To Do panel kept, progress strictly through B019, Plan task as
navigation, deadline definitions, read-only fixed appointments, stored source and priority only, reuse, officer
portal only with Category B frozen, and testing in every stage.

---

### 1. Summary

- **My Tasks can be built almost entirely from what exists.**
  - The task records, ownership rules, Add task dialog, details dialog, progress dialog, effort figures and the deep
    links into My Plan and Case Action Centre already exist.
  - No migration is needed.
- **One backend gap matters.**
  - The only task listing today is My Plan's calendar listing (`GET /planning/calendar`).
  - It returns every flexible task, but fixed appointments and calendar blocks only within a requested window of up
    to 62 days.
  - A complete workload view therefore needs a dedicated read-only endpoint (recommended, §5).
- **Four small refactors of frozen Category B code would avoid duplicating rules** (decision D3). Each one moves
  existing logic so that My Plan and My Tasks share it, with no change in behaviour.
- **One shared file changes:** `MemberPortal.jsx`, to show My Tasks to officers. Fel's Microsoft To Do panel is not
  changed.
- **Proposed placement:** Phase 5B, after the A001 work is committed and before any further Category A feature (§12).

---

### 2. What exists today

| Area | What the code does now | Where |
|---|---|---|
| The My tasks page | For officers and managers alike: a "Coming soon" header wrapping the Microsoft To Do panel. The placeholder text promises ranking ("Each task will be ranked by safety, mandatory deadlines…"), which this proposal does not build | `client/src/pages/MemberPortal.jsx:79-82`, `client/src/lib/strings.js:216-217` |
| The Microsoft To Do panel | Fel's read-only panel (10 Nov). You later added the email intake: a To Do task from an email can be sent for planning, and managers see the import queue | `client/src/components/MicrosoftToDo.jsx`, `MicrosoftTaskDetails.jsx`, `EmailPlanningReview.jsx` |
| Task records | One duty per assignment, for manager-assigned duties, officer tasks (A001) and approved email imports alike | `server/src/dutySchema.js` |
| The only task listing | `GET /planning/calendar?start&end`, with a range of at most 62 days. It returns every flexible task of the officer whatever its date, including completed and cancelled ones. Fixed appointments and accepted blocks come only within the range | `server/src/dutyStore.js:586-680`, `server/src/duties.js:37-43` |
| Status and effort | The listing derives status and effort with `effortBalance`. A task is completed when its remaining minutes reach 0. A fixed appointment keeps the status `protected`, so its completion shows only in `progress.remainingMinutes` | `server/src/dutyProgress.js:39-48`, `dutyStore.js:648-657` |
| Ownership (A001) | `ownTask` ('own', 'changed', 'other_team'), `taskRevision` only while it is 'own', `addedByOfficer`, and `ownTaskState()` for the guidance text | `dutyStore.js:50-55, 620-629`, `client/src/features/planning/ownTasks.js:58-69` |
| Linked case | Shown to an officer only when they own the case and are on its team, the same rule Case Action Centre applies | `dutyStore.js:41-43` |
| Source | Stored: who created the duty (`addedByOfficer`), and whether it came from an approved email import (`planning_email_imports.assignment_id`). The listing exposes only the first | `dutyStore.js:50-53`, `server/src/emailPlanning.js:17` |
| Priority | Stored: an optional manual priority (Critical, High, Medium or Low), plus the recorded priority factors | `server/src/duties.js:91`, `dutySchema.js:70` |
| Deadline | The planner's hard deadline is the earlier of `deadline` and `slaDue`. Unscheduled Tasks computes the same thing in the browser, and treats a task as overdue when that time is at or before now | `server/src/smartSchedule.js:14, 82`, `UnscheduledTasks.jsx:46-48` |
| Progress (B019) | Recorded only against an accepted block or a fixed appointment (`PUT /planning/assignments/:id/progress`). In My Plan, whether the button shows is decided inline | `dutyProgress.js:69-104`, `TeamCalendar.jsx:640-644, 673-678` |
| Dialogs | `AddTaskDialog` (create and edit); `DutyDetails` (fields, effort, progress history, linked case, ownership guidance, the delete confirmation); `DutyProgressDialog` | `client/src/features/planning/` |
| Navigation | `planLink` opens My Plan at a date with one task's details open, as the email intake already does. `caseLink` opens one case in Case Action Centre, as notifications do | `MemberPortal.jsx:47-56, 81-85`, `TeamCalendar.jsx:176-181` |
| Keeping pages in step | Only one portal section is mounted at a time, so each page loads fresh when opened. An open draft is checked against its inputs on the server, whichever page changed them | `MemberPortal.jsx:75-93` |

**Open findings that touch this work:**
- **F-35:** progress can be recorded before a block starts.
- **F-22:** focus isn't returned to the trigger after a dialog closes.
- **F-29:** few UI component tests.
- **F-55 and F-30:** merge and deployment blockers.

---

### 3. Gap analysis

| Proposed feature | Exists | Gap | Reuse |
|---|---|---|---|
| Counters: Active, Due today, Overdue, Completed | Effective deadline and completion status per task | No counters anywhere | `effortBalance` status; the effective-deadline rule |
| Manager-assigned and self-added tasks in one list | All flexible tasks (calendar listing) | Fixed appointments outside a 62-day window; blocks outside the window | The listing's field set and access rules |
| Add task | My Plan's dialog and validation | A button in My Tasks | `AddTaskDialog`, `POST /planning/tasks` |
| "Added by you" | Badge and guidance | None | `ownTask`, `ownTaskState` |
| Search, sort and filters (source, priority, deadline, completion, scheduling) | A case filter in Unscheduled Tasks only | All of it, on stored fields only | Stored fields |
| Task details | `DutyDetails` | Its blocks, and actions to open My Plan or the case | `DutyDetails`, `EffortDetails`, `ProgressHistory` |
| Permitted edits | Edit and delete for own unscheduled tasks with no progress | None | `AddTaskDialog` in edit mode, `PATCH /planning/tasks/:id` |
| Progress and completion | `DutyProgressDialog` and the progress route | Block IDs outside the visible week; a shared eligibility check | B019 as it is |
| View in My Plan and Plan task | `planLink` deep link | Pass the task and its next block's start | `planLink` |
| Several blocks per task | Accepted entries | Listing a task's blocks | The new endpoint (§5) |
| Changes reflected on both pages | Fresh load per page; server stale-draft check | Nothing new. Optionally the existing "regenerate your draft" notice | `GET /planning/drafts` |
| Case link and navigation | `linkedCase` and `caseLink` | A button | Both, with no change to Case Action Centre |
| Microsoft To Do | Fel's panel | Its own section, clearly apart from SyncAI tasks | The panel, unchanged |
| Loading, empty and error states; responsive; keyboard; dark mode | Patterns in `planning.css` | A new page stylesheet | Fluent tokens, the planning dark-theme rule |

**Not in scope:**
- task ranking, "Why this priority?" (A009) and tags (A008);
- AI review in My Tasks (decision D9);
- schedule conflicts, which stay in My Plan (D9);
- manager task management;
- direct completion of unscheduled tasks.

---

### 4. Reusable components, services and endpoints

| Kind | Item | Use in My Tasks |
|---|---|---|
| Endpoint | `POST /planning/tasks`, `PATCH /planning/tasks/:id` | Add, edit and delete own tasks: the A001 rules, unchanged |
| Endpoint | `PUT /planning/assignments/:id/progress` | Record progress: the B019 rules, unchanged |
| Endpoint | `GET /planning/drafts` | Only to say "regenerate your open draft" after a change, as My Plan does |
| Server | `fields`, `progressJoins`, `effortBalance` (`dutyStore.js`, `dutyProgress.js`) | The new read endpoint uses exactly these, so the access rules, redaction, ownership and status stay identical |
| Server | `singaporeDate` (`planningAvailability.js`) | Singapore day boundaries, if any are needed on the server |
| Client | `AddTaskDialog`, `TaskCasePicker`, `ownTaskPayload`, `initialTask` | Add task and Edit task |
| Client | `DutyDetails`, `EffortDetails`, `ProgressHistory`, `ownTaskState` | Task details, effort, history, guidance, delete confirmation |
| Client | `DutyProgressDialog` | Record progress |
| Client | `PageHeader` and `useNow` (fel's, imported as they are, as My Plan does), `apiRequest` | Page header, a live clock for the counters, API calls |
| Navigation | `planLink` (`{ assignmentId, startAt }`) and `caseLink` (`{ caseId, tab, seq }`) | View in My Plan, Plan task, Open case |
| Panel | `MicrosoftToDo` (with `onOpenPlan`) | Rendered as it is, in its own section |

---

### 5. Backend endpoint options

| | A. Reuse `GET /planning/calendar` | B. Calendar listing, several windows | C. New `GET /planning/tasks` (recommended) |
|---|---|---|---|
| Fixed appointments | Only within a 62-day window | Only the windows requested | All of the officer's |
| Blocks for progress | Only within the window | Partial | All active blocks of each task |
| Payload and cost | Heavy: officers, conflict checks, travel, exceptions | Heavier still | Only what the page needs |
| History | Unpaginated, everything flexible | Same | Paginated |
| Backend change | None | None | One read route and one store method |
| Risk | Counters miss older or later appointments; tied to My Plan's contract | Fragile | A new contract to test |

**Recommendation: option C**, built so that it adds no second copy of any rule.

**Proposed contract.** `GET /planning/tasks`, officers only, the same as the A001 routes.
- **Query:**
  - `view` is `active` (the default), `completed` or `cancelled`.
  - For `completed` and `cancelled` only: `limit` (1–100, default 25), an opaque `cursor`, and the filters `q`
    (title text), `source`, `priority` and `caseId`.
- **Active view:** every task with effort remaining and not cancelled, in one response.
  - The browser filters and counts it, so the counters are exact, and search and sort are instant.
  - A safety cap (proposed: 500), with `truncated: true` shown in the page, protects against an unexpected volume.
- **History views:** newest first, by completion time (the latest recorded progress) or cancellation time, using
  keyset pagination on (time, id).
- **Totals:** each response carries `completedCount` and `cancelledCount`.
- **Each task:**
  - the same fields as the calendar listing, from the same SQL fragment;
  - `blocks`: each active accepted block's id, start, end, minutes and whether its progress is recorded;
  - `fromEmailImport`, read from the stored import link (decision D12).
- **Rules:**
  - The status, effort and completion come from `effortBalance` in one shared helper (D3a). The new route computes
    nothing of its own.
  - The query reads one officer's tasks, then derives and pages them in the server, so completion has a single
    definition.
  - That is fine for one officer's lifetime of tasks; a database-side page is a later optimisation if ever needed.
- **Safety:**
  - The officer is always the signed-in user. Nothing about colleagues is returned.
  - It makes no Outlook, Graph or AI call, and runs in a read-only transaction.
  - Malformed parameters or cursors get a 400.
  - No migration and no new index: `duty_assignments_officer` already exists.

---

### 6. Deadlines and counters

**Effective deadline:** the earlier of the deadline and the SLA due time, where both exist, as the planner uses. A task
with neither is left out of Due today and Overdue.

**Do the counters overlap?** With the definitions as written, yes. Take a task due at 09:00 today, at 14:00: its
deadline has passed, and it also falls within today.

**Proposed treatment:** make them exclusive.
- **Overdue:** the effective deadline is at or before now, and effort remains. "At or before" matches Unscheduled
  Tasks today.
- **Due today:** the effective deadline is after now and before the next Singapore midnight, and effort remains.
- So a task is counted in at most one of them, and once its time passes it moves from Due today to Overdue.
- **Active:** not cancelled, with effort remaining. It includes both of the above.
- **Completed:** all effort confirmed, counted over all time (D7).
- **In the list:** each task shows one deadline badge, "Overdue" (danger) or "Due today, 15:00" (warning), otherwise
  the date. The counters use the same colours and act as filters.
- **The clock:** the counters update on a live clock (`useNow`), without reloading.
- **A task waiting for manager review** (B019, field and fixed work) is Active, marked "Awaiting manager review", and
  never shown as completed.

---

### 7. Proposed UI structure (officer view)

1. **Page header:** the existing blue `PageHeader`, titled "My tasks", with a one-line purpose ("What you need to do.
   Plan when in My Plan.") and **Add task**, which opens the same dialog as My Plan's.
2. **Section 1: SyncAI tasks.** A short label says these tasks are planned in My Plan.
   - **Counter strip:** a compact row, not dashboard cards, reading "Active 12 · Due today 2 · Overdue 1 ·
     Completed 30". Each counter is a toggle button (`aria-pressed`) that filters the list.
   - **Toolbar:**
     - **Search:** title and case number.
     - **Source:** All, Added by you, Assigned to you, or From an email request (D12).
     - **Priority:** the stored values, plus "No priority".
     - **Scheduling:** Unscheduled, Partly scheduled, Scheduled, Awaiting review, or Appointment.
     - **Case:** your linked cases.
     - **Sort:** deadline (the default), priority, remaining effort or title.
     - **Show:** Active, Completed or Cancelled, as a select rather than new tabs.
     - At phone width, the filters fold into a **Filters** button.
   - **Task list:** compact rows on desktop, stacked at phone width. Each row shows:
     - the title, with "Added by you" or "Assigned";
     - the category and the case number;
     - the deadline badge and the priority;
     - the effort left ("25 of 40 min left");
     - the scheduling status, such as "Scheduled, Mon 4 Jan 11:45", "Partly scheduled", "Appointment Tue 10:00" or
       "Awaiting manager review".
   - **Details:** the existing `DutyDetails` dialog.
     - It shows the task's blocks, with **Record progress** wherever My Plan allows it.
     - It offers **View in My Plan** for scheduled tasks and **Plan task** for unscheduled ones; both open My Plan
       with the task's details open.
     - It offers **Open case** when a case is linked.
     - It offers **Edit task** and **Delete task** only where A001 allows them. Otherwise it shows the existing
       guidance.
   - **States:**
     - a spinner while loading;
     - when empty: "No active tasks. Add one, or your manager will assign duties.";
     - when filtered to nothing: "No tasks match", with Clear filters;
     - an error with Retry;
     - for history, "Load more".
3. **Section 2: Microsoft To Do.** Fel's panel, unchanged, under its own heading. A short line says these tasks stay in
   Microsoft To Do, and only an email task you send for planning becomes a SyncAI task.
4. **Accessibility:**
   - Rows and actions are buttons, and the filters are labelled.
   - Focus returns to the row after a dialog closes. My Tasks does this itself, so F-22 doesn't apply on this page.
   - Light and dark use Fluent tokens and the planning dark-theme rule, checked at about 390 px.
5. **Managers** keep today's My tasks page exactly as it is (D5).

---

### 8. Risks and dependencies

| Risk | Effect | Mitigation |
|---|---|---|
| Refactors in frozen Category B files (D3) | My Plan behaviour could shift | Behaviour-preserving moves only. The existing suites must pass unchanged, and parity tests compare both pages on the same data. Each refactor needs approval |
| `MemberPortal.jsx` is shared with fel | Merge conflicts | Wiring only: show My Tasks to officers, and pass `planLink` and `caseLink` |
| Fel's To Do panel | Disturbing a teammate's feature | It is rendered unchanged, its files are not edited, and a test checks it still renders |
| F-35 is inherited | Progress can be recorded on future blocks from a second page | Keep the same rule as My Plan (D8); F-35 stays documented |
| A double count or drift of the deadline rule | Counters differ from Unscheduled Tasks | One shared helper (D3c), with tests at Singapore midnight boundaries |
| Payload growth | A slow page for long-serving officers | Active is capped, and history is paginated |
| Two browser tabs | A stale view | The server's revision checks already refuse stale edits. The page shows the message and reloads |
| The Ask SyncAI description (fel's) says My tasks shows only To Do | An outdated assistant answer | Flag it to fel; not changed here |
| The page is English only | Other languages see English, as in My Plan | Follow the planning convention (D10); `strings.js` is unchanged |
| Bundle size | The page pulls in FullCalendar | My Tasks is lazy-loaded and must not import FullCalendar; checked in the build |
| No test database now | Database tests can't run | A new disposable container, with approval (D11). The `postgres:16-alpine` image is still local, so nothing is downloaded |
| F-55, F-30, GitHub Actions | Merge and deployment stay blocked | Unchanged: no migration is added. Team coordination continues separately |

---

### 9. Files likely to be affected

**New (yours):**
- `server/test/myTasks.test.js`: a PostgreSQL suite on the guarded disposable database.
- `client/src/features/tasks/`:
  - `MyTasks.jsx`, `TaskSummary.jsx`, `TaskFilters.jsx`, `TaskList.jsx`;
  - `taskView.js`: pure counters, filters, sorting, deadline state and navigation targets;
  - `myTasks.css`;
  - tests.

**Changed:**

| File | Change | Status |
|---|---|---|
| `server/src/app.js` | One `GET /planning/tasks` route | Shared file; additive |
| `server/src/duties.js` | Validating the listing's query | Additive |
| `server/src/dutyStore.js` | A `tasks()` read method; status derivation moved into a helper shared with `list()` (D3a) | Frozen: behaviour-preserving |
| `client/src/pages/MemberPortal.jsx` | Show My Tasks to officers; keep the To Do panel | Shared with fel (D4) |
| `client/src/features/planning/TeamCalendar.jsx` | Progress eligibility moved into a shared helper (D3b) | Frozen: behaviour-preserving |
| `client/src/features/planning/UnscheduledTasks.jsx` | The effective deadline from a shared helper (D3c) | Frozen: behaviour-preserving |
| `client/src/features/planning/DutyDetails.jsx` | Optional props for blocks and navigation actions, absent in My Plan (D3d) | Frozen: additive |
| The audit, tracker and test docs | A new section and rows | Docs |

**Not touched:**
- `MicrosoftToDo.jsx` and `.css`, `MicrosoftTaskDetails.jsx`, `EmailPlanningReview.jsx`;
- `strings.js`, `i18n.js`, `lib/preferences.jsx`;
- Case Action Centre and `caseLogic.js`;
- `assistant.js`;
- migrations, the prototype and the stashes.

---

### 10. Staged implementation and testing plan

Each stage ends with its tests, a regression run and a short report. The next stage starts only after your OK.

| Stage | Build | Tests and regression |
|---|---|---|
| **0. Preparation** (S) | A disposable test container (D11); baseline runs | Backend CI-equivalent, the full frontend suite, lint and build, recorded as the baseline |
| **1. Foundation** (M) | `GET /planning/tasks`; the D3a/D3c helpers; the page with counters, search, filters, sort, list and states; Add task; the To Do section | Server: officer-only access (manager 403, no colleague data); parity with the calendar listing for the same task (fields, `ownTask`, `taskRevision`, `linkedCase`, status); counters at Singapore midnight and at the exact deadline; pagination and cursor tampering; filters; no Outlook or AI calls. Client: `taskView` with a fixed clock; the page states; Add task; the To Do panel still rendered; the manager page unchanged. Existing duties and A001 suites unchanged. Mutation checks on the new server code and helpers |
| **2. Task management** (M) | The details dialog with blocks; Edit and Delete under the A001 rules; progress on eligible blocks and appointments (D3b); refresh and the draft notice | A permission matrix: own unscheduled, own scheduled, own with progress, manager-changed, manager-assigned, other team. Progress eligibility identical to My Plan on the same data. Recording progress updates the effort and moves a finished task to Completed. Review for field and fixed work. 409 handling. My Plan's progress tests unchanged |
| **3. Integration** (S) | View in My Plan, Plan task, Open case; the next-block date for split tasks | Portal navigation tests (`planLink` and `caseLink` set correctly; manager unchanged); My Plan's existing deep-link test; a database test showing a change made through My Tasks in the calendar listing; an open draft refused after a My Tasks change (the existing mechanism) |
| **4. Final verification** (M) | Accessibility and responsive pass; screenshots with an isolated Vite cache; docs; a live-check runbook | Full backend CI-equivalent, full frontend, lint, build, a mutation round. Then your live check in the running app, on a local database with synthetic data, as for A001 |

Effort marks: S = small, M = medium. They are rough. No timeout is raised, and no assertion or teammate test is changed.

---

### 11. Outstanding decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | The endpoint | C: a new read-only `GET /planning/tasks` (§5) |
| D2 | Pagination | Active returned complete (capped) and filtered in the browser; history paginated with server filters |
| D3 | Behaviour-preserving moves in frozen Category B code: (a) status derivation in `dutyStore.list`, (b) progress eligibility in `TeamCalendar`, (c) the effective deadline in `UnscheduledTasks`, (d) optional actions in `DutyDetails` | Approve all four. The alternative copies these rules into new files |
| D4 | Changing `MemberPortal.jsx` (shared with fel) | Approve the minimal wiring |
| D5 | Managers' My tasks page | Unchanged |
| D6 | Counter overlap | Exclusive, as in §6 |
| D7 | The Completed counter | All-time count |
| D8 | F-35 on this page | The same rule as My Plan, with no new restriction |
| D9 | AI review and schedule conflicts in My Tasks | Leave both out: AI is button-only in My Plan, and conflicts belong to planning |
| D10 | Language | English, as in My Plan; `strings.js` unchanged |
| D11 | Test database | Create `syncai-mytasks-pg` on `127.0.0.1:55433` from the local image; remove it after your approval of the results |
| D12 | "From an email request" as a source | Show it, from the stored import link, in the new endpoint only. Or leave it out |
| D13 | Classification | My Tasks is an officer workspace over A001 and B019, not a new requirement. No requirement's status changes because of it |
| D14 | Order | Commit the A001 and F-57 work first, then start Stage 0 |

---

### 12. Place in the roadmap

**Where things stand:**
- **Category B:** frozen, with all ten features functionally implemented.
- **Category A:**
  - A001 is Fully implemented.
  - A010 is Partial.
  - A003, A007, A008 and A009 are pilot scope or Partial.
  - A002, A004, A005 and A006 are not implemented.
- **Merge and deployment:** blocked by F-55 and F-30. GitHub Actions has not run.
- **Open findings:** the P2 and P3 findings stay documented under the freeze.

**Recommendation: My Tasks as Phase 5B.**
- **It completes what is already built.** A001 tasks and B019 progress become reachable from the officer's task page,
  and a visible "Coming soon" page goes away.
- **It matches the prototype.** There, My Tasks belonged to your planning workstream: work orders with deadlines and
  case links.
- **It should come before further Category A features**, because those would naturally surface in My Tasks: A005
  templates, A006 recurring tasks, A009 explanations.
- **It adds no migration**, so it doesn't make F-55 or F-30 harder. Those still need team coordination before any
  merge, in parallel with this work.
- **The branch is already large.** Committing A001 first (D14) and keeping changes in shared files to wiring keeps the
  eventual merge manageable.
