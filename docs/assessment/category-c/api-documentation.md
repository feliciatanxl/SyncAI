# Category C — Operations Command & Case Action Centre: API Documentation

**Student:** Tan Xiu Li Felicia  
**Category:** Category C — Operations Command & Case Action Centre  
**Baseline & Deployment Status:** `origin/main` (`f156e7c`, PR #40) + Railway full-stack preparation on `feature/railway-fullstack-deployment`  
**Machine-Readable Specification:** [openapi.yaml](./openapi.yaml)

---

## 1. API Overview

### 1.1 Architecture & Base Path

SyncAI exposes a RESTful JSON API built on Node.js 22 and Express 5 under the `/api` prefix ([server/src/app.js](../../../server/src/app.js)). In production (`syncai-frontend` Caddy container), browser requests hit same-origin `/api/*` and are reverse-proxied over Railway private networking with buffering disabled (`flush_interval -1`); locally, Vite forwards `/api/*` to `http://localhost:3000`. File uploads use `multipart/form-data` ([evidenceFiles.js](../../../server/src/evidenceFiles.js)), attachment downloads stream verified binary payloads (`GET /api/cases/:id/evidence/:evidenceId/file`), real-time WhatsApp synchronisation streams Server-Sent Events (`GET /api/whatsapp/stream`), and Meta webhook verification returns `text/plain`.

**Key Implementation References:** [`app.js`](../../../server/src/app.js), [`cases.js`](../../../server/src/cases.js), [`caseRules.js`](../../../server/src/caseRules.js), [`caseComms.js`](../../../server/src/caseComms.js), [`evidenceFiles.js`](../../../server/src/evidenceFiles.js), [`whatsapp.js`](../../../server/src/whatsapp.js), [`whatsappWebhook.js`](../../../server/src/whatsappWebhook.js), [`whatsappStream.js`](../../../server/src/whatsappStream.js), [`webhookServer.js`](../../../server/src/webhookServer.js), [`assistant.js`](../../../server/src/assistant.js), [`guardrails.js`](../../../server/src/guardrails.js), and [`CaseActionCentre.jsx`](../../../client/src/features/cases/CaseActionCentre.jsx).

### 1.2 Authentication, RBAC & Team Scoping

- **Entra ID Bearer JWT:** Every operational endpoint requires `Authorization: Bearer <token>`. The middleware in [auth.js](../../../server/src/auth.js) verifies the token's `RS256` signature against Microsoft's common JWKS keys, enforces `ALLOWED_TENANT_IDS` (if configured), validates the `v2.0` issuer and `api://<ENTRA_CLIENT_ID>` audience, and resolves the persisted account via `(tenant_id, object_id)`.
- **Role & Scope Enforcement (`scopeOf`):**
  - Only `status = 'active'` users with `role IN ('manager', 'member')` may access `/api/cases*`, `/api/whatsapp/stream`, `/api/whatsapp/unmatched*`, and `/api/notifications*`.
  - **Administrators (`admin`)** are allowed on `GET /api/whatsapp/status` (read-only) and organisation WhatsApp integration settings (`GET`/`PATCH /api/admin/whatsapp/settings`, `POST /api/admin/whatsapp/verify`), while still rejected with `403 Forbidden` on all case, conversation, stream, unmatched-queue, and notification routes. Pending and disabled accounts are rejected everywhere.
  - **Managers (`manager`)** see cases within teams where they hold `team_memberships.kind = 'manager'`.
  - **Team Members (`member`)** see only cases inside their team where `cases.owner_id = user.id`. Out-of-scope IDs answer `404 Not Found` (`case_not_found`) so hidden cases cannot be enumerated.

### 1.3 Content Types, Limits & Error Format

- **Security Headers:** All responses set `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
- **Body Limits:** `application/json` requests allow up to `100 KB`; multipart evidence uploads allow up to `5 MB` file payloads (`5 MB + 256 KB` total multipart overhead). Non-JSON writes outside evidence upload routes return `415 Unsupported Media Type`.
- **Rate Limiting:** Global limit of `300` requests per `15 min` per IP on `/api`; tighter user-scoped limits of `30` requests per `10 min` on `/whatsapp/draft`, `/summarize`, `/translate`, and `/communications/analyze`, and `60` requests per `10 min` on `/whatsapp/send` and `/whatsapp/messages/:messageId/retry`.
- **Standard Error Payload:** `{ "message": "Human-readable explanation.", "code": "machine_error_code" }` (plus extra metadata where applicable).

---

## 2. Endpoint Catalogue (64 Paths / 71 Operations)

| Group | Method & Path | Role / Scope | Status | Summary |
| :--- | :--- | :--- | :--- | :--- |
| **1. Cases Read/Create** | `GET /api/cases` | Manager / Member | Implemented | List scoped cases (`summary=1`, `archived`, filters) + workload KPIs |
| | `POST /api/cases` | Manager / Member | Implemented | Create case (`201`, or `200` on duplicate `requestId`) |
| | `GET /api/cases/:id` | Manager / Member | Implemented | Retrieve full case details, revisions & `case_history` |
| **2. Case Lifecycle** | `PATCH /api/cases/:id` | Manager | Implemented | Edit case fields with optimistic `expectedVersion` |
| | `POST /api/cases/:id/archive` | Manager | Implemented | Archive a `closed` case with mandatory reason |
| | `POST /api/cases/:id/restore` | Manager | Implemented | Restore an archived case |
| | `POST /api/cases/:id/cancel` | Manager | Implemented | Cancel/void non-critical eligible case with reason |
| | `POST /api/cases/:id/reinstate` | Manager | Implemented | Reinstate a cancelled case to computed stage |
| **3. Assignment & Stage** | `POST /api/cases/:id/assignee` | Manager | Implemented | Reassign case to another active team officer |
| | `POST /api/cases/:id/stage` | Manager / Member | Implemented (`501` subset) | Advance workflow stage (`closed` is Manager-only; closed reopen / member closure request -> `501`) |
| | `POST /api/cases/:id/request/decision` | Manager / Member | **`501` Planned** | Approve/reject workflow request (`not_available`) |
| | `POST /api/cases/:id/reassignment` | Manager / Member | **`501` Planned** | Member reassignment request (`not_available`) |
| **4. Blockers** | `POST /api/cases/:id/blockers` | Manager / Member | Implemented | Create active blocker (auto-holds `ready_for_closure`) |
| | `PATCH /api/cases/:id/blockers/:blockerId` | Manager / Member | Implemented | Edit unresolved blocker fields |
| | `POST /api/cases/:id/blockers/:blockerId/resolve` | Manager / Member | Implemented | Resolve blocker & re-evaluate stage |
| | `POST /api/cases/:id/blockers/:blockerId/reopen` | Manager / Member | Implemented | Reopen resolved blocker with reason |
| | `POST /api/cases/:id/blockers/:blockerId/withdraw` | Manager / Member | Implemented | Logically withdraw unresolved blocker |
| | `POST /api/cases/:id/blockers/:blockerId/reinstate` | Manager / Member | Implemented | Reinstate withdrawn blocker |
| **5. Checkpoints** | `POST /api/cases/:id/checkpoints` | Manager / Member | Implemented | Add operational checkpoint & optional dependency |
| | `PATCH /api/cases/:id/checkpoints/:checkpointId` | Manager / Member* | Implemented | Edit checkpoint (*Manager required to relax mandatory/sign-off flags) |
| | `POST /api/cases/:id/checkpoints/:checkpointId/complete` | Manager / Member* | Implemented | Complete or reopen checkpoint (*Manager if `requiresManager`) |
| | `POST /api/cases/:id/checkpoints/:checkpointId/withdraw` | Manager / Member* | Implemented | Withdraw checkpoint (*Manager if `requiredForClosure`) |
| | `POST /api/cases/:id/checkpoints/:checkpointId/reinstate` | Manager / Member* | Implemented | Reinstate withdrawn checkpoint (*Manager if mandatory/sign-off) |
| **6. Evidence** | `POST /api/cases/:id/evidence` | Manager / Member | Implemented | Create evidence requirement slot or upload multipart attachment |
| | `PATCH /api/cases/:id/evidence/:evidenceId` | Manager / Member* | Implemented | Edit metadata (*Manager + reason if verified or relaxing mandatory) |
| | `POST /api/cases/:id/evidence/:evidenceId/file` | Manager / Member | Implemented | Upload/replace file creating a new `case_evidence_revisions` row |
| | `GET /api/cases/:id/evidence/:evidenceId/file` | Manager / Member* | Implemented | Download or inline-preview current or `?revision=N` bytes |
| | `POST /api/cases/:id/evidence/:evidenceId/verify` | Manager | Implemented | Verify or reject uploaded evidence revision |
| | `POST /api/cases/:id/evidence/:evidenceId/withdraw` | Manager / Member* | Implemented | Withdraw evidence (*Manager if verified or mandatory) |
| | `POST /api/cases/:id/evidence/:evidenceId/reinstate` | Manager / Member* | Implemented | Reinstate withdrawn evidence (*Manager if verified or mandatory) |
| **7. Progress Notes** | `POST /api/cases/:id/notes` | Manager / Member | Implemented | Add progress note & Revision 1 snapshot |
| | `PATCH /api/cases/:id/notes/:eventId` | Author / Manager | Implemented | Edit note creating Revision `N+1` (Manager needs reason for others) |
| | `POST /api/cases/:id/notes/:eventId/withdraw` | Author / Manager | Implemented | Logically withdraw manual note |
| **8. Manual Comms** | `POST /api/cases/:id/communications` | Manager / Member | Implemented | Record Phone/Email/In-person communication + Revision 1 |
| | `PATCH /api/cases/:id/communications/:eventId` | Author / Manager | Implemented | Correct manual log with mandatory reason -> Revision `N+1` |
| | `POST /api/cases/:id/communications/:eventId/void` | Author / Manager | Implemented | Logically void manual log with reason |
| **9. Contacts** | `GET /api/cases/:id/contacts` | Manager / Member | Implemented | List contacts with masked phones, 24h windows & routing state |
| | `POST /api/cases/:id/contacts` | Manager / Member | Implemented | Add contact, E.164 phone, consent & eligibility |
| | `PATCH /api/cases/:id/contacts/:contactId` | Manager / Member | Implemented | Edit contact details, consent & opt-out |
| | `POST /api/cases/:id/contacts/:contactId/phone` | Manager / Member | Implemented | Reveal unmasked `phoneE164` and record privacy audit |
| | `POST /api/cases/:id/contacts/:contactId/deactivate` | Manager / Member | Implemented | Soft-deactivate contact & disable active inbound routes |
| | `POST /api/cases/:id/contacts/:contactId/reactivate` | Manager / Member | Implemented | Reactivate contact without auto-granting WhatsApp eligibility |
| **10. WhatsApp Comms & Settings** | `GET /api/whatsapp/status` | Admin / Manager / Member | Implemented | Retrieve non-secret company WhatsApp connection & sync status |
| | `GET /api/admin/whatsapp/settings` | Admin | Implemented | Retrieve non-secret organisation WhatsApp settings |
| | `PATCH /api/admin/whatsapp/settings` | Admin | Implemented | Update organisation display info & AI/reply policy toggles |
| | `POST /api/admin/whatsapp/verify` | Admin | Implemented | Run live Meta Cloud API connection check (stores non-secret result) |
| | `GET /api/whatsapp/stream` | Manager / Member | Implemented | Subscribe to scoped SSE live updates (`wa_sync` events) |
| | `GET /api/cases/:id/whatsapp/messages` | Manager / Member | Implemented | Fetch paginated messages with employee attribution & per-user `markRead=true` |
| | `GET /api/cases/:id/whatsapp/drafts` | Manager / Member | Implemented | List current employee's private saved drafts on this case |
| | `PUT /api/cases/:id/whatsapp/drafts/:contactId` | Manager / Member | Implemented | Save/upsert unsent composer draft |
| | `DELETE /api/cases/:id/whatsapp/drafts/:contactId` | Manager / Member | Implemented | Discard saved draft |
| | `GET /api/cases/:id/whatsapp/templates` | Manager / Member | Implemented** | Fetch Meta APPROVED templates (**UI hidden in MVP via `SHOW_WHATSAPP_TEMPLATES = false`) |
| | `POST /api/cases/:id/whatsapp/send` | Manager / Member | Implemented | Send confirmed WhatsApp message (`manual` / `ai_assisted` attribution) via Meta Cloud API |
| | `POST /api/cases/:id/whatsapp/messages/:messageId/retry` | Manager / Member | Implemented | Safely retry an unresolved failed outbound message (`retry_of_message_id`) |
| | `POST /api/cases/:id/whatsapp/messages/:messageId/reconcile` | Manager / Member | Implemented | Manually resolve `sending` / `delivery_unknown` status |
| | `POST /api/cases/:id/whatsapp/messages/:messageId/acknowledge` | Manager / Member | Implemented | Optional operational acknowledgement via overflow menu |
| **11. Routing & Unmatched** | `GET /api/whatsapp/unmatched` | Manager / Member | Implemented | List unmatched inbound WhatsApp grouped by conversation + flat list |
| | `POST /api/whatsapp/unmatched/assign` | Manager / Member | Implemented | Batch-assign or dismiss an unmatched conversation & persist route |
| | `POST /api/whatsapp/unmatched/:messageId/assign` | Manager / Member | Implemented | Assign/dismiss a single unmatched message & optionally persist route |
| | `POST /api/cases/:id/contacts/:contactId/route` | Manager / Member | Implemented | Explicitly set or change persistent inbound route for contact |
| **12. AI Intelligence** | `POST /api/cases/:id/brief` | Manager / Member | Implemented | Generate non-PII AI Case Brief + recommendations |
| | `POST /api/cases/:id/whatsapp/draft-context` | Manager / Member | Implemented | Preview minimised PII-safe payload shared with Groq |
| | `POST /api/cases/:id/whatsapp/draft` | Manager / Member | Implemented | Generate/improve/make-professional/shorten/translate editable WhatsApp reply draft |
| | `POST /api/cases/:id/whatsapp/summarize` | Manager / Member | Implemented | Summarise recipient-scoped conversation (`asking`, `commitments`, etc.) |
| | `POST /api/cases/:id/whatsapp/translate` | Manager / Member | Implemented | Translate WhatsApp message or text (`en`, `zh`, `ms`, `ta`) |
| | `POST /api/cases/:id/communications/analyze` | Manager / Member | Implemented | Extract reviewable follow-up actions from selected communications |
| | `POST /api/cases/:id/communications/action` | Manager / Member | Implemented | Save human-confirmed extracted action as a case checkpoint |
| **13. Notifications** | `GET /api/notifications` | Manager / Member | Implemented | Generate dynamic sorted SLA, blocker, checkpoint, evidence & WA alerts |
| | `POST /api/notifications/read` | Manager / Member | Implemented | Persist acknowledged notification IDs |
| **14. Public Webhooks** | `GET /api/webhooks/whatsapp` | Public (Verify Token) | Implemented | Respond to Meta webhook hub verification challenge (`text/plain`) |
| | `POST /api/webhooks/whatsapp` | Public (HMAC-SHA256) | Implemented | Ingest inbound Meta messages & monotonic delivery statuses |

*(Note: The standalone webhook service [webhookServer.js](../../../server/src/webhookServer.js) also exposes `GET /health` read-only outside Entra ID auth for Railway health probes.)*

---

## 3. Detailed Endpoint Specifications

### 3.1 Case Creation & Retrieval

#### `GET /api/cases`
- **Auth & Role:** Bearer JWT; active `manager` or `member` (`403` for `admin`, `pending`, `disabled`).
- **Query Parameters:** `summary` (`1` or `true`), `archived` (`active` | `archived` | `cancelled` | `all`), `q` (max 120 chars), `estate` (max 80), `block` (max 80), `urgency` (`critical`|`high`|`medium`|`low`), `stage` (`open`|`in_progress`|`pending_external`|`ready_for_closure`|`closed`|`cancelled`), `ownerId` (UUID), `teamId` (UUID), `unreadComms` (`1` or `true`).
- **Success Response (`200 OK`):** Returns `{ cases, archivedCount, cancelledCount, workloadByOfficer, unmatchedWhatsappCount, unmatchedConversationCount, whatsappStatus, officers, managedOfficerIds, reassignableOfficers, teams, categories, integrations }`.

```json
{
  "cases": [
    {
      "id": "9a1f2b3c-0001-4000-8000-000000000101",
      "number": "CAS-2026-0042",
      "title": "Basement pump leakage at Blk 412",
      "stage": "in_progress",
      "urgency": "high",
      "estate": "Ang Mo Kio North",
      "block": "412",
      "unit": "#01-12",
      "version": 3,
      "whatsappUnreadCount": 1
    }
  ],
  "archivedCount": 2,
  "cancelledCount": 1,
  "unmatchedConversationCount": 1,
  "integrations": { "tasksApi": false, "approvalsApi": false, "rippleApi": false }
}
```
- **Errors:** `400` (`invalid_input`), `401`, `403`, `503` (case store missing).

#### `POST /api/cases`
- **Auth & Role:** Active `manager` (any active team officer in managed team) or `member` (own team + self as `ownerId`).
- **Request Body & Validation:** `title` (1–200), `category` (`Inspection`, `Maintenance`, `Resident Feedback`, `Contractor`, `Admin`, `Cleaning`, `Horticulture`), `urgency` (`critical`, `high`, `medium`, `low`), `description` (1–2000), `estate` (1–80), `block` (optional, <=80), `location` (1–120), `deadline` (ISO timestamp within +/-5y), `followUpDue` (optional ISO), `teamId` (UUID), `ownerId` (UUID), `requestId` (optional UUID for idempotency).
- **Example Request:**
```json
{
  "title": "Lift lobby handrail loose at Blk 418",
  "category": "Maintenance",
  "urgency": "high",
  "description": "Reported loose stainless bolt outside Lift B.",
  "estate": "Ang Mo Kio North",
  "block": "418",
  "location": "Lift Lobby B",
  "deadline": "2026-12-23T09:00:00.000Z",
  "teamId": "11111111-1111-4111-8111-111111111111",
  "ownerId": "22222222-2222-4222-8222-222222222222",
  "requestId": "33333333-3333-4333-8333-333333333333"
}
```
- **Responses:** `201 Created` (hydrated case DTO) or `200 OK` (if matching `client_request_id` already created by caller). **Errors:** `400` (`invalid_input`, `officer_not_allowed`), `403` (`team_not_allowed`), `401`, `503`.

#### `GET /api/cases/:id`
- **Auth & Role:** Active `manager` or `member` scoped to `:id` (valid UUID).
- **Responses:** `200 OK` (fully hydrated case including `blockers`, `checkpoints`, `evidence` + `revisions`, `timeline` + `revisions`, `communications` + `revisions`, `history`, `whatsappUnreadCount`/`whatsappAlertCount`, `pendingRequest: null`), `404` (`case_not_found`).

---

### 3.2 Case Editing & Lifecycle Management

All mutations in this group require **`role === 'manager'`** (`403 manager_only`), valid `expectedVersion` optimistic lock (`409 concurrent_modification` on mismatch), and increment `cases.version`.

- **`PATCH /api/cases/:id`**: Updates one or more of `title`, `category`, `description`, `estate`, `block`, `location`, `urgency`, `deadline`, `followUpDue`. Rejects `id`, `number`, `stage`, `ownerId`, `teamId`, `archivedAt`, `fictional`, `version` (`400 restricted_field`). Requires non-empty `reason` (max 500) whenever `urgency`, `deadline`, or `followUpDue` changes (`400 reason_required`). Returns `200 OK` (hydrated case).
- **`POST /api/cases/:id/archive`**: Body `{ "reason": "...", "expectedVersion": 4 }`. Requires `caseStage === 'closed'` with zero `closureGaps` (`409 archive_refused` if incomplete, `cancelled`, or already archived). Returns `200 OK`.
- **`POST /api/cases/:id/restore`**: Body `{ "reason": "...", "expectedVersion": 5 }`. Clears archive columns on an archived case (`409 not_archived` otherwise). Returns `200 OK`.
- **`POST /api/cases/:id/cancel`**: Body `{ "reason": "Duplicate of CAS-2026-0041", "expectedVersion": 2 }`. Enforces `checkCancel()`: rejects closed/archived cases, incomplete mandatory inspection/manager checkpoints (`409 statutory_obligation`), and critical-urgency cases with non-`open` stage, active blockers, closure checkpoints, or evidence (`409 critical_safety_obligation`). Returns `200 OK`.
- **`POST /api/cases/:id/reinstate`**: Body `{ "reason": "Resident confirmed new fault location", "expectedVersion": 3 }`. Restores cancelled case (`409 not_cancelled` / `case_archived`), setting stage from `pre_cancel_stage` (or `pending_external` if active blockers remain). Returns `200 OK`.

---

### 3.3 Case Assignment, Workflow & `501` Stubs

- **`POST /api/cases/:id/assignee`**: Manager-only (`403` for members). Body `{ "toOfficerId": "uuid", "reason": "Workload rebalance", "expectedVersion": 3 }`. Prohibits assigning to caller (`400 self_reassign_not_allowed`), same owner (`400 same_officer`), or outside team (`400 officer_not_allowed`). Returns `200 OK`.
- **`POST /api/cases/:id/stage`**: Manager or Member (scoped). Body `{ "target": "ready_for_closure", "reason": "...", "expectedVersion": 4 }`.
  - Valid `target`: `open`, `in_progress`, `pending_external`, `ready_for_closure`, `closed`.
  - Moving to `pending_external` requires `reason` (`400 reason_required`).
  - Moving to `ready_for_closure` requires `closureGaps === []` (`409 transition_refused`).
  - Moving to `closed` requires `role === 'manager'`, current stage `'ready_for_closure'`, and empty `closureGaps`.
  - **`501 Not Implemented`:** Returned when non-manager posts `target: 'closed'` (`"Closure requests to a manager are not available yet."`) or any role posts against a `'closed'` case (`"Reopening a closed case is not available yet."`).
- **`POST /api/cases/:id/request/decision`** (*`501 Not Implemented`*): Returns `501 { "message": "Deciding case requests is not available yet.", "code": "not_available" }`.
- **`POST /api/cases/:id/reassignment`** (*`501 Not Implemented`*): Returns `501 { "message": "Reassigning cases is not available yet.", "code": "not_available" }`.

---

### 3.4 Blocker Management

All require active editable case (`409 case_archived`/`case_cancelled`/`case_closed`) and scoped `manager`/`member`:
- **`POST /api/cases/:id/blockers`** (`201 Created`): `{ title (1..200), responsibleParty (0..120), partyType ('resident'|'contractor'|'agency'|'internal'), due (ISO optional), suggestedAction (0..500) }`. Automatically moves `ready_for_closure` cases to `in_progress` (rendered stage becomes `pending_external`).
- **`PATCH /api/cases/:id/blockers/:blockerId`** (`200 OK`): Updates unresolved blocker fields (`409 blocker_resolved` if resolved).
- **`POST /api/cases/:id/blockers/:blockerId/resolve`** (`200 OK`): `{ resolutionNote (1..500) }`. Recomputes active blockers and transitions `pending_external` -> `in_progress` when zero remain.
- **`POST /api/cases/:id/blockers/:blockerId/reopen`** (`200 OK`): `{ reason (1..500) }`. Reopens resolved blocker (`409 blocker_active` if unresolved).
- **`POST /api/cases/:id/blockers/:blockerId/withdraw`** (`200 OK`): `{ reason (1..500) }`. Only active blockers (`409 blocker_resolved` if resolved). Recalculates stage if last active blocker withdrawn.
- **`POST /api/cases/:id/blockers/:blockerId/reinstate`** (`200 OK`): `{ reason (1..500) }`. Restores withdrawn blocker (`404` if not withdrawn).

---

### 3.5 Checkpoint Management

- **`POST /api/cases/:id/checkpoints`** (`201 Created`): `{ kind ('inspection'|'resident'|'contractor'|'appointment'|'other'), title (1..200), responsibleParty (0..120), due (optional), requiredForClosure (bool, default true), requiresManager (bool, default false), dependsOnId (optional UUID in same case) }`.
- **`PATCH /api/cases/:id/checkpoints/:checkpointId`** (`200 OK`): Allows changing fields; checks dependency cycle (`409 circular_dependency`). **Manager required** (`403 manager_only`) + `reason` (`400`) to set `requiredForClosure: false` on a mandatory checkpoint; Manager required to alter `requiresManager`.
- **`POST /api/cases/:id/checkpoints/:checkpointId/complete`** (`200 OK`): `{ completed (bool, default true), notes (0..500), reason (0..500) }`. Checks `requiresManager` (`403`), incomplete prerequisite (`409 prerequisite_incomplete`), and requires `notes` for `inspection` or `requiresManager` completion (`400 notes_required`). Setting `completed: false` requires `reason`/`notes` and reverts mandatory `ready_for_closure` cases to `in_progress`.
- **`POST /api/cases/:id/checkpoints/:checkpointId/withdraw`** (`200 OK`): `{ reason (1..500) }`. Rejects members for `requiredForClosure` (`403`) and rejects withdrawing a checkpoint depended on by another active item (`409 has_dependents`).
- **`POST /api/cases/:id/checkpoints/:checkpointId/reinstate`** (`200 OK`): `{ reason (1..500) }`. Manager-only if `requiredForClosure || requiresManager` (`403`).

---

### 3.6 Evidence & File Management

- **`POST /api/cases/:id/evidence`** (`201 Created`): Accepts either `application/json` (to add an `'awaiting upload'` requirement slot, rejecting simulated non-`missing` statuses with `400 file_required`) OR `multipart/form-data` with binary `file` + `title` + `type` (`Photo`, `Document`, `Report`, `Inspection Report`, `Completion Record`, `Resident Acknowledgement`) + `description` + `requiredForClosure`. `validateEvidenceFile` verifies JPEG/PNG/WebP/PDF magic bytes or safe UTF-8 text <= `5 MB` (`413`, `400 unsafe_file_type` / `file_mismatch`).
- **`PATCH /api/cases/:id/evidence/:evidenceId`** (`200 OK`): Updates `title`, `description`, `type`, `requiredForClosure`. Requires Manager + `reason` if `status === 'verified'` or downgrading `requiredForClosure`.
- **`POST /api/cases/:id/evidence/:evidenceId/file`** (`200 OK`): `multipart/form-data` upload/replacement. Replacing `'verified'` evidence requires `reason` (`400 reason_required`), preserves prior bytes in `case_evidence_revisions`, increments `current_revision`, resets status to `'pending_review'`, and reverts `ready_for_closure` if mandatory.
- **`GET /api/cases/:id/evidence/:evidenceId/file`** (`200 OK` binary stream): Optional query `revision` (`>= 1`) and `disposition` (`inline` or default `attachment`). Withdrawn evidence revisions are restricted to `manager` (`404` otherwise). Sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`.
- **`POST /api/cases/:id/evidence/:evidenceId/verify`** (`200 OK`, Manager-only): `{ decision: 'verify' | 'reject', reason }`. Mandatory `reason` on reject; requires uploaded file (`409 file_missing`).
- **`POST /api/cases/:id/evidence/:evidenceId/withdraw` & `/reinstate`** (`200 OK`): `{ reason (1..500) }`. Manager-only if `verified` or `requiredForClosure` (`403`).

---

### 3.7 Progress Notes

- **`POST /api/cases/:id/notes`** (`200 OK`, allowed on closed cases): `{ text (1..2000), title (0..160), category (0..60) }`. Creates event + Revision 1.
- **`PATCH /api/cases/:id/notes/:eventId`** (`200 OK`, active case): `{ text (1..2000), title, category, reason }`. Only author (`member`) or any team `manager` (`403 not_note_author`). Managers editing another officer's note must provide `reason` (`400 reason_required`). Rejects withdrawn notes (`409 note_withdrawn`). Appends revision snapshot.
- **`POST /api/cases/:id/notes/:eventId/withdraw`** (`200 OK`): `{ reason (1..500) }`. Author or Manager (`403`, `409 already_withdrawn`).

---

### 3.8 Manual Communications

- **`POST /api/cases/:id/communications`** (`200 OK`, allowed on closed cases): `{ channel ('Phone'|'Email'|'SMS'|'In person'|'WhatsApp (manual)'|'Teams (manual)'|'Telegram (manual)'), direction ('inbound'|'outbound'), party (1..120), summary (1..2000), contactId (optional UUID), outcome (0..80), followUpCommitment (0..200), followUpDue (optional ISO), resolveCheckpointId (optional UUID), createFollowUpCheckpoint (bool) }`.
- **`PATCH /api/cases/:id/communications/:eventId`** (`200 OK`): Requires `reason (1..500)` + optional updates; author or team manager only (`403 not_comm_author`, `409 communication_voided`). Appends revision snapshot.
- **`POST /api/cases/:id/communications/:eventId/void`** (`200 OK`): `{ reason (1..500) }`. Marks `withdrawn_at` without erasing log or revisions (`409 already_voided`).

---

### 3.9 Contact Management

- **`GET /api/cases/:id/contacts`** (`200 OK`): Returns `{ contacts, whatsappStatus }`. Every contact masks phone numbers (`+65 •••• 5678`) and includes live `windowOpen`, `windowOpenUntil`, `unreadCount` (individual per signed-in employee), `repliedStatus` (`awaiting_reply` | `replied` | `no_messages`, shared across the conversation), `lastReplyByUserId`/`lastReplyByLabel`/`lastReplyByRole`/`lastReplyMethod`/`lastSuccessfulReplyAt`, non-sticky `failedCount` (plus `historicalFailedCount`), `unackedCount`, `lastMessagePreview`, `conversationStatus`, and `inboundRouting`.
- **`POST /api/cases/:id/contacts`** (`201 Created`) & **`PATCH /api/cases/:id/contacts/:contactId`** (`200 OK`): `{ name (1..120), contactType ('resident'|'contractor'|'agency'|'operational'), roleLabel, email, preferredChannel ('whatsapp'|'phone'|'email'|'in_person'), preferredLanguage ('en'|'zh'|'ms'|'ta'), notes, phone / phoneE164, countryCode, consentStatus ('unknown'|'granted'|'declined'|'opted_out'), consentNote, optOutReason, whatsappEligible (bool) }`. Enforces valid E.164 and `consentStatus === 'granted'` before enabling `whatsappEligible = true`. Duplicate phone on same case returns `409 duplicate_phone`.
- **`POST /api/cases/:id/contacts/:contactId/phone`** (`200 OK`): Reveals `{ phoneE164, phone }` while appending `contact_phone_revealed` to `case_history` and `activity`.
- **`POST /api/cases/:id/contacts/:contactId/deactivate`** (`200 OK`): `{ reason (1..500) }`. Sets `active = false`, `whatsapp_eligible = false`, disables active inbound routes (`409 already_inactive`).
- **`POST /api/cases/:id/contacts/:contactId/reactivate`** (`200 OK`): `{ reason (1..500) }`. Restores `active = true` with `whatsapp_eligible` remaining **`false`** (`409 already_active`).

---

### 3.10 WhatsApp Messaging, Drafts, Stream & Reconciliation

- **`GET /api/whatsapp/status`** (`200 OK`, `Admin` / `Manager` / `Member`): Returns non-secret flags and diagnostics `{ enabled, outboundConfigured, templatesConfigured, webhookConfigured, webhookReceiving, webhookUrlConfigured, displayPhoneNumber, businessDisplayName, aiDraftingEnabled, allowCustomerRepliesOnly, allowlistActive, allowlistCount, apiVersion, retentionDays, lastWebhookAt, lastWebhookStatus, lastInboundAt, lastOutboundAt, lastErrorCode, lastErrorMessage, lastErrorAt, lastVerifiedAt, lastVerifyOk, lastVerifyError, settingsUpdatedAt, realtimeSync }`.
- **`GET /api/admin/whatsapp/settings`** (`200 OK`, `Admin` only): Returns the same non-secret organisation WhatsApp status and configuration object (`403` for `manager` / `member`).
- **`PATCH /api/admin/whatsapp/settings`** (`200 OK`, `Admin` only): Updates non-secret organisation fields `{ businessDisplayName, displayPhoneNumber, aiDraftingEnabled, allowCustomerRepliesOnly }`, normalising company phone numbers to international E.164 format (automatically prepending `+65` for 8-digit Singapore local numbers, rejecting invalid non-E.164 numbers with `400 invalid_phone`), and recording `whatsapp_settings_updated` in `activity`. Never exposes or accepts access tokens or webhook secrets.
- **`POST /api/admin/whatsapp/verify`** (`200 OK`, `Admin` only): Performs a server-side Graph API probe for the configured Phone Number ID (`whatsapp.verifyConnection()`), synchronises `display_phone_number` in `whatsapp_org_settings` with Meta's verified company number when returned, stores sanitised timestamp/result/error (`lastVerifiedAt`, `lastVerifyOk`, `lastVerifyError`), records `whatsapp_connection_checked` in `activity`, and returns `{ check, status }`.
- **`GET /api/whatsapp/stream`** (`200 OK`, `text/event-stream`, `Manager` / `Member`): Keeps up to `6` streams per user, emits initial `event: connected`, `25s` keepalive comments, and `60ms`-coalesced `event: wa_sync` payloads (carrying `caseId`, `contactId`, `senderUserId`, `matchStatus`, `direction`, `status`) strictly filtered via `filterScopedCaseIds(user, ids)`. Includes live `case_reassigned` notifications when a case changes owner.
- **`GET /api/cases/:id/whatsapp/messages`** (`200 OK`): Query `contactId`, `limit` (`1..50`, default `20`), `before` (ISO), `markRead` (`true`), `q` (max 120), `direction`, `status` (`failed_or_unknown` or message statuses). Returns `{ messages, hasMore, nextBefore, contacts, whatsappStatus }` where each message carries `senderUserId`, `senderLabel`, `senderRole`, `sendMethod`, and caller-specific `readByMe`. Setting `markRead=true` inserts caller rows into `case_whatsapp_message_reads` without affecting teammates' unread counts.
- **`GET /api/cases/:id/whatsapp/drafts`** (`200 OK`): Returns `{ drafts }` saved privately by the caller (`updated_by = user.id`).
- **`PUT /api/cases/:id/whatsapp/drafts/:contactId`** (`200 OK`): `{ mode ('freeform'|'template'), body (0..4096), templateName, templateLanguage, templateVariables }`. Requires active contact (`409 contact_inactive`). Never overwrites another employee's draft; appends a de-identified `case_whatsapp_draft_saved` `activity` event (`{ caseId, contactType }` only — zero draft text or PII).
- **`DELETE /api/cases/:id/whatsapp/drafts/:contactId`** (`200 OK`): Returns `{ ok: true, deleted: boolean }` and appends a de-identified `case_whatsapp_draft_discarded` `activity` event when a saved draft is removed.
- **`GET /api/cases/:id/whatsapp/templates`** (`200 OK`): Fetches cached/refreshed (`?refresh=1`) `APPROVED` Meta templates (backend ready; frontend template UI disabled in MVP).
- **`POST /api/cases/:id/whatsapp/send`** (Rate-limited `60/10m`):
  - **Example Request:**
```json
{
  "contactId": "44444444-4444-4444-8444-444444444444",
  "requestId": "55555555-5555-4555-8555-555555555555",
  "mode": "freeform",
  "sendMethod": "manual",
  "body": "Hello, our plumber will inspect Block 412 tomorrow between 10am and 12pm.",
  "confirmed": true
}
```
  - **Notes:** Records caller's `senderUserId`, `senderLabel`, `senderRole`, and `sendMethod` (`'manual' | 'ai_assisted'`, coerced to `'template'` in template mode). Clears caller's draft on accept. Rejects unresolved AI draft placeholders (e.g. `[Recipient]`, `[Your Name]`, `[Time]`, `{{name}}`) with `422 unresolved_placeholder` while permitting legitimate bracketed text such as `[URGENT]` or `[Blk 12]`.
  - **Responses:** `201 Created` (`{ deduplicated: false, outcome: "accepted" | "failed" | "delivery_unknown", message }`) or `200 OK` (`{ deduplicated: true, message }`).
  - **Errors:** `400 confirmation_required`, `403 recipient_not_allowlisted`, `409 window_closed` / `contact_inactive` / `contact_opted_out` / `contact_not_eligible` / `send_outcome_uncertain`, `422 unresolved_placeholder`, `429`, `503 whatsapp_not_configured`.
- **`POST /api/cases/:id/whatsapp/messages/:messageId/retry`**: Requires `{ requestId, confirmed: true }`. Only retries `'failed'` outbound messages that do not already have an active or successful retry (`409 already_sent`, `already_retried`, `send_outcome_uncertain`) and pass unresolved-placeholder validation (`422 unresolved_placeholder`), recording `sendMethod = 'retry'`. Returns `201` / `200`.
- **`POST /api/cases/:id/whatsapp/messages/:messageId/reconcile`**: `{ outcome: 'confirmed_sent' | 'confirmed_failed', note (1..500) }`. Resolves `'sending'` or `'delivery_unknown'` submissions (`409 already_resolved`). Returns `200 OK`.
- **`POST /api/cases/:id/whatsapp/messages/:messageId/acknowledge`**: `{ note (1..500) }`. Records optional operational acknowledgement on an inbound message via overflow menu (`400`, `409 already_acknowledged`). Returns `200 OK`.

---

### 3.11 Conversation Routing & Unmatched Conversations

- **`GET /api/whatsapp/unmatched`** (`200 OK`): Returns scope-filtered pending inbound messages grouped by `conversationId` (`SHA-256(fromPhoneE164|businessPhoneNumberId)`) alongside compatibility flat arrays `{ items, messages, conversations, totalMessages, totalConversations }`.
- **`POST /api/whatsapp/unmatched/assign`** & **`POST /api/whatsapp/unmatched/:messageId/assign`** (`200 OK`):
```json
{
  "conversationId": "conv_a1b2c3d4e5f60123456789ab",
  "messageIds": ["66666666-6666-4666-8666-666666666666"],
  "caseId": "9a1f2b3c-0001-4000-8000-000000000101",
  "action": "assign",
  "rememberRoute": true,
  "reason": "Resident confirmed Block 412 leak case"
}
```
  - Validates all messages belong to one sender/business line and user scope; attaches messages cleanly; upserts `whatsapp_conversation_routes` when `rememberRoute !== false`. Rejects cross-team route overrides (`403 route_managed_elsewhere`) or non-candidate targets (`403 case_not_candidate`).
- **`POST /api/cases/:id/contacts/:contactId/route`** (`200 OK`): `{ targetCaseId (UUID), reason (1..300), businessPhoneNumberId (optional) }`. Designates or reroutes future inbound WhatsApp messages for a multi-case phone number while preserving prior messages on their original cases and auditing both source & target cases.

---

### 3.12 Notifications

- **`GET /api/notifications`** (`200 OK`): Computes active overdue/24h SLA warnings, recent officer assignments (7d), active blockers, checkpoints, missing/rejected evidence, individually unread inbound WhatsApp messages (`case_whatsapp_message_reads`), unresolved failed outbound WhatsApp alerts, and unmatched message notices (max 25, sorted by priority rank & timestamp, excluding closed/cancelled cases) joined with `user_notification_reads`. Returns `{ items, unreadCount }`.
- **`POST /api/notifications/read`** (`200 OK`): `{ ids: string[] }` (1–100 keys, max 200 chars each). Inserts idempotently and returns `{ readIds }`.

---

## 4. HTTP Status Codes Reference

| Code | Meaning | Category C Usage Context |
| :--- | :--- | :--- |
| `200 OK` | Request succeeded | Reads, edits, transitions, deduplicated case create / WhatsApp send, AI analysis, route updates |
| `201 Created` | Resource created | New case, blocker, checkpoint, evidence, contact, new WhatsApp send/retry, confirmed AI action |
| `400 Bad Request` | Validation error | Invalid field lengths/enums, malformed JSON, missing `reason`, `confirmation_required`, unsafe prompt/file |
| `401 Unauthorized` | Auth failure | Missing Bearer header, expired token (`token_expired`), malformed/invalid JWT |
| `403 Forbidden` | Permission denied | Pending/disabled account, `admin` on `/cases*`, non-manager on manager-only ops, cross-team route hijack, allowlist miss, disallowed tenant |
| `404 Not Found` | Unknown or out-of-scope ID | Invalid UUID, missing case/sub-resource, out-of-scope team case, `DELETE /cases/:id/history` |
| `405 Method Not Allowed` | Unsupported HTTP verb | Wrong HTTP method on registered path (`Allow` header included, e.g. `DELETE /cases/:id`) |
| `409 Conflict` | Business rule or state conflict | Stale `expectedVersion`, archived/cancelled/closed edits, `window_closed`, incomplete closure gaps, statutory/critical safety cancellation block, duplicate phone, circular checkpoint dependency, `send_outcome_uncertain` |
| `413 Content Too Large` | Payload exceeds bound | Multipart upload `> 5 MB` (or JSON `> 100 KB`) |
| `415 Unsupported Media Type` | Wrong Content-Type | Sending non-JSON to JSON endpoint or non-multipart to `/evidence/:evidenceId/file` |
| `422 Unprocessable Entity` | Semantic validation rejection | Unresolved AI template placeholders rejected by WhatsApp `/send` or `/retry` (`unresolved_placeholder`) |
| `429 Too Many Requests` | Rate limit exceeded | Exceeding verified-user (1000/15m), unauthenticated IP (300/15m), AI (30/10m), WhatsApp send (60/10m), SSE (120/15m), or Webhook (1200/15m) limits |
| `500 Internal Server Error` | Unexpected server fault | Unhandled error or failed local audit write after external Meta call (`whatsapp_reconcile_needed`) |
| `501 Not Implemented` | Planned workflow stub | `POST /cases/:id/request/decision`, `POST /cases/:id/reassignment`, member closure requests, reopening closed cases |
| `503 Service Unavailable` | Dependency unavailable | Missing store/stream/WhatsApp config, database unreachable, JWKS network timeout, missing webhook verify secrets |
| `504 Gateway Timeout` | Upstream timeout | Timeout fetching templates from Meta Graph (`GET /cases/:id/whatsapp/templates`) |

---

## 5. WhatsApp Cloud API Integration & Dedicated Webhook Architecture

### 5.1 Public Webhooks vs Authenticated Staff APIs

- **Public Webhook Routes (No Entra Auth Required):**
  - `GET /api/webhooks/whatsapp`: Verifies `hub.mode === 'subscribe'` and constant-time matches `hub.verify_token` against `WHATSAPP_VERIFY_TOKEN`, echoing `hub.challenge` (`text/plain`). Mounted on **both** `app.js` and the dedicated Railway service [webhookServer.js](../../../server/src/webhookServer.js).
  - `POST /api/webhooks/whatsapp`: Enforces raw-byte `HMAC-SHA256` signature check (`X-Hub-Signature-256` against `WHATSAPP_APP_SECRET`) before parsing Meta payloads, ignoring unauthorised `business_account_id` / `phone_number_id` entries cleanly.
  - `GET /health` (Standalone Webhook Service only): Read-only check executing `verifySchema()` (`dbRetry.js` exponential backoff), setting `X-SyncAI-Webhook-Routing: v9_persistent`, and returning `{ ok, service: 'whatsapp-webhook', db, schema, webhookConfigured }` (`503` if unverified or DB down).
- **Authenticated Staff APIs:** All message reading, drafting, sending, retrying, reconciling, routing, unmatched conversation assignment, and SSE subscriptions run strictly on the main API (`ENTRA_CLIENT_ID` JWT + `scopeOf(user)`). Outbound Meta `WHATSAPP_ACCESS_TOKEN` never exists in the standalone webhook container or browser.

### 5.2 Routing, Messaging Policy, Idempotency & Live Sync

1. **Phone Normalisation & Persistent Routing:** `normalizeWebhookPhone()` converts raw webhook sender and business display numbers to E.164. Single active case matches auto-attach immediately; multiple active cases check `whatsapp_conversation_routes(sender_phone_e164, business_phone_number_id)` (including fallback match + auto-promotion of legacy `'default'` routes to the concrete Meta `phone_number_id`) and only quarantine as `unmatched` when genuinely ambiguous. Assigning an unmatched conversation (`POST /api/whatsapp/unmatched/assign`) or explicitly changing route (`POST /route`) updates future routing without modifying prior cases' historical messages.
2. **Customer-Initiated 24h Window:** Free-form outbound messages require an inbound matched message on that `(case_id, contact_id)` within 24 hours. Officers may save drafts (`PUT /drafts/:contactId`) when the window is closed; backend template endpoints remain intact while `SHOW_WHATSAPP_TEMPLATES = false` keeps template UI hidden in the current MVP.
3. **Deduplication & Monotonic Receipts:** Webhooks deduplicate via `whatsapp_webhook_events.dedup_key`; `STATUS_RANK` rejects delayed out-of-order downgrades (`delivered` -> `sent`), backfilling missing `delivered_at` when `'delivered'` arrives after `'read'`. Outbound retries enforce unique `client_request_id` and `retry_of_message_id` checks.
4. **Live Synchronisation:** Database commits on `case_whatsapp_messages` fire `trg_case_whatsapp_messages_notify` (`pg_notify('syncai_wa_sync')`), waking `whatsappStream.js` on the main API, which filters candidate case IDs per subscriber before emitting `wa_sync` SSE frames.

---

## 6. AI Communication Intelligence & Briefs

All AI endpoints use Groq (`openai/gpt-oss-120b` via [assistant.js](../../../server/src/assistant.js)) with **strict PII sanitisation** (`sanitizeExternalText`, `[Recipient]` contact anonymisation, and exclusion of notes/attachments/phones/NRICs) and **human confirmation** before outbound delivery or database writes.

| Endpoint | Input & Guardrails | Groq Response / Output Shape | Failure & Fallback Behaviour |
| :--- | :--- | :--- | :--- |
| **`POST /api/cases/:id/brief`** | Uses `getBriefInput()` (zero free text/notes/files/resident names sent to Groq); accepts optional `{ language }`. | Returns `{ caseId, caseNumber, stage, deterministicSummary, deterministicPriority, deterministicRisks, recordedFacts, calculatedFindings, missingInfo, recommendations, aiSummary, aiPriority, aiRisks, aiRecommendations, aiSource, model, fallbackReason }`. | Unconfigured or Groq error/timeout falls back cleanly (`aiSource: 'deterministic_fallback'`, `aiSummary: null`) with full rule-based metrics & recommendations. |
| **`POST /api/cases/:id/whatsapp/draft-context`** | Builds privacy-safe snapshot for `contactId`, verified operational context (`activeBlockers`, `verifiedProgressNotes`, `evidenceSummary`, `priorOutboundCommitments`, `preferredCustomerLanguage`), and up to `MAX_AI_MESSAGES = 5` `selectedMessageIds` / `selectedEventIds` (`403 cross_contact_context` on mismatch). | Returns `{ preview: { fieldsIncluded, exclusionsEnforced, piiMaskCount, injectionBlocked, autoIncludedRecent, detectedLanguage, contextSelectionLimit, contextSelectionTruncated, sanitizedPayload } }`. | Local computation only (no external AI call). |
| **`POST /api/cases/:id/whatsapp/draft`** *(30/10m limit)* | Mode (`generate`\|`rewrite`\|`improve`\|`professional`\|`shorten`\|`concise`\|`translate`\|`progress_update`), tone (`professional`\|`friendly`\|`concise`\|`empathetic`), `language`, optional `existingDraft`/`instruction`. Blocks officer prompt injection (`400 unsafe_instruction` / `unsafe_input`) and enforces org toggle (`409 ai_drafting_disabled` if turned off by Admin). | Returns `{ draft, cautions, aiSource, model, detectedLanguage, effectiveLanguage, fallbackReason, preview }`. Never auto-sends; client locally resolves `[Recipient]`, `[Case Number]`, and `[Your Name]` from authorised case context without sending contact PII to Groq, and blocks any remaining placeholder before send. | Returns deterministic multilingual template respecting `allWorkVerifiedComplete` so incomplete cases are never reported done. |
| **`POST /api/cases/:id/whatsapp/summarize`** *(30/10m limit)* | Summarises contact-scoped messages & verified facts into structured JSON (`asking`, `commitments`, `awaiting`, `suggestedNextActions`). | Returns `{ summary: { asking, commitments, awaiting, suggestedNextActions }, aiSource, model, detectedLanguage, fallbackReason, preview }`. | Returns `buildDeterministicSummary` (`aiSource: 'deterministic_fallback'`) while preserving structured UI fields. |
| **`POST /api/cases/:id/whatsapp/translate`** *(30/10m limit)* | Translates a scoped `messageId` (preferred, omitting prompt-injection text safely as `aiSource: 'guardrail_blocked'`) or raw `text` into `en`/`zh`/`ms`/`ta`. | Returns `{ translation, targetLanguage, aiSource, model, fallbackReason }`. | Returns sanitised source text via `buildDeterministicTranslation` when Groq is unavailable. |
| **`POST /api/cases/:id/communications/analyze`** *(30/10m limit)* | Analyses selected `selectedMessageIds`, `selectedEventIds`, or `contactId` conversation to extract follow-up items (`400` if empty, `404` if none found). | Returns `{ actions: [{ kind, title, commitment, proposedDue, responsibleParty, uncertainty, missingInfo, sourceRefs, nextAction }], aiSource, model, fallbackReason, preview }`. | Returns keyword-based `buildDeterministicActions` proposals without inventing due dates (`proposedDue: null`). |
| **`POST /api/cases/:id/communications/action`** | Commits an officer-reviewed proposal (`{ kind, title (1..200), due (optional) }`) into a non-mandatory `case_checkpoints` item + audit row (`communication_action_created`). | `201 Created` returning updated hydrated case DTO. | Standard DB/validation errors (`400`, `404`, `409` if case locked). |

---

## 7. Cross-Category Integration Interfaces

- **Case-Linked Duties (Category B <-> C, Migrations V5 & V10):** `GET /api/cases` and `GET /api/cases/:id` hydrate read-only `linkedDuties` directly from Category B's `duties` and `duty_assignments` tables (`integrations.tasksApi: true`) using team-scoped manager/member authorisation and `effortBalance` status calculation (`unscheduled`, `scheduled`, `protected`, `completed`), displaying them in the Case Action Centre Timeline tab with direct navigation to `My Plan` (`syncai:open-plan`) without duplicating task storage. In return, `GET /api/cases` provides the read-only candidate case list consumed by `DutyCasePicker.jsx` and `TaskCasePicker.jsx`, while planning mutations (`POST`/`PATCH /api/planning/assignments*`, `POST`/`PATCH /api/planning/tasks`) validate case team scope and reject closed (`409 duty_case_closed`), cancelled (`409 duty_case_cancelled`), or archived (`409 duty_case_archived` / `404 task_case_unavailable`) targets without altering the case record itself.
- **Power Automate Case Email Intake Queue (Category B -> C Handover, Migration V6):** `POST /api/integrations/email-intake`, `GET /api/case-intake`, and `GET /api/case-intake/:id` ([emailIntake.js](../../../server/src/emailIntake.js)) are documented in full under [Category B API Documentation §3.9](../category-b/api-documentation.md#39-case-email-intake-power-automate) and remain backend-only awaiting a Case Action Centre triage UI ([handover](../category-b/case-action-centre-email-handover.md)).
