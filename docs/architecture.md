# SyncAI Architecture Specification (Domain & Requirements Reference)

SyncAI is an AI-enabled **Smart Work Planner** developed for Town Council Property Officers and their supervisory managers. Built for **EM Services (EMS) Challenge PS 12i — Smart Work Planner (Microsoft-based)** (IT2134 Team 24).

> **Authoritative Week 13 System Architecture Diagram:** For the current integrated production & Railway deployment architecture across React 19, Caddy reverse proxy, Express API, standalone WhatsApp webhook ingress, 34-table PostgreSQL schema, Entra ID, Microsoft Graph, Groq AI, Meta WhatsApp Cloud API, Power Automate intake, SSE, and GitHub Actions CI/CD, see [`docs/assessment/group/system-architecture.md`](assessment/group/system-architecture.md) and [`docs/assessment/group/entity-relationship-diagram.md`](assessment/group/entity-relationship-diagram.md). This document retains the November 2026 EMS design rationale and domain contracts alongside current implementation statuses.

---

## 1. Architectural Objectives & Problem Statement Alignment

| PS 12i Requirement | Architectural Solution | Implementation Status |
| --- | --- | --- |
| **Organise tasks and schedules** | Centralised duty assignment & calendar time-blocking around Outlook busy windows, meetings, exceptions, and travel buffers. | • **Full-Stack Implemented:** `server/src/dutyStore.js`, `smartSchedule.js`, `client/src/features/planning/` (34-table DB schema, migrations V1–V14).<br/>• Static Prototype: `prototype/js/planner.js`, `smartSchedule.js`. |
| **Task & Case Visibility (Category C)** | Interactive Case Action Centre, List & Kanban views, deterministic Follow-Up Radar, WhatsApp Cloud API comms, evidence revisions, and audit history. | • **Full-Stack Implemented:** `server/src/cases.js`, `caseComms.js`, `webhookServer.js`, `client/src/features/cases/` (migrations V1, V3, V4, V7–V9, V11) + read-only To Do (`Tasks.Read`). |
| **Prioritise work by deadline and effort** | Explainable priority ordering (earlier deadline/SLA, manual priority, recorded factors) and prototype 4-tier score breakdown. | • **Full-Stack:** Earliest deadline/SLA + manual priority + recorded factors (`smartSchedule.js`, `duties.js`).<br/>• Static Prototype: Explicit 0–100 weighted breakdown (`prototype/js/ai.js`). |
| **Suggest realistic daily or weekly plans (Category B)** | Capacity-aware scheduler detecting conflicts, travel gaps, focus periods, task splits, and carry-over progress. | • **Full-Stack Implemented:** `B011–B020`, `A001` Quick Task Capture, synthetic email import/duplicate pilot (`A003`, `A007`, `A010`), Outlook OBO (`Calendars.Read`). |
| **Operational Ripple Intelligence (Category D — USP Differentiator)** | Multi-level dependency cascade analysis evaluating disruptions, Attendance/MC reshuffles, and 3 operational alternatives. | • **Static Prototype Only:** `prototype/js/ripple.js`, `rippleBoard.js`, `attendance.js` (`integrations.rippleApi: false` on API). |
| **Enterprise Identity & Governance (Category G)** | Microsoft Entra ID single sign-on, RBAC, admin user/team governance, append-only audit logs, and hierarchical approvals. | • **Full-Stack Core Implemented:** Entra ID MSAL/JWKS, user approvals, teams, `activity` audit log (`client/` + `server/`).<br/>• **Prototype / `501` Stubs:** Case closure/reassignment approval queue (`approval-governance.js`; `501` on `POST /cases/:id/request/decision`, `/reassignment`). |

### Core Differentiators

- **Flagship USP — Operationally Aware AI Scheduling:** Unlike traditional schedulers that blindly sort by due date or complaint frequency, SyncAI plans around operational consequence, statutory non-negotiables, and physical capacity across three core pillars: Consequence-Aware Priority, Capacity-Aware Planning, and Operational Ripple Intelligence.
- **Signature Differentiator — Operational Ripple Intelligence:** Understands how delaying an inspection or shifting an officer cascades across secondary inspections, contractor work orders, and compliance certificates, providing a 3-alternative decision matrix.

---

## 2. System Architecture Overview *(See Authoritative Diagram)*

The consolidated system architecture has moved to **[Group System Architecture Specification](assessment/group/system-architecture.md#2-authoritative-group-system-architecture-diagram)**.

Below is a summary overview connecting the React/Vite SPA (Caddy reverse proxy in Railway production), the Express API (`syncai-api`), the standalone WhatsApp webhook ingress (`syncai-webhook`), the shared 34-table Railway PostgreSQL database, Microsoft Entra ID & Microsoft Graph (`Calendars.Read` / `Tasks.Read`), Groq AI (`openai/gpt-oss-120b`), Meta WhatsApp Cloud API, Power Automate intake, and GitHub Actions CI/CD.

```mermaid
flowchart TB
    Browser["React 19 + Vite SPA (MSAL PKCE + Fluent UI 9)"]
    Caddy["syncai-frontend Caddy Proxy (Static Dist + /api/* Unbuffered)"]
    Entra["Microsoft Entra ID + Graph API (Outlook Calendar & To Do)"]
    API["syncai-api Express 5 (Auth, RBAC, Cases, Planning, Groq AI, SSE)"]
    Hook["syncai-webhook Standalone Express (HMAC Webhook Ingress)"]
    PG[("Railway PostgreSQL (34 Tables, V1-V14, LISTEN/NOTIFY)")]
    External["Meta WhatsApp Cloud API, Groq AI & Power Automate Intake"]

    Browser <-->|OIDC & Read-Only Graph| Entra
    Browser -->|HTTPS| Caddy
    Caddy -->|Private Network /api/*| API
    API -->|JWT & OBO| Entra
    API <--> External
    External -->|Webhook POST| Hook
    API -->|SQL + LISTEN| PG
    Hook -->|SQL| PG
```

*(Note: Historical November 2026 two-diagram split—when only identity and teams existed in `server/`—has been superseded by the integrated architecture in `docs/assessment/group/system-architecture.md`.)*

---

## 3. Component Breakdown & Implementation State

### 3.1 Implemented Full-Stack Foundation

The production foundation is fully functional in `client/` and `server/`:

1. **Authentication & Token Handling:**
   - Single Sign-On powered by Microsoft Entra ID via `@azure/msal-browser` and `@azure/msal-react`.
   - The frontend acquires delegated access tokens for the custom scope `api://<client-id>/access_as_user`.
   - The Express server validates tokens cryptographically using `jose`, retrieving public keys dynamically from Microsoft's JWKS endpoint (`https://login.microsoftonline.com/common/discovery/v2.0/keys`).
   - Validates audience (`aud`), token issuer (`iss`), and tenant ID (`tid`).
2. **Access Control & User Approval Flow:**
   - First-time authenticated users are provisioned in PostgreSQL with a `pending` status.
   - An initial administrator is bootstrapped via `ADMIN_EMAILS` configuration; subsequent admin and manager promotions require explicit administrator action.
   - Active administrators approve users as either **Manager** or **Team Member** via `/api/users/:id`.
   - Disabled or pending accounts are blocked from accessing operational endpoints.
3. **Team Governance:**
   - Strict team domain rules implemented in `server/src/teams.js`:
     - Managers manage teams; Team Members join teams.
     - Administrators cannot join operational teams, enforcing separation of duties.
     - Each member belongs to at most one team; managers may lead multiple teams.
     - Role demotions automatically remove invalid team assignments within a single database transaction.
4. **Append-Only Audit Activity Logging:**
   - All access changes (approvals, role adjustments, status changes, team creations, member assignments), de-identified case actions, and sign-ins are recorded in PostgreSQL (`activity`).
   - Records are append-only (no update or delete endpoints).
   - Retention past `ACTIVITY_RETENTION_DAYS` (default: 365 days) is enforced via the explicit maintenance command [`server/scripts/purge-activity.js`](../server/scripts/purge-activity.js) (`--check` / `--yes`).

### 3.2 Implemented Microsoft Graph Integration (Client Read-Only + Server OBO)

The React client calls Microsoft Graph directly with the signed-in person's own delegated token (`Calendars.Read` and `Tasks.Read` via incremental consent), and the Express planning backend exchanges the caller's Entra token on-behalf-of (`ENTRA_PLANNING_CLIENT_SECRET`, `Calendars.Read` in `server/src/planningOutlook.js`) during server schedule checks:

- **Scopes:** `User.Read` at sign-in; `Calendars.Read` (read-only) for My Plan & server OBO availability; `Tasks.Read` for My Microsoft To Do & synthetic email-to-planning import verification.
- **Calls:** `GET /v1.0/me`, `GET /v1.0/me/photo/$value`, `GET /v1.0/me/calendarView`, and `GET /v1.0/me/todo/lists` (client display never stored in PostgreSQL; synthetic email imports store reviewed duty metadata & source IDs in `planning_email_imports` only after verification).
- **Token separation:** Graph tokens go only to `graph.microsoft.com` (or transiently to `emailPlanning.js` for source ownership/freshness checks without persistence); the Express API validates `api://<client-id>/access_as_user` JWTs.

### 3.3 Full-Stack & Prototype Capabilities Comparison

*(Historically drafted around the November 2026 prototype; updated with current `client/` + `server/` implementation status)*:

1. **Full-Stack Category C (`server/src/cases.js`, `caseComms.js`, `webhookServer.js`):** Persistent Case Action Centre CRUD, closure readiness (`closureGaps`), cancellation/archival lifecycle, 5 MB file evidence revisions, Meta WhatsApp Cloud API messaging, persistent conversation routing, SSE live sync, and Groq AI Case Briefs / reply drafting (`openai/gpt-oss-120b` + PII redaction + deterministic fallbacks).
2. **Full-Stack Category B (`server/src/dutyStore.js`, `smartSchedule.js`, `emailPlanning.js`, `emailIntake.js`):** Daily/weekly draft scheduling (`B011–B020`), Outlook OBO availability, travel buffers, splits, carry-over progress, Quick Task Capture (`A001`), synthetic email import & duplicate review (`A003`, `A007`, `A010`), and Power Automate case email intake backend (`POST /api/integrations/email-intake`, UI pending handover).
3. **Static Prototype Only (`prototype/` — 21 test suites under `prototype/tests/`):**
   - **Priority Scoring (`prototype/js/ai.js`):** Explicit 0–100 point rubric & 4-tier breakdown.
   - **Operational Ripple Intelligence & Attendance (`prototype/js/ripple.js`, `attendance.js`):** Multi-level dependency traversal, capacity deficits, MC reshuffle, and 3-alternative skill-matched comparisons.
   - **Hierarchical Manager Approval Queue (`prototype/js/pages/approval-governance.js`):** Operational change/reassignment/closure request queue and self-approval guardrails (represented in `server/` as `501` stubs).

### 3.4 Remaining Integration Roadmap

1. **Full-Stack Railway Rollout:** Merge and deploy prepared `syncai-frontend` and `syncai-api` containers ([docs/railway-deployment.md](railway-deployment.md)) alongside live `Postgres` (V1–V14) and `syncai-webhook`.
2. **Category D & G Full-Stack Port:** Port Ripple Intelligence, Attendance reshuffling, and hierarchical Case Approval / Reassignment request workflows from `prototype/` into Express/PostgreSQL (`integrations.rippleApi`, `integrations.approvalsApi`).
3. **Case Email Intake UI:** Complete manager triage UI consuming existing `GET /api/case-intake*` routes ([case-action-centre-email-handover.md](assessment/category-b/case-action-centre-email-handover.md)).
4. **School / EMS Tenant Consent:** Confirm `Calendars.Read` / OBO admin consent and live Microsoft manager verification in target EMS / school tenants.

---

## 4. Security Architecture & Threat Mitigation

The security model is aligned with OWASP Top 10 guidelines and Singapore Personal Data Protection Act (PDPA) principles.

| Security Control | Implementation in SyncAI | Verification |
| --- | --- | --- |
| **Token Validation** | Validates Microsoft Entra ID JWTs using `jose` with published Microsoft JWKS keys. Verifies signature, expiry, issuer (`https://login.microsoftonline.com/{tenantid}/v2.0`), and audience (`api://<client-id>` / `<client-id>`). | Verified in `server/test/app.test.js` |
| **Server-Side Authorization** | User role and approval status are queried from PostgreSQL on every request. Client claims are never trusted for authorization decisions. | Verified in `server/test/app.test.js`, `cases.test.js`, `duties.test.js` |
| **Database Security** | 100% parameterized SQL queries (`$1, $2`) via `pg` to prevent SQL injection across 34 PostgreSQL tables (V1–V14). | Verified across `server/src/` & `server/test/*.test.js` |
| **Separation of Duties** | Admins cannot join teams or view officer calendars/casework. Managers only access led teams. Members see own work. | Verified in `server/test/app.test.js`, `cases.test.js` |
| **Rate Limiting & DoS Defense** | `express-rate-limit` enforces 300/15m IP limit (`TRUST_PROXY` configurable), tighter AI/WA per-user limits, 100 KB JSON / 48 KB intake / 5 MB multipart limits. | Verified in `server/test/app.test.js`, `evidenceFiles.test.js`, `emailIntake.test.js` |
| **HTTP Security Headers** | Express and Caddy enforce `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP, HSTS, and `no-store`. | Verified in `server/test/app.test.js` & Caddy config |
| **Privacy & Minimisation (PDPA)** | Groq calls strip NRIC/phones/emails/blocks/units (`guardrails.js`, `caseComms.js`); planning AI uses synthetic fixtures only; contact phone reveals audited. | Verified in `guardrails.test.js`, `whatsapp.test.js`, `planningAdvisor.test.js` |
| **Append-Only Audit Trail** | `activity`, `case_history`, `duty_assignment_history`, and `case_email_intake_audit` record immutable transitions within the same DB transaction. | Verified in `server/test/app.test.js`, `cases.test.js`, `duties.test.js` |
| **Webhook Integrity & Secret Isolation** | Meta `X-Hub-Signature-256` HMAC-SHA256 verification and `webhookServer.js` isolation (zero Entra/Groq/WA access tokens). | Verified in `server/test/webhookServer.test.js`, `whatsapp.test.js` |
| **Hierarchical Self-Approval Prevention** | Officers cannot self-approve restricted schedule/case changes (`501` stubs in API; full queue enforced in `prototype/`). | Verified in `prototype/tests/client-requirements.test.mjs`, `operational-change-approval.test.mjs` |

---

## 5. Deterministic AI vs. Language Models

A critical architectural principle of SyncAI is the deliberate separation between **deterministic decision logic** and **generative language models**:

- **Why Scheduling Must Be Deterministic:**
  - Town Council operations govern public safety and statutory regulations under the Town Council Act.
  - Schedulers must guarantee hard constraints: a statutory lift inspection due today cannot be hallucinated away or deprioritised by a stochastic temperature setting.
  - Every priority score and alternative recommendation must be fully explainable to officers, managers, and external auditors.
- **The Role of Generative AI (Planned / Optional):**
  - Generative models (e.g. Azure OpenAI) are considered solely for unstructured language tasks: turning natural-language emails or meeting minutes into structured candidate task fields.
  - Model outputs are treated as untrusted inputs and must pass schema validation and human confirmation before entering the scheduling pipeline.

---

## 6. Client Requirements & EMS Feedback Integration

The architecture directly addresses feedback obtained during EM Services project kickstart sessions and subsequent consultation:

1. **Safety & Statutory Priority vs. Stated Client Criteria:** EMS stated an assessment order of Service → Safety → Residents' Well-Being → Urgency. The architecture maps this transparently in explanations while ensuring statutory non-negotiables and genuine physical danger remain hard constraints that cannot be outranked by routine service work.
2. **Property Officer Workload Baselines & SLAs:** EMS noted that Property Officers manage 2,500–2,700 units each, with heavy commitments to contractor appointments and SLA turnaround times. SyncAI's feasibility engine tracks SLA cut-offs and locks in fixed resident appointments.
3. **OCC Complementarity:** EMS confirmed that the Operations Command Centre monitors real-time staff locations and incident streams. SyncAI ingests mock OCC feeds (`OCC (Mock)`) to complement situational awareness with forward-looking schedule optimisation rather than real-time tracking.
4. **Authorised Management Hierarchy:** Work adjustments require approval from the assigned manager in the hierarchy. SyncAI prevents self-approval and logs all decisions to an audit trail.
5. **Auditable Multi-Channel Communications:** EMS primarily communicates via WhatsApp and Microsoft 365. SyncAI models simulated notification adapters (In-App, Teams, WhatsApp) with secure in-app verification links, keeping decisions and audit trails strictly inside SyncAI without third-party API exposure.
6. **Microsoft Alignment:** EMS established Microsoft 365 as the standard enterprise environment across Town Councils. SyncAI's technical design bridges custom high-performance scheduling logic with standard M365 authentication and communication channels.

---

## 7. Open Technical Questions & Deployment Prerequisites

1. **Tenant App Registration:** Confirmation of designated EMS / Town Council Azure tenant for configuring multi-tenant or single-tenant Graph API application permissions.
2. **Graph Permission Approval:** Securing administrative consent for `Calendars.Read` (delegated) and `Tasks.ReadWrite` to synchronise real Outlook calendar slots and To Do items.
3. **Power Automate Custom Connector:** Establishing whether Power Automate flows can call SyncAI API webhooks over HTTPS or if direct Teams webhooks should be used.
4. **Task-Duration Empirical Data:** Incorporating EMS Property Officer time-study figures to replace prototype baseline duration heuristics with verified empirical distributions.

---

## 8. Team Workstreams & Interconnected Integration Foundation

Team 24 has four members with agreed primary feature ownership areas:

| Team Member | Primary Workstream | Scope & Key Responsibilities |
| --- | --- | --- |
| **Charlisa Tan** | **Smart Planning (Category B)** | Calendar-aware scheduling, daily and weekly planning, officer availability, and realistic workload arrangements around meetings and travel buffers. |
| **Felicia Tan** | **Task Visibility (Category C)** | Task and case visibility, Case Action Centre, Operational Loose-End Intelligence, case progress, blockers, outstanding commitments, and follow-ups. |
| **Shamreen Rizmiya** | **Ripple Intelligence (Category D)** | Task dependency analysis, disruption impact, downstream consequences, and alternative scheduling and reassignment strategies. |
| **Nann** | **Approvals & Audit (Category G)** | Management approval workflows, approval hierarchy, decision tracking, and auditability. |

> **Implementation Scope Note:** These define primary feature ownership, but individual subfeatures remain subject to implementation feasibility (not every exploratory brainstorming idea is required to be built). Team members contribute across the full stack—frontend, backend, testing, and documentation.

### The Single Shared Workflow

SyncAI is **one interconnected product**, not four independent modules. The four areas interact in a continuous operational loop:

1. **Task Visibility** identifies cases, blockers, and outstanding commitments.
2. **Smart Planning** builds realistic plans using tasks, calendars, and officer availability.
3. **Ripple Intelligence** analyses disruption consequences and compares feasible alternatives.
4. **Approvals & Audit** routes changes requiring authorisation to the correct manager and records the decision.
5. **Approved changes feed back** into task visibility, schedules, case histories, and audit records.

```
┌──────────────────┐    Tasks & Checkpoints    ┌──────────────────┐
│  Task Visibility ├──────────────────────────►│  Smart Planning  │
│  (Category C)    │                           │  (Category B)    │
└────────▲─────────┘                           └────────┬─────────┘
         │                                              │ Schedule Conflicts
         │ Audit & Status Update                        ▼
┌────────┴─────────┐    Approved Reassignment  ┌──────────────────┐
│ Approvals & Audit│◄──────────────────────────┤Ripple Intelligence│
│ (Category G)     │                           │  (Category D)    │
└──────────────────┘                           └──────────────────┘
```

### Shared Data Contracts & Integration Foundation

The integration foundation connecting the four workstreams is defined by shared data contracts:

1. **Shared Task Entity (`Task`):**
   - Identity: `id` (e.g. `t101`), `ownerId` (e.g. `o1`), `teamId` (e.g. `team-1`), `caseId` (optional link to case, e.g. `case-001`).
   - Priority & Constraints: `priority` (High/Med/Low), `safety` (boolean), `statutory` (boolean), `due` (ISO 8601), `slaDue` (deadline timestamp), `slaType` (string).
   - Dependencies: `dependsOn` (array of upstream task IDs).
   - State: `status` (`pending`, `review`, `in_progress`, `done`).
2. **Shared Case Entity (`Case`):**
   - Identity: `id` (`case-001`), `number` (`DEMO-001`), `ownerId`, `estate`, `block`, `unit`.
   - Health & Verification: `checkpoints` (array of `{ id, title, completed, requiredForClosure }`), `evidence` (array of verified/missing docs), `blockers` (active issues).
   - Loose-End Flags: Detected by the 8-rule engine and consumed by Smart Planning and Ripple Intelligence.
3. **Shared Approval Request Entity (`ApprovalRequest`):**
   - Routing: `id`, `requestType` (`reassign`, `schedule_adjustment`), `taskId`, `caseId`, `requesterId`, `assignedManagerId`, `proposedOwnerId`, `proposedSchedule`.
   - Decision & Audit: `status` (`pending`, `approved`, `rejected`), `decidedBy`, `decidedAt`, `decision`, `auditTrail`.

### Flagship Product USP

All four workstreams unite under SyncAI's single core product differentiator:  
**Operationally Aware AI Scheduling** — combining Consequence-Aware Priority, Capacity-Aware Planning, and Operational Ripple Intelligence. Four workstreams do not represent four separate products or competing value propositions.

## 9. My Plan and Case Action Centre integration

### Linking and permissions

- A duty may reference one case. Multiple duties, including standalone duties with no case reference, can coexist within a team. Managers create or change links through My Plan. The duty API validates the manager's existing assignment permissions and requires a case in the assignment's team.
- Case information in duty responses is limited to ID, number, title, deadline and stage. The server includes this information for an authorised team manager or for an officer who is both assigned the duty and currently owns the case within that team. The Case Action Centre applies its own permission check to the case details endpoint. Changing case ownership changes visibility on the next fetch and leaves duty ownership intact.
- A case deadline is shown as case information. Planning uses the duty's own deadline, priority factors and constraints. Changing the case deadline leaves existing duty deadlines and schedules intact.
- An existing duty remains linked when its case closes or is cancelled, and My Plan marks closed/cancelled status cleanly. Managers can unlink it or link it to another active non-closed case; new or changed links to closed, cancelled, or archived cases are refused with `409` (`404` for officers on archived cases). Cancellation (`POST /api/cases/:id/cancel`), metadata edits (`PATCH /api/cases/:id`), and team reassignment (`POST /api/cases/:id/assignee`) are implemented in Category C (V3/V7). Any cross-team transfer policy still requires team agreement.
- Duty completion writes to My Plan progress only. It does not change the case stage. Linking, relinking and unlinking alone preserve accepted slots, travel buffers, progress and scheduling history. The edit endpoint accepts the previous case ID to detect concurrent link-only changes. The scheduling history continues to record scheduling revisions.
- Linked and standalone duties use the same planning pipeline, including conflict checks, travel buffers, splitting and carry-over. The existing AI advisor remains limited to approved synthetic fixtures. Case fields are excluded from recommendations sent to the model. Operational duties continue through the deterministic planner.

### Shared database rollout

Migration 5, `planning_duty_case_link`, runs after the baseline duty schema and the existing migrations 1–4. It adds a nullable UUID foreign key from `duties.case_id` to `cases.id` and a partial, non-unique index for populated case references. Existing duties and assignments require no backfill. A case deletion sets affected references to null and leaves scheduling records intact. The migration runner commits the DDL and ledger entry together.

Before deployment, get explicit approval from the shared database owner and confirm the deployment window with the Case Action Centre owner. Check the migration ledger and the actual column, constraint and index definitions. The migration's `IF NOT EXISTS` clauses do not repair a pre-existing object with a different definition. The migration runner also executes baseline schema DDL. Test the exact upgrade against a staging copy, confirm a recoverable backup, and account for table locks during the foreign key change and index build. The isolated regression covers the upgrade from the pre-link schema with existing case, duty and assignment rows, plus foreign-key deletion behaviour. Shared schema, row counts and lock duration still need deployment verification. [PostgreSQL 16 ALTER TABLE](https://www.postgresql.org/docs/16/sql-altertable.html) · [PostgreSQL 16 CREATE INDEX](https://www.postgresql.org/docs/16/sql-createindex.html)

If a deployment fails during migration, inspect the transaction outcome and the migration ledger before retrying. For an application rollback after migration succeeds, retain the additive column and index so stored links survive. Dropping the column is a separate data rollback because it discards case references.

### Power Automate email intake & pilot tools

The Power Automate email intake backend (`POST /api/integrations/email-intake`, `GET /api/case-intake`, `GET /api/case-intake/:id`) is implemented (`emailIntake.js`, V6) alongside the Case Action Centre pending queue contract, while the client intake review UI remains Phase 3B.2. Separately, the synthetic email-to-Smart-Planning pilot (`POST /api/planning/email-imports*`, V12–V13) lets officers submit approved synthetic To Do email tasks for manager duplicate review and scheduling. See the [API contract, synthetic pilot setup, and deployment runbook](assessment/category-b/power-automate-email-intake.md) and [Case Action Centre handover](assessment/category-b/case-action-centre-email-handover.md).

1. Agree with the Case Action Centre and Microsoft 365 owners on the shared mailbox, team routing, triage owner, integration identity, and retention rules. Confirm mailbox access and tenant connector policy.
2. Pilot the Office 365 Outlook shared mailbox trigger with test email. Send an allowlisted set of fields to a dedicated authenticated Case Action Centre intake endpoint. Start with plain-text content and keep attachments out of the first release. Provide a manual triage path for unsupported mail. [Office 365 Outlook connector](https://learn.microsoft.com/en-us/connectors/office365/)
3. Route on the server using configured mailbox-to-team rules. Deduplicate by mailbox and message identifier, and persist the intake receipt and case in one transaction through the Case Action Centre's case creation path. Restrict the integration identity to intake, and keep email bodies out of operational logs.
4. Verify duplicate delivery, transient retries, unauthorised requests, missing routes, and connector failures in staging. Monitor failed deliveries during the pilot. Officers and managers continue to create or link duties in My Plan explicitly.
