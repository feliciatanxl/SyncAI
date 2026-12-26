# Smart Planning: Phase 3D.1 final functional audit

| | |
|---|---|
| Audit date | 26 December 2026 |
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

**Corrections to the handover baseline:**

- **Category B:** The handover says all ten features are implemented. On the evidence, **4 are Fully implemented (B013, B017, B018, B019) and 6 are Partially implemented (B011, B012, B014, B015, B016, B020)**. In each Partial case the gap is narrow; none is a missing feature. The repository's own tracker already lists B014 and B015 as Partial. *(Phase 3D.2 Batch 2: B011 moved to Fully implemented after the F-01 fix, so 5 are now Fully and 5 Partial. See §14.)* *(Batch 4A: manager bookings are now checked against the officer's availability, workload, travel and deadline, resolving F-04, F-45, F-48, F-49 and F-50 locally. The counts are unchanged, because B014, B015, B016 and B020 each still have a documented gap. See §14.)* *(Batch 4B: post-booking conflicts are named, officers can return eligible blocks, the manager Outlook option is replaced by a working path, and the F-11 generation tests are added (F-06, F-11, F-51, F-52, F-53, F-54 resolved locally). **Proposed, awaiting approval:** B015 and B020 become Fully implemented, giving 7 Fully and 3 Partial (B012, B014, B016). See §14.)*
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
| Database migrations | `server/src/db.js`, versions 1–8. Versions 7 (`planning_email_imports`) and 8 (`planning_email_duplicate_review`) exist only in the working tree |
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
| **B012** Weekly workload plan | Monday–Sunday plan over working days. Show **per-day and weekly** workload and capacity. Flag overload (`SMART_PLANNING_PARITY.md:23`) | Weekly generation across working days. Proposals can be moved between days or back to the backlog | `smartSchedule.js`, `ScheduleDraftDialog.jsx`, `CalendarToolbar.jsx` | CI: `smartSchedule.test.js` (weekly caps and focus, weekly splitting, next-day travel), `planning.test.js` | Parity doc: weekly proposal generated and accepted in Chrome | **F-07**: only weekly *totals* are shown, with no per-day capacity or overload view, and the overload warning does not name the day. Same daily-limit defect as F-01 *(fixed in Batch 2; F-07 remains)* | **Partially implemented** |
| **B013** Calendar-aware time blocks | Place blocks only in time that is genuinely free | Subtracts working hours, lunch (including per weekday), trusted Outlook busy time, fixed duties, accepted entries with travel, unavailable periods and temporary hours. Unknown or partial Outlook coverage fails closed. Edits use the same validator as acceptance | `planningAvailability.js`, `planningExceptions.js`, `planningOutlook.js`, `smartSchedule.js` | CI: `planningAvailability.test.js`, `smartSchedule.test.js`. Probes: 4,500-plan fuzz, 400-edit fuzz, no violations. Temporary-hours and per-weekday lunch *scheduling* have no CI test (F-11) | Tracker; live Outlook checks recorded under B014 | Out-of-hours Outlook events reduce daytime capacity without warning (F-05, a policy question for EMS). Accepted blocks are not re-validated later (F-06) | **Fully implemented** (verification gaps noted) |
| **B014** Meeting protection | Never schedule over Outlook meetings. Protect existing commitments | Own-account Outlook busy time is read on the server through on-behalf-of (OBO) authentication, using only busy metadata. Tentative, working-elsewhere and unknown count as busy. Incomplete pages fail closed. Drag and acceptance re-check against fresh Outlook | `planningOutlook.js`, `planningAvailability.js`, `scheduleWorkflow.js`, `useOutlookEvents.js` | CI: `smartSchedule.test.js` (OBO scoping, incomplete pages, unknown Outlook). Probes: overlapping and back-to-back meetings correct | Tracker: own-account protection verified live, including drag rejection and fresh acceptance | Manager bookings cannot verify *another* officer's Outlook and fail closed (documented). A meeting added after acceptance is not flagged on the specific block, and the officer cannot release the block (F-06) | **Partially implemented** (matches the tracker). *Batch 4A: the booking dialog now states that Outlook can't be checked, and the refusal explains how to keep verification. Still Partial: F-06, F-51 and F-53 are 4B (§14)*. *Batch 4B: a meeting added after acceptance is named on the block, eligible blocks can be returned, `unknown` is handled, and the always-failing option is replaced by the window workflow (F-06, F-51, F-53 resolved locally). **Proposed: still Partial.** Outlook overlaps are found only for the loaded period, and this path is not verified against live Outlook data (§14)* |
| **B015** Repair appointment windows | Flexible duties are placed inside their appointment window and before the deadline. Fixed appointments protect their time | Window and deadline both cap placement. Fixed appointments are protected | `duties.js`, `smartSchedule.js`, `dutyStore.js`, `AssignDutyDialog.jsx`, `planning.js` | CI: `smartSchedule.test.js`, `planning.test.js`. Probe: window and deadline caps, fixed protection | Tracker; parity doc (daily and weekly drafts respected a recorded window) | **F-04**: fixed bookings ignore the officer's recorded unavailable periods. No cross-mailbox check | **Partially implemented** (matches the tracker). *Batch 4A: every fixed-appointment write is checked against the officer's availability, workload, travel and deadline (F-04, F-48, F-49 resolved locally). Still Partial: conflicts that arise after booking are not named in the officer's plan (F-52, F-54), and Outlook can't be checked for manager bookings (Q2) (§14)*. *Batch 4B: post-booking conflicts are named for the officer and the manager (F-52, F-54), and the Outlook option became the appointment-window workflow (F-51). **Proposed, awaiting approval: Fully implemented (verified locally).** Q2 remains a documented policy (§14)* |
| **B016** Field-visit travel buffers | Reserve travel time around field visits | One configured travel leg between visits at different sites, before the destination. It avoids lunch, Outlook and exceptions, is skipped for same-site pairs and counts toward the daily limit. Persisted on acceptance | `planningTravel.js`, `smartSchedule.js`, `scheduleWorkflow.js`, `calendarEvents.js` | CI: `smartSchedule.test.js`, `calendarEvents.test.js`, `planning.test.js`. DB-gated: travel persistence | Tracker: two test visits (20- and 30-minute buffers) with a real Outlook busy event; persisted after refresh | No office-to-first-site or return leg, so a single visit gets no buffer (F-27). Parity doc records this as an assumption awaiting EMS confirmation | **Partially implemented** (pending the EMS decision on office legs). *Batch 4A: the buffer is now reserved before the first or only visit (Q3, an assumption pending EMS), and fixed visits need their travel gap at booking (F-50). Still Partial: recorded visits lose their leg after edit, cancellation or reassignment (F-46, 4C) (§14)* |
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
| A001 | Quick task capture | Managers have a full duty-creation form (Assign Duty). There is no quick, one-line or officer self-capture | `AssignDutyDialog.jsx`, `duties.js`, `app.js` | Duty validation only | **Partially implemented** |
| A002 | Natural-language task intake | Prototype only (`parseNaturalTask`, `prototype/js/ai.js:314`) | none | none | **Missing** |
| A003 | Email-to-task extraction | A real end-to-end path: Outlook → Power Automate → To Do → Graph → browser extraction → server source verification → manager approval → backlog. Deliberately gated: only the **7 approved synthetic fixtures** can become duties. A real email shows extraction for display but cannot be imported | `taskEmail.js`, `MicrosoftTaskDetails.jsx`, `EmailPlanningReview.jsx`, `server/src/emailPlanning.js`, `dutyStore.js` | `taskEmail.test.js` (8), `emailPlanning.test.js` (client, 3), server source reader. DB-gated end-to-end test | **Partially implemented** (by design, for synthetic-data compliance) |
| A004 | Voice note to task draft | No code path | none | none | **Missing** |
| A005 | Task templates | Prototype only (`PROJECT_TEMPLATES`). The fixture loader is not a template system | none | none | **Missing** |
| A006 | Recurring task rules | No recurrence rules or generation | none | none | **Missing** |
| A007 | Duplicate issue detection | Deterministic matching (normalises Blk and Block, floors, asset synonyms) plus optional Groq comparison. Server-computed review token and justification. Manager re-check at approval. Persistent review history (migration 8). Verified live with two synthetic emails. **Runs only on the email-import path.** Manager-created duties are never checked (F-15). Measurable false negatives (F-13, F-14) | `duplicateIssues.js`, `dutyStore.js`, `planningAdvisor.js`, `EmailPlanningReview.jsx`, `duplicateReview.js` | `duplicateIssues.test.js` (3). DB-gated flow | **Partially implemented** |
| A008 | Smart categories and tags | Categories exist but are chosen manually. AI category suggestion works for synthetic fixtures only. **There are no tags** | `duties.js`, `emailTaskAi.js`, `EmailTaskAdvice.jsx` | AI category validated against the allowed list | **Partially implemented** |
| A009 | Priority explanations | Recorded priority factors and a generic ordering explanation. A per-task explanation exists only for synthetic fixtures | `smartSchedule.js`, `planningAdvisor.js`, `emailTaskAi.js`, `PlanningAdvice.jsx` | Validation tests only | **Partially implemented** |
| A010 | Task breakdown into steps | AI-suggested steps for synthetic fixtures, flattened into the description text. Not persisted as trackable steps | `emailTaskAi.js`, `emailPlanning.js` (client), `EmailTaskAdvice.jsx` | Validation and prefill tests | **Partially implemented** |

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
| F-21 | Medium | The email-import error handler turns *every* unexpected error into a generic 503 and logs nothing useful (`'Email duty import failed.'`). Bugs look like outages | `server/src/app.js:923-926` | Log a sanitised `{name, code, route}` (no body or token). Map 23505 to 409. Reserve 503 for connectivity errors |
| F-41 | Low | The token verifier does not check token type or scope (`scp`/`roles`), so ID tokens and app-only tokens for the same audience are accepted | `server/src/auth.js:7-28` | Require `scp` to contain the API scope (or the expected `roles`) |
| F-42 | Low | Duplicate-comparison Groq calls are not covered by the per-user AI rate limit | `server/src/app.js:363-385` | Apply `planningAiLimit` to the duplicate-comparison routes |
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
| F-26 | Medium | **Dark theme:** hard-coded light surfaces and text give unreadable Plan text (period heading 1.30:1, captions 1.36:1, duplicate AI text 2.62:1) | `planning.css:6, 19, 83-93, 142, 238-241, 297, 528-536`, `MicrosoftToDo.css:133, 145`, `preferences.jsx:63` | Replace the hard-coded colours with Fluent tokens, or scope a dark-theme override. The light theme is unchanged either way |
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
| Compatibility with team features | Migrations 7 and 8 reference only `users`, `teams` and `duty_assignments`, with no Case Action Centre tables. Case Action Centre DB suites pass on the same migrated database. No version collision with other branches (`origin/main` stops at 4) |

**Deployment risks:**

| ID | Severity | Risk | Recommendation |
|---|---|---|---|
| F-30 | Medium | **Railway is not migrated** for versions 7 and 8. `verifySchema` lists `planning_email_imports` and `duplicate_review` as required, so a deployed API against the unmigrated shared database will refuse to start | Back up Railway first, then run `MIGRATE_REMOTE_DATABASE=true node --env-file=.env scripts/migrate.js --yes` **with team agreement**. Coordinate with the Case Action Centre owner (migration 6 is theirs). Not done in this audit |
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
| F-07 | Medium | The weekly plan shows totals only, with no per-day capacity or overload breakdown | `smartSchedule.js:190-207`, `ScheduleDraftDialog.jsx:127-133` | Add a per-day `summary.days[]` and a small table in the weekly review |
| F-10 | Medium | **Outdated documentation:**<ul><li>`server/README.md:139` says Smart Planning exists only in the prototype.</li><li>The README documents migrations 1–2 only and `TEST_DATABASE_URL` only.</li><li>`ENTRA_PLANNING_CLIENT_SECRET` is missing from the README env table.</li><li>`docs/architecture.md:223` lists server-side planning as planned.</li><li>The `graph.js:3-4` comment says Graph tokens are never sent to the API, but the import does send one (documented correctly elsewhere).</li><li>`docs/email-to-smart-planning.md` lists 4 of the 7 email routes.</li><li>`assistant.js:36` says the planning engine is "coming".</li></ul> | as listed | Documentation pass in Phase 3D.2 |
| F-11 | Medium | Temporary working hours, per-weekday lunch *scheduling* and exception validation have no test that runs in CI. *Partly resolved in Batch 4A: both are pinned in the pure booking-assessment tests (`planningBooking.test.js`); generation tests are still missing*. **Resolved locally in Batch 4B (§14): 4 generation tests in `smartSchedule.test.js` and a PostgreSQL stale-draft test** | `planningAvailability.js:139-196`, `server/test/planningAvailability.test.js` | Add pure tests |
| F-01 | High | (See §1.) `dutyProgress.js:104` deactivates the entry. `scheduleWorkflow.js:41` reads only active entries. `capacity()` never counts `periodCompletedMinutes` (`scheduleWorkflow.js:114-117`) | `server/src/dutyProgress.js:104`, `scheduleWorkflow.js:41, 114-117`, `dutyStore.js:127-129`, `smartSchedule.js:25-33` | Count same-day confirmed progress toward each day's workload (counted against the limit, not blocking slots). Add a pure regression test. **Resolved locally in Batch 2 (§14).** The implementation also keeps the recorded block's calendar slot, because counting it without blocking let new work reuse that time (shown by the 540-minute reproduction) |
| F-45 | Medium | *(Recorded in Batch 2.)* Manager fixed bookings are not checked against the officer's daily workload limit. `verifyBooking` checks overlaps and Outlook only. The planner then schedules nothing more on that day and shows the over-limit warning, but committed time can still exceed the limit. **Resolved locally in Phase 3D.2 Batch 4A (§14): policy Q1 is to block, so a booking that would take the day over the limit, counting recorded work and travel, is refused with 409 `daily_limit`. GitHub Actions not yet run** | `server/src/dutyStore.js:174-182` | Policy question for EMS (block, warn, or allow with a logged override). Do not invent a rule. At minimum, warn the manager |
| F-46 | Low | *(Recorded in Batch 2, from code reading; not reproduced.)* Travel legs are not historical. They are held only by active entries, so after a field visit with recorded progress is edited, cancelled or reassigned, its travel leg stops counting toward that day's workload. The visit's own time still counts. The planner could re-plan up to the leg's minutes on that day | `server/src/scheduleWorkflow.js:27-40` (`holds ON e.active`), `dutyStore.js:525` | Keep the legs of recorded visits, or record travel minutes with progress |
| F-47 | Low | *(Recorded in Batch 2.)* The review dialog does not separate recorded block time. *Protected workload* now includes it, while *Confirmed complete in this period* shows confirmed effort, which can be smaller (for example 120 of 240). The calendar does show the block ("Completed block" / "Unfinished block", "X of Y min confirmed"), so it is not an invisible restriction | `ScheduleDraftDialog.jsx:127-150` | Minimal improvement (not implemented): a `summary.recordedMinutes` field and one *Capacity and workload* row, "Recorded blocks kept in the limit", with a one-line hint |
| — | Low | Other quality items:<ul><li>`app.js` (931 lines) and `TeamCalendar.jsx` (591 lines) are large, with a few unused exports.</li><li>Field-visit placement scans minute by minute inside the locked transaction: 40 visits took about 1 s.</li><li>Second-precision fixed appointments can produce suggestions that `PUT` rejects.</li><li>The client duplicates the server's fixture-id rule for field visits.</li><li>The client calendar ignores Outlook `showAs='unknown'`, which the server treats as busy. *(F-53, resolved locally in Batch 4B.)*</li><li>AI failures are cached for 45 s, so an immediate *Try again* repeats the failure.</li><li>`ai_fixture CHECK IN ('corridor','report')` puts synthetic fixture names in the production schema. It is gated to `import.meta.env.DEV` in the UI and to an exact match on the server, so nothing leaks into normal workflows.</li></ul> | see §5.1 `quality/` probes | Address opportunistically |

**Hardcoded synthetic values:** confirmed safe. Fixture offers in the duty form require `import.meta.env.DEV`. The server accepts `aiFixture` only on an exact title, description and category match. The email AI is digest-gated. No demo data appears in normal workflows.

---

## 11. Outstanding limitations

These are documented by design or awaiting an external decision. They are not defects.

1. External AI processing is restricted to 7 approved synthetic email fixtures and the duty fixtures. Real EMS data needs EMS approval.
2. The personal Microsoft account and To Do pipeline is a synthetic-data proof of concept. The direct Power Automate HTTP connector was blocked by premium licensing.
3. **A live Microsoft manager login has not been verified.** Manager decisions were tested with a seeded local manager against the real backend.
4. Cross-mailbox Outlook verification for manager bookings is not available. These bookings fail closed. *(Batch 4A, Q2: the dialog says so, and an ordinary booking is never described as free of Outlook conflicts. Batch 4B: the always-failing option is replaced by "Let the officer schedule it", which turns the time into an appointment window that the officer's planner fills only in Outlook-verified free time.)*
5. Office-to-site travel legs, the out-of-hours capacity policy, and B019 progress-correction authority all await EMS confirmation. *(Batch 4A implements the Q3 assumption: the buffer is reserved before the first or only field visit. EMS still needs to confirm it.)*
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
| **Team decision** | Migrate Railway to versions 7 and 8 (after a backup, coordinated with teammates) | F-30 | S | Shared database: needs explicit approval |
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
| Category A claims | **Restate the scope** | Present A003, A007, A008, A009 and A010 as pilot-scope and Partial, and A002, A004, A005 and A006 as not implemented |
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

- **Resolved locally:** F-06, F-11, F-51, F-52, F-53 and F-54. The Low "other quality items" row's `showAs='unknown'` item is F-53.
- **Partly resolved:** RC-2. Release re-checks other visits' travel atomically. Manager edits and cancellations are flagged rather than blocked (decision 6).
- **Unchanged:** F-46 (4C); F-07 and F-47 (4D); F-05, F-12, F-17, F-44.

**Proposed classification after 4B (awaiting approval)**

| Feature | Proposed | Reason |
|---|---|---|
| **B014** Meeting protection | **Partially implemented** (unchanged) | **Resolved locally:**<ul><li>A meeting added after acceptance is named on the specific block, with a remedy.</li><li>The officer can return a flexible block (F-06). A fixed appointment explains who can move it.</li><li>`unknown` status is handled honestly (F-53).</li><li>The manager option that could never succeed is replaced by a working path (F-51).</li></ul>**Remaining:**<ul><li>Outlook overlaps are found only for the period loaded in My Plan.</li><li>Post-acceptance meeting detection has not been verified against live Outlook data. It is the one B014 path that uses real Graph data in a new way. A live check with the synthetic test account would need your approval, because it creates an Outlook meeting.</li><li>Manager bookings cannot be checked against the officer's Outlook (Q2). This is a documented policy, not a defect.</li></ul>Better warning text alone is not grounds for Fully |
| **B015** Repair appointment windows | **Fully implemented** (verified locally) | <ul><li>Both gaps left after 4A are closed: post-booking conflicts are named in the officer's and the manager's views (F-52, F-54), and the Outlook option is replaced by the appointment-window workflow (F-51).</li><li>Windows, deadlines and fixed-appointment protection were already enforced on every write path (4A).</li><li>Q2 remains a documented policy.</li></ul> |
| **B020** Schedule preference controls | **Fully implemented** (verified locally) | <ul><li>Later changes to preferences, temporary hours or unavailable periods are checked against existing bookings and blocks with the planner's own rules, and named. Nothing is silently changed, and the officer can release eligible blocks (F-54, F-06).</li><li>Generation tests now cover temporary hours, per-weekday lunch, non-working days, exceptions, per-day limits, travel, manual edits, and acceptance after a change (F-11).</li></ul> |
| **B016** Field-visit travel buffers | **Partially implemented** (unchanged) | F-46 (historical travel accounting) is 4C |
| **B012** Weekly workload plan | **Partially implemented** (unchanged) | Per-day weekly workload (F-07) is 4D |
| B011, B013, B017, B018, B019 | Fully (unchanged) | Their regression tests pass |

If approved: 7 Fully and 3 Partial (B012, B014, B016). Not all of Category B is complete.

**Remaining limitations**

- GitHub Actions has not run these changes. No live Microsoft sign-in or live Outlook data was used.
- Outlook conflicts cover only the loaded period. Managers never see Outlook conflicts (Q2).
- The manager's conflict list covers the visible range and the bookings they manage.
- The teammate-owned `caseCrud.test.jsx` timeouts recur under load (see below).
- Q3 and Batch 2's time-based workload remain assumptions pending EMS confirmation.

### Additional findings recorded for later review (not in Batches 1–4B)

- **A007 location normalisation.** "Blk 12" vs "Block 012" and "Blk 120A" vs "Block 120 A" are hard-excluded (F-13). Asset matching uses exact sets (F-14).
- **Synthetic-data restrictions.** Email AI and import accept only the 7 approved fixtures. Duty AI accepts only the approved duty fixtures. Real EMS data needs EMS approval.
- **Live manager login.** A separate live Microsoft manager sign-in is still unverified.
- **Bundle size.** The planning bundle is 1,073 kB (280 kB gzip), and `index-*.js` is 769 kB. *(After Batch 4B: 1,081 kB (283 kB gzip) and 773 kB.)*
- **Teammate tests and lint.** The Case Action Centre frontend failures in `caseCrud.test.jsx` and the 17 Case Action Centre lint warnings are teammate-owned. The failures vary with load: 10/10 in isolation in Phase 3D.1, 2 failing in the Batch 1 full run, 3 failing in the Batch 2 full run (2 when run alone), and 2 failing in the final Batch 3 full run (6 in an earlier one; 2 when run alone). Both Batch 4A full runs had no failures. In Batch 4B: no failures in the first full run, then 3, 3 and 2 failing on a heavily loaded machine (2 when run alone, in two runs). The causes are 5-second timeouts and a jsdom `NodeFilter is not defined` error.
- **Railway migration.** The shared database still needs migrations 7 and 8, after a backup, coordinated with the team and with explicit approval (F-30).
