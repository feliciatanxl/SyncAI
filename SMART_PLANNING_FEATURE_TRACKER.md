# Smart Planning feature tracker

Status describes the full-stack application after Phase 2D. Prototype behavior provides the functional reference. My Plan uses the existing FullCalendar workspace and refined event cards.

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| B011 | Daily auto-schedule | Fully implemented | Verified live with assigned duties and real Outlook availability. Tests cover hard constraints, stale drafts and atomic acceptance. The stale-draft and acceptance tests are PostgreSQL-backed and, from Phase 3D.2, are configured to run in CI (see [database tests](docs/smart-planning-database-tests.md)). From Phase 3D.2 Batch 2, work already recorded on a day keeps counting toward that day's limit when the plan is regenerated, edited or accepted. |
| B012 | Weekly workload plan | Fully implemented | Generate a Monday–Sunday proposal across configured working days. Move proposals between days, return them to backlog, and inspect recalculated capacity and advisory warnings. |
| B013 | Calendar-aware time blocks | Fully implemented | Drafts use preferences, lunch, trusted Outlook, fixed duties, accepted entries and persisted unavailable periods or temporary working hours. Draft edits share the acceptance validator. Live Outlook verification is tracked under B014. |
| B014 | Meeting protection | Partially implemented | Verified own-account Outlook Busy protection in the live worker app, including drag rejection and fresh acceptance. Manager bookings that need another officer's Outlook verification still fail closed. |
| B015 | Repair appointment windows | Partially implemented | Flexible placement respects appointment windows, estimates and deadlines. Fixed appointments protect their times. Cross-mailbox availability verification stays outside this phase. |
| B016 | Field-visit travel buffers | Implemented | Managers configure each visit. Generation and edits account for travel in capacity and explain conflicts. Accepted travel persists in PostgreSQL. Verified with two test visits and an actual Outlook Busy event. |
| B017 | Flexible focus periods | Fully implemented | Duties marked for focus try preferred slots first. The proposed event explains fallback to an available ordinary slot. |
| B018 | Task splitting across slots | Implemented | An opted-in flexible office duty may use several slots when its full effort fits within the segment minimum and schedule constraints. A live 180-minute test duty persisted as three segments under one assignment. |
| B019 | Unfinished task carry-over | Implemented | Officers confirm actual effort per block. Eligible unfinished work returns under the same duty, net of active reservations. Fixed and field work require manager review. Live verification carried 60 minutes of a 180-minute duty across working days and completed it. A block with recorded progress keeps its scheduled time in that day's workload limit; only the unfinished effort returns to the backlog (Phase 3D.2 Batch 2). |
| B020 | Schedule preference controls | Fully implemented | Officers and managers edit their own recurring preferences, unavailable periods and date-specific working-hour overrides. PostgreSQL persists exceptions and drafts go stale when the inputs change. |

See the [parity audit](SMART_PLANNING_PARITY.md) for prototype source mapping, verification boundaries and the proposed next phase.

## Phase 3D verification status

The [Phase 3D.1 final audit](SMART_PLANNING_FINAL_AUDIT.md) re-assessed these statuses against the code and tests. Where it disagrees with the column above, the audit classification is the evidence-based one. The statuses above will be reconciled after the Phase 3D.2 gap analysis (Batch 4).

| ID | Audit classification | Main reason |
| --- | --- | --- |
| B011 | Fully implemented (from Phase 3D.2 Batch 2; verified locally, GitHub Actions pending) | F-01 is fixed: recorded work keeps consuming the daily limit. Greedy first-fit placement and the time-dependent draft fingerprint (F-33) remain as limitations, not requirement gaps |
| B012 | **Fully implemented** (verified locally; approved on 27 Dec 2026 after Sub-batch 4D) | Sub-batch 4D: each day's committed, proposed, limit and remaining or excess, for drafts and accepted weeks, counted by the planner's own rules and shown in the Work Week and Day headers and the schedule review. Over-limit days are named and never offset by weekly totals, and recorded time, actual effort and travel are separated (F-07, F-47 resolved locally). The daily-limit defect it shared with B011 (F-01) is fixed |
| B013 | Fully implemented | Hard constraints held across randomised plans and edits |
| B014 | Partially implemented | From Sub-batch 4B (verified locally): a meeting added after acceptance is named on the block; officers can return eligible blocks (F-06); `unknown` Outlook status is not treated as free (F-53); and the always-failing manager option is replaced by the appointment-window workflow (F-51). Still partial: Outlook overlaps are found only for the period loaded in My Plan, and this has not been verified against live Outlook data. Cross-mailbox checks stay unavailable by policy (Q2). Sub-batch 4E (verified locally): the browser and the server read Outlook in the same way. Every own accepted block and its travel in the loaded period is checked, whatever the filters show, and Refresh Outlook also reloads the server figures. SyncAI checks Outlook only while My Plan is open. 4E approved on 28 Dec 2026 (still Partial). Sub-batch 4E.1 (verified locally): the travel before accepted bookings is drawn and checked against Outlook outside a draft too, with the manager as the remedy. Still partial: live evidence, and finding F-56 (a meeting that overlaps a booking's travel releases the rest of that travel for planning) |
| B015 | Fully implemented (from Sub-batch 4B, approved 27 Dec 2026; verified locally, GitHub Actions pending) | Sub-batch 4B names post-booking conflicts for the officer and the manager (F-52, F-54) and replaces the Outlook option with the appointment-window workflow (F-51). From Batch 4A, every fixed-appointment write is checked against the officer's availability, workload, travel and deadline (F-04, F-48 and F-49 resolved). Outlook cannot be checked for manager bookings: a documented policy (Q2), not a gap |
| B016 | Fully implemented (from Sub-batch 4C.1, approved 27 Dec 2026; verified locally, GitHub Actions pending; migration 10 approved for local development only) | Sub-batch 4C.1: progress on a field visit captures the travel reserved before it in the same transaction (migration 10, `duty_progress.travel`, applied only to disposable local PostgreSQL), so a recorded appointment still in the plan keeps exactly that travel whatever later changes to neighbouring visits, working hours, exceptions or lunch (L1 resolved locally for progress recorded from migration 10 on; older progress keeps 4C's behaviour, a documented legacy limitation). Sub-batch 4C: a recorded field visit keeps the travel reserved before it, for the officer who recorded it, after the visit is edited, cancelled or reassigned (F-46 resolved locally). A recorded flexible visit also keeps its stored travel when an earlier visit changes. From Batch 4A (verified locally), fixed visits need their travel gap at booking (F-50), and the buffer is reserved before the first or only visit, an assumption pending EMS (Q3, F-27) |
| B017 | Fully implemented | |
| B018 | Fully implemented | |
| B019 | Fully implemented | Carry-over regression tests pass after the F-01 fix, and the remainder returns to the backlog exactly once. Progress can still be recorded before a block occurs (F-35) |
| B020 | Fully implemented (from Sub-batch 4B, approved 27 Dec 2026; verified locally, GitHub Actions pending) | Sub-batch 4B checks later preference and availability changes against existing commitments with the planner's rules and names the conflicts without changing anything (F-54). Officers can return eligible blocks (F-06), and generation tests cover the changed preferences (F-11). The planner honours the daily limit, including recorded work (F-01), and from Batch 4A manager fixed bookings follow working days and hours, temporary hours, lunch, unavailable periods and the daily limit (F-04, F-45, F-48) |

**Test evidence (Phase 3D.2, Batch 1).** All three PostgreSQL suites (duties, email planning, email intake) are now protected by a fail-closed disposable-database guard and are configured to run in CI. The email-planning suite no longer depends on today's date. Local CI-equivalent run: 152/152 pass, 0 skipped. GitHub Actions has not yet run these changes.

**Daily workload accounting (Phase 3D.2, Batch 2).** A block with recorded progress keeps its full scheduled time in that Singapore day's workload and on the calendar, whatever effort was confirmed. Confirmed effort reduces only the duty's remaining effort, and the unfinished part returns to the backlog once. This time-based model is **the current implementation assumption, not a confirmed EM Services policy**. EMS may instead define the limit as actual effort. Evidence: 11 new engine tests and 6 new PostgreSQL tests, including the two reproduced failures (480 and 540 minutes against a 300-minute limit), now prevented. A mutation check showed the new tests fail without the fix. Local CI-equivalent run: 169/169 pass, 0 skipped. GitHub Actions has not yet run these changes. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

**Manager rejection of email duty requests (Phase 3D.2, Batch 3).** This is email-to-Smart Planning integration, so the B011–B020 classifications above are unchanged. Managers can now reject any pending email duty request for an operational reason, with a 1–500-character reason, as well as rejecting it as a duplicate when matches exist. There are three final states (approved, rejected by manager, rejected as duplicate), and the first committed decision is final. A rejected request leaves the queue and creates no duty or backlog entry. It is not offered as a duplicate candidate, and resubmitting the same task or email returns the rejection. The submitting officer sees the status and the manager's reason in the To Do task details. No migration was needed: the decision uses the existing JSONB decision record. Evidence: new PostgreSQL tests for validation, role and team scope, finality, concurrent approval and rejection, rollback and persistence; route-level authorisation tests for the six email-import endpoints (F-08, partly resolved); and 15 new frontend tests. Ten server mutations and six of seven client mutations were caught; the seventh is an equivalent mutant. Local CI-equivalent run: 173/173 pass, 0 skipped. GitHub Actions has not yet run these changes. Not verified with a live Microsoft manager sign-in; the screens were checked in a local synthetic harness. Deferred: return for correction, matching against historical rejected requests, officer withdrawal and orphaned requests (F-17). Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log) and [duplicate review integration](docs/email-duplicate-review.md).

**Shared manager-booking validation (Phase 3D.2, Sub-batch 4A).** Every path that creates or changes a fixed booking now runs one server check: create, edit, reassignment and email approval. The check uses the planner's own availability, workload and travel functions, so there is no second scheduling engine. A booking is refused (409) if it falls outside the officer's working days or hours (temporary hours honoured), over lunch (per-weekday lunch honoured) or in an unavailable period. It is also refused if it overlaps other bookings, accepted work, recorded work or travel, takes the day over the daily limit (recorded work and travel counted once; equal to the limit allowed), or leaves too little travel time. A fixed booking must also end by the earlier of its deadline and SLA, with or without a window (400). The officer's planning lock is held throughout; reassignment checks the receiving officer and locks both officers in a fixed order.

Approved policy:
- **No manager override (Q1).**
- **No cross-mailbox Outlook (Q2).** The Assign Duty dialog says the officer's Outlook can't be checked, and a booking that requires verified Outlook is refused with guidance. Sub-batch 4B will revise that option.
- **Travel before the first visit (Q3, an implementation assumption pending EMS confirmation).** A field visit's buffer is reserved before the first or only visit of the day as well as between sites, so the planner also reserves it.

The dialog lists every reason when there are several, opens the relevant sections and keeps the entered values. No migration was needed. Evidence: 5 new pure booking tests, 2 new planner tests, 5 new PostgreSQL subtests (all the reproduced invalid bookings, edits, reassignment, and concurrency between managers, acceptance, preference changes and reassignments) and 3 new frontend tests. All nine server mutations were caught. Local CI-equivalent run: 184/184 pass, 0 skipped. GitHub Actions has not yet run these changes. A booking over the officer's Outlook meeting still cannot be detected from the manager's account. Classifications are unchanged: B014, B015, B016 and B020 stay partial for the reasons in the table above. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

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

All 34 server and 11 client mutations were caught. Local CI-equivalent run: 199/199 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in or Outlook data was used. **Approved on 27 Dec 2026:** B015 and B020 are Fully implemented. B014 stays partial (loaded-period Outlook check, no live verification). B016 (4C) and B012 (4D) stay partial. Category B coverage after 4B: 7 Fully and 3 Partial. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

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

Limitation: a recorded booking still in the plan followed the live travel rules until a manager changed it (L1). **Approved on 27 Dec 2026**, with B016 kept Partial for L1, which Sub-batch 4C.1 addresses. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

**Fixed-appointment historical travel (Phase 3D.2, Sub-batch 4C.1).** Recording progress on a field visit now captures the travel reserved before it, so a recorded appointment keeps that travel from the moment work is recorded, not only once a manager changes it.
- **Migration 10** (approved in principle): one nullable `duty_progress.travel` JSONB column with a shape check. NULL means not captured (progress recorded before migration 10); an empty list means no travel was reserved. Nothing is backfilled. Applied only to guarded, disposable local PostgreSQL, never to Railway. Version 9 is left unused because a teammate branch uses it.
- **Capture.** Written with the progress record, in the same transaction and under the officer planning lock, and never changed afterwards. A failed transaction leaves nothing.
- **One source.** Captured travel comes first, then 4C's history copy for older progress, then 4C's behaviour. Each visit's travel is counted once.
- **My Plan.** Unchanged: travel captured before a recorded appointment is shown as Recorded, exactly like a recorded flexible visit's.

Evidence:
- 2 new pure tests, 10 new PostgreSQL subtests (including concurrency, failed transactions and the migration itself) and 1 new frontend test. The remaining limitation was reproduced before the fix.
- Of 36 server mutations, 28 were caught and 8 are equivalent (results identical by construction, or states the progress rules make impossible).
- Local CI-equivalent run: 227/227 pass, 0 skipped. GitHub Actions has not yet run these changes, and no live Microsoft sign-in was used.

Legacy limitation: progress recorded before migration 10 keeps 4C's behaviour. **Approved on 27 Dec 2026**, with migration 10 approved for local development only: B016 is Fully implemented, giving 8 Fully and 2 Partial (B012, B014). The legacy limitations are retained, and no historical travel is fabricated for older progress records. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

**Mandatory pre-merge and deployment blocker: migration numbering.**
- This branch's migrations 7 and 8 have the same numbers as different migrations on `origin/feature/whatsapp-webhook`. The migrator refuses a database whose recorded version has another name.
- Migration 10 does not resolve this.
- No teammate migration has been renumbered, modified or reconciled, and the shared Railway database has not been accessed or migrated.
- The team must agree migration ordering and the applied migration history before merging or deploying. Details: audit F-55.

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

**Approved on 27 Dec 2026:** B012 is Fully implemented, giving 9 Fully and 1 Partial (B014). The 85% approaching-limit threshold is a UI convention only, not an EMS business rule. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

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

**Live Microsoft verification is outstanding.** `server/.env` points at the shared Railway database, so an API started normally from `server/` would use Railway. The live check must therefore run through a separate local API on the disposable database. (The test server then on port 3000 used a local database.) A guarded runbook is ready. **Proposed:** B014 stays Partial until that live evidence is collected, giving 9 Fully and 1 Partial. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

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

**Proposed:** B014 stays Partial pending live evidence (E1–E14) and the F-56 decision. Details: [audit §14](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

**Live Microsoft check (29 Dec 2026, completed).**
- **Account.** The school tenant requires administrator approval for calendar access, so the check uses the user's own personal Microsoft account (Calendars.Read only), with synthetic meetings and the local `syncai_live` database. The AI, email-intake and WhatsApp services stayed off.
- **Passed:** E1–E12 and E14. These cover live Outlook meetings in My Plan, scheduling around them, a new meeting blocking acceptance, a named conflict after refresh, return and replan, workload, persistence, the appointment window, the booking travel with no draft open, and the filter.
- **E13.** Passed. The marking and the conflict summary are shown, F-56 was confirmed live (Thursday read 1h 10m), and after the fix the "+1" pill sits whole inside the card. The user reported the expanded wording and the dark theme as good, without screenshots.
- **Proposed, awaiting approval:** B014 Fully implemented, giving Category B ten Fully. Caveats: an EMS tenant may need administrator consent for Calendars.Read; the manager side is verified locally only; F-56 is documented.

**My Plan UI fixes (29 Dec 2026, local).**
- **The "+1 more" overlap pill.** It was squeezed to the hidden meeting's 15 px and cut in half, FullCalendar's sticky rule let it shift, and it ended past the card's edge. It now keeps its full height and stays inside the card.
- **Dark theme (F-26, My Plan part).** There is now a dark value from Fluent tokens for every fixed colour in `planning.css`. The light theme is pixel-identical apart from the pills.
- **Dark theme, My tasks part.** The two remaining F-26 colours on My tasks (the To Do duplicates panel) now have dark values. The duplicate-AI label goes from 2.62:1 to 7.44:1. F-26 is resolved locally.
- **Evidence.** A new stylesheet test (5/5, 8/8 mutations caught); full frontend 287/287; lint exit 0; build passes.

## Phase 2D AI-assisted review

| Capability | Full-stack status | Evidence and remaining work |
| --- | --- | --- |
| Structured duty recommendations | Implemented for approved synthetic examples | Groq reviews operational considerations, priority, focus, splitting and missing information. Backend validation and a server-owned fixture allowlist gate the results. Real EMS processing requires approval. |
| Schedule explanations | Implemented | Draft review shows scheduler decisions for all duties and optional AI-selected highlights for approved synthetic examples. Staff can generate, edit and accept drafts independently of AI availability. |
| Human approval and audit | Implemented | Managers can approve supported changes to eligible duties in their scope. Approval checks the reviewed revision, records the recommendation and changes in duty history, and makes affected drafts stale. Verified live with a focus preference and tested with a manual priority change. |
| B019 progress correction | Future scope | Confirmed progress is preserved. The parity report describes a future correction workflow and the authority EMS needs to confirm. |

## Phase 3C.5 Task Intelligence

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| A007 | Smart duplicate issue detection | Implemented and verified in the approved synthetic email import pilot | Backend normalises known asset synonyms, block and floor references, retrieves scoped candidate duties and pending requests, and requires a reviewed justification before creating another duty. Managers can approve, or reject as a duplicate, after a fresh check. Since Phase 3D.2 Batch 3 (F-03, verified locally), they can also reject any pending request for an operational reason, and rejected requests are excluded from duplicate candidates. Two separately received synthetic emails reached SyncAI through the live Power Automate/To Do flow; deterministic and live Groq comparisons identified related reports. The seeded local manager rejected both new requests, retaining the existing duty; exact-source replay remained idempotent. Migration 8 persists both decisions. See [duplicate review integration](docs/email-duplicate-review.md). |
