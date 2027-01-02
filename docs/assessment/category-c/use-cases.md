# Category C — Operations Command & Case Action Centre: Use Cases

**Student:** Tan Xiu Li Felicia  
**Category:** Category C — Operations Command & Case Action Centre  
**Baseline & Deployment Status:** `origin/main` (`f156e7c`, PR #40) + Railway full-stack preparation on `feature/railway-fullstack-deployment` (`syncai-webhook` live; `syncai-api` & `syncai-frontend` prepared)

---

## 1. Category C Scope and Actors

### 1.1 Feature Scope and Shared Dependencies

Category C delivers daily operational estate case management and resident/contractor communication within SyncAI, implemented across [cases.js](../../../server/src/cases.js), [caseRules.js](../../../server/src/caseRules.js), [caseComms.js](../../../server/src/caseComms.js), [evidenceFiles.js](../../../server/src/evidenceFiles.js), [whatsapp.js](../../../server/src/whatsapp.js), [whatsappWebhook.js](../../../server/src/whatsappWebhook.js), [whatsappStream.js](../../../server/src/whatsappStream.js), [webhookServer.js](../../../server/src/webhookServer.js), [assistant.js](../../../server/src/assistant.js) (case/comms methods), and the `client/src/features/cases/` components.

**Dependencies and cross-category integrations:**
- **Identity, Teams & Audit (Category G):** Microsoft Entra JWT authentication ([auth.js](../../../server/src/auth.js)), team membership scoping (`teams`, `team_memberships`), and the admin-visible append-only audit log (`activity`).
- **Case-Linked Duties with Smart Work Planning (Category B):** Nullable foreign key `duties.case_id` referencing `cases.id` (Migrations V5 & V10) allows managers and officers to link duties in My Plan to active, non-closed, non-cancelled, non-archived Category C cases (`GET /api/cases` read-only picker + server validation in `dutyStore.js`).
- **Power Automate Case Email Intake Handover (Category B -> C):** The backend intake queue (`POST /api/integrations/email-intake`, `GET /api/case-intake`, `GET /api/case-intake/:id`, Migration V6 in `emailIntake.js`) persists pending emails into `case_email_intake`; the Case Action Centre intake review UI and convert-to-case workflow remain pending triage design ([handover](../category-b/case-action-centre-email-handover.md)).
- **Standalone Webhook Service:** Shares [caseComms.js](../../../server/src/caseComms.js) and PostgreSQL `pg_notify('syncai_wa_sync')` to feed real-time updates to Category C's UI without coupling inbound Meta HTTP ingress to the main API process.

**Out of Category C scope (owned by other team modules or unimplemented):** User approvals/team admin, duty calendar scheduling & synthetic email-to-planning imports, Microsoft To Do/Outlook display, Ripple Intelligence, Attendance, and unimplemented `501` case approval/reassignment/closure-request routes.

### 1.2 Actors

| Actor | Type | Authorised Access Scope & Responsibilities |
| :--- | :--- | :--- |
| **Property Officer / Team Member (`member`)** | Primary Internal Actor | Active users with `team_memberships.kind = 'member'`. Views and acts strictly on cases where `cases.owner_id = user.id` and `cases.team_id` matches their team. Can create cases (assigned to self in own team), move open/progress workflow stages, log blockers, add/edit non-mandatory checkpoints, upload/replace unverified evidence, manage case contacts & WhatsApp consent, view read-only company WhatsApp connection status, author/edit/withdraw **own** notes and manual communications, maintain private drafts, view shared case WhatsApp history with per-user unread tracking and employee attribution, send custom WhatsApp replies within open 24h windows, trigger AI drafting/summaries/translations, and assign unmatched WhatsApp conversations involving their authorised cases. |
| **Manager / Supervisor (`manager`)** | Primary Internal Actor | Active users with `team_memberships.kind = 'manager'`. Inherits all Property Officer capabilities across **every case belonging to teams they lead**, allowing seamless supervisor visibility and cover when officers are unavailable while keeping unread indicators independent per user and case reassignments auditable. Additionally holds exclusive authority to: edit case metadata/deadlines/urgency, reassign cases within the team, close cases (`ready_for_closure` -> `closed`), cancel/reinstate cases, archive/restore closed cases, modify or withdraw mandatory closure checkpoints, sign off manager-required checkpoints, verify/reject/withdraw verified evidence, amend verified evidence metadata, and correct or withdraw another officer's notes or communication logs with a mandatory reason. |
| **Administrator (`admin`)** | Restricted Governance Actor | Manages organisation-level non-secret company WhatsApp integration settings and live connection verification (`GET`/`PATCH /api/admin/whatsapp/settings`, `POST /api/admin/whatsapp/verify`, read-only `/api/whatsapp/status`). Explicitly denied (`403 no_case_access` / `403`) from all operational case, WhatsApp conversation, stream, unmatched-queue, and operational notification endpoints (`/api/cases*`, `/api/whatsapp/stream`, `/api/whatsapp/unmatched*`, `/api/notifications*`). Receives only de-identified case operation events (e.g. `caseId`, `case_whatsapp_submitted`, `whatsapp_settings_updated`) in the governance Activity Log (`activity`). |
| **External Resident / Contractor / Agency** | External Human Actor | No SyncAI credentials. Initiates inbound WhatsApp messages via their mobile client (opening/refreshing the 24-hour messaging window) and receives outbound SyncAI WhatsApp messages. |
| **Meta WhatsApp Business Cloud API** | External Integration | Delivers inbound message and outbound status webhooks (`GET`/`POST /api/webhooks/whatsapp`) signed with `X-Hub-Signature-256`, receives outbound messages (`POST /{apiVersion}/{phoneNumberId}/messages`), and supplies approved templates (`GET /{apiVersion}/{businessAccountId}/message_templates`). |
| **AI Service (Groq `openai/gpt-oss-120b`)** | Supporting AI System | Generates structured JSON Case Briefs, editable WhatsApp reply drafts, conversation summaries, multi-language translations (`en`, `zh`, `ms`, `ta`), and follow-up action proposals from PII-redacted inputs. Deterministic server fallbacks handle unconfigured or failed responses. |
| **PostgreSQL Event Bus (`NOTIFY/LISTEN` & SSE)** | Internal Infrastructure | Propagates committed `case_whatsapp_messages` inserts/updates from both the webhook receiver and main API to authorised active browser subscribers on `GET /api/whatsapp/stream`. |

---

## 2. Category C Use Case Diagram

```mermaid
flowchart LR
    Officer(["Property Officer<br/>(member)"])
    Manager(["Manager / Supervisor<br/>(manager)"])
    Contact(["External Resident /<br/>Contractor"])
    Meta(["Meta WhatsApp<br/>Cloud API"])
    Groq(["Groq AI Service<br/>(with Fallback)"])

    subgraph Boundary["Category C — Operations Command & Case Action Centre"]
        direction TB

        subgraph CM["Case Management"]
            UC1["UC-C-01: Create Case"]
            UC2["UC-C-02: Search, Filter & View Cases / Alerts"]
            UC3["UC-C-03: Edit Case Details & Reassign Officer"]
            UC4["UC-C-04: Move Stage & Close Case"]
            UC5["UC-C-05: Cancel / Void & Reinstate Case"]
            UC6["UC-C-06: Archive & Restore Case"]
        end

        subgraph OT["Operational Tracking"]
            UC7["UC-C-07: Manage Blockers"]
            UC8["UC-C-08: Manage Checkpoints & Follow-Ups"]
            UC9["UC-C-09: Manage Evidence, Verification & Revisions"]
            UC10["UC-C-10: Manage Progress Notes & Revisions"]
        end

        subgraph COM["Communications"]
            UC11["UC-C-11: Manage Contacts, Consent & Phone Reveal"]
            UC12["UC-C-12: Receive, Auto-Route & Assign Unmatched WhatsApp"]
            UC13["UC-C-13: Send WhatsApp Replies, Manage Drafts, Retry & Reconcile"]
            UC15["UC-C-15: Record, Correct & Void Manual Comms"]
        end

        subgraph AI["AI Assistance"]
            UC14["UC-C-14: Generate AI Case Brief, Reply Draft, Summary, Translation & Actions"]
        end

        subgraph GOV["Governance & Readiness (Cross-Cutting)"]
            UC_Readiness(["Evaluate Closure Readiness & Safety Gates"])
            UC_Audit(["Record Immutable History & Scope Isolation"])
        end
    end

    Officer --> UC1 & UC2 & UC4 & UC7 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13 & UC14 & UC15
    Manager --> UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13 & UC14 & UC15

    Meta -->|Webhook Events| UC12
    Contact <-->|WhatsApp Messages| Meta
    UC13 -->|Outbound Send| Meta
    UC14 -->|Sanitised Context| Groq

    UC4 -.->|"«include»"| UC_Readiness
    UC5 -.->|"«include»"| UC_Readiness
    UC6 -.->|"«include»"| UC_Readiness
    UC1 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11 & UC13 & UC15 -.->|"«include»"| UC_Audit
    UC13 -.->|"«extend» Populate Draft"| UC14
    UC8 -.->|"«extend» Confirm Extracted Action"| UC14
```
*Figure 1: Category C use case diagram depicting actor boundaries, core functional groupings, AI/WhatsApp external actors, and cross-cutting audit and readiness invariants.*

---

## 3. Detailed Use Case Specifications

### UC-C-01: Create Operational Case

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-01 |
| **Use Case Name** | Create Operational Case |
| **Primary Actor** | Manager / Supervisor or Property Officer |
| **Supporting Actors** | PostgreSQL (`cases`, `case_checkpoints`, `case_events`, `case_history`, `activity`) |
| **Description** | Creates a new estate operational case with sequential `CAS-YYYY-XXXX` numbering, optional follow-up checkpoint, and initial timeline and audit entries. |
| **Preconditions** | Actor is signed in with `status = 'active'`, `role IN ('manager', 'member')`, and belongs to at least one team. |
| **Trigger** | Actor clicks **Create case** in [CaseActionCentre.jsx](../../../client/src/features/cases/CaseActionCentre.jsx), completes [CreateCaseDialog.jsx](../../../client/src/features/cases/CreateCaseDialog.jsx), and submits. |
| **Main Success Flow** | 1. Frontend generates UUID `requestId` and submits `POST /api/cases` with `title`, `category`, `urgency`, `description`, `estate`, `block`, `location`, `deadline`, optional `followUpDue`, `teamId`, `ownerId`, and `requestId`.<br/>2. Backend validates inputs and verifies via `CREATE_TEAMS` that `teamId` and `ownerId` are within the user's creation scope.<br/>3. Transaction acquires advisory lock `727002`, checks `(created_by, client_request_id)` for duplicates, and allocates `CAS-YYYY-NNNN`.<br/>4. System inserts the case (`stage = 'open'`), optional non-mandatory `'Follow-up'` checkpoint if `followUpDue` is supplied, initial `'reported'` timeline event, `case_history` row, and `activity` row.<br/>5. Backend returns `201 Created` with hydrated case data; UI displays [CaseCreatedDialog.jsx](../../../client/src/features/cases/CaseCreatedDialog.jsx). |
| **Alternative Flow** | - If `requestId` matches an existing case created by the same user, server returns the existing hydrated case with `200 OK` without creating a duplicate. |
| **Exception Flow** | - `400 invalid_input` / `officer_not_allowed`: Invalid lengths, dates outside +/-5 years, or officer outside selected team.<br/>- `403 team_not_allowed`: Property Officer attempted to create in another team or assign someone else (`ownerId` must equal self for `member`).<br/>- `500`: Failed audit insert rolls back the entire transaction. |
| **Postconditions** | Case persists in PostgreSQL (`stage = 'open'`, `version = 1`), reflected in workload statistics and `Next up` prioritisation. |
| **Business Rules** | Members can only create cases inside their own team assigned to themselves; Managers can assign any active team member or themselves within teams they lead. |

---

### UC-C-02: Search, Filter, Sort & View Cases / Notifications

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-02 |
| **Use Case Name** | Search, Filter, Sort & View Cases / Notifications |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | PostgreSQL (`cases`, `user_notification_reads`, `case_whatsapp_messages`) |
| **Description** | Retrieves authorised active, archived, or cancelled cases with server/client search, urgency/stage/KPI filters, `Next up` queue ranking, Follow-Up Radar alerts, and persistent operational notifications. |
| **Preconditions** | Actor is active (`manager` or `member`). |
| **Trigger** | Actor opens Overview KPI cards ([MemberPortal.jsx](../../../client/src/pages/MemberPortal.jsx)), Case Action Centre, notification bell ([NotificationBell.jsx](../../../client/src/components/NotificationBell.jsx)), or clicks **View more** on a case row. |
| **Main Success Flow** | 1. Frontend requests `GET /api/cases` (using `summary=1` when inspecting archived/cancelled lists) and `GET /api/notifications`.<br/>2. Backend restricts query via `scopeOf(user)`, calculates active `workloadByOfficer` (excluding `archived_at`, `cancelled_at`, `closed`), counts unmatched WhatsApp conversations/messages, and returns hydrated case summaries.<br/>3. Officer filters by KPI card (`open`, `critical`, `overdue`, `blocked`, `ready`), quick chips (`mine`, `unreadComms`, etc.), search text, estate, block, team, or owner, and switches List (`CaseTable`) / Kanban (`CaseBoard`).<br/>4. Selecting a case triggers `GET /api/cases/:id` to hydrate full revisions, events, and audit history inside the [CaseDetails.jsx](../../../client/src/features/cases/CaseDetails.jsx) overlay modal while preserving underlying list filters and scroll position.<br/>5. Marking notifications triggers `POST /api/notifications/read`. |
| **Alternative Flow** | - If `VITE_CASE_DATA=demo` is configured, [caseService.js](../../../client/src/features/cases/caseService.js) loads in-memory demo cases (`demoCases.js`); in default `api` mode there is no fallback to demo data if the API fails. |
| **Exception Flow** | - `400 invalid_input`: Invalid `archived`, `urgency`, `stage`, `ownerId`, or `ids` list.<br/>- `404 case_not_found`: Accessing an out-of-scope or non-existent case UUID. |
| **Postconditions** | Case details, readiness gaps, Follow-Up Radar explanations, and read notifications render cleanly with unsaved-work guard if closing modified modal fields. |
| **Business Rules** | General case lists (`GET /api/cases`) never hydrate raw WhatsApp message bodies or phone numbers—only aggregate unread/failed/unacknowledged counts. |

---

### UC-C-03: Edit Case Details & Reassign Officer

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-03 |
| **Use Case Name** | Edit Case Details & Reassign Officer |
| **Primary Actor** | Manager / Supervisor |
| **Supporting Actors** | PostgreSQL (`cases`, `case_events`, `case_history`, `activity`) |
| **Description** | Updates permitted case metadata (`title`, `category`, `description`, `estate`, `block`, `location`, `urgency`, `deadline`, `followUpDue`) or reassigns `owner_id` to another active officer on the same team using optimistic concurrency. |
| **Preconditions** | Actor is active `manager` leading `cases.team_id`; case is not archived, cancelled, or closed. |
| **Trigger** | Manager opens **Edit case** ([EditCaseDialog.jsx](../../../client/src/features/cases/EditCaseDialog.jsx)) or chooses a new assignee and submits with `expectedVersion`. |
| **Main Success Flow** | 1. Client submits `PATCH /api/cases/:id` (with `expectedVersion`) or `POST /api/cases/:id/assignee` (`toOfficerId`, `reason`, `expectedVersion`).<br/>2. Server locks case row `FOR UPDATE`, verifies `expectedVersion === case.version`, validates edits/team officer eligibility (`toOfficerId !== user.id` and active in team for reassignment), updates columns, and increments `version`.<br/>3. For each changed field (recording byte lengths rather than raw text for `description` in history) or reassignment, server writes `case_history`, timeline event (on reassignment), and `activity`. |
| **Alternative Flow** | - Non-consequential text edits without deadline/urgency change default reason to `'Case details updated'`. Changing `urgency`, `deadline`, or `followUpDue` requires a non-empty `reason`. |
| **Exception Flow** | - `400 restricted_field`: Attempted direct change to `stage`, `ownerId`, `teamId`, `number`, `version`, etc. via `PATCH /cases/:id`.<br/>- `403 manager_only`: Member attempts direct edit or reassignment (note: standalone member reassignment requests `POST /api/cases/:id/reassignment` return `501 not_available`).<br/>- `409 concurrent_modification`: Stale `expectedVersion`. |
| **Postconditions** | Updated case returns with `version + 1` and new audit rows. |
| **Business Rules** | Managers cannot reassign a case to themselves via `changeAssignee` (`400 self_reassign_not_allowed`); officers must belong to `kase.teamId`. |

---

### UC-C-04: Update Case Stage & Close Case

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-04 |
| **Use Case Name** | Update Case Stage & Close Case |
| **Primary Actor** | Manager / Supervisor (all transitions including `closed`); Property Officer (`open` / `in_progress` / `pending_external` / `ready_for_closure` only) |
| **Supporting Actors** | `caseRules.js` (`checkTransition`, `closureGaps`), PostgreSQL |
| **Description** | Moves an active case along workflow stages (`open`, `in_progress`, `pending_external`, `ready_for_closure`, `closed`) while enforcing blocker, checkpoint, and evidence closure gates. |
| **Preconditions** | Case is active (not archived, cancelled, or already closed). |
| **Trigger** | Actor moves card on Kanban board, selects stage in [CaseStageDialog.jsx](../../../client/src/features/cases/CaseStageDialog.jsx), or clicks **Close case** in `ReadinessTab`. |
| **Main Success Flow** | 1. Client submits `POST /api/cases/:id/stage` with `{ target, reason, expectedVersion }`.<br/>2. Backend locks case and invokes `checkTransition(kase, target, user.role)`.<br/>3. For `ready_for_closure`, `closureGaps(kase)` must be empty (zero active blockers, all closure-required evidence `verified`, all closure-required checkpoints `completed`, and zero awaiting resident WhatsApp replies `whatsappAwaitingReplyCount === 0`).<br/>4. For `closed`, caller must be `manager`, current stage must already be `ready_for_closure`, and `closureGaps` must be empty.<br/>5. Server updates `cases.stage`, increments `version`, writes `case_history` and `activity`. |
| **Alternative Flow** | - Transitioning to `pending_external` requires a non-empty `reason` stating what the case is awaiting. |
| **Exception Flow** | - `409`: Active blocker prevents leaving `pending_external`; incomplete prerequisites block `ready_for_closure` or `closed`; case is archived/cancelled.<br/>- `501 not_available`: Non-manager requests `target = 'closed'` or any user attempts to move a `closed` case. |
| **Postconditions** | Case reflects updated stage; if `closed`, subsequent direct edits to operational sub-records are blocked (`409 case_closed`), except manager archival or audit-only notes/comms if allowed. |
| **Business Rules** | Cases can never auto-close when prerequisites finish; `caseStage()` automatically computes `pending_external` whenever an active unresolved blocker exists. |

---

### UC-C-05: Cancel / Void & Reinstate Case

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-05 |
| **Use Case Name** | Cancel / Void & Reinstate Case |
| **Primary Actor** | Manager / Supervisor |
| **Supporting Actors** | `caseRules.js` (`checkCancel`, `checkReinstate`), PostgreSQL |
| **Description** | Allows managers to logically void duplicate or erroneous cases without faking closure, excluding them from active workload metrics while preserving all child records and permitting authorised reinstatement. |
| **Preconditions** | Manager leads owning team; case is neither archived nor closed. For cancellation, critical safety and statutory inspection gates must pass. |
| **Trigger** | Manager selects **Cancel / Void Case** or **Reinstate Case** from `More Actions` inside `CaseDetails.jsx`, confirms the dialog, and provides a mandatory reason. |
| **Main Success Flow** | 1. Client posts `{ reason, expectedVersion }` to `POST /api/cases/:id/cancel` (or `/reinstate`).<br/>2. `checkCancel` ensures `role === 'manager'`, no incomplete mandatory `inspection` or manager-sign-off checkpoints, and blocks cancelling `urgency = 'critical'` cases with active work, blockers, mandatory checkpoints, or uploaded/required evidence.<br/>3. Server saves `pre_cancel_stage`, sets `stage = 'cancelled'`, records `cancelled_at`, `cancelled_by`, `cancel_reason`, logs timeline event and `case_history` (`cancelled`).<br/>4. On `reinstate`, `checkReinstate` clears cancellation columns and restores `preCancelStage` (adjusted to `pending_external` if active blockers exist, or `in_progress` if closure gaps exist). |
| **Alternative Flow** | - Cancelled cases remain viewable via `GET /api/cases?archived=cancelled` and the Cancelled view filter. |
| **Exception Flow** | - `403 manager_only`: Property Officer attempts cancel/reinstate.<br/>- `409 statutory_obligation` / `critical_safety_obligation` / `case_closed` / `case_archived`: Blocked from bypassing safety checks or cancelling closed/archived cases. |
| **Postconditions** | Cancelled cases are removed from `workloadByOfficer`, `FollowUpRadar`, and active notifications while preserving every blocker, checkpoint, evidence file, note, contact, message, and audit log row. |
| **Business Rules** | Permanent deletion of entire cases is never exposed (`DELETE /api/cases/:id` answers `405`). |

---

### UC-C-06: Archive & Restore Case

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-06 |
| **Use Case Name** | Archive & Restore Case |
| **Primary Actor** | Manager / Supervisor |
| **Supporting Actors** | `caseRules.js` (`checkArchive`), [ArchiveCaseDialog.jsx](../../../client/src/features/cases/ArchiveCaseDialog.jsx) |
| **Description** | Moves completed `Closed & audited` cases out of active views into the archive with a recorded reason, and allows managers to restore them later if further audit/lookup is needed. |
| **Preconditions** | Manager leads owning team; for archiving, `caseStage === 'closed'` and `closureGaps` is empty (`checkArchive`). |
| **Trigger** | Manager triggers **Archive case** or **Restore case** from Case Actions menu. |
| **Main Success Flow** | 1. Client posts `{ reason, expectedVersion }` to `POST /api/cases/:id/archive` or `/restore`.<br/>2. Backend verifies manager role and closure completion, sets/clears `archived_at`, `archived_by`, `archive_reason`, appends timeline event, `case_history`, and `activity`. |
| **Alternative Flow** | - Managers view archived cases via `GET /api/cases?archived=archived`. |
| **Exception Flow** | - `403`: Member attempts archive/restore.<br/>- `409 archive_refused`: Case is not yet `closed`, has `cancelled` stage, pending approval, or unresolved prerequisites. |
| **Postconditions** | Archived cases become read-only until restored. |
| **Business Rules** | Archiving never replaces closing; cancelled cases stay in the Cancelled view and cannot be archived as closed. |

---

### UC-C-07: Manage Blockers

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-07 |
| **Use Case Name** | Manage Blockers (Create, Edit, Resolve, Reopen, Withdraw, Reinstate) |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | PostgreSQL (`case_blockers`, `cases`, `case_events`, `case_history`) |
| **Description** | Tracks external/internal holds (`resident`, `contractor`, `agency`, `internal`), synchronising case workflow stage automatically when blockers appear or clear. |
| **Preconditions** | Case is editable (not archived, cancelled, or closed) and in actor's scope. |
| **Trigger** | Actor opens `Blockers` tab (`BlockersTab`) to add, edit, resolve, reopen, withdraw, or reinstate a blocker. |
| **Main Success Flow** | 1. Actor calls `POST /cases/:id/blockers` (or `PATCH` `/blockers/:blockerId`, `POST` `/resolve`, `/reopen`, `/withdraw`, `/reinstate`).<br/>2. Adding or reopening an active blocker downgrades `ready_for_closure` cases to `in_progress` and computes effective display stage as `pending_external` (`Blocked`).<br/>3. Resolving (`resolutionNote` required) or withdrawing (`reason` required) recalculates remaining active blockers via `syncStageAfterBlockerChange`; if zero remain on a `pending_external` case, stage returns to `in_progress`.<br/>4. All mutations append `case_history` and `activity` entries; resolve and reopen also insert timeline entries. |
| **Alternative Flow** | - Withdrawn blockers remain visible under withdrawn filters and can be reinstated with a reason. |
| **Exception Flow** | - `409 blocker_resolved`: Resolved blockers cannot be edited or withdrawn (must be reopened first if inaccurate, preserving history). |
| **Postconditions** | `case_blockers`, `cases.stage`/`version`, and `closureReadiness` update atomically. |
| **Business Rules** | Resolved blockers preserve audit trail; withdrawals require mandatory reason. |

---

### UC-C-08: Manage Checkpoints & Follow-Up Prerequisites

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-08 |
| **Use Case Name** | Manage Checkpoints & Follow-Up Prerequisites |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | `caseRules.js` (`wouldCreateCheckpointCycle`), PostgreSQL (`case_checkpoints`) |
| **Description** | Creates and maintains ordered operational checkpoints (`inspection`, `resident`, `contractor`, `appointment`, `other`) with acyclic prerequisite links, completion tracking, and manager-protected mandatory closure rules. |
| **Preconditions** | Case is editable and in actor scope. |
| **Trigger** | Actor opens `ReadinessTab` / Follow-Up Radar action to add, edit, complete, reopen, withdraw, or reinstate a checkpoint. |
| **Main Success Flow** | 1. Actor calls `POST /checkpoints`, `PATCH /checkpoints/:checkpointId`, `POST /complete` (`{ completed, notes, reason }`), `POST /withdraw`, or `POST /reinstate`.<br/>2. Backend validates prerequisite `dependsOnId` belongs to the same case and executes `wouldCreateCheckpointCycle` BFS/chain walk before saving.<br/>3. Completing an unfinished checkpoint checks prerequisite completion (`prerequisite_incomplete`), requires `notes` for `inspection` or `requiresManager` steps, and logs a timeline + audit record.<br/>4. Reopening (`completed: false`) requires a `reason` and reverts `ready_for_closure` cases back to `in_progress` if mandatory. |
| **Alternative Flow** | - Completing/creating checkpoints can also occur inline when saving manual communication logs (`resolveCheckpointId`, `createFollowUpCheckpoint`) or confirming AI extracted actions (`POST /communications/action`). |
| **Exception Flow** | - `403 manager_only`: Member tries to sign off a `requiresManager` checkpoint, downgrade/reinstate `requiredForClosure` / `requiresManager`, or withdraw a mandatory closure checkpoint.<br/>- `409 circular_dependency` / `prerequisite_incomplete` / `has_dependents`. |
| **Postconditions** | Checkpoint state, Follow-Up Radar alerts, and closure readiness percentages recalculate immediately. |
| **Business Rules** | Officers cannot bypass closure requirements by withdrawing or downgrading mandatory checkpoints without manager authority and recorded reason. |

---

### UC-C-09: Manage Evidence, Verification & Revisions

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-09 |
| **Use Case Name** | Upload, Preview/Download, Verify/Reject, Replace & Manage Evidence Revisions |
| **Primary Actor** | Property Officer (create/upload/replace/preview) and Manager / Supervisor (verify/reject/withdraw verified) |
| **Supporting Actors** | `evidenceFiles.js` (`validateEvidenceFile`, `readMultipartFormData`), PostgreSQL (`case_evidence`, `case_evidence_files`, `case_evidence_revisions`) |
| **Description** | Registers evidence requirements, uploads validated attachments (`<= 5 MB`), serves authorised inline previews or downloads, enforces manager verification/rejection, and preserves immutable version history upon replacement. |
| **Preconditions** | Case is in scope (`GET /file` works on closed/archived cases for authorised staff; mutations require editable case). |
| **Trigger** | Actor opens `EvidenceTab` to add an evidence slot, upload/replace a file, inspect a revision, edit metadata, verify/reject, withdraw, or reinstate. |
| **Main Success Flow** | 1. Client submits JSON slot or `multipart/form-data` upload (`POST /cases/:id/evidence` or `POST /cases/:id/evidence/:evidenceId/file`).<br/>2. `validateEvidenceFile` rejects unsafe extensions (`.exe`, `.js`, `.html`, `.svg`, `.xml`, etc.), inspects binary magic bytes (`JPEG`, `PNG`, `WebP`, `PDF`) or UTF-8 script-free text (`<= 5 MB`), verifies MIME/extension parity, sanitises filename, and computes SHA-256 digest.<br/>3. Transaction writes active bytes to `case_evidence_files` and appends an immutable snapshot in `case_evidence_revisions` (`revision_number = N`), setting status to `'pending_review'`.<br/>4. Authorised staff retrieve active or `?revision=N` attachments via `GET /file` (served with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`).<br/>5. Manager calls `POST /verify` (`decision: 'verify' | 'reject'`) updating current row and active revision row; rejecting mandatory evidence reverts `ready_for_closure` to `in_progress`. |
| **Alternative Flow** | - Replacing an already `'verified'` attachment requires a mandatory `reason`, creates revision `N+1` in `'pending_review'`, reverts `ready_for_closure` if mandatory, and preserves previous verified revision bytes & decision in `case_evidence_revisions`. |
| **Exception Flow** | - `403 manager_only`: Member tries to verify/reject, amend verified metadata, downgrade mandatory requirement, or withdraw/reinstate verified/mandatory evidence.<br/>- `413 file_too_large` / `400 unsafe_file_type` / `file_mismatch`. |
| **Postconditions** | Evidence bytes and SHA-256 revision trail remain preserved; `audit()` appends verified case-history rows (`case_history`) alongside de-identified governance `activity` entries (`actionType: 'case_evidence_*'`, `details: { caseId }`), never leaking filenames, descriptions, or binary payloads into the admin feed. |
| **Business Rules** | Verified evidence cannot be silently overwritten; withdrawn item revisions (`?revision=N`) remain restricted to managers. |

---

### UC-C-10: Manage Progress Notes & Revisions

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-10 |
| **Use Case Name** | Create, Edit & Withdraw Progress Notes with Revision History |
| **Primary Actor** | Property Officer (own notes) or Manager / Supervisor (own or team notes) |
| **Supporting Actors** | PostgreSQL (`case_events`, `case_event_revisions`, `case_history`) |
| **Description** | Records structured timeline progress notes (`Manual note`), preserves revision history on edits, and allows logical withdrawal while keeping prior versions visible for audit. |
| **Preconditions** | Case is in scope (`addNote` permits closed cases; `updateNote`/`withdrawNote` require non-archived/non-cancelled/non-closed case and active note). |
| **Trigger** | Actor opens `TimelineTab`, enters a note (`text`, optional `title`/`category`), or edits/withdraws an existing note. |
| **Main Success Flow** | 1. Adding calls `POST /cases/:id/notes` (`text <= 2000`), inserting `case_events` (`kind='timeline'`, `source='Manual note'`) and initial Revision 1 in `case_event_revisions`.<br/>2. Editing calls `PATCH /cases/:id/notes/:eventId`, appending Revision `N+1` in `case_event_revisions` and updating current projection, `updated_at`, `edit_reason`, and `revision_count`.<br/>3. Withdrawing calls `POST /cases/:id/notes/:eventId/withdraw` (`reason` required), stamping `withdrawn_at`/`withdrawn_by`/`withdraw_reason`. |
| **Alternative Flow** | - Officers view all prior snapshots via expandable revision history on each note card. |
| **Exception Flow** | - `403 not_note_author`: Officer tries editing or withdrawing a note authored by another user.<br/>- `400 reason_required`: Manager edits another officer's note without supplying `reason`.<br/>- `409 note_withdrawn`: Attempting to edit an already withdrawn note. |
| **Postconditions** | Every previous note version remains intact in `case_event_revisions` without leaking note body text into `case_history` or `activity`. |
| **Business Rules** | Officers edit/withdraw only their own notes; managers can correct team notes with a mandatory reason. |

---

### UC-C-11: Manage Contacts, Consent & Phone Reveal

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-11 |
| **Use Case Name** | Manage Contacts, Documented WhatsApp Consent & Phone Reveal |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | `whatsapp.js` (`normalizeE164`, `maskPhone`), PostgreSQL (`case_contacts`, `whatsapp_conversation_routes`, `case_whatsapp_messages`) |
| **Description** | Adds, edits, deactivates, or reactivates residents, contractors, agencies, and operational contacts per case, managing documented WhatsApp opt-in/opt-out consent, phone privacy masking, and audited full-number reveal. |
| **Preconditions** | Case is editable (except `listContacts` & `revealContactPhone` which only require case read scope). |
| **Trigger** | Actor opens Contact Drawer / Add Contact in [CaseCommsWorkspace.jsx](../../../client/src/features/cases/CaseCommsWorkspace.jsx). |
| **Main Success Flow** | 1. Actor submits `POST /cases/:id/contacts` or `PATCH /cases/:id/contacts/:contactId` with `name`, `contactType` (`resident`/`contractor`/`agency`/`operational`), `phone` (+ country code -> strict E.164), `preferredChannel`, `preferredLanguage`, `consentStatus` (`unknown`/`granted`/`declined`/`opted_out`), `whatsappEligible`, and consent/opt-out notes.<br/>2. Backend enforces phone presence and `consentStatus === 'granted'` before allowing `whatsappEligible = true`, appends `case.id` to matching unmatched messages' `candidate_case_ids` when saving an active non-opted-out phone, returns masked phones (`+65 •••• 5678`) plus `sharedCaseCount` / `inboundRouting` status.<br/>3. Clicking **Reveal number** posts `POST /phone`, returning full `phoneE164` while logging `contact_phone_revealed` in `case_history` and `activity`.<br/>4. Deactivating (`POST /deactivate` + reason) sets `active = false`, `whatsapp_eligible = false`, and deactivates active inbound routes; reactivating (`POST /reactivate` + reason) keeps `whatsapp_eligible = false`. |
| **Alternative Flow** | - Contacts without phones or opted out remain usable for manual communication logs while blocked from outbound WhatsApp sending. |
| **Exception Flow** | - `400 invalid_phone` / `consent_required` / `phone_required`.<br/>- `409 duplicate_phone` (same phone already on case) or `contact_inactive` (trying to activate WhatsApp on an inactive contact). |
| **Postconditions** | Contact states persist; deactivation never deletes historical messages or events; reactivation never restores prior consent or eligibility automatically. |
| **Business Rules** | Explicit documented consent (`granted`) and validated E.164 phone are mandatory for outbound WhatsApp eligibility; full phone reveal is audited on every request. |

---

### UC-C-12: Receive, Auto-Route & Assign Unmatched Inbound WhatsApp Conversations

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-12 |
| **Use Case Name** | Receive, Automatically Route & Assign Unmatched Inbound WhatsApp Conversations |
| **Primary Actor** | External Resident / Contractor (inbound trigger) and Officer / Manager (unmatched review & rerouting) |
| **Supporting Actors** | Meta WhatsApp Cloud API, Standalone Webhook Receiver (`webhookServer.js`), `caseComms.js`, `whatsappStream.js` |
| **Description** | Verifies incoming Meta webhooks, deduplicates retries, normalizes E.164 phone numbers, automatically attaches unambiguous inbound messages (or persistent multi-case routes), quarantines genuinely ambiguous messages at conversation level, and notifies open clients live via SSE. |
| **Preconditions** | Webhook endpoints configured (`WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`). |
| **Trigger** | Resident sends WhatsApp message to business number -> Meta sends `POST /api/webhooks/whatsapp`; or officer opens Unmatched Conversations dialog or `Change routed case` in SyncAI. |
| **Main Success Flow** | 1. Meta GET verification validates `hub.verify_token` (`safeEqualStr`) and echoes `hub.challenge`. Meta POST verifies `X-Hub-Signature-256` (`timingSafeEqual` over raw bytes).<br/>2. `parseWebhookPayload` filters mismatched WABA/phone IDs and normalizes sender and business phone (`normalizeWebhookPhone`).<br/>3. `processWebhookPayload` inserts dedup key into `whatsapp_webhook_events` (`ON CONFLICT DO NOTHING`) and queries active non-closed, non-archived, non-opted-out matching contacts.<br/>4. If **1 active case** matches -> message inserts directly (`match_status = 'matched'`). If **>1 active cases** match -> checks active row in `whatsapp_conversation_routes` (`sender_phone_e164, business_phone_number_id`); if valid, auto-routes.<br/>5. PostgreSQL trigger `trg_case_whatsapp_messages_notify` emits `pg_notify('syncai_wa_sync')` -> SSE pushes `wa_sync` to authorised scoped officers without reloading.<br/>6. For unmatched conversations, `GET /api/whatsapp/unmatched` groups messages by hashed `conversationId`, allowing an officer to review pending messages and invoke `POST /api/whatsapp/unmatched/assign` to attach the batch and persist future routing, or `POST /api/cases/:id/contacts/:contactId/route` to change the designated case later. |
| **Alternative Flow** | - If 0 active cases match, system records non-archived `closed` case IDs strictly as `candidate_case_ids` in the unmatched queue rather than reopening closed cases.<br/>- Officers can dismiss irrelevant unmatched messages (`action: 'dismiss'`). |
| **Exception Flow** | - `403`: Invalid Meta HMAC signature (`webhooks/whatsapp`) or cross-team route hijack attempt (`403 route_managed_elsewhere` / `case_not_candidate`).<br/>- `409 already_assigned`: Message already attached or dismissed concurrently.<br/>- `503`: Missing webhook verify token/secret or transient DB unavailability after connect retries. |
| **Postconditions** | Inbound message persists, 24-hour customer-service window refreshes (`created_at`), unread badge increments, and `whatsapp_conversation_routes` preserves unambiguous future routing while keeping historical messages on original cases when rerouted. |
| **Business Rules** | Duplicate webhooks are idempotently ignored; multi-case phones are never arbitrarily routed to the newest case or duplicated across cases. |

---

### UC-C-13: Send Custom WhatsApp Replies, Manage Drafts, Retry & Reconcile Delivery

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-13 |
| **Use Case Name** | Send Custom WhatsApp Replies, Manage Drafts, Retry & Reconcile Delivery Status |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | Meta WhatsApp Cloud API, `whatsapp.js`, PostgreSQL (`case_whatsapp_messages`, `case_whatsapp_message_reads`, `case_whatsapp_drafts`, `case_history`, `activity`) |
| **Description** | Composes, saves/discards persistent private per-officer drafts, sends human-confirmed free-form replies through the single centrally managed company WhatsApp Business number (inside open 24h customer-service windows), records sending employee attribution (`senderLabel`, `senderRole`, `sendMethod`), maintains independent per-user unread indicators alongside shared team reply state, tracks real Meta delivery/read receipts, safely retries failed sends, manually reconciles uncertain outcomes, and supports optional overflow-menu operational acknowledgement. |
| **Preconditions** | Case editable, contact active, phone valid, `consentStatus = 'granted'`, `whatsappEligible = true`, recipient allowlisted (if `WHATSAPP_TEST_RECIPIENT_ALLOWLIST` active), Meta outbound configured, and for free-form mode an inbound matched message exists within the last 24 hours. |
| **Trigger** | Officer or Manager reviews shared case conversation, edits reply in [CaseCommsWorkspace.jsx](../../../client/src/features/cases/CaseCommsWorkspace.jsx), ticks **Confirm recipient & message** (`confirmed: true`), and clicks **Send**. |
| **Main Success Flow** | 1. Opening a thread (`markRead=true`) records reads in `case_whatsapp_message_reads` for `(message_id, user.id)` only, preserving teammates' individual unread notifications (default contact selection prefers unread or recent threads without switching away while an officer is actively drafting); an optional overflow action (`Record operational acknowledgement` -> `POST /acknowledge`) handles formal commitments or safety updates without forcing buttons on every message.<br/>2. While typing, client persists private per-user drafts via `PUT /api/cases/:id/whatsapp/drafts/:contactId` (`DELETE` discards draft); saving or deleting records a de-identified `activity` audit event (`case_whatsapp_draft_saved` / `case_whatsapp_draft_discarded`, `{ caseId, contactType }` only with zero draft text or PII). If a colleague sends a newer reply while composing, SSE updates the thread and surfaces a discreet non-destructive outdated-draft banner.<br/>3. Client and server validate messages against unresolved AI template placeholders (`findUnresolvedAiPlaceholders`, blocking tokens such as `[Recipient]`, `[Your Name]`, `[Time]`, `{{name}}` with `422 unresolved_placeholder` while allowing ordinary bracketed text such as `[URGENT]` or `[Blk 12]`). Submitting calls `POST /api/cases/:id/whatsapp/send` with `{ contactId, requestId, mode: 'freeform', body, sendMethod: 'manual' | 'ai_assisted', confirmed: true }`.<br/>4. Phase 1 transaction checks `client_request_id` idempotency, consent, opt-out, allowlist, 24h window, and inserts `status = 'sending'` with `sender_user_id`, `sender_label`, `sender_role`, and `send_method` BEFORE calling Meta.<br/>5. Phase 2 executes Meta `POST /{version}/{phoneNumberId}/messages` (outside DB transaction).<br/>6. Phase 3 records `'accepted'` + `provider_message_id` + clears caller's draft + writes audit (`whatsapp_submitted` / `case_whatsapp_submitted`), OR maps provider rejection (`131042`, `131031`, etc.)/timeout to `'failed'` / `'delivery_unknown'`; successful outbound sends clear shared `awaiting_reply` state and hide superseded resolved failure warnings while retaining audit records.<br/>7. Async Meta status webhooks advance `status` monotonically (`accepted` -> `sent` -> `delivered` -> `read` or `failed`) and push live SSE updates (`senderUserId` + `contactId` aware).<br/>8. Officers can safely retry an unresolved `'failed'` message once (`POST /retry` creating `retry_of_message_id`, also enforcing `422 unresolved_placeholder`) or reconcile `'sending'`/`'delivery_unknown'` submissions (`POST /reconcile`). |
| **Alternative Flow** | - Duplicate request with identical `requestId` (already settled) returns `200 OK` `{ deduplicated: true, message }`.<br/>- When 24h window is closed, composer allows saving drafts for preparation while blocking unsupported free-form sending (`409 window_closed`). Backend `mode: 'template'` + `GET /whatsapp/templates` remain available for future enablement while `SHOW_WHATSAPP_TEMPLATES = false` keeps template UI hidden in MVP.<br/>- Authorised Admins configure non-secret company display settings and verify Meta connectivity via [WhatsAppIntegrationCard.jsx](../../../client/src/components/WhatsAppIntegrationCard.jsx) (`GET`/`PATCH /api/admin/whatsapp/settings`, `POST /api/admin/whatsapp/verify`), while Officers/Managers view read-only status (`GET /api/whatsapp/status`). |
| **Exception Flow** | - `400 confirmation_required`: `confirmed !== true`.<br/>- `403 recipient_not_allowlisted`.<br/>- `409 window_closed` / `contact_opted_out` / `contact_inactive` / `send_outcome_uncertain` / `already_retried`.<br/>- `422 unresolved_placeholder`: message body or template variables contain unresolved AI placeholder tokens.<br/>- `503 whatsapp_not_configured` / `429 Too many WhatsApp messages` (60/10min limit). |
| **Postconditions** | Every outbound submission, employee attribution, error state, reconciliation, and acknowledgement persists permanently with no edit/delete route for sent or received WhatsApp messages; per-user unread counters, teammates' private drafts, and shared reply badges remain accurate across officers, managers, and case reassignments. |
| **Business Rules** | Delivery success is never simulated; failed or unconfirmed outbound messages never mark a conversation `'replied'`; old failures superseded by newer successful sends stop triggering active failure alarms; drafts are private to `updated_by = user.id`; failed submissions cannot be blindly retried if status is `sending` or `delivery_unknown` or if an active/successful retry already exists. |

---

### UC-C-14: Generate AI Case Brief & Communication Intelligence

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-14 |
| **Use Case Name** | Generate AI Case Brief, Reply Draft, Summary, Translation & Action Items |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | `assistant.js`, `caseComms.js` (`buildDraftContext`, `sanitizeExternalText`), Groq API (`openai/gpt-oss-120b`) |
| **Description** | Produces privacy-minimised structured Case Briefs, contextual multilingual WhatsApp reply drafts, conversation summaries, message translations, and proposed checkpoint action items requiring human confirmation before committing or sending. |
| **Preconditions** | Case is in actor scope; selected messages/events belong to the chosen case & contact (`cross_contact_context` guard). |
| **Trigger** | Actor opens `BriefTab` (`POST /brief`) or triggers `Draft context preview`, `Suggest reply`, `Improve wording`, `Make more professional`, `Make shorter`, `Draft progress update`, `Translate`, `Summarise conversation`, or `Identify follow-ups` inside the composer or collapsible Insights Drawer. |
| **Main Success Flow** | 1. Endpoint builds sanitized payload (`getBriefInput` excludes PII/notes/filenames completely; `buildDraftContext` replaces contact name with `[Recipient]`, runs `sanitizeExternalText` stripping NRIC/phone/email/block/unit/postal and flagging prompt injections, includes `activeBlockers`, `verifiedProgressNotes`, `evidenceSummary`, `priorOutboundCommitments`, and `preferredCustomerLanguage`, while capping messages at `MAX_AI_MESSAGES = 5`).<br/>2. Rate limiter allows up to `30` requests / `10 min` per user, and `POST /whatsapp/draft` respects `whatsapp_org_settings.ai_drafting_enabled` (`409 ai_drafting_disabled` when toggled off by Admin).<br/>3. `assistant.js` prompts Groq (`openai/gpt-oss-120b`) to return strict raw JSON grounded in `verifiedOperationalFacts` (e.g. `allWorkVerifiedComplete` prevents inventing unverified inspection dates or false completion claims) while treating external chat snippets as untrusted data.<br/>4. Server scans output against `CANARY` & `redact()`, returning `aiSource: 'groq'`, `fallbackReason: null`, and transparency preview (`fieldsIncluded`, `exclusionsEnforced`, `piiMaskCount`); UI attributes Groq briefs distinctly (`cases.brief.noticeAi`) from deterministic fallback briefs (`cases.brief.notice`).<br/>5. On the client, `resolveLocalWhatsAppPlaceholders` safely fills known `[Recipient]`, `[Case Number]`, and `[Your Name]` tokens locally without sending PII to Groq while leaving custom slots flagged for review, the collapsible Insights drawer moves focus inside on open and restores focus to the trigger on close, empty follow-up analyses display explicit feedback (`cases.wa.noFollowUpsFound`), and officers edit AI replies directly inside the SyncAI composer (`sendMethod = 'ai_assisted'` when sent; nothing auto-sent) or approve extracted follow-ups (`POST /api/cases/:id/communications/action`). |
| **Alternative Flow** | - If `GROQ_API_KEY` is missing, rate-limited, times out (`20s`), or returns unparseable/canary output, endpoints (`brief`, `draft`, `summarize`, `translate`, `analyze`) return `200 OK` with deterministic rule-based output (`aiSource: 'deterministic_fallback'`) and explanatory `fallbackReason`. |
| **Exception Flow** | - `400 unsafe_input` / `unsafe_instruction`: Direct officer prompt injection in instruction/draft/translation text.<br/>- `403 cross_contact_context`: Mixed contacts in `selectedMessageIds`.<br/>- `429`: Per-user AI rate limit exceeded. |
| **Postconditions** | Suggested replies stay local in the composer (or persisted draft) until human confirmation; approved extracted actions insert non-mandatory checkpoints with `case_history` attribution. |
| **Business Rules** | Human review is always required before sending messages or creating operational records; other contacts' threads, private notes, and NRIC/addresses are never shared with Groq. |

---

### UC-C-15: Record, Correct & Void Manual Communication Logs & View History

| Field | Specification |
| :--- | :--- |
| **Use Case ID** | UC-C-15 |
| **Use Case Name** | Record, Correct & Void Manual Communication Logs & View Immutable Case History |
| **Primary Actor** | Property Officer or Manager / Supervisor |
| **Supporting Actors** | PostgreSQL (`case_events`, `case_event_revisions`, `case_checkpoints`, `case_history`, `activity`) |
| **Description** | Logs non-API interactions (`Phone`, `Email`, `SMS`, `In person`, `WhatsApp (manual)`, `Teams (manual)`, `Telegram (manual)`), optionally updates checkpoints, supports traceable revisions/voiding clearly distinct from API WhatsApp threads, and exposes immutable audit history. |
| **Preconditions** | Case is in scope (`logCommunication` permits closed cases; edit/void requires active unclosed case and author/manager rights). |
| **Trigger** | Actor opens `Activity Log` tab in `CaseCommsWorkspace.jsx` to log, edit, or void a call/email record, or opens `HistoryTab` (`case.history`) via `GET /api/cases/:id`. |
| **Main Success Flow** | 1. Logging posts `POST /api/cases/:id/communications`, inserting `case_events` (`kind='communication'`) and Revision 1 in `case_event_revisions`, optionally resolving `resolveCheckpointId` or creating a follow-up checkpoint.<br/>2. Correcting posts `PATCH /api/cases/:id/communications/:eventId` with mandatory `reason`, appending Revision `N+1` in `case_event_revisions`.<br/>3. Voiding posts `POST .../void` with mandatory `reason`, stamping `withdrawn_at` while preserving the record and prior revisions.<br/>4. `HistoryTab` displays read-only `case_history` returned with `GET /api/cases/:id`. |
| **Alternative Flow** | - Managers can correct or void manual communication logs created by any officer in their team. |
| **Exception Flow** | - `403 not_comm_author`: Officer attempts editing/voiding another officer's log.<br/>- `403 manager_only`: Officer tries completing a manager-only checkpoint via `resolveCheckpointId`.<br/>- `409 communication_voided` / `already_voided`.<br/>- `404` / `405`: No endpoint exists to edit or delete `case_history` (`DELETE /api/cases/:id/history` returns `404`). |
| **Postconditions** | All original versions, edits, voids, reasons, and history snapshots persist permanently. |
| **Business Rules** | Manual logs are strictly stored in `case_events` separate from Meta `case_whatsapp_messages`; audit rows never expose PII or message contents (`after: 'event <id>'`). |

---

## 4. Summary of Category C Operational Business Rules

1. **SQL Team & Ownership Isolation (`scopeOf`):** Managers access only teams where `team_memberships.kind = 'manager'`; Members access only cases where they are `owner_id` inside their assigned team; Admins receive `403` everywhere in Category C. Every case query joins `cases` against user scope (`404 case_not_found` for out-of-scope IDs).
2. **Manager-Exclusive Authority:** Updating case details (`PATCH /cases/:id`), reassigning owners, closing cases (`stage = 'closed'`), cancelling/reinstating, archiving/restoring, modifying mandatory or sign-off checkpoints, verifying/rejecting/amending/withdrawing verified evidence, and amending/withdrawing another officer's note require active `role = 'manager'`.
3. **Critical Safety & Statutory Cancellation Gates:** `checkCancel` forbids cancelling archived/closed cases, cases with pending approval requests, cases with incomplete mandatory inspection or manager sign-off checkpoints (`409 statutory_obligation`), and `urgency = 'critical'` cases with active work, blockers, mandatory checkpoints, or uploaded/required evidence (`409 critical_safety_obligation`).
4. **Closure Prerequisites (`closureGaps`) & Automatic Stage Regression:** `ready_for_closure` and `closed` require zero active blockers, every closure-required checkpoint completed, every closure-required evidence item `verified`, and zero unmatched/unreplied inbound WhatsApp threads awaiting response (`whatsappAwaitingReplyCount === 0`). Adding an active blocker, reopening a resolved blocker, reopening a completed mandatory checkpoint, reinstating unverified mandatory evidence, adding new mandatory work/evidence, or replacing/rejecting mandatory verified evidence automatically regresses `ready_for_closure` cases back to `in_progress`.
5. **WhatsApp Consent, Opt-Out & Deactivation Invariants:** Outbound WhatsApp requires an active case, `contact.active === true`, `phoneE164 !== null`, `consentStatus === 'granted'`, `!optedOutAt`, `whatsappEligible === true`, and (when set) inclusion in `WHATSAPP_TEST_RECIPIENT_ALLOWLIST`. Reactivating a contact restores `active = true` **only** and leaves `whatsapp_eligible = false` without altering prior `opted_out_at`.
6. **Customer-Initiated 24-Hour Messaging Window & Idempotency:** Free-form outbound replies require a matched inbound message from that contact within the last `24 hours` (`86,400,000 ms`). Outbound sends and retries enforce `confirmed === true` and `client_request_id` deduplication, disallow retrying `'sending'`, `'delivery_unknown'`, or already-retried messages (`409`), and never permit editing or deleting transmitted WhatsApp messages.
7. **Immutable Auditability:** `case_history` uses `ON DELETE RESTRICT` against `cases`; no HTTP route updates or deletes `case_history` or `activity` rows; every operational mutation and its audit record commit or roll back inside a single PostgreSQL transaction.
8. **Cross-Category Duty Visibility & Accurate Stage UI:** `GET /api/cases` and `GET /api/cases/:id` hydrate read-only `linkedDuties` from Category B's `duties` and `duty_assignments` tables (`integrations.tasksApi = true`) using manager-vs-member RBAC scoping and navigate directly to `My Plan` (`syncai:open-plan`). Open cases with cleared requirements display `"No closure items pending"` prior to manager `ready_for_closure` transition, closed cases suppress active SLA countdowns and readiness pills, and Team Member views omit unavailable reassignment request controls (`approvalsApi: false`).
