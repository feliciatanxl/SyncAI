# Smart Planning: Phase 3D.2 Batch 4 gap analysis and completion proposal

| | |
|---|---|
| Date | 26 December 2026 |
| Branch | `feature/smart-planning` (uncommitted working tree, Batches 1–3 applied) |
| Scope | The five Partially implemented Category B features: B012, B014, B015, B016 and B020. The five Fully implemented features (B011, B013, B017, B018, B019) are checked for regression impact only |
| Method | Read-only analysis of the proposal, prototype, tracker, parity report, audit, code and tests. One reproduction probe ran against a guarded, disposable local PostgreSQL 16 (Batch 1 guard). No production code, Case Action Centre, teammate code, prototype or Railway database was changed |
| Status | Approved with policy decisions Q1–Q7. **Sub-batch 4A is implemented and verified locally** (GitHub Actions not yet run): see [audit §14, Batch 4A](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). It follows Q1 (block, no override), so AC-4A-7 does not apply. The named planner warnings (4A item 4, AC-4A-8, F-52) were not part of the approved 4A requirements and are proposed for 4B. 4A was approved. **Sub-batch 4B is implemented, verified locally and approved (27 Dec 2026)** (GitHub Actions not yet run): see [audit §14, Batch 4B](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). It includes the named warnings (F-52) moved from 4A. For Q2 it uses Option 1, extended: the always-failing option is replaced by a conversion to the existing appointment-window workflow, with no new permission. Two differences from §10's expected coverage:<ul><li>B014 is proposed to stay Partial, because Outlook overlaps after acceptance are found only for the loaded period and have not been verified against live Outlook data.</li><li>B015 and B020 are proposed as Fully implemented.</li></ul>**Sub-batch 4C is implemented, verified locally and approved (27 Dec 2026), with B016 kept Partial** (GitHub Actions not yet run): see [audit §14, Sub-batch 4C](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). Two differences from §10's 4C scope:<ul><li>The lock is narrower than AC-4C-4: only a booking kept at the same time and officer after work there is recorded. A recorded visit is kept with its travel when it leaves the plan, so remaining work can still be rebooked with a new site or buffer.</li><li>A recorded booking still in the plan followed the live travel rules until a manager changed it (L1). That is why B016 stayed Partial, and it became Sub-batch 4C.1.</li></ul>**Sub-batch 4C.1 (fixed-appointment historical travel) is implemented, verified locally and approved (27 Dec 2026). B016 is Fully implemented, and migration 10 is approved for local development only** (GitHub Actions not yet run): see [audit §14, Sub-batch 4C.1](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). It adds Batch 4's only migration, version 10 (a nullable `duty_progress.travel` JSONB column), approved in principle and applied only to disposable local PostgreSQL. Progress on a field visit captures the travel reserved before it in the same transaction, so a recorded appointment keeps it whatever changes later. Progress recorded before migration 10 keeps 4C's behaviour. This documented legacy limitation is retained, and no historical travel is fabricated for older progress records. **Mandatory pre-merge and deployment blocker (audit F-55).**<ul><li>This branch's migrations 7 and 8 have the same numbers as different migrations on `origin/feature/whatsapp-webhook`. Migration 10 does not resolve this.</li><li>No teammate migration was renumbered, modified or reconciled. The shared Railway database was not accessed.</li><li>The team will agree migration ordering and the applied migration history before merging or deploying.</li></ul>**Sub-batch 4D (weekly workload visibility) is implemented and verified locally, and was approved on 27 Dec 2026: B012 is Fully implemented, giving 9 Fully and 1 Partial (B014). The 85% approaching-limit threshold is a UI convention only** (GitHub Actions not yet run): see [audit §14, Sub-batch 4D](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). There is no migration. Differences from §6 and §7:<ul><li>**Day fields.** Each day reports `committedMinutes`, which is the union of all commitments, together with its parts: recorded, travel, booked, planned and Outlook. It also reports `proposedMinutes`, `actualMinutes`, `remainingMinutes` and `excessMinutes`, in place of `protectedMinutes` and an `overLimit` flag. `outlook` replaces `availability`. A new `freeMinutes` field gives confirmed free time, which can be smaller than the remaining capacity.</li><li>**Helper.** A new module, `server/src/planningWorkload.js`, builds each day from the planner's existing `buildAvailability()`, `committedMinutes()`, `freeIntervals()` and `travelLayout()`. `capacity()` was not extracted. The figures match what generation, the edit check and 4B's daily-limit conflict enforce, and tests pin this.</li><li>**Warnings.** 4B already names the day and its excess, so its warnings are reused and none are added. A day that is over only because of recorded or Outlook time gets no 4B warning. It is named in the header, the table and the review's "Over the daily limit" line.</li><li>**Header.** Narrow columns show a short label ("6h 20m", "30m over") beside the meter, not the meter alone. Amber marks a day approaching its limit. This uses a presentation threshold, not an EMS rule. Unknown Outlook shows its figures with a "?" marker and a dashed meter, not "–". The header also appears in the Week view.</li><li>**Data source.** The header always uses the live per-day figures from `GET /planning/availability`, with the open draft overlaid as proposed. The review dialog uses those figures when they match the draft's days and revision, and otherwise the figures stored with the draft.</li><li>**Review dialog.** The daily table is visible in the review. The breakdown by kind sits inside the existing collapsed "Capacity and workload".</li></ul>**Sub-batch 4E (Outlook meeting protection, B014) is implemented and verified locally; live Microsoft verification is outstanding** (GitHub Actions not yet run): see [audit §14, Sub-batch 4E](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log). There is no migration and no new permission. Beyond §4.2 and 4B:<ul><li>**One reading of Outlook.** The browser and the server interpret every Graph state identically, against a shared fixture of 25 synthetic cases. Zero-length events hold no time, an unknown or missing status is busy, a private free event is free, and unreadable responses are never free.</li><li>**Every own commitment is checked.** The officer's accepted blocks, the travel before accepted visits, and their bookings without progress, whatever the category filter shows. Refresh Outlook also reloads the server figures.</li><li>**Scope.** Checking happens only while My Plan is open, for the loaded period. Broader monitoring was not built and needs a decision.</li><li>**Live check.** `server/.env` points at the shared Railway database, so the live check needs a separate local API on the disposable database. A guarded runbook is ready. **Proposed:** B014 stays Partial until the live evidence is collected.</li></ul>**Sub-batch 4E was approved on 28 Dec 2026** (B014 stays Partial; checking while My Plan is open is accepted). **Sub-batch 4E.1 is implemented and verified locally:**<ul><li>The travel before accepted bookings is listed with the calendar (`bookingTravel`) from the server's own layout.</li><li>It is drawn and checked against Outlook outside a draft, with the manager as the remedy.</li><li>New finding F-56: a meeting that overlaps a booking's travel releases the rest of that travel for planning. It is not fixed and needs approval.</li></ul>**Approved on 29 Dec 2026:** 4E, 4E.1, the live Microsoft check (E1–E14, a personal Microsoft account) and the UI fixes. B014 is Fully implemented for the verified personal Microsoft account workflow. **F-56 was then resolved locally:** the travel stays reserved and named. E13 is to be repeated live. |


---

## 1. Executive summary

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

## 2. Requirement baseline

### 2.1 Sources and what they actually say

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

### 2.2 Classification legend used below

- **E**: explicit requirement (proposal, prototype README or parity wording).
- **I**: implemented and evidenced.
- **G**: genuine requirement gap.
- **D**: technical defect.
- **O**: optional usability improvement.
- **P**: unconfirmed EM Services policy.

---

## 3. Reproduction evidence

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

## 4. Requirement traceability

### 4.1 B012: Weekly workload plan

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

### 4.2 B014: Meeting protection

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

### 4.3 B015: Repair appointment windows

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

### 4.4 B016: Field-visit travel buffers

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

### 4.5 B020: Schedule preference controls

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

## 5. Cross-feature consistency

### 5.1 Shared logic

| Shared piece | Used by today | Proposed reuse |
|---|---|---|
| `buildAvailability()`: windows, lunch, exceptions, commitments, visits | Planner snapshot; the unused `GET /planning/availability` | Also the booking assessment (4A) and per-day display (4D). One source of truth |
| `capacity()`: per-day protected, available and remaining minutes | Generation and the edit/acceptance validator | Extract it as a per-day workload helper. Use it for the daily-limit check on bookings (4A) and `summary.days[]` (4D). The number shown is then the number enforced |
| `travelLayout()` | Planner, edits, acceptance | Booking travel-gap check (4A); historical visits (4C) |
| Named per-commitment warnings | — | One helper produces them for planner warnings, booking refusals and the officer view (4A, 4B, 4D). This is the prototype's pattern |

**No feature gets its own constraint check.** RC-1 is fixed once, in 4A, and 4B to 4D build on it.

### 5.2 Batch 2 distinctions preserved

| Concept | Where it lives | Change |
|---|---|---|
| **Calendar availability** (time blocked) | Commitments and slots | 4C adds historical visit legs. 4A only reads |
| **Committed workload** (minutes counted against the limit) | `capacity()` | Extracted, not altered. 4C adds legs that were wrongly dropped |
| **Actual completed effort** | `duty_progress.completed_minutes` | Unchanged. Shown separately from recorded block time (F-47) |
| **Remaining unfinished effort** | `effortBalance()` | Unchanged. 4B's release moves an unrecorded block's minutes from "future" back to "unscheduled" through the existing balance |

### 5.3 Open findings that affect these features

- **F-33 (time-dependent fingerprint).** Usability only: extra `stale_schedule` refusals, never an invalid plan. It does not block completion. Recommend a separate fix later.
- **F-35 (progress before a block occurs).** It interacts with 4C. A visit recorded early and then cancelled before it happened keeps its block and leg. That follows Batch 2's time-based policy, and the data-quality issue is F-35. Fixing F-35 would change B019 and the Batch 2 test set-up, so it stays open and is documented.
- **F-46.** Fixed in 4C.
- **F-47.** Fixed in 4D.
- **F-05 (out-of-hours Outlook reduces capacity).** An EMS policy question, still open. The per-day display will make it visible rather than hide it.

### 5.4 Impact on the five Fully implemented features

| Feature | Affected by | Expected effect | Regression evidence |
|---|---|---|---|
| B011 Daily auto-schedule | 4C (legs, Q3), 4D (additive summary) | Placement changes only on days with recorded visits (correct) or under the Q3 rule (deliberate) | All `smartSchedule.test.js` and F-01 DB tests unchanged |
| B013 Calendar-aware blocks | 4A reads availability; 4B release | No planner change from 4A. Released blocks become free time | `planningAvailability.test.js`, edit and acceptance tests unchanged |
| B017 Focus periods | Q3 only | None unless field visits are focus-marked (rare) | Focus tests unchanged |
| B018 Task splitting | 4C (layout capacity) | Splitting excludes visits; capacity changes only with visits on the day | Split tests unchanged |
| B019 Carry-over | 4B release, 4C lock | Release returns only unrecorded blocks. Progress rules unchanged | `effortBalance` and carry-over DB tests unchanged, plus new release balance tests |

---

## 6. Proposed UI changes

Only where a requirement gap needs one. FullCalendar, the blue header, the toolbar, the Work Week default, filters, the drawer and the dialogs are unchanged.

### 6.1 B012: day-header capacity indicator (Work Week and Day views, own plan only)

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

### 6.2 B012: review dialog, inside the existing "Capacity and workload" disclosure

```
 Day        Planned   Limit   Remaining
 Mon 14     330       480     150
 Tue 15     540 ⚠     480     0        Over by 60: protected work exceeds the limit
 Recorded blocks kept in the limit: 60 min   (F-47)
```

### 6.3 B015 and B020: manager booking refused for constraints (Q1 = B)

```
 ⚠ This booking conflicts with the officer's availability:
   • Tue 22 Dec 10:00–11:00 is in an unavailable period
   • Tue 22 Dec would reach 180 of 120 min
 [ Change time ]   [ Book anyway… ]   → reason field (required, 500 chars), recorded in history
```

This uses a compact MessageBar inside the existing Assign Duty dialog, with no new dialog. The officer's unavailability reason is never shown; the system does not store one.

### 6.4 B014: conflict marker and release

- The accepted, proposed or fixed card shows the existing "Overlaps protected time" text as a small warning icon on the card itself, not only in the "+N more" popover.
- The accepted-block details gain a secondary "Return to backlog" button, available only for the officer's own future, unrecorded, flexible blocks.

---

## 7. Implementation sub-batches

**Order rationale.** Your provisional order was B020 → B014 → B015 → B016 → B012.

- **B020 and B015 merge into 4A,** because they share RC-1. 4A also builds the per-day workload helper that 4D reuses.
- **4C must precede 4D,** so the displayed numbers include historical travel.
- **4B is independent** and keeps its place.

### 4A: Shared manager-booking assessment (B020, B015; booking side of B016)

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

### 4B: Meeting protection after acceptance (B014)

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
- **Live verification.** Prepared, not done; see the [audit §14, Sub-batch 4E](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

**Complexity:** M (Option 1); L (Option 2).

### 4C: Historical travel and the travel-buffer rule (B016)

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
- **Result:** see [audit §14, Sub-batch 4C.1](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).

### 4D: Weekly workload visibility (B012)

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

- **Result:** implemented and verified locally; **approved on 27 Dec 2026** (B012 Fully). See [audit §14, Sub-batch 4D](SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).
  - AC-4D-1 to AC-4D-7 are covered by 12 pure tests, 3 PostgreSQL subtests and 11 frontend tests.
  - All 16 server and 13 client mutations were caught.
  - Desktop and 390 px screenshots were taken of seven scenes.
  - Local CI-equivalent run: 242/242 pass.
  - AC-4D-4 is met through 4B's existing named warning plus the table and header. No second warning was added.

**Complexity:** M.

---

## 8. Test plan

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

## 9. Business-policy questions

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

## 10. Expected final Category B coverage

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

## 11. New findings recorded by this analysis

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
