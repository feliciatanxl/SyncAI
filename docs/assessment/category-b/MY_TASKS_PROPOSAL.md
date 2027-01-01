# My Tasks: pre-implementation review and proposal

**Date:** 30 Dec 2026. **Branch:** `feature/smart-planning`. **Status:** **approved on 31 Dec 2026**, decisions D1–D14 as
recommended in §11; built on the branch `feature/my-tasks` (Phase 5B), stage by stage. When this review was written, no implementation code had been
written.

This review applies the decisions of 30 Dec 2026: the To Do panel kept, progress strictly through B019, Plan task as
navigation, deadline definitions, read-only fixed appointments, stored source and priority only, reuse, officer
portal only with Category B frozen, and testing in every stage.

---

## 1. Summary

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

## 2. What exists today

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

## 3. Gap analysis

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

## 4. Reusable components, services and endpoints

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

## 5. Backend endpoint options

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

## 6. Deadlines and counters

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

## 7. Proposed UI structure (officer view)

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

## 8. Risks and dependencies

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

## 9. Files likely to be affected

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

## 10. Staged implementation and testing plan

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

## 11. Outstanding decisions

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

## 12. Place in the roadmap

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

---

## 13. Stage 1 status (1 Jan 2027)

- **Stage 1** is implemented on `feature/my-tasks` and not yet committed.
  - Its automated verification was accepted on 31 Dec 2026.
  - The live check, on a local database with synthetic data, is in progress.
  - Stage 2 has not started.
- **UI refinement, approved on 1 Jan 2027.** My Tasks now has:
  - four clickable summary cards;
  - one toolbar with search, a *Filters* popover and a *Sort* menu;
  - compact task cards showing the deadline colour, priority, scheduling status and an effort bar;
  - Microsoft To Do collapsed by default, loaded only when opened.

  The refinement is UI only. It changes no API, schema, permission, scheduling rule or Category B behaviour, and Fel's
  Microsoft To Do panel is unchanged.
- **Checks on the refined UI** (local CI-equivalent; GitHub Actions has not run):
  - My Tasks tests: 13 of 13 pass, and the task feature's 26 of 26.
  - Full frontend suite: 349 of 349 pass with `--maxWorkers=4`.
  - Lint: 0 errors, and the same 32 warnings as before. The build passes.
  - Mutation round: all 22 deliberate faults were caught.
- **Timeouts at normal parallelism.** Three default runs of the full frontend suite each failed 1 or 2 tests, always two of
  Fel's Case Action Centre tests timing out at 15 000 ms:

  | Run | Result | Timed out |
  |---|---|---|
  | 1 | 347 of 349 | both tests below |
  | 2 | 347 of 349 | both tests below |
  | 3 | 348 of 349 | `caseV5Crud` only |

  - `caseV5Crud.test.jsx`: "supports Cancel / Void -> excludes from active workload -> Cancelled tab -> Reinstate".
  - `caseCommsRedesign.test.jsx`: "streamlines header, supports direct in-app AI suggest/edit/improve/freeform send,
    hides templates, and allows closed-window drafting".

  Run on their own, the two files pass 11 of 11, those tests in about 6.5 s each. They do not use My Tasks. The only file
  they share with it, `lib/strings.js`, is unchanged by the refinement. Neither test, nor its timeout, was changed. The
  logs are kept locally.
- **Translations.** The Chinese, Malay and Tamil text in `client/src/features/tasks/taskStrings.js` still needs review by
  a native speaker.
- **Blockers.** F-55 (migration numbering) and F-30 remain mandatory blockers before any merge or deployment. Stage 1
  adds no migration.
