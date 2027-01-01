# Smart Planning: Phase 3D.1 final functional audit

| | |
|---|---|
| Audit date | 26 December 2026 |
| Location | Moved on 31 Dec 2026, with the other Smart Planning documents, from the repository root and `docs/` to `docs/assessment/category-b/`. Paths mentioned in entries before that date are their old locations |
| Branch | `feature/smart-planning` at `94e6b3b`, plus uncommitted working-tree changes |
| Scope | Category B Smart Planning (B011–B020, primary). Category A Task Intelligence (A001–A010, supplementary). Email-to-Smart Planning integration |
| Method | Read-only audit. No repository files were changed except this report. Commands and probes ran locally. No database other than a disposable local Docker PostgreSQL was used. No Groq, Microsoft Graph or other external calls were made |
| Out of scope | Changes to Case Action Centre, to the HTML prototype or to the shared Railway database. Failures in teammate-owned tests are reported but not investigated in depth |

---

## 1. Executive summary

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

## 2. Repository and Git state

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

## 3. Category B requirements traceability (B011–B020)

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

## 4. Category A Task Intelligence assessment (A001–A010)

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

## 5. Functional verification results

### 5.1 How verification was done

| Method | Detail |
|---|---|
| Regression suites | See §5.2 |
| Disposable PostgreSQL | Docker `postgres:16-alpine` container `syncai-audit-pg`, bound to `127.0.0.1:55432`, database `syncai_test` |
| Pure-engine probes | Scratch scripts run with `env -u DATABASE_URL -u GROQ_API_KEY node …`. They import `server/src` modules directly. No network |
| Evidence location | `C:\Users\charb\AppData\Local\Temp\claude\s\647219332357\scratchpad\probes\` (`b011-b020/`, `category-a/`, `email-integration/`, `quality/`, `security/`, `ui/`, `data-integrity/`, `main/`, `verify-*/`). **This folder is temporary.** Ask if you want these probes kept, for example under a git-ignored `audit/` folder or turned into proper tests in Phase 3D.2 |
| Independent verification | Seven audit dimensions ran independently, and each was followed by an adversarial verifier that tried to refute every finding. One finding was refuted and five were downgraded; they are not listed as defects. Everything below was confirmed, and the High findings were also checked directly in the source code |

### 5.2 Regression suites (actual results, 26 Dec 2026)

| Suite | Command | Result |
|---|---|---|
| Backend, default (no DB) | `cd server && npm test` (DB variables unset) | **90 pass, 0 fail, 6 skipped** (93 top-level tests). Skipped: both Smart Planning DB suites, email-intake pilot, 3 Case Action Centre DB suites |
| Backend, isolated DB | Same, with `TEST_DATABASE_URL`, `SYNCAI_TEST_DATABASE_URL` and `SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL` set to the local container | **141 pass, 1 fail, 0 skipped** (142). Failure: `emailPlanning.test.js` *"email imports upgrade safely…"*, `400 !== 201` |
| Root cause of that failure | Scratch copy with logging | `POST /drafts {date:'2026-12-23'}` returns `400 past_schedule` (*"Choose today or a future planning period."*). The **code is correct**: the test hard-codes a date that is now in the past. With the clock shifted to 20 Dec 2026 (scratch `--import` preload), **both email-planning tests pass**. Part of F-02 |
| Frontend | `cd client && npx vitest run` | **194 pass, 2 fail** (196, 24 files). Both failures are in `src/features/cases/caseCrud.test.jsx` (**teammate-owned**): 5000 ms timeouts plus a non-fatal `ReferenceError: NodeFilter is not defined` from jsdom. **Run on its own, the file passes 10/10**, so these are load-related timeouts in the full run. Timeouts were not raised |
| Lint | `cd client && npm run lint` (oxlint) | **Exit 0, 19 warnings.** 17 in Case Action Centre files (teammate-owned), 1 in `MemberPortal.jsx:229` and 1 in `AssistantChat.jsx:272` (`set-state-in-effect`). No Smart Planning component warnings |
| Production build | `cd client && npm run build` | **Pass** (4.8 s). Warning: chunks over 500 kB. `planning-*.js` is **1,073 kB (280 kB gzip)** and `index-*.js` is 769 kB. Consider code-splitting FullCalendar and Fluent icons (Low) |

### 5.3 Functional area results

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

## 6. Integration verification results (email to Smart Planning)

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

## 7. Security and data integrity findings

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

## 8. UI and accessibility findings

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

## 9. Database and deployment readiness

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

## 10. Code quality findings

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

## 11. Outstanding limitations

These are documented by design or awaiting an external decision. They are not defects.

1. External AI processing is restricted to 7 approved synthetic email fixtures and the duty fixtures. Real EMS data needs EMS approval.
2. The personal Microsoft account and To Do pipeline is a synthetic-data proof of concept. The direct Power Automate HTTP connector was blocked by premium licensing.
3. **A live Microsoft manager login has not been verified.** Manager decisions were tested with a seeded local manager against the real backend.
4. Cross-mailbox Outlook verification for manager bookings is not available. These bookings fail closed. *(Batch 4A, Q2: the dialog says so, and an ordinary booking is never described as free of Outlook conflicts. Batch 4B: the always-failing option is replaced by "Let the officer schedule it", which turns the time into an appointment window that the officer's planner fills only in Outlook-verified free time.)*
5. Office-to-site travel legs, the out-of-hours capacity policy, and B019 progress-correction authority all await EMS confirmation. *(Batch 4A implements the Q3 assumption: the buffer is reserved before the first or only field visit. EMS still needs to confirm it. Sub-batch 4C keeps a recorded visit's travel in the same time-based way as Batch 2 keeps recorded time, which is also an assumption pending EMS.)*
6. The shared Railway database is not migrated to versions 7 and 8.
7. Category A features A002, A004, A005 and A006 are not implemented in the production app.

---

## 12. Prioritised remediation recommendations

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

## 13. Final readiness assessment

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

## 14. Phase 3D.2 remediation log

### Batch 1: database test safety (F-09) and CI reliability (F-02), 26 Dec 2026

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

### Batch 2: daily workload limit after recorded progress (F-01), 26 Dec 2026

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

### Batch 3: general manager rejection of email duty requests (F-03), 26 Dec 2026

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

### Batch 4A: shared manager-booking validation (F-04, F-45, F-48, F-49, F-50; F-27 under Q3), 26 Dec 2026

**Status: implemented and verified locally. GitHub Actions has not run these changes. Not verified with a live Microsoft manager sign-in. No database migration.**

**Root cause (RC-1 in the [Batch 4 gap analysis](SMART_PLANNING_BATCH4_GAP_ANALYSIS.md)).** `verifyBooking` checked a manager's fixed booking only for overlaps with SyncAI commitments and, optionally, Outlook. It never built the officer's availability. Working days and hours, temporary hours, lunch, unavailable periods, the daily limit, travel and the no-window deadline were therefore not applied, although the planner applies all of them.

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

### Batch 4B: meeting protection, post-booking conflicts and officer release (F-06, F-11, F-51, F-52, F-53, F-54), 26–27 Dec 2026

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

### Sub-batch 4C: historical field-visit travel accounting (F-46), 27 Dec 2026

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

### Sub-batch 4C.1: fixed-appointment historical travel preservation (L1), 27 Dec 2026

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

### Sub-batch 4D: weekly workload visibility (B012; F-07, F-47), 27 Dec 2026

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

### Sub-batch 4E: Outlook meeting protection and integration verification (B014), 27 Dec 2026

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

### Sub-batch 4E.1: travel before accepted fixed bookings (B014), 28 Dec 2026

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

### Live Microsoft verification (B014), 29 Dec 2026: completed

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

### My Plan UI fixes: overlap pill and dark theme (F-26), 29 Dec 2026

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

### F-56: travel kept reserved when something overlaps it, 29 Dec 2026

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

### Additional findings recorded for later review (not in Batches 1–4E.1)

- **A007 location normalisation.** "Blk 12" vs "Block 012" and "Blk 120A" vs "Block 120 A" are hard-excluded (F-13). Asset matching uses exact sets (F-14).
- **Synthetic-data restrictions.** Email AI and import accept only the 7 approved fixtures. Duty AI accepts only the approved duty fixtures. Real EMS data needs EMS approval.
- **Live manager login.** A separate live Microsoft manager sign-in is still unverified.
- **Bundle size.** The planning bundle is 1,073 kB (280 kB gzip), and `index-*.js` is 769 kB. *(After Batch 4B: 1,081 kB (283 kB gzip) and 773 kB. Unchanged after Sub-batches 4C and 4C.1. After Sub-batch 4D: the planning chunk is unchanged, and the TeamCalendar chunk grows from 433.91 to 443.50 kB. After Sub-batch 4E: the TeamCalendar chunk is 444.22 kB, and the planning chunk is 1,081.01 kB. After Phase 5A (A001): the TeamCalendar chunk is 479.67 kB (130.78 kB gzip), and the planning chunk is 1,081.06 kB. After the 30 Dec follow-up: 479.93 kB (130.89 kB gzip), with the planning chunk unchanged.)*
- **Teammate tests and lint.** The Case Action Centre frontend failures in `caseCrud.test.jsx` and the 17 Case Action Centre lint warnings are teammate-owned. The failures vary with load: 10/10 in isolation in Phase 3D.1, 2 failing in the Batch 1 full run, 3 failing in the Batch 2 full run (2 when run alone), and 2 failing in the final Batch 3 full run (6 in an earlier one; 2 when run alone). Both Batch 4A full runs had no failures. In Batch 4B: no failures in the first full run, then 3, 3 and 2 failing on a heavily loaded machine (2 when run alone, in two runs). In Sub-batch 4C: 1 failing in the full run and 1 when run alone, with Android Studio and an emulator running. In Sub-batch 4C.1: 2 failing in the full run (`caseCrud` and `createCase` timeouts), and 1 (`caseCrud`) when run alone, again with Android Studio and an emulator running. In Sub-batch 4D: 2 failing in the full run and the same 2 when run alone (`caseCrud` timeouts at 5.08–5.36 s), with Android Studio and an emulator running. In Sub-batch 4E: the same 2 failed in the full run (`caseCrud` timeouts at about 5.04 s); they were not run alone. In the F-56 check: 1 `caseCrud` timeout in one of three full runs, with Android Studio and an emulator running. In Phase 5A (A001): 1 `caseCrud` timeout in the first full run; the next two full runs on a heavily loaded machine (Android Studio and an emulator) had 6 and 20 timeouts spread across planning, email-review and team tests, none importing an A001 file; all eight affected files pass together on their own (63/63), the whole suite passes with four workers (301/301), and the final default full run passes 301/301. In the 30 Dec follow-up, the default full run passed 302/302 with Android Studio and an emulator running. The causes are 5-second timeouts and a jsdom `NodeFilter is not defined` error.
- **Railway migration.** The shared database still needs migrations 7, 8 and 10, after a backup, coordinated with the team and with explicit approval (F-30). The 7/8 number collision with `origin/feature/whatsapp-webhook` is a **mandatory pre-merge and deployment blocker** (F-55): the team must agree the ordering and applied history before merging or deploying.
- **Booking travel in accepted weeks (seen during 4D).** The travel before an unrecorded booking counts toward the day but is drawn as a card only while a draft is open (4A's presentation). The 4D tooltip and breakdown include it. Drawing it in accepted weeks would need the calendar listing to return those legs. *(Resolved locally in Sub-batch 4E.1: `bookingTravel`.)*
- **Outlook message at 390 px (seen during 4D, predates it).** "Outlook data is incomplete for this period. Availability is unknown." runs past the right edge of a 390 px screen (`unknown-mobile.png`). A multiline message bar would fix it. *(Fixed in Sub-batch 4E (R8): the message column is now `minmax(0, 1fr)`, so the text wraps inside 390 px.)*

---

## 15. Phase 5A: A001 Quick Task Capture (Category A), 29 Dec 2026

**Approval and scope.** The user approved design option A: officers add their own flexible tasks straight to their Unscheduled Tasks, with no manager approval queue. Managers keep visibility and their existing edit and cancellation rights. This is an approved product design decision for the current implementation, **not a confirmed EMS business policy**. The user added a further requirement: a case-linked mode and a manual case breakdown.

Scope limits:
- no migration, no new Microsoft permissions and no Railway contact;
- no change to the Case Action Centre, teammate features, the prototype or the stashes;
- Category B stays frozen, and F-55 stays a blocker;
- nothing is committed.

### 15.1 What was built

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

### 15.2 Ownership and permissions (decisions)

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

### 15.3 Verification (all local; GitHub Actions has not run)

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

### 15.4 Classification

- **A001: implemented, pending final verification** *(the user's wording, 30 Dec 2026)*. It is built for the approved design (option A) and verified locally. This covers officer self-capture, standalone and case-linked, which was the gap the audit recorded. Managers already capture through Assign Duty.
  - Differences from the prototype reference, all by the approved design: priority and deadline are optional, officers cannot book fixed times, and there are no tags (tags are A008).
  - "Quick" here means a short form with three required fields, not one-line natural-language intake, which is A002.
  - **Outstanding:** a live check in the running app (runbook ready, §15.6; the F-57 scenario A12c was added, §15.7), and GitHub Actions. *The CI-equivalent rerun passed on 30 Dec 2026, and F-57 was fixed locally the same day (§15.7). The live check was completed that evening (§15.8); GitHub Actions has still not run.*
  - **Proposed** (for approval, not yet applied): Fully implemented for the approved design once those pass. *Approved on 30 Dec 2026, after the live check (§15.8).*
  - **Direct-to-backlog capture is an approved product design decision, not a confirmed EMS policy.**
- **A010: stays Partially implemented.** The manual breakdown contributes: one case becomes several independent tasks, each with its own effort, scheduling, progress and carry-over. The original criteria remain unmet: AI-suggested steps for real cases, and steps tracked within a single task. Nothing about the AI path changed.
- **Category B:** frozen, and unchanged by this phase except for the shared duty fields the listing returns.

### 15.5 Limitations and open items

- **Not EMS policy.** Officer self-capture without approval is an approved design decision, not EMS policy.
- **Officer routes are member-only.** A manager adds work for themselves through Assign Duty, as before.
- **Case breakdowns:** one case per save, and at most 10 tasks at a time.
- **A visit too long for its travel stays unscheduled**, as for any flexible duty (see the TEST-W1 example).
- **Docker Desktop stopped during this phase**, and so did the live API. *30 Dec 2026:* restarted with the user's approval. The CI-equivalent rerun passed, `syncai-batch4e-pg` is removed, and `syncai-a001-pg` is kept for the live check (§15.6).
- **The user's SYNCAI-TEST Outlook meetings** A, B, C and E from the live check remain to be deleted by the user.
- **Merge blockers unchanged:** F-55 remains a mandatory pre-merge and deployment blocker, and the Railway migrations still need a decision (F-30).

### 15.6 Follow-up after approval in principle, 30 Dec 2026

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

### 15.7 F-57 correction and the no-op save, 30 Dec 2026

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

### 15.8 A001 live check in the running app, 30 Dec 2026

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

## 16. Merge of `main` into `feature/smart-planning`, 31 Dec 2026

**Status: merge resolved and staged, not committed, for the user's review. GitHub Actions has not run.**

*Update, 31 Dec 2026: after this review the user committed the merge locally as `3b1babe` (parents `6fc7e65` and `ae8abf6`). It is not pushed, and GitHub Actions has not run. The rest of this section describes the state before that commit.*

### 16.1 What is merged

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

### 16.2 Migration renumbering (F-55), approved by the user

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

### 16.3 Migration verification (throwaway PostgreSQL 16, 21/21)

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

### 16.4 Tests, lint and build (local CI-equivalent)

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

### 16.5 Railway: the recorded migration history is unverified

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

### 16.6 Staging and what stays open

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

## 17. Pull request review of `30d2a82`, 1 Jan 2027

**Status: changed and checked locally, not committed or pushed. GitHub Actions has not run on these changes.**

An independent review of the pull request from `feature/smart-planning` at `30d2a82` requested changes. The user approved fixes for both blocking findings and four of the additional ones, as narrow exceptions to the Category B freeze, and later the same day one follow-on correction: the case pickers use the server's case-link rule. The work was done in a separate worktree (`SyncAI-1-pr-review`, detached at `30d2a82`), so the open pull request's branch and the My Tasks branch were not touched. What changed, and the follow-up items for the team to agree, are in [SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md](./SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md). Evidence is in `.cache/pr-review-2027-01-01/logs/`.

### 17.1 Changes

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

### 17.2 Verification (local CI-equivalent)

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

### 17.3 What stays open

- **F-55 and F-30** stay mandatory pre-merge and deployment blockers until Railway's migration ledger is confirmed and the team approves. Railway was not accessed.
- **Follow-up items** (the follow-up document, §2): the Outlook wording, Accept on an outdated draft (also on `main`), My Plan translations, F-35, F-44 and date formatting.
- **Not committed or pushed.** The changes were copied into the main folder, on `feature/smart-planning`, for the user to review and commit. They reach `feature/my-tasks` when that branch next takes in `feature/smart-planning`. GitHub Actions has not run.
