# Category B — Smart Planning: Use Cases

**Student:** Charlisa Tan  
**Category:** Category B — Smart Planning (B011–B020), with the related Category A task intelligence work on this branch (A001, A003, A007, A010)  
**Source Branch & Commit:** `feature/smart-planning` at `3b1babe`, the merge of `main` at `ae8abf6` on 31 Dec 2026 (committed locally, not pushed). This documentation was written on 31 Dec 2026 and is not yet committed.

---

## 1. Category B Scope and Actors

### 1.1 Feature Scope and Shared Dependencies

Smart Planning turns an officer's assigned and self-captured work into a realistic day or week. It places flexible work around working hours, lunch, Outlook meetings, fixed appointments, travel and the officer's daily limit. It explains each placement, and it keeps the plan honest as work is recorded or circumstances change. It proposes and never commits on its own: every plan is a draft until the officer accepts it.

The feature is implemented in the following files.

| Layer | Files |
| :--- | :--- |
| Server: planner and validation | [smartSchedule.js](../../../server/src/smartSchedule.js), [scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js), [scheduleSegments.js](../../../server/src/scheduleSegments.js), [planningAvailability.js](../../../server/src/planningAvailability.js), [planningWorkload.js](../../../server/src/planningWorkload.js), [planningBooking.js](../../../server/src/planningBooking.js), [planningTravel.js](../../../server/src/planningTravel.js), [planningExceptions.js](../../../server/src/planningExceptions.js), [planningOutlook.js](../../../server/src/planningOutlook.js) |
| Server: duties and progress | [duties.js](../../../server/src/duties.js), [dutyStore.js](../../../server/src/dutyStore.js), [dutyProgress.js](../../../server/src/dutyProgress.js) |
| Server: AI and email | [planningAdvisor.js](../../../server/src/planningAdvisor.js), [emailTaskAi.js](../../../server/src/emailTaskAi.js), [emailPlanning.js](../../../server/src/emailPlanning.js), [duplicateIssues.js](../../../server/src/duplicateIssues.js), [emailIntake.js](../../../server/src/emailIntake.js) |
| Client: My Plan | [TeamCalendar.jsx](../../../client/src/features/planning/TeamCalendar.jsx), mounted from [MemberPortal.jsx](../../../client/src/pages/MemberPortal.jsx) |
| Client: email to Smart Planning | [MicrosoftToDo.jsx](../../../client/src/components/MicrosoftToDo.jsx), [EmailTaskAdvice.jsx](../../../client/src/components/EmailTaskAdvice.jsx), [EmailPlanningReview.jsx](../../../client/src/components/EmailPlanningReview.jsx) |

Routes are listed in [api-documentation.md](./api-documentation.md), tables in [database-schema.md](./database-schema.md), and requirement-to-code links in [traceability-matrix.md](./traceability-matrix.md).

**Dependencies on shared group modules:**

- **Identity, teams and audit:**
  - Microsoft Entra sign-in ([auth.js](../../../server/src/auth.js));
  - `users.role` and `users.status`, read on every request;
  - team scoping through `teams` and `team_memberships`.
- **Case Action Centre (Category C):**
  - the optional link `duties.case_id → cases.id` (migrations 5 and 10);
  - the read-only case pickers, which use `GET /api/cases`.
  - Smart Planning never changes a case.
- **Microsoft Graph:**
  - the officer's own Outlook calendar (`Calendars.Read`);
  - Microsoft To Do (`Tasks.Read`), for the synthetic email pilot.

**Out of Category B scope:**

- case lifecycle, WhatsApp, user approvals and team administration, which belong to other team modules;
- live maps or routing, which are not used: travel is a buffer the manager or officer enters;
- the Case Action Centre's review of intake email, whose owner defines it ([handover](case-action-centre-email-handover.md)).

### 1.2 Actors

| Actor | Type | Authorised Access Scope & Responsibilities |
| :--- | :--- | :--- |
| **Property Officer (`member`)** | Primary Internal Actor | An active user with `team_memberships.kind = 'member'`. Plans **their own** day or week: generates, edits and accepts drafts, returns blocks, records progress, sets their own preferences and availability exceptions, and captures their own tasks (A001). They see teammates' fixed bookings with limited detail. They submit email-derived duty requests (synthetic pilot). They cannot create duties for others or approve requests |
| **Manager (`manager`)** | Primary Internal Actor | An active user with `team_memberships.kind = 'manager'`. Creates, books, edits, reassigns (within the same team) and cancels duties for active officers on teams they manage. Reviews duplicates, approves or rejects email duty requests, and approves AI recommendations. Sees conflicts on the bookings they manage. Has no access to an officer's Outlook |
| **Administrator (`admin`)** | Restricted Actor | **Refused with `403` on every planning route.** The admin portal has no Smart Planning screens |
| **Microsoft Entra ID** | External Identity Provider | Issues the access token for the SyncAI API, and the delegated tokens for Graph |
| **Microsoft Graph: Outlook Calendar** | External Integration | Read-only. The browser reads the officer's own calendar for display. The server reads only busy or free times, on behalf of the signed-in officer (`ENTRA_PLANNING_CLIENT_SECRET`). Nothing is stored |
| **Microsoft Graph: Microsoft To Do** | External Integration | Read-only source of the synthetic email tasks an officer can turn into duty requests |
| **Groq (`openai/gpt-oss-120b`)** | Supporting AI System | Advisory only, and **restricted to approved synthetic fixtures**. It never changes data; a person approves every change |
| **Power Automate** | External Integration | Delivers inbound case emails to the intake endpoint with a dedicated service secret |
| **PostgreSQL** | Internal Infrastructure | Stores duties, assignments, drafts, progress, preferences, exceptions and email requests, with transactions, revision tokens and per-officer advisory locks |

---

## 2. Category B Use Case Diagram

```mermaid
flowchart LR
    Officer(["Property Officer<br/>(member)"])
    Manager(["Manager<br/>(manager)"])
    Outlook(["Microsoft Graph<br/>Outlook / To Do"])
    Groq(["Groq AI<br/>(synthetic only)"])
    PA(["Power Automate"])

    subgraph Boundary["Category B — Smart Planning"]
        direction TB

        subgraph PLAN["My Plan"]
            UC1["UC-B-01: Generate daily schedule"]
            UC2["UC-B-02: Plan a week and review workload"]
            UC3["UC-B-03: Review, edit and accept a draft"]
            UC4["UC-B-04: Protect meetings and see conflicts"]
            UC5["UC-B-05: Return a block to Unscheduled Tasks"]
            UC8["UC-B-08: Record progress and carry over work"]
            UC9["UC-B-09: Set schedule preferences"]
            UC10["UC-B-10: Manage availability exceptions"]
        end

        subgraph DUTY["Duties"]
            UC6["UC-B-06: Assign a duty or book an appointment"]
            UC7["UC-B-07: Edit, reassign or cancel a duty"]
            UC11["UC-B-11: Capture own tasks"]
        end

        subgraph AI["AI-assisted review"]
            UC12["UC-B-12: Review a duty or draft with AI and approve"]
        end

        subgraph EMAIL["Email to Smart Planning (synthetic pilot)"]
            UC13["UC-B-13: Submit an email duty request"]
            UC14["UC-B-14: Review duplicates, approve or reject"]
        end

        subgraph INTAKE["Case email intake (feeds Category C)"]
            UC15["UC-B-15: Receive and review intake email"]
        end

        subgraph PROPOSED["Proposed, not implemented"]
            UC16["UC-B-16: My Tasks (Phase 5B)"]
        end
    end

    Officer --> UC1 & UC2 & UC3 & UC4 & UC5 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13
    Manager --> UC6 & UC7 & UC12 & UC14 & UC15
    Outlook -.-> UC1 & UC2 & UC3 & UC4 & UC13
    Groq -.-> UC12 & UC13 & UC14
    PA -.-> UC15
    Officer -.-> UC16

    classDef proposed stroke-dasharray: 5 5
    class UC16 proposed
```
*Figure 1: Category B use cases grouped by area. Dashed arrows are supporting systems. UC-B-16 is a proposal with no implementation.*

---

## 3. Detailed Use Case Specifications

Status quotes are taken from the [feature tracker](./SMART_PLANNING_FEATURE_TRACKER.md) and the [final audit](./SMART_PLANNING_FINAL_AUDIT.md). "Verified locally" means automated tests passed in the local CI-equivalent run. **GitHub Actions has not run these changes.**

### UC-B-01: Generate Daily Schedule

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-01 (requirements B011, B013) |
| **Use Case Name** | Generate Daily Schedule |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | Microsoft Graph (Outlook busy times, on behalf of the officer); PostgreSQL (`schedule_drafts`, `schedule_entries`, `duty_assignments`, `duties`, `duty_progress`, `schedule_preferences`, `planning_exceptions`) |
| **Description** | Builds a proposed plan for one Singapore day. Flexible work is placed in confirmed free time, and every placement is explained |
| **Preconditions** | The officer is signed in, `status = 'active'`, with role `member` or `manager`. They have flexible work with effort remaining. For a bookable plan, their Outlook can be read: they are signed in with Microsoft and the planning secret is configured |
| **Trigger** | The officer opens the schedule dialog in My Plan ([ScheduleDraftDialog.jsx](../../../client/src/features/planning/ScheduleDraftDialog.jsx)), chooses **day** and generates |
| **Main Success Flow** | 1. The client sends `POST /api/planning/drafts` with `date`, `mode: 'day'`, `previousDraftId` and `revision`.<br/>2. The server takes the officer's advisory lock. It gathers preferences, fixed bookings, accepted and recorded blocks, travel, exceptions and the officer's Outlook busy times ([scheduleWorkflow.js](../../../server/src/scheduleWorkflow.js#L118-L155)).<br/>3. Tasks are ordered by the earlier of deadline and SLA, then manual priority, then id. Each is placed in free time inside working hours, outside lunch, meetings, exceptions and other commitments, up to the daily limit ([smartSchedule.js](../../../server/src/smartSchedule.js#L79-L158)).<br/>4. Any earlier open draft is discarded. The new draft and its blocks are saved, unaccepted, with a fingerprint of every input.<br/>5. The dialog shows the blocks, why each was placed there, the work that did not fit and the warnings |
| **Alternative Flow** | - **Outlook can't be read** (not signed in, consent missing, setup missing or upstream failure): the draft is still created but has **no blocks**. It warns "Outlook availability is unverified", and the work is listed as unscheduled.<br/>- **Work doesn't fit:** it is listed with its unscheduled minutes, a reason and a deadline-risk flag |
| **Exception Flow** | - `400 invalid_schedule_range` / `400 past_schedule`: an invalid or past date.<br/>- `409 draft_changed`: the open draft changed in another session.<br/>- `403 planning_forbidden`: the account is no longer an active member or manager.<br/>- `503 planning_schema_unavailable` / `planning_database_unavailable` |
| **Postconditions** | At most one open draft per officer. **Nothing is committed** until the draft is accepted (UC-B-03) |
| **Business Rules** | Smart Planning only proposes. The ordering rule comes from the prototype and is an implementation choice, not an EMS policy. Placement is greedy first-fit (limitation F-33) |
| **Implementation Status** | **Fully implemented** (verified locally; GitHub Actions pending) |

### UC-B-02: Plan a Week and Review Workload

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-02 (requirement B012) |
| **Use Case Name** | Plan a Week and Review Workload |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | Microsoft Graph (Outlook busy times); PostgreSQL |
| **Description** | Generates a Monday-to-Sunday draft that applies each day's limit separately, and shows each day's committed and proposed workload against that limit |
| **Preconditions** | As UC-B-01 |
| **Trigger** | The officer chooses **week** in the schedule dialog. My Plan's week view loads workload with `GET /api/planning/availability?start=…&end=…` ([TeamCalendar.jsx](../../../client/src/features/planning/TeamCalendar.jsx)) |
| **Main Success Flow** | 1. `POST /api/planning/drafts` with `mode: 'week'` plans the week that contains `date`.<br/>2. The draft summary holds per-day workload: committed, proposed, travel, recorded, limit, remaining and excess minutes.<br/>3. `GET /api/planning/availability` returns `workload.days` and `workload.period` for accepted weeks. The open draft's blocks count as **proposed, never committed** ([dutyStore.js](../../../server/src/dutyStore.js#L566-L585)).<br/>4. Each day header shows the load, with a meter and details ([DailyWorkload.jsx](../../../client/src/features/planning/DailyWorkload.jsx)) |
| **Alternative Flow** | - An over-limit day is named, with its excess minutes.<br/>- A day whose Outlook is unverified shows its free time as unknown, not as confirmed |
| **Exception Flow** | - `400 invalid_duty`: a calendar range longer than 62 days, or invalid.<br/>- The other errors are as in UC-B-01 |
| **Postconditions** | No data is changed by reading workload |
| **Business Rules** | Recorded work and travel count once toward the limit, and a day exactly at the limit is allowed. The "approaching the limit" threshold (85%) is a UI convention, not an EMS rule. The time-based limit model is an implementation assumption, not EMS policy |
| **Implementation Status** | **Fully implemented** (verified locally; approved 27 Dec 2026 after Sub-batch 4D) |

### UC-B-03: Review, Edit and Accept a Draft

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-03 (requirements B011, B013, B018) |
| **Use Case Name** | Review, Edit and Accept a Draft |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | Microsoft Graph (Outlook, re-read on edit and accept); PostgreSQL |
| **Description** | The officer moves or removes proposed blocks, including single parts of a split duty, and then accepts or discards the draft |
| **Preconditions** | The officer has an open draft (`GET /api/planning/drafts`) |
| **Trigger** | The officer drags a block in My Plan, or uses the keyboard alternative ([ProposalTimeDialog.jsx](../../../client/src/features/planning/ProposalTimeDialog.jsx)), then chooses Accept or Discard |
| **Main Success Flow** | 1. `PUT /api/planning/drafts/:id/entries/:assignmentId` with `revision`, `startAt` and `segmentIndex`. The server re-reads Outlook and re-validates the change against every planning rule with the same validator used at acceptance ([smartSchedule.js](../../../server/src/smartSchedule.js#L221-L314)), and the draft's `revision` increases.<br/>2. `startAt: null` removes that part from the draft. Its sibling parts stay.<br/>3. `PATCH /api/planning/drafts/:id` with `action: 'accept'` re-reads Outlook, recomputes the fingerprint, re-checks every block and marks them active. The draft becomes `accepted` |
| **Alternative Flow** | - **Discard:** `action: 'discard'` closes the draft without changing anything else |
| **Exception Flow** | - `409 proposal_conflict`: the new time breaks a rule (outside hours or window, over lunch or a meeting, overlap, deadline, daily limit or travel). The response includes up to three suggested start times.<br/>- `409 outlook_unverified`: Outlook can't be confirmed.<br/>- `409 stale_schedule`: tasks, progress, preferences, commitments or time changed since generation; regenerate.<br/>- `409 incomplete_schedule`: a removed part must be restored first.<br/>- `409 empty_schedule`.<br/>- `409 draft_resolved` / `409 draft_changed`.<br/>- `404 draft_not_found`, `404 proposal_duty_not_found`, `404 proposal_segment_not_found` |
| **Postconditions** | Accepted blocks (`schedule_entries.active = true`) form the officer's plan, and later changes never move them silently (UC-B-04) |
| **Business Rules** | Edits use the same rules as generation. A split duty is accepted only when all its parts are placed. Splitting is opt-in, with a minimum part length (B018) |
| **Implementation Status** | **Fully implemented** (B011, B013, B018; verified locally). F-34 is open: a minimum part longer than half the effort can never split, yet the form accepts it |

### UC-B-04: Protect Meetings and See Later Conflicts

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-04 (requirements B013, B014) |
| **Use Case Name** | Protect Meetings and See Later Conflicts |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | Microsoft Graph (Outlook calendar, read-only); PostgreSQL |
| **Description** | Outlook meetings are never planned over. A meeting or change that appears after acceptance is flagged by name and nothing is moved automatically |
| **Preconditions** | The officer is signed in with Microsoft. My Plan is open for the period |
| **Trigger** | My Plan loads or the officer selects **Refresh Outlook** ([CalendarToolbar.jsx](../../../client/src/features/planning/CalendarToolbar.jsx)) |
| **Main Success Flow** | 1. The browser reads the officer's own calendar (`/me/calendarView`) and shows the meetings ([useOutlookEvents.js](../../../client/src/features/planning/useOutlookEvents.js)).<br/>2. Every generation, edit and acceptance re-reads busy times on the server, on behalf of the officer, so no proposal overlaps a meeting (UC-B-01 and UC-B-03).<br/>3. Accepted blocks that now overlap a meeting are listed with the meeting and a suggested action ([PlanningConflicts.jsx](../../../client/src/features/planning/PlanningConflicts.jsx), [calendarEvents.js](../../../client/src/features/planning/calendarEvents.js)).<br/>4. `GET /api/planning/calendar` returns conflicts from SyncAI data, such as a later preference, exception or limit change against an existing commitment, and the travel around fixed bookings |
| **Alternative Flow** | - The officer returns an affected block (UC-B-05) or asks their manager to move a fixed booking.<br/>- Travel that a meeting overlaps stays reserved and is named (F-56) |
| **Exception Flow** | - Outlook unreadable: the status is shown as unknown, and drafts can't be edited or accepted (`409 outlook_unverified`) |
| **Postconditions** | No accepted block or booking changes without a person acting |
| **Business Rules** | Outlook is checked only while My Plan is open, for the loaded period; there is no background monitoring. Only the officer's own calendar is read, and there are no cross-mailbox checks (policy Q2). Outlook data is never stored. Out-of-hours events reducing capacity is an open EMS policy question (F-05) |
| **Implementation Status** | **Fully implemented for the verified personal Microsoft account workflow** (approved 29 Dec 2026, after live check E1–E14; E13 repeated and passed on 29 Dec 2026). **Not verified:** the school or EMS tenant, which may need administrator consent for `Calendars.Read`, and a live Microsoft manager sign-in |

### UC-B-05: Return a Block to Unscheduled Tasks

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-05 (requirement B014) |
| **Use Case Name** | Return a Block to Unscheduled Tasks |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | PostgreSQL (`schedule_entries`, `duty_assignments`, `duty_assignment_history`) |
| **Description** | The officer releases an accepted flexible block that hasn't started, so its effort returns to the backlog for re-planning |
| **Preconditions** | The block is in the officer's accepted plan, hasn't started, has no recorded progress and isn't a fixed appointment |
| **Trigger** | The officer chooses to return the block from its details in My Plan |
| **Main Success Flow** | 1. `POST /api/planning/assignments/:id/release` with `entryId`.<br/>2. Under the officer's lock, the server checks the block and whether releasing it would leave another visit without enough travel time.<br/>3. The block becomes inactive, the assignment's revision increases, and a history row with `source: 'officer_release'` is written ([dutyStore.js](../../../server/src/dutyStore.js#L454-L498)).<br/>4. The response gives `releasedMinutes` |
| **Alternative Flow** | — |
| **Exception Flow** | - `409 release_not_allowed`: the block has recorded progress, is a fixed appointment, has started, or is a field visit awaiting rebooking review.<br/>- `409 release_not_active`: the block is no longer accepted.<br/>- `409 release_travel_gap`: releasing it would break another visit's travel; nothing is saved.<br/>- `404 release_not_found` |
| **Postconditions** | The effort is back in Unscheduled Tasks. Any open draft and the manager's editor become stale |
| **Business Rules** | Fixed appointments stay protected; only the manager can move or reassign them |
| **Implementation Status** | **Fully implemented** (B014; Sub-batch 4B; verified locally and in the 29 Dec 2026 live check) |

### UC-B-06: Assign a Duty or Book an Appointment

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-06 (requirements B015, B016, B017, B018) |
| **Use Case Name** | Assign a Duty or Book an Appointment |
| **Primary Actor** | Manager |
| **Supporting Actors** | PostgreSQL (`duties`, `duty_assignments`, `duty_assignment_history`, `cases` read-only) |
| **Description** | Creates flexible work for an officer to schedule, or a fixed booking. Either can have an appointment window, deadline, SLA, field-visit travel, focus preference, splitting and an optional case link |
| **Preconditions** | The manager is active, with a manager membership on the team of an active officer |
| **Trigger** | The manager completes [AssignDutyDialog.jsx](../../../client/src/features/planning/AssignDutyDialog.jsx) in My Plan |
| **Main Success Flow** | 1. `POST /api/planning/assignments` with the duty fields. Every field is validated by `dutyInput` ([duties.js](../../../server/src/duties.js#L45-L119)).<br/>2. The server confirms the officer is an active member of the same team. A linked case must be an open case on that team.<br/>3. A **fixed** booking is checked against the officer's working days and hours, temporary hours, lunch, unavailable periods, other bookings, accepted and recorded work, travel and the daily limit ([planningBooking.js](../../../server/src/planningBooking.js), `verifyBooking` in [dutyStore.js](../../../server/src/dutyStore.js#L285-L302)).<br/>4. The duty, assignment and a `created` history row are saved together. The officer's open draft becomes stale |
| **Alternative Flow** | - **Flexible work with a window:** the officer's planner places it within the window, before the earlier of deadline and SLA.<br/>- **"Let the officer schedule it":** because a manager can't see the officer's Outlook, the dialog offers this option so the booking goes to the officer's own plan (F-51) |
| **Exception Flow** | - `400 invalid_duty`: any field rule. For example, a field visit needs a travel buffer of 1–1,440 minutes; only flexible office duties can split; a window must fit the duration before the deadline or SLA; a fixed booking must stay inside its window.<br/>- `403 officer_out_of_scope`.<br/>- `404 duty_case_unavailable` / `409 duty_case_archived` / `409 duty_case_cancelled` / `409 duty_case_closed`: a case link must name an active case on the officer’s team.<br/>- `409` with every booking conflict listed (`non_working_day`, `outside_hours`, `unavailable`, `lunch`, `protected_overlap`, `travel_gap`, `travel_overlap`, `daily_limit`). The dialog lists every reason and keeps the entered values.<br/>- `409 outlook_unverified`: a fixed booking that requires verified Outlook |
| **Postconditions** | The duty appears in the officer's My Plan: fixed bookings on the calendar, flexible work in Unscheduled Tasks |
| **Business Rules** | No manager override of a refused booking (Q1). No cross-mailbox Outlook check (Q2). Travel is reserved before the first or only visit of the day as well as between sites. That rule (Q3, F-27) is an implementation assumption pending EMS confirmation. A fixed booking's span and date have no upper bound (F-44, open) |
| **Implementation Status** | **Fully implemented:** B015 (approved 27 Dec 2026), B016 (approved 27 Dec 2026; migration 14 for local development only), B017 and B018. All are verified locally. A live Microsoft manager sign-in is **not verified**: a manager role given locally was used |

### UC-B-07: Edit, Reassign or Cancel a Duty

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-07 (requirements B014, B015, B016) |
| **Use Case Name** | Edit, Reassign or Cancel a Duty |
| **Primary Actor** | Manager |
| **Supporting Actors** | PostgreSQL |
| **Description** | Changes a duty or booking, moves it to another officer on the same team, or cancels it, without losing recorded work |
| **Preconditions** | As UC-B-06. The manager has the duty's current `revision` |
| **Trigger** | The manager edits or cancels a duty from its details in My Plan |
| **Main Success Flow** | 1. `PATCH /api/planning/assignments/:id` with the whole duty and `revision`, or `{ revision, cancel: true }`.<br/>2. The server locks the old and new officer and re-reads the assignment. It refuses if the revision is stale.<br/>3. A changed booking is checked again as in UC-B-06. Accepted blocks of the duty return to the backlog, and recorded field visits are kept in the history.<br/>4. The revision increases and an `updated` or `cancelled` history row is written |
| **Alternative Flow** | - **Only the case link changes:** the booking and its travel are kept (F-57). If work is already recorded, the link changes without a new revision or history row.<br/>- **Nothing changes:** nothing is written |
| **Exception Flow** | - `409 assignment_changed`: the duty was changed by someone else.<br/>- `403 officer_out_of_scope`: there is no reassignment across teams.<br/>- `409 duty_case_changed`.<br/>- `409 duty_case_archived` / `409 duty_case_cancelled` / `409 duty_case_closed`: a changed case link must name an active case.<br/>- `409 progress_effort_locked`: the effort can't change once work is confirmed.<br/>- `409 rebooking_required`.<br/>- `409 progress_travel_locked`.<br/>- The booking conflicts as in UC-B-06 |
| **Postconditions** | The officer's plan and drafts reflect the change. History records who changed what |
| **Business Rules** | A manager's change ends the officer's right to edit their own task (UC-B-11) |
| **Implementation Status** | **Fully implemented** (Sub-batches 4A–4C.1, F-57; verified locally) |

### UC-B-08: Record Progress and Carry Over Unfinished Work

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-08 (requirements B019, B016) |
| **Use Case Name** | Record Progress and Carry Over Unfinished Work |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | PostgreSQL (`duty_progress`, `schedule_entries`) |
| **Description** | The officer confirms the effort actually completed in a block or booking. The unfinished remainder returns under the same duty, once |
| **Preconditions** | The block or booking is the officer's own, active and not cancelled |
| **Trigger** | The officer records progress from the block's details ([DutyProgress.jsx](../../../client/src/features/planning/DutyProgress.jsx)) |
| **Main Success Flow** | 1. `PUT /api/planning/assignments/:id/progress` with `entryId` (null for a fixed booking), `completedMinutes` and, for bookings, `assignmentRevision`.<br/>2. The server records it once, against the assignment revision ([dutyProgress.js](../../../server/src/dutyProgress.js#L69-L118)). For a field visit, the travel reserved before it is captured with the record (migration 14).<br/>3. An office block becomes inactive. The block keeps its time in that day's workload, and only the unfinished effort returns to the backlog |
| **Alternative Flow** | - Recording the same value again returns the existing record, so a retry is safe.<br/>- Unfinished fixed or field work needs manager review (rebooking) and is not re-planned automatically |
| **Exception Flow** | - `409 progress_already_recorded`: a different value for the same block.<br/>- `409 progress_not_active`.<br/>- `409 assignment_changed`.<br/>- `400 invalid_progress`: more than the block or the remaining effort.<br/>- `404 progress_target_not_found` |
| **Postconditions** | Progress history is append-only. The duty completes when all its effort is recorded |
| **Business Rules** | Progress recorded before migration 14 has no travel snapshot. None is invented (legacy limitations LG1/LG2) |
| **Implementation Status** | **Fully implemented** (B019; verified locally; live carry-over of 60 of 180 minutes on 8 Dec 2026). F-35 is open: progress can be recorded before a block occurs. A progress-correction workflow is future scope and needs EMS authority |

### UC-B-09: Set Schedule Preferences

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-09 (requirements B020, B017) |
| **Use Case Name** | Set Schedule Preferences |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | PostgreSQL (`schedule_preferences`) |
| **Description** | The officer sets their working days, hours, lunch (including per-weekday lunch), focus periods and daily limit |
| **Preconditions** | An active member or manager |
| **Trigger** | The officer saves [SchedulePreferencesDialog.jsx](../../../client/src/features/planning/SchedulePreferencesDialog.jsx) |
| **Main Success Flow** | 1. `PUT /api/planning/preferences` with `days`, `workStart`, `workEnd`, `lunchStart`, `lunchEnd`, `lunchByDay`, `focus` and `maxMinutes`.<br/>2. The server validates them ([planningAvailability.js](../../../server/src/planningAvailability.js#L17-L55)) and saves them under the officer's lock.<br/>3. Open drafts become stale. Existing commitments are not changed, and any that now conflict are named |
| **Alternative Flow** | - With no saved preferences, the defaults apply: Monday–Friday, 08:30–17:30, lunch 12:30–13:30 and 480 minutes. These are implementation defaults, not EMS policy |
| **Exception Flow** | - `400 invalid_schedule_preferences`: for example, end before start, lunch or focus outside working hours, overlapping focus periods, or a limit outside 1–1,440.<br/>- `400`: an `officerId` was sent. Preferences apply only to the caller's own account |
| **Postconditions** | Later drafts use the new rules. Earlier drafts can't be accepted |
| **Business Rules** | Work marked as needing focus is placed in focus periods where possible. Otherwise it gets a stated fallback (B017). The fallback is decided per day (F-32, matches the prototype) |
| **Implementation Status** | **Fully implemented:** B020 (approved 27 Dec 2026; verified locally) and B017. There is no client component test for this dialog, and no dated live check for B020 or B017 |

### UC-B-10: Manage Availability Exceptions

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-10 (requirement B020) |
| **Use Case Name** | Manage Availability Exceptions |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | PostgreSQL (`planning_exceptions`) |
| **Description** | The officer adds, edits or deletes one-off unavailable periods or temporary working hours for a day |
| **Preconditions** | An active member or manager |
| **Trigger** | [AvailabilityExceptionsDialog.jsx](../../../client/src/features/planning/AvailabilityExceptionsDialog.jsx) in My Plan |
| **Main Success Flow** | 1. `POST /api/planning/exceptions` with `kind` (`unavailable` or `hours`), `startAt` and `endAt`.<br/>2. `PATCH` or `DELETE /api/planning/exceptions/:id?revision=N` change or remove one, with its current revision.<br/>3. The planner and the booking check honour exceptions immediately. Open drafts become stale |
| **Alternative Flow** | — |
| **Exception Flow** | - `400 invalid_planning_time` / `400 invalid_exception`: temporary hours must fit one Singapore day, and an unavailable period can last at most 366 days.<br/>- `409 hours_already_set`: one temporary-hours entry per day.<br/>- `409 exception_changed`.<br/>- `404 exception_not_found` |
| **Postconditions** | Existing commitments are flagged, not moved |
| **Business Rules** | Only the officer's own exceptions can be read or changed |
| **Implementation Status** | **Fully implemented** (B020; verified locally). There is no client component test for this dialog |

### UC-B-11: Capture Own Tasks

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-11 (requirements A001, A010) |
| **Use Case Name** | Capture Own Tasks (Quick Task Capture) |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | PostgreSQL (`duties`, `duty_assignments`, `duty_assignment_history`; `cases` read-only) |
| **Description** | The officer adds up to 10 flexible tasks for themselves, optionally linked to one of their own open cases, for example to break a case into steps. They can edit or delete those tasks while they are still their own |
| **Preconditions** | The officer is an active **member** with a team membership. **Managers can't use these routes** |
| **Trigger** | **Add task** in My Plan ([AddTaskDialog.jsx](../../../client/src/features/planning/AddTaskDialog.jsx), [TaskCasePicker.jsx](../../../client/src/features/planning/TaskCasePicker.jsx)) |
| **Main Success Flow** | 1. `POST /api/planning/tasks` with `tasks` (1–10) and an optional `caseId`.<br/>2. Only allowed fields are accepted. The server forces the officer to be the caller and every task to be flexible, with no SLA, no Outlook requirement and no AI fixture ([duties.js](../../../server/src/duties.js#L125-L184)).<br/>3. All the tasks are saved in one transaction, or none are. Nothing is scheduled; the tasks wait in Unscheduled Tasks.<br/>4. `PATCH /api/planning/tasks/:id` edits a task, or deletes it with `{ revision, cancel: true }` |
| **Alternative Flow** | — |
| **Exception Flow** | - `400 task_field_not_allowed`, with the fields named.<br/>- `400 invalid_duty`, with `Task N:` prefixed in a batch.<br/>- `403 task_team_required`.<br/>- `404 task_case_unavailable` (including an archived case) / `409 duty_case_cancelled` / `409 duty_case_closed`: a new or changed case link must name one of the officer’s own active cases. A link made before the case became inactive is kept.<br/>- `403 task_not_own`: the manager assigned or changed it.<br/>- `409 task_scheduled`: return the task to Unscheduled Tasks first.<br/>- `409 task_progress_locked`.<br/>- `409 assignment_changed` |
| **Postconditions** | The tasks are planned like any other flexible work (UC-B-01) |
| **Business Rules** | Officers may capture their own work without approval. This is an approved design decision (option A), not EMS policy. One case per save |
| **Implementation Status** | **A001: Fully implemented for the approved design, option A** (approved 30 Dec 2026, after the local verification, the F-57 fix and the live check). **A010: Partially implemented.** Only a manual breakdown into separate tasks exists; AI-suggested steps for real cases and steps tracked within one task are not implemented |

### UC-B-12: Review a Duty or Draft with AI and Approve

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-12 (Phase 2D AI-assisted review; A009 partial) |
| **Use Case Name** | Review a Duty or Draft with AI and Approve |
| **Primary Actor** | Manager (approval); Property Officer or Manager (review) |
| **Supporting Actors** | Groq; PostgreSQL (`duty_assignment_history`) |
| **Description** | For an approved synthetic example duty, Groq suggests a priority, focus or split with reasons, and highlights notable points in a draft. A manager may approve the suggested changes |
| **Preconditions** | The duty is marked with an unchanged synthetic fixture (`corridor` or `report`). The AI is configured |
| **Trigger** | **Get AI recommendation** in the duty details, or **Get AI draft highlights** in the draft ([PlanningAdvice.jsx](../../../client/src/features/planning/PlanningAdvice.jsx)) |
| **Main Success Flow** | 1. `POST /api/planning/assignments/:id/ai-review` sends Groq only the server-owned fixture text. `POST /api/planning/drafts/:id/ai-review` sends only signal names.<br/>2. The recommendation is checked against a strict schema and shown as advice.<br/>3. The manager selects changes. `POST /api/planning/assignments/:id/ai-approval` applies them, bound to the duty's revision, and writes a `planning_ai` history row |
| **Alternative Flow** | - The statuses `restricted` (not an approved example), `disabled`, `busy`, `timeout`, `unavailable` and `invalid` are shown as advice. Planning keeps working without AI |
| **Exception Flow** | - `409 ai_recommendation_expired`: the duty changed, or the review is over 10 minutes old or from another server process.<br/>- `409 ai_duty_booked`.<br/>- `409 assignment_changed`.<br/>- `429`: the AI review limit is 12 per 10 minutes per user |
| **Postconditions** | AI never changes data by itself |
| **Business Rules** | External AI processing is restricted to approved synthetic data. Processing real EMS data requires approval |
| **Implementation Status** | **Implemented for approved synthetic examples** (tracker, Phase 2D). It is verified locally with a mocked assistant, and a live Groq suggestion on a labelled example is recorded in the parity document. A009 (priority explanations) is **Partially implemented** |

### UC-B-13: Submit an Email Duty Request

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-13 (requirement A003, synthetic pilot) |
| **Use Case Name** | Submit an Email Duty Request |
| **Primary Actor** | Property Officer |
| **Supporting Actors** | Microsoft Graph (To Do, `Tasks.Read`); Groq (optional suggestion, approved fixtures only); PostgreSQL (`planning_email_imports`, `planning_email_import_sources`) |
| **Description** | The officer turns a Microsoft To Do task created from an email into a duty request for manager review |
| **Preconditions** | An active member with a team. The To Do task holds one of the **approved synthetic emails** |
| **Trigger** | The officer opens the task in [MicrosoftToDo.jsx](../../../client/src/components/MicrosoftToDo.jsx) and chooses to send it to Smart Planning |
| **Main Success Flow** | 1. `GET /api/planning/email-imports/status` shows whether it was already sent.<br/>2. Optionally, `POST /api/task-intelligence/ai-review` suggests a title, category, effort, priority and steps for an approved fixture ([EmailTaskAdvice.jsx](../../../client/src/components/EmailTaskAdvice.jsx)).<br/>3. The officer reviews the duty details ([EmailPlanningReview.jsx](../../../client/src/components/EmailPlanningReview.jsx)).<br/>4. `POST /api/planning/email-imports` is sent with the Graph token. The server re-reads the account, list and task itself, checks the task version and that the email matches an approved fixture ([emailPlanning.js](../../../server/src/emailPlanning.js#L91-L117)), and saves a **pending request**. No duty is created yet |
| **Alternative Flow** | - **Possible duplicates found:** `409 duplicate_review_required` lists them. The officer confirms with a justification of 1–500 characters.<br/>- **The same task or email again:** the existing request is returned |
| **Exception Flow** | - `403 source_restricted`: only approved synthetic emails.<br/>- `403 source_account_mismatch` / `source_not_owned`.<br/>- `409 source_changed`: the task was edited.<br/>- `403 import_team_required` / `import_officer_mismatch`.<br/>- `400 invalid_import` / `invalid_duty`.<br/>- `503 source_unavailable` |
| **Postconditions** | A pending request waits for a manager (UC-B-14). The Graph token is not stored |
| **Business Rules** | Only the seven approved synthetic fixtures can become duties. Real EMS email is not processed |
| **Implementation Status** | **Demo-ready for the synthetic pilot** (audit §13). **A003: Partially implemented**, by design, for synthetic-data compliance. Run live with synthetic emails on 22 Dec 2026 |

### UC-B-14: Review Duplicates, Approve or Reject an Email Request

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-14 (requirements A007, A003, B015) |
| **Use Case Name** | Review Duplicates, Approve or Reject an Email Request |
| **Primary Actor** | Manager |
| **Supporting Actors** | Groq (duplicate comparison for fixture pairs); PostgreSQL |
| **Description** | The manager reviews pending requests from their teams, checks possible duplicate duties and requests, and approves (creating the duty) or rejects with a reason |
| **Preconditions** | An active manager of the submitting officer's team |
| **Trigger** | The manager opens the request queue in [EmailPlanningReview.jsx](../../../client/src/components/EmailPlanningReview.jsx) |
| **Main Success Flow** | 1. `GET /api/planning/email-imports` lists pending requests, oldest first.<br/>2. Opening one runs `GET /api/planning/email-imports/:id/duplicates`, which matches the same assets or issues at a compatible location. `POST` re-checks after edits.<br/>3. `POST /api/planning/email-imports/:id/approve` runs every manager-booking rule (UC-B-06), creates the duty and records the decision |
| **Alternative Flow** | - **Reject:** `POST /api/planning/email-imports/:id/reject`, either as a general rejection with a reason of 1–500 characters or as a duplicate with a justification.<br/>- Repeating the same decision returns success |
| **Exception Flow** | - `409 import_decided` / `import_rejected` / `import_approved`: the first decision is final.<br/>- `409 duplicate_review_required`.<br/>- `400 invalid_rejection` / `invalid_rejection_reason`.<br/>- The booking conflicts and `403 officer_out_of_scope` as in UC-B-06 |
| **Postconditions** | An approved request becomes a normal duty for the officer, and the officer sees the outcome |
| **Business Rules** | A manager must approve every email-derived duty. Duplicate checks run on the email-import path only; manager-created duties are not checked (F-15) |
| **Implementation Status** | **A007: Partially implemented** (audit §4). The tracker's "implemented and verified in the approved synthetic email import pilot" is overstated, and the audit classification prevails. A live run on 23 Dec 2026 used synthetic emails and a **seeded local manager**. A live Microsoft manager sign-in is **not verified**. False negatives are possible (F-13, F-14) |

### UC-B-15: Receive and Review Intake Email

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-15 (case email intake; feeds Category C) |
| **Use Case Name** | Receive and Review Intake Email |
| **Primary Actor** | Power Automate (delivery); Manager (review) |
| **Supporting Actors** | PostgreSQL (`case_email_intake`, `case_email_intake_audit`) |
| **Description** | Power Automate delivers an inbound email to a pending intake queue, deduplicated by mailbox and message id. Managers of the mapped team can list and read the receipts |
| **Preconditions** | `EMAIL_INTAKE_SECRET` and the mailbox allow-list are configured |
| **Trigger** | A flow posts the email ([power-automate-email-intake.md](power-automate-email-intake.md)) |
| **Main Success Flow** | 1. `POST /api/integrations/email-intake` with the service bearer secret and `sourceMailbox`, `messageId`, `subject`, `bodyText` and `receivedAt`.<br/>2. The server validates and cleans the text, maps the mailbox to a team, stores the receipt with a deterministic extraction and writes a `received` audit row ([emailIntake.js](../../../server/src/emailIntake.js#L137-L190)).<br/>3. `GET /api/case-intake` and `GET /api/case-intake/:id` let an in-scope manager list and read receipts. Every detail read is audited as `opened` |
| **Alternative Flow** | - A repeated delivery returns `200` with `duplicate: true`.<br/>- A receipt with no team is visible only to the configured triage managers |
| **Exception Flow** | - `401`: a missing or wrong secret.<br/>- `403 mailbox_not_allowed`.<br/>- `400 invalid_email_intake`.<br/>- `413`, `415`, `429`.<br/>- `503`: intake not enabled, or a retry is needed |
| **Postconditions** | The receipt is pending, with no case number or officer, and is not shown in the My Plan case picker |
| **Business Rules** | The service secret can only submit. The Case Action Centre owner defines how receipts become cases ([handover](case-action-centre-email-handover.md)) |
| **Implementation Status** | **Implemented** (API and storage; verified by the database test `emailIntake.test.js`). It has **no SyncAI screen**, because the review workflow belongs to the Case Action Centre. It is not classified as a Smart Planning requirement |

### UC-B-16: My Tasks (Phase 5B) — Proposed, Not Implemented

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-B-16 |
| **Use Case Name** | My Tasks |
| **Primary Actor** | Property Officer |
| **Description** | A proposed task list view of the officer's own work. Its design decisions D1–D14 await approval ([MY_TASKS_PROPOSAL.md](./MY_TASKS_PROPOSAL.md)) |
| **Implementation Status** | **Proposed: not implemented.** No code, route, table or test exists. The only officer-owned task feature is A001 (UC-B-11) |

---

## 4. Summary of Category B Business Rules

1. **Propose, never commit silently.** A draft becomes the plan only when the officer accepts it. Later changes (meetings, preferences, exceptions, limits) are flagged by name and never move accepted work or bookings.
2. **One validator for every path.** Generation, manual edits and acceptance use the same planning rules. Every manager booking path uses the same booking check: create, edit, reassignment and email approval.
3. **Protected time.** Working days and hours (with temporary hours), lunch (including per-weekday lunch), unavailable periods, Outlook busy time, fixed bookings, accepted and recorded work, and travel are never planned over.
4. **Daily limit.** Committed work, recorded work and travel count once toward each day's limit. A day exactly at the limit is allowed. The time-based model is an implementation assumption, not EMS policy.
5. **Ordering.** Work is ordered by the earlier of deadline and SLA, then manual priority, then id. This is an implementation choice from the prototype; no EMS priority rule is applied.
6. **Outlook.** Only the signed-in officer's own calendar is read, as busy or free metadata, and nothing is stored. If it can't be read, the status is *unknown* and drafts can't be edited or accepted. There are no cross-mailbox checks (Q2) and no manager override (Q1).
7. **Travel.** A field visit reserves one travel leg before it, including the first or only visit of the day. That rule (Q3) is an assumption pending EMS confirmation. Travel is captured with recorded progress and never invented for older records.
8. **Concurrency.** Changes are serialised per officer by an advisory lock and checked with revision tokens. A stale screen gets `409` and must refresh. It never overwrites.
9. **Ownership.** Officers act only on their own plan, preferences, exceptions and tasks. Managers act only within teams they manage, and reassignment stays within the same team. Admins have no planning access.
10. **AI is advisory and synthetic-only.** Only approved synthetic fixtures reach Groq, results are validated, and a manager approves any change, bound to the duty's revision.
11. **Email-derived duties need a manager.** Only approved synthetic emails are accepted. Duplicates must be reviewed with a justification, and the first decision on a request is final.

**Not verified anywhere in this document:**

- GitHub Actions (not run);
- PostgreSQL 18 (deferred to CI);
- the school or EMS Microsoft tenant;
- a live Microsoft manager sign-in;
- the shared Railway database's migration history. F-55 and F-30 stay open as deployment safeguards.
