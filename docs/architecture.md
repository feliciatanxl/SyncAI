# SyncAI Architecture Specification

SyncAI is an AI-enabled **Smart Work Planner** developed for Town Council Property Officers and their supervisory managers. Built for **EM Services (EMS) Challenge PS 12i — Smart Work Planner (Microsoft-based)** (IT2134 Team 24, November 2026).

This document details the architectural design of SyncAI, separating the **implemented full-stack foundation**, the **implemented static prototype intelligence**, and the **planned Microsoft 365 and backend integrations**.

---

## 1. Architectural Objectives & Problem Statement Alignment

| PS 12i Requirement | Architectural Solution | Implementation Status |
| --- | --- | --- |
| **Organise tasks and schedules** | Centralised task management with time-blocking around calendar commitments, meetings, and travel buffers. | • Static Prototype: Implemented (`prototype/js/planner.js`, `smartSchedule.js`)<br/>• Full-Stack: Team and user foundation built; task engine migration in development. |
| **Task & Case Visibility (Category C)** | Interactive Case Action Centre, List & Kanban views, and deterministic Loose-End Detector ("Follow-Up Radar") flagging unresolved commitments. | • Static Prototype: Implemented (`prototype/js/pages/cases.js`)<br/>• Full-Stack: Read-only Graph To Do tasks in client (`Tasks.Read`); persistent case and task engine in development. |
| **Prioritise work by deadline and effort** | Explainable, deterministic priority scoring evaluating safety, statutory compliance, service impact, and long-term consequences. | • Static Prototype: Implemented (`prototype/js/ai.js`)<br/>• Full-Stack: Logic documented and tested; API port planned. |
| **Suggest realistic daily or weekly plans (Category B)** | Capacity-aware scheduling engine detecting overbooked days, meeting conflicts, and mathematically impossible deadlines. | • Static Prototype: Implemented (`prototype/js/smartSchedule.js`, `planner.js`)<br/>• Full-Stack: Read-only Outlook Calendar in client (`Calendars.Read`); API port planned. |
| **Operational Ripple Intelligence (Category D — USP Differentiator)** | Multi-level dependency cascade analysis evaluating the downstream effect of disruptions and comparing 3 operational alternatives. | • Static Prototype: Implemented (`prototype/js/ripple.js`)<br/>• Full-Stack: API port planned. |
| **Enterprise Identity & Governance (Category G)** | Microsoft Entra ID single sign-on, role-based access control, admin approval workflows, and append-only audit logging. | • Full-Stack: **Implemented** in React (`client/`) and Express (`server/`) with PostgreSQL.<br/>• Static Prototype: Implemented hierarchical manager approval workflow and audit trails. |

### Core Differentiators

- **Flagship USP — Operationally Aware AI Scheduling:** Unlike traditional schedulers that blindly sort by due date or complaint frequency, SyncAI plans around operational consequence, statutory non-negotiables, and physical capacity across three core pillars: Consequence-Aware Priority, Capacity-Aware Planning, and Operational Ripple Intelligence.
- **Signature Differentiator — Operational Ripple Intelligence:** Understands how delaying an inspection or shifting an officer cascades across secondary inspections, contractor work orders, and compliance certificates, providing a 3-alternative decision matrix.

---

## 2. System Architecture

To maintain clarity and engineering truthfulness, SyncAI distinguishes between the **currently implemented full-stack application** and the **target smart planning architecture**.

### Diagram 1: Implemented Full-Stack Architecture

The live full-stack system provides enterprise identity, role governance, team management, and audit logging.

```mermaid
flowchart TD
    subgraph Browser["User Browser (Single Page Application)"]
        ReactApp["React 19 + Vite + Fluent UI<br/>(Portals: Admin, Manager, Team Member)"]
        MSALClient["@azure/msal-browser<br/>Authentication Client"]
    end

    subgraph IdentityProvider["Identity Provider"]
        EntraID["Microsoft Entra ID<br/>(Personal & Work/School Accounts)"]
    end

    subgraph BackendAPI["Backend API Service (Express 5 on Node.js 22)"]
        RateLimiter["express-rate-limit<br/>(300 req / 15 min per IP)"]
        SecurityHeaders["Security Headers Middleware<br/>(CSP, HSTS, no-store, nosniff)"]
        JWTMiddleware["JWT Validation Middleware (jose)<br/>• Microsoft JWKS signature check<br/>• Issuer & Tenant validation<br/>• Audience: api://<client-id><br/>• Scope: access_as_user"]
        RBACMiddleware["RBAC & Status Enforcement<br/>• Check active status in DB<br/>• Check admin/manager role<br/>• Reject pending/disabled"]
        RouteControllers["API Route Handlers<br/>• /api/me & /api/signin<br/>• /api/users (Admin approvals)<br/>• /api/teams (Team placement)<br/>• /api/activity (12M Audit log)"]
    end

    subgraph DataStorage["Relational Database Tier"]
        PostgreSQL[("PostgreSQL Database (Hosted on Railway)<br/>• users (auth & roles)<br/>• teams & team_memberships<br/>• activity (append-only audit trail)")]
    end

    ReactApp -->|1. Trigger Sign-In| MSALClient
    MSALClient -->|2. OAuth 2.0 / OIDC Flow| EntraID
    EntraID -->|3. Issue JWT Access Token| MSALClient
    MSALClient -->|4. Return Bearer Token| ReactApp
    ReactApp -->|5. HTTPS API Request + Bearer Token| RateLimiter
    RateLimiter --> SecurityHeaders
    SecurityHeaders --> JWTMiddleware
    JWTMiddleware --> RBACMiddleware
    RBACMiddleware --> RouteControllers
    RouteControllers -->|6. Parameterized SQL Queries (pg)| PostgreSQL
```

### Diagram 2: Target Smart Planning Architecture

The target architecture incorporates the port of the prototype's deterministic rules and ripple engine into the Express API, integrated with Microsoft Graph and Power Automate.

```mermaid
flowchart TD
    subgraph Client["React Client Application"]
        UI_Dash["Property Officer Daily View"]
        UI_Plan["Smart Planner & Calendar"]
        UI_Sim["What-If Disruption Simulator"]
        UI_Audit["Admin Governance & Audit"]
    end

    subgraph CoreBackend["SyncAI Express API (Planned Engine Migration)"]
        AuthModule["Entra ID Token Verification (Implemented)"]
        TeamModule["User & Team Management (Implemented)"]
        AuditModule["12-Month Audit Service (Implemented)"]
        
        subgraph PlanningService["Planning & Intelligence Engine (In Development)"]
            ScoreEngine["Consequence-Aware Priority Scorer<br/>(Ported from prototype ai.js)"]
            FeasibilityEngine["Capacity & Calendar Feasibility Engine<br/>(Ported from prototype planner.js)"]
            RippleEngine["Operational Ripple Intelligence Service<br/>(Ported from prototype ripple.js)"]
            AlternativeEngine["Three-Alternative Scenario Evaluator<br/>(Ported from prototype ripple.js)"]
        end
    end

    subgraph Storage["PostgreSQL Database"]
        DB_Users[("users & teams (Implemented)")]
        DB_Audit[("activity audit log (Implemented)")]
        DB_Tasks[("tasks & dependencies (Planned)")]
        DB_Plans[("schedules & overrides (Planned)")]
    end

    subgraph M365["Microsoft 365 Cloud (Planned / Subject to EMS Access)"]
        GraphAPI["Microsoft Graph API"]
        OutlookCal["Outlook Calendar (Meetings & Free/Busy)"]
        ToDoTasks["Microsoft To Do (Tasks & Due Dates)"]
        PowerAutomate["Power Automate Approval Flows"]
        TeamsClient["Microsoft Teams (Adaptive Cards & Alerts)"]
    end

    Client <-->|HTTPS + Bearer Token| AuthModule
    AuthModule --> TeamModule
    AuthModule --> AuditModule
    AuthModule --> PlanningService
    
    TeamModule --> DB_Users
    AuditModule --> DB_Audit
    PlanningService --> DB_Tasks
    PlanningService --> DB_Plans

    PlanningService -.->|Sync Availability| GraphAPI
    GraphAPI -.-> OutlookCal
    GraphAPI -.-> ToDoTasks
    PlanningService -.->|Trigger Reassignment Approval| PowerAutomate
    PowerAutomate -.->|Post Approval Card| TeamsClient
```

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
   - All access changes (approvals, role adjustments, status changes, team creations, member assignments) and sign-ins are recorded to PostgreSQL.
   - Records are append-only (no update or delete endpoints).
   - Automated retention cleanup purges records older than `ACTIVITY_RETENTION_DAYS` (default: 365 days) daily.

### 3.2 Implemented Microsoft Graph Read-Only Calendar & To Do

The React client (not the Express API) calls Microsoft Graph with the signed-in person's own delegated token:

- **Scopes:** `User.Read` at sign-in; `Calendars.Read` (read-only) by incremental consent when the person clicks *Connect calendar*. No write scope, no `.default`, no application permissions, no client secret.
- **Calls:** `GET /v1.0/me` (connection status and profile) and `GET /v1.0/me/calendarView` (next 7 days, UTC, paged via `@odata.nextLink`).
- **Token separation:** Graph tokens go only to `graph.microsoft.com`; the Express API continues to accept only `api://<client-id>/access_as_user` tokens.
- **Where it shows:** *My Plan* for active members and managers (own calendar only); a profile-only connection test in Admin *Settings*. Pending and disabled accounts have no *My Plan*.
- **Microsoft To Do:** `Tasks.Read` by its own incremental consent (*Connect Microsoft To Do* in *My Tasks*), calling `GET /v1.0/me/todo/lists` and `GET /v1.0/me/todo/lists/{id}/tasks`. Active members and managers see their own lists only; nothing is created, completed, edited or deleted.
- **Limits:** nothing is written to Outlook or To Do, or stored in PostgreSQL, there is no team or organisation-wide calendar view, and the planning engine does not consume these events yet. Because the browser talks to Graph directly, the backend's `active` check gates the SyncAI screen, not Microsoft's own API. See `client/README.md` for account compatibility and the manual test.

### 3.3 Implemented Static Prototype Intelligence

Demonstrated in `prototype/` with **88 passing automated tests across 8 suites**:

1. **Deterministic Priority Scoring & Client-Criteria Alignment (`prototype/js/ai.js`):**
   - Scores tasks on a 0–100 scale:
     $$\text{Score} = \text{Base Priority} + \text{Deadline Urgency} + \text{Safety} + \text{Statutory} + \text{Consequence} + \text{Feasibility Margin} + \text{Unblocks Others} + \text{SLA Urgency}$$
   - **Client 4-Tier Assessment Breakdown:** Maps tasks to EM Services' stated priorities:
     - *1. Service Focus:* Routine service requests, estate cleanliness, and public communications.
     - *2. Safety Focus:* Structural integrity, lift operations, fire risks, and electrical hazards.
     - *3. Residents' Well-Being:* Habitability, noise mitigation, environmental health, and water supply.
     - *4. Actual Concern / Urgency:* SLA response targets and time-critical operational escalations.
   - **Operational Safeguards:** Routine service requests **never** automatically outrank genuine imminent physical danger or statutory compliance obligations.
   - **Repeat Complaints (0 pts):** Resident complaint volume awards 0 points to prevent loudest-voice bias.
   - **Explicit Disclaimer:** Explanations clearly state that scoring weights represent Team 24's proposed operational model awaiting formal validation with EMS.
2. **Task Visibility & Case Action Centre (`prototype/js/pages/cases.js` — Category C):**
   - **Interactive Case Workspace:** Directory of operational cases with List view and Kanban board view, filtered by estate, urgency, and lifecycle status.
   - **Operational Loose-End Detector ("Follow-Up Radar"):** Deterministic 8-rule engine flagging unfulfilled commitments: outstanding resident callbacks, pending contractor work order confirmations, inspections lacking documented findings, stale cases, missing photographic/notice evidence, premature closure checkpoint violations, uncompleted reassignments, and unconfirmed tenant appointments.
   - **Case Journey Drawer:** Chronological event timeline linking inspections, contractor updates, resident calls, and management decisions to source records.
   - **Closure Readiness Checker:** Multi-checkpoint evaluation preventing premature archival of unverified cases.
   - **Evidence-Linked AI Case Brief:** Deterministic summary generator with one-click clipboard copying.
3. **Smart Planning & Schedule Preferences (`prototype/js/smartSchedule.js` & `planner.js` — Category B):**
   - Calculates working hours against Outlook meetings, lunch breaks, focus periods, and travel buffers.
   - **Schedule Preferences:** Configures custom working days, daily hour caps, and lunch windows.
   - **SLA Deadline Engine:** Monitors `slaDue` cut-offs, raising high-risk alerts for breached SLAs and medium warnings for tight margins (<60m).
   - **Fixed Resident Appointments:** Protects specific site appointment windows (`appointmentTime`, `commitmentWindow`), ensuring disruption re-plans do not displace committed resident appointments.
   - **Weekly Plan Balancing:** Generates balanced Monday–Sunday schedule proposals without task duplication.
4. **Operational Ripple Intelligence (`prototype/js/ripple.js` — Category D):**
   - Multi-level dependency traversal with cycle detection (e.g. `t103` → `t104` → `t112`).
   - Assesses capacity deficits resulting from emergency incidents or staff medical leave.
   - Identifies exposed statutory deadlines, SLA breach risks, and long-term defect risks across the downstream cascade.
5. **Three-Alternative Scenario Evaluation (`prototype/js/ripple.js` — Category D):**
   - Side-by-side evaluation of **Alternative A: No Action**, **Alternative B: Reschedule Lower-Impact Work**, and **Alternative C: Reassign Eligible Work**.
   - Validates candidate officer qualifications against category requirements (e.g., lift specialist certifications), flagging officers who have free time but lack required domain qualifications.
   - Evaluates SLA protection and appointment protection across all three options.
   - Enforces hierarchical management governance: highlights when reassignments or schedule slips require authorised supervisory sign-off.
6. **Hierarchical Management Approval Engine (`prototype/js/state.js` — Category G):**
   - Implements structured operational change governance:
     $$\text{Team Member proposes} \longrightarrow \text{Assigned Manager reviews} \longrightarrow \text{Escalate / Approve / Reject} \longrightarrow \text{Immutable audit record}$$
   - **Self-Approval Guardrail:** A Property Officer (`team_member`) cannot self-approve restricted schedule changes or cross-officer reassignments.
   - Full audit trail captured in state with requester, approver, reason, operational impact, and decision timestamp.
7. **Multi-Channel Simulated Notification Adapter Architecture (`prototype/js/state.js` & `pages/alerts.js`):**
   - Models external notification dispatch across **In-App**, **Microsoft Teams (proposed)**, and **WhatsApp (proposed)**.
   - **Zero External API / Meta Dependencies:** Operates strictly as a local simulated adapter—no real WhatsApp Business API, Meta credentials, or external network requests.
   - **Privacy & Security Safeguards:** Previews contain zero sensitive resident personal data. Notifications contain deep links (`syncai://approval/...`) directing users into SyncAI for authenticated in-app approval and audit recording.
8. **Operations Command Centre (OCC) Data Integration Boundary:**
   - Complements OCC situational visibility rather than duplicating PS 12g Operations Hub.
   - Ingests mock emergency telemetries and incident reports clearly labelled as `OCC (Mock)`.

### 3.4 Planned Backend Migrations & Microsoft Integrations

1. **Migration of Intelligence Engine to Express:**
   - Migrate scoring, scheduling, and ripple logic from client-side prototype JavaScript into modular Node.js services.
   - Persist tasks, dependencies, officer availability, and generated plans into PostgreSQL tables.
2. **Microsoft Graph API Integration:**
   - Read-only calendar display is implemented in the client (section 3.2). Read-only To Do display is implemented too. Still planned: feeding calendar events and tasks into server-side planning, and (only if EMS wants write-back) `Tasks.ReadWrite`.
3. **Power Automate & Microsoft Teams:**
   - Dispatch Adaptive Cards to Microsoft Teams via Power Automate when supervisory reassignments or emergency re-plans require manager sign-off.
4. **Optional Language Model Services:**
   - Azure OpenAI integration evaluated strictly as a convenience layer for natural-language task creation and meeting minutes parsing. Core scheduling, constraint checking, and ripple intelligence remain strictly deterministic.

---

## 4. Security Architecture & Threat Mitigation

The security model is aligned with OWASP Top 10 guidelines and Singapore Personal Data Protection Act (PDPA) principles.

| Security Control | Implementation in SyncAI | Verification |
| --- | --- | --- |
| **Token Validation** | Validates Microsoft Entra ID JWTs using `jose` with published Microsoft JWKS keys. Verifies signature, expiry, issuer (`https://login.microsoftonline.com/{tenantid}/v2.0`), and audience (`api://<client-id>`). | Verified in `server/test/api.test.js` |
| **Server-Side Authorization** | User role and approval status are queried from the database on every request. Client claims are never trusted for authorization decisions. | Verified in `server/test/api.test.js` |
| **Database Security** | All SQL queries utilize parameterized inputs (`$1, $2`) via `pg` to prevent SQL injection. Migrations enforce relational integrity and unique constraints. | Parameterized across `server/src/db.js` |
| **Separation of Duties** | Administrators cannot join operational teams or view officer schedules. Managers only see their assigned teams. Team members only see their own team and manager. | Verified in `server/test/teams.test.js` |
| **Rate Limiting & DoS Defense** | `express-rate-limit` enforces a maximum of 300 requests per 15 minutes per IP address. Request body payloads are capped at 100 KB. | Verified in `server/test/api.test.js` |
| **HTTP Security Headers** | Express responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`. | Verified in `server/test/api.test.js` |
| **Privacy & Minimisation (PDPA)** | Minimal personal data stored (name, email, Microsoft OID). Absence data is recorded only as categorical "MC" or "leave"; medical details are strictly prohibited. | Verified in data model & tests |
| **Append-Only Audit Trail** | Security-relevant events (sign-ins, role changes, approvals, team adjustments) are recorded in an append-only database table within the same transaction as the change. | Verified in `server/test/activity.test.js` |
| **Notification Privacy & In-App Approvals** | Simulated notification adapters (In-App, Teams, WhatsApp) expose zero sensitive resident data. Previews contain generic summaries and deep links (`syncai://approval/...`) to enforce that all decisions occur inside SyncAI under full authentication and audit logging. | Verified in `prototype/tests/client-requirements.test.mjs` |
| **Hierarchical Self-Approval Prevention** | Users cannot approve their own restricted schedule changes or reassignment requests. Approval requests enforce manager authorization before plan updates apply. | Verified in `prototype/tests/client-requirements.test.mjs` |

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
- An existing duty remains linked when its case closes, and My Plan marks the case closed. Managers can unlink it or link it to another eligible case. New links to closed cases return a conflict. The current Case Action Centre has no cancellation stage or working reassignment or deadline-edit endpoints. Those workflows, including any future team transfer policy, require agreement with the Case Action Centre owner.
- Duty completion writes to My Plan progress only. It does not change the case stage. Linking, relinking and unlinking alone preserve accepted slots, travel buffers, progress and scheduling history. The edit endpoint accepts the previous case ID to detect concurrent link-only changes. The scheduling history continues to record scheduling revisions.
- Linked and standalone duties use the same planning pipeline, including conflict checks, travel buffers, splitting and carry-over. The existing AI advisor remains limited to approved synthetic fixtures. Case fields are excluded from recommendations sent to the model. Operational duties continue through the deterministic planner.

### Shared database rollout

Migration 5, `planning_duty_case_link`, runs after the baseline duty schema and the existing migrations 1–4. It adds a nullable UUID foreign key from `duties.case_id` to `cases.id` and a partial, non-unique index for populated case references. Existing duties and assignments require no backfill. A case deletion sets affected references to null and leaves scheduling records intact. The migration runner commits the DDL and ledger entry together.

Before deployment, get explicit approval from the shared database owner and confirm the deployment window with the Case Action Centre owner. Check the migration ledger and the actual column, constraint and index definitions. The migration's `IF NOT EXISTS` clauses do not repair a pre-existing object with a different definition. The migration runner also executes baseline schema DDL. Test the exact upgrade against a staging copy, confirm a recoverable backup, and account for table locks during the foreign key change and index build. The isolated regression covers the upgrade from the pre-link schema with existing case, duty and assignment rows, plus foreign-key deletion behaviour. Shared schema, row counts and lock duration still need deployment verification. [PostgreSQL 16 ALTER TABLE](https://www.postgresql.org/docs/16/sql-altertable.html) · [PostgreSQL 16 CREATE INDEX](https://www.postgresql.org/docs/16/sql-createindex.html)

If a deployment fails during migration, inspect the transaction outcome and the migration ledger before retrying. For an application rollback after migration succeeds, retain the additive column and index so stored links survive. Dropping the column is a separate data rollback because it discards case references.

### Proposed Power Automate email intake

Phase 3B.1 adds a pending email queue and authorised manager review endpoints alongside the existing case lifecycle. See the [API contract, synthetic pilot setup, and deployment runbook](power-automate-email-intake.md). Manager confirmation and case creation from the queue remain Phase 3B.2.

1. Agree with the Case Action Centre and Microsoft 365 owners on the shared mailbox, team routing, triage owner, integration identity, and retention rules. Confirm mailbox access and tenant connector policy.
2. Pilot the Office 365 Outlook shared mailbox trigger with test email. Send an allowlisted set of fields to a dedicated authenticated Case Action Centre intake endpoint. Start with plain-text content and keep attachments out of the first release. Provide a manual triage path for unsupported mail. [Office 365 Outlook connector](https://learn.microsoft.com/en-us/connectors/office365/)
3. Route on the server using configured mailbox-to-team rules. Deduplicate by mailbox and message identifier, and persist the intake receipt and case in one transaction through the Case Action Centre's case creation path. Restrict the integration identity to intake, and keep email bodies out of operational logs.
4. Verify duplicate delivery, transient retries, unauthorised requests, missing routes, and connector failures in staging. Monitor failed deliveries during the pilot. Officers and managers continue to create or link duties in My Plan explicitly.
