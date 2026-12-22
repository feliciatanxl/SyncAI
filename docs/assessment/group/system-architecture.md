# SyncAI System Architecture Specification

**Project:** SyncAI — EM Services 12i Smart Work Planner  
**Team:** Team 24  
**Scope:** Group System Architecture (Full Integrated Application)  
**Source Branch & Commit:** `feature/whatsapp-webhook` (`e5c9cd6fd8f508c7f6e0b04ce892d9d3cad03f70` + assessment-readiness alignment; live `syncai-webhook` deployment `bbf1aa79`)  
**Comparison with `origin/main`:** `git log HEAD..origin/main` confirms zero unintegrated commits on `origin/main`. `feature/whatsapp-webhook` extends `origin/main` (up to V6) with completed Category C CRUD workflows, enterprise Fluent UI redesign, Entra JWT diagnostics, automated inbound WhatsApp conversation routing, shared team WhatsApp collaboration with per-user read tracking, non-secret organisation WhatsApp settings, live Server-Sent Events (SSE) synchronisation, and migrations V7–V9.

---

## 1. Architecture Overview

### 1.1 Purpose and Operational Problem

SyncAI is an AI-assisted smart work planning and case management platform developed for **EM Services** and Singapore **Town Council** estate operations. Town Council Property Officers and Managers oversee reactive resident complaints, cyclical inspections, contractor dependencies, and statutory safety deadlines while juggling Outlook appointments and external resident communications. Existing generic task tools lack estate-specific safety prioritisation, mandatory closure checklists, auditable communication trails, and protection against overloaded schedules.

### 1.2 User Roles and Operational Actors

| Actor / Role | Repository Status | Access Scope & Core Responsibilities |
| :--- | :--- | :--- |
| **Administrator (`admin`)** | Active account with `role = 'admin'` | Manages account approvals (`pending` -> `active` / `disabled`), assigns roles (`admin`, `manager`, `member`), manages `teams` and `team_memberships`, manages non-secret organisation company WhatsApp display/AI settings and live connection checks (`GET`/`PATCH /api/admin/whatsapp/settings`, `POST /api/admin/whatsapp/verify`), and audits the read-only governance Activity Log (`GET /api/activity`). Administrators are blocked (`403`) from accessing operational cases, team planning calendars, WhatsApp conversations/streams, or resident messages. |
| **Manager / Supervisor (`manager`)** | Active account with `role = 'manager'` | Leads one or more teams (`team_memberships.kind = 'manager'`). Oversees team cases, edits case details, reassigns cases within managed teams, approves closure (`closed`), cancels/reinstates/archives/restores cases, verifies or rejects evidence, completes manager sign-off checkpoints, assigns/re-routes WhatsApp conversations, assigns/edits duties, approves planning AI advice on synthetic fixtures, and reviews team email intake queues. |
| **Team Member / Property Officer (`member`)** | Active account assigned to at most one team (`kind = 'member'`) | Manages cases assigned to themselves (`cases.owner_id = user.id`). Updates case notes/communications/contacts/evidence/blockers/non-mandatory checkpoints, handles WhatsApp replies within active 24-hour customer-service windows, updates own planning preferences/exceptions/drafts/progress, and views read-only team calendar and Outlook/To Do schedules. |
| **Pending / Disabled Account** | `status IN ('pending', 'disabled')` | Pending accounts see only onboarding status (`GET /api/me`), Settings, and non-operational Ask SyncAI usage help. Disabled accounts are blocked from operational APIs (`403`). |
| **External Residents & Contractors** | No SyncAI login | Communicate via standard WhatsApp mobile client with SyncAI's connected Meta WhatsApp Business phone number or trigger incoming complaint emails routed through Power Automate. |

### 1.3 System Architecture Pattern

SyncAI follows a decoupled, API-first client–server architecture supported by an isolated webhook ingestion service:

1. **Presentation Layer (SPA):** React 19 + Vite + Microsoft Fluent UI 9 Web Components running in the browser (`client/`), authenticating via MSAL (`@azure/msal-browser`) against Microsoft Entra ID and issuing REST + Bearer-authenticated SSE requests to the Express API (`/api`) alongside direct read-only delegated calls to Microsoft Graph (`/v1.0/me/...`).
2. **Application Layer (Split Node.js 22 / Express 5 Services):**
   - **Main SyncAI API (`server/src/index.js`):** Serves Entra-authenticated REST APIs, SSE live WhatsApp streaming (`server/src/whatsappStream.js`), On-Behalf-Of (OBO) Outlook availability checks, outbound Meta Cloud API sending, Groq inference orchestration (`server/src/assistant.js` & `server/src/planningAdvisor.js`), and PostgreSQL `LISTEN syncai_wa_sync`.
   - **Dedicated WhatsApp Webhook Receiver (`server/src/webhookServer.js`):** Isolated HTTP ingress exposing **only** `GET /health`, `GET /api/webhooks/whatsapp`, and `POST /api/webhooks/whatsapp`. Holds zero Entra ID, Groq, or outbound WhatsApp access tokens; shares the PostgreSQL database to persist inbound webhooks reliably with exponential connect backoff.
3. **Data Layer (Railway PostgreSQL):** Shared relational persistence across 32 tables (31 application tables plus `schema_migrations`), database-level `pg_notify` trigger (`notify_whatsapp_sync()`), `BYTEA` evidence attachment storage, and immutable append-only audit trails (`case_history`, `activity`, `duty_assignment_history`, `case_email_intake_audit`).

### 1.4 Implementation Maturity Classification

To ensure engineering accuracy across all team modules, integrated capabilities fall into four verified states:

| Capability | Classification | Verification Evidence |
| :--- | :--- | :--- |
| Entra ID Sign-In, RBAC, Users, Teams, Activity Log | **Fully Implemented** | End-to-end across [msal.js](../../../client/src/auth/msal.js), [auth.js](../../../server/src/auth.js), [AdminPortal.jsx](../../../client/src/pages/AdminPortal.jsx), and [db.js](../../../server/src/db.js). |
| Operations Command & Case Action Centre (Category C CRUD, History, Evidence, Checkpoints, Blockers, Comms) | **Fully Implemented** | End-to-end across [cases.js](../../../server/src/cases.js), [caseRules.js](../../../server/src/caseRules.js), [caseComms.js](../../../server/src/caseComms.js), and [CaseActionCentre.jsx](../../../client/src/features/cases/CaseActionCentre.jsx). |
| Smart Work Planning & Duty Scheduling (`duties`, drafts, travel/splits, exceptions, progress) | **Fully Implemented** | End-to-end across [dutyStore.js](../../../server/src/dutyStore.js), [smartSchedule.js](../../../server/src/smartSchedule.js), and [TeamCalendar.jsx](../../../client/src/features/planning/TeamCalendar.jsx). |
| WhatsApp Cloud API Shared Company Number, Inbound Routing, SSE & Dedicated Webhook Receiver | **Implemented (Live-Verified on Railway Deployment; External Meta Credentials Required)** | Single centrally managed company WhatsApp Business line (no personal employee WhatsApp onboarding) complete across [whatsapp.js](../../../server/src/whatsapp.js), [whatsappStream.js](../../../server/src/whatsappStream.js), [webhookServer.js](../../../server/src/webhookServer.js), [WhatsAppIntegrationCard.jsx](../../../client/src/components/WhatsAppIntegrationCard.jsx), and V8–V9 collaborative sync; live deployment (`bbf1aa79`, `X-SyncAI-Webhook-Routing: v9_persistent`), automatic `'default'` route promotion, inbound auto-routing, outbound delivery, `delivered` callbacks, and live SSE reads are verified end-to-end on the configured Meta WABA line (fresh deployments require valid `WHATSAPP_*` credentials and Meta WABA eligibility). Outbound Meta template UI stays hidden (`SHOW_WHATSAPP_TEMPLATES = false`) in MVP while template API endpoints remain active. |
| AI Features (Ask SyncAI, Case Brief, Reply Drafting, Summaries, Translation, Action Extraction, Planning AI) | **Requires External Configuration (with Deterministic Fallback)** | Calls Groq `openai/gpt-oss-120b` when `GROQ_API_KEY` is configured ([assistant.js](../../../server/src/assistant.js)); falls back to rule-based responses if unset or unavailable. Planning AI (`planningAdvisor.js`) is scoped to two synthetic fixtures (`corridor`, `report`). |
| Server-Side Outlook Calendar OBO & Client Graph (Calendar / To Do / Profile Photo) | **Requires External Configuration / Client Read-Only** | Client calls `/me`, `/me/photo/$value`, `/me/calendarView`, `/me/todo/...` read-only ([graph.js](../../../client/src/lib/graph.js)). Server OBO requires `ENTRA_PLANNING_CLIENT_SECRET` + tenant `Calendars.Read` consent ([planningOutlook.js](../../../server/src/planningOutlook.js)). |
| Power Automate Email Intake | **Partially Implemented (Backend Only)** | Ingestion (`POST /api/integrations/email-intake`) and manager read endpoints (`GET /api/case-intake`, `GET /api/case-intake/:id`) implemented in [emailIntake.js](../../../server/src/emailIntake.js); client intake review UI and case-creation trigger are not yet built. |
| Client My Tasks Ranking, Static Setup Badges, Ripple Intelligence, Attendance, Hierarchical Case Approvals | **Planned / Prototype-Only / Stubbed (`501`)** | `MemberPortal` `tasks` section renders Microsoft To Do inside a `ComingSoon` shell ([MemberPortal.jsx](../../../client/src/pages/MemberPortal.jsx)). Ripple (`prototype/js/pages/ripple.js`) and Attendance (`prototype/js/pages/attendance.js`) exist only in `prototype/`. Case closure requests by members, reopening closed cases, approval decisions (`/request/decision`), and member reassignment (`/reassignment`) return `501 Not Implemented` ([app.js](../../../server/src/app.js), [caseRules.js](../../../server/src/caseRules.js)). |

---

## 2. Main System Architecture Diagram

```mermaid
flowchart TB
    subgraph Users["User Layer"]
        Admin["Admin User<br/>(Account & Team Governance)"]
        Manager["Manager / Supervisor<br/>(Team Operations & Sign-Off)"]
        Officer["Team Member / Property Officer<br/>(Assigned Casework & Daily Plan)"]
        ExternalContact["External Resident / Contractor<br/>(WhatsApp Mobile Client)"]
        PowerAutomate["Power Automate Flow<br/>(Configured Outlook Mailbox Intake)"]
    end

    subgraph InfraCI["Source Control, CI/CD & Client Delivery"]
        GitHubRepo["GitHub Repository<br/>(branch: feature/whatsapp-webhook)"]
        GitHubCI["GitHub Actions CI<br/>(.github/workflows/ci.yml:<br/>Prototype + Server + Postgres 16 Tests)"]
        GitHubPages["GitHub Pages<br/>(deploy-pages.yml:<br/>Prototype Only from main)"]
    end

    subgraph Presentation["Presentation Layer — React 19 + Vite + Fluent UI 9 (client/)"]
        MSAL["MSAL Browser Client<br/>(@azure/msal-browser)<br/>API + Incremental Graph Consent"]
        PortalShell["PortalShell, RequireAuth & Workspace<br/>(Collapsible Rail, Notifications, Settings)"]
        AdminUI["AdminPortal<br/>(People, TeamsAdmin, ActivityLog,<br/>Graph Test, WhatsAppIntegrationCard)"]
        MemberUI["MemberPortal Overview<br/>(KPI Workload Grid, Today's Plan,<br/>MyTeam, Read-Only WA Status)"]
        CaseUI["Case Action Centre (Category C)<br/>(List/Board, CaseDetails Modal,<br/>CaseCommsWorkspace, FollowUpRadar)"]
        PlanUI["Smart Planning (Category B)<br/>(TeamCalendar FullCalendar, Drafts, Preferences)"]
        AssistUI["Ask SyncAI Chat & Offline Help Guide"]
        LegacyUI["Microsoft To Do (ComingSoon Shell)<br/>& Static Landing / Status Pages"]
    end

    subgraph AppServices["Application Layer — Node.js 22 + Express 5 (server/)"]
        subgraph MainAPI["Main SyncAI API Service (server/src/index.js — Port 3000)"]
            RateSec["Rate Limit (300/15m IP, Tighter AI/WA)<br/>& Security Headers + JSON 100kb / 5MB Multipart"]
            AuthMW["Entra JWT Verifier (jose JWKS)<br/>& RBAC / Active Team Scope (app.js, teams.js)"]
            IdentityMod["User, Team & Activity Store (db.js, activity.js)"]
            CaseMod["Case Action Centre Store<br/>(cases.js, caseRules.js, evidenceFiles.js)"]
            CommsMod["WhatsApp Comms & Routing Store<br/>(caseComms.js, whatsapp.js)"]
            SyncBus["Live SSE Sync Bus (whatsappStream.js)<br/>GET /api/whatsapp/stream + PG LISTEN"]
            PlanMod["Smart Planning & Duty Engine<br/>(dutyStore.js, smartSchedule.js, duties.js)"]
            IntakeMod["Email Intake Service<br/>(emailIntake.js: 64-hex Bearer Auth)"]
            AIService["AI Orchestrator & PDPA Guardrails<br/>(assistant.js, planningAdvisor.js, guardrails.js)"]
        end

        subgraph WebhookSvc["Dedicated WhatsApp Webhook Receiver (server/src/webhookServer.js)"]
            WebhookRoutes["Isolated Endpoints ONLY:<br/>GET /health, GET/POST /api/webhooks/whatsapp"]
            WebhookVerify["HMAC-SHA256 Raw Body Signature &<br/>Verify Token Check (whatsappWebhook.js)"]
            WebhookIngest["Resilient DB Retry + Inbound Router<br/>(dbRetry.js, caseComms.processWebhookPayload)"]
        end
    end

    subgraph DataLayer["Data Layer — Shared Railway PostgreSQL"]
        PGCore[("Identity & Governance<br/>users, teams, team_memberships, activity")]
        PGCases[("Category C Casework & Evidence<br/>cases, case_blockers, case_checkpoints,<br/>case_evidence + files + revisions,<br/>case_events + revisions, case_history, user_notification_reads")]
        PGComms[("WhatsApp Comms & Routing<br/>case_whatsapp_messages (NOTIFY trigger + attribution),<br/>case_whatsapp_message_reads, case_whatsapp_drafts,<br/>whatsapp_conversation_routes, whatsapp_webhook_events,<br/>whatsapp_org_settings")]
        PGPlan[("Smart Planning & Email Intake<br/>duties, duty_assignments, duty_assignment_history,<br/>schedule_*, planning_exceptions, duty_progress,<br/>case_email_intake, case_email_intake_audit, schema_migrations")]
    end

    subgraph External["External Cloud Integrations"]
        EntraID["Microsoft Entra ID<br/>(OAuth 2.0 / OIDC + Common JWKS + OBO)"]
        GraphAPI["Microsoft Graph API v1.0<br/>(Calendars.Read, Tasks.Read, User.Read)"]
        MetaAPI["Meta WhatsApp Business Cloud API<br/>(Graph API Messages, Templates & Webhooks)"]
        GroqAPI["Groq Inference API<br/>(openai/gpt-oss-120b JSON/Stream)"]
    end

    Admin & Manager & Officer -->|HTTPS UI| PortalShell
    PortalShell --> AdminUI & MemberUI & CaseUI & PlanUI & AssistUI & LegacyUI
    MSAL <-->|OIDC Login + Scope Tokens| EntraID
    MSAL -->|Direct Read-Only GET Bearer Token| GraphAPI
    CaseUI & AdminUI & MemberUI & PlanUI & AssistUI -->|HTTPS REST JSON + Multipart + SSE Bearer Token| RateSec

    RateSec --> AuthMW
    AuthMW -->|Validate JWT Keys| EntraID
    AuthMW --> IdentityMod & CaseMod & CommsMod & PlanMod & AIService & IntakeMod
    CommsMod <-->|In-Process + PG LISTEN syncai_wa_sync| SyncBus

    PlanMod -->|Server OBO Token Exchange + Calendars.Read| GraphAPI
    CommsMod -->|HTTPS POST Outbound Send / Template List| MetaAPI
    AIService -->|Masked Non-PII Prompt JSON / Stream| GroqAPI
    PowerAutomate -->|HTTPS POST Bearer 64-hex Secret| IntakeMod

    ExternalContact <-->|WhatsApp Messages & Receipts| MetaAPI
    MetaAPI -->|HTTPS Webhook POST + X-Hub-Signature-256| WebhookRoutes
    WebhookRoutes --> WebhookVerify --> WebhookIngest

    IdentityMod -->|Parameterized SQL pg| PGCore
    CaseMod -->|Transactional SQL + Audit| PGCases
    CommsMod -->|Transactional SQL + Routing| PGComms
    PlanMod & IntakeMod -->|Parameterized SQL pg| PGPlan
    WebhookIngest -->|Shared Private DB Connection pg| PGComms
    PGComms -.->|AFTER INSERT/UPDATE pg_notify syncai_wa_sync| SyncBus

    GitHubRepo -.->|Push/PR to main| GitHubCI
    GitHubRepo -.->|prototype/** on main| GitHubPages
```
*Figure 1: Complete SyncAI system architecture showing integrated frontend portals, separated Express API and standalone WhatsApp webhook services, shared PostgreSQL storage domains, CI/CD, and external cloud integrations.*

---

## 3. Architecture Communication Flows

| Flow | Source -> Destination | Protocol & Security Mechanism | Key Behaviour |
| :--- | :--- | :--- | :--- |
| **User Authentication & Session Audit** | Browser MSAL -> Entra ID -> Express `/api/signin` or `/api/me` | OAuth 2.0 Auth Code (PKCE) + `RS256` Bearer JWT (`api://<ENTRA_CLIENT_ID>/access_as_user`) validated against Microsoft JWKS | MSAL caches tokens in `sessionStorage`; `Workspace.jsx` sends UUID `eventId` to `/signin` or `/workspace-open` for idempotent recording in `activity`. |
| **Frontend API & Live Updates** | React SPA (`client/src/lib/api.js`) -> Express API (`/api/...`) | HTTPS JSON, `multipart/form-data` (evidence up to 5 MB), binary downloads, and `fetch`-based SSE (`GET /api/whatsapp/stream`) | Vite proxies `/api` to `localhost:3000` in development; SSE sends `Authorization: Bearer` in headers rather than query URLs to avoid secret exposure in logs. |
| **Microsoft Graph Access** | Browser (`graph.js`) / Express (`planningOutlook.js`) -> Graph `v1.0` | Browser delegated scopes (`User.Read`, `Calendars.Read`, `Tasks.Read`) & Server OBO grant (`Calendars.Read`) | Client fetches are strictly `GET` and never persisted locally. Server OBO exchanges the officer's API JWT via `ENTRA_PLANNING_CLIENT_SECRET`; misses fail closed with `unknown` availability. |
| **AI Inference & PDPA Guardrails** | Case / Planning / Chat Routes -> `guardrails.js` / `caseComms.js` -> Groq API | HTTPS `POST` with server-side `GROQ_API_KEY` (`openai/gpt-oss-120b`) | Strips NRIC/FIN, emails, phone numbers, unit/block/postal codes, and blocks prompt injection patterns locally; substitutes rule-based fallback if unconfigured or timed out. |
| **Inbound WhatsApp Webhook** | Meta Cloud API -> Webhook Receiver -> Railway PostgreSQL -> Main API SSE | HTTPS JSON verified with `X-Hub-Signature-256` (`HMAC-SHA256` over raw bytes) + shared `pg_notify('syncai_wa_sync')` | Webhook service deduplicates via `whatsapp_webhook_events`, normalizes E.164 phones, resolves unambiguous case or `whatsapp_conversation_routes`, stores message, and PostgreSQL trigger wakes SSE clients. |
| **Outbound WhatsApp Delivery** | Officer -> Main API `/cases/:id/whatsapp/send` -> Meta Cloud API -> Webhook Status | Entra Bearer + confirmation gate (`confirmed: true`) + `client_request_id` idempotency -> HTTPS `POST /{version}/{phoneId}/messages` | Enforces active contact, documented consent, test allowlist, and 24-hour customer window; writes `sending` row before Meta HTTP call, updates to `accepted`/`failed`/`delivery_unknown`, later updated monotonically (`sent` -> `delivered` -> `read`) via webhook. |
| **Power Automate Email Intake** | Power Automate -> Main API `/integrations/email-intake` | HTTPS JSON (max 48 KB) + `Authorization: Bearer <64-hex EMAIL_INTAKE_SECRET>` | Constant-time `timingSafeEqual` verification, 60 req/min rate limit, deterministic header/body field extraction, persisted in `case_email_intake` for manager review. |

### Main Express Backend vs Standalone Webhook Receiver

- **Main Express API (`server/src/index.js`):** Runs full authentication (`ENTRA_CLIENT_ID`), Groq integrations (`GROQ_API_KEY`), Outlook OBO (`ENTRA_PLANNING_CLIENT_SECRET`), outbound WhatsApp sending (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_ENABLED`), local auto-migration (when `DATABASE_URL` points to localhost), and `LISTEN syncai_wa_sync`.
- **Standalone Webhook Service (`server/src/webhookServer.js`):** Configured separately via [server/railway.webhook.toml](../../../server/railway.webhook.toml) (`npm run start:webhook`). Intentionally omits `ENTRA_CLIENT_ID`, `GROQ_API_KEY`, `EMAIL_INTAKE_SECRET`, and `WHATSAPP_ACCESS_TOKEN`, connects read-only verified (`verifySchema`) to Railway PostgreSQL with retry backoff (`dbRetry.js`) for cold DB wakes, exposes `X-SyncAI-Webhook-Routing: v9_persistent` on `GET /health`, and mounts only `/health` and `/api/webhooks/whatsapp`.

---

## 4. Component Responsibility & Infrastructure Design

### 4.1 Component Responsibility Table

| Component | Technology | Responsibility | Communication Method | Key Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **SPA Shell & Portals** | React 19, Fluent UI 9, Vite 8 | Role-adaptive navigation (`AdminPortal`, `MemberPortal`), responsive CSS design tokens, notifications | REST/SSE via `api.js`, Graph `GET`, MSAL browser | `@azure/msal-browser`, `@fluentui/react-components`, React Router 7 |
| **Case Action Centre UI** | React 19, Fluent UI 9 | Case list/Kanban (`CaseViews.jsx`), `CaseDetails` overlay, CRUD dialogs, `CaseCommsWorkspace` | JSON REST, `FormData` upload, Bearer SSE | `caseService.js`, `caseLogic.js` |
| **Smart Planning UI** | FullCalendar 7, React 19 | Calendar view, draft generation/segment editing, exceptions, preferences, duty progress, AI review cards | JSON REST + browser Graph calendar overlay | `TeamCalendar.jsx`, `useOutlookEvents.js` |
| **Express API Core** | Node.js 22, Express 5, `jose` | HTTP routing, 405 Method Not Allowed enforcement, rate limiting, security headers, Entra JWT validation | HTTPS / REST JSON & SSE | `app.js`, `auth.js`, `teams.js` |
| **Case & Comms Engine** | Node.js 22, `pg`, `node:crypto` | Case lifecycle invariants, evidence byte verification, E.164 normalization, routing, consent, 24h window | Transactional PostgreSQL (`FOR UPDATE`, advisory locks) | `cases.js`, `caseRules.js`, `caseComms.js`, `evidenceFiles.js`, `whatsapp.js` |
| **AI & Guardrail Layer** | Node.js `fetch`, RegExp PII filters | Ask SyncAI chat/stream, Case Briefs, reply drafts, summaries, translations, action extraction, planning fixtures | HTTPS JSON/SSE to Groq API | `assistant.js`, `planningAdvisor.js`, `guardrails.js` |
| **Planning Engine** | Pure JS scheduler + OBO adapter | Availability intersection, multi-day flexible splitting, field travel buffers, conflict validation | SQL (`dutyStore.js`) + Graph OBO `fetch` | `smartSchedule.js`, `scheduleWorkflow.js`, `planningOutlook.js` |
| **Webhook Receiver** | Standalone Express 5 (`webhookServer.js`) | Public webhook endpoint verification & Meta webhook persistence without holding API/AI secrets | HTTPS JSON (`X-Hub-Signature-256`) + PostgreSQL | `whatsappWebhook.js`, `dbRetry.js`, `cases.js` |
| **Shared Persistence** | PostgreSQL (Railway) | Relational state across Identity, Cases, Planning, Comms, Intake; append-only audit trails; `pg_notify` bus | `pg` connection pool (`ssl` / private Railway URL) | `db.js`, `dutySchema.js`, `scripts/migrate.js` |

### 4.2 Infrastructure, Deployment & Secrets Separation

- **Hosting & Build Tooling:**
  - **PostgreSQL:** Hosted on Railway. Local development servers auto-run `migrate()` when connected to `localhost`/`127.0.0.1`/`::1`; remote Railway hosts enforce read-only `verifySchema()` on startup so schema upgrades happen explicitly via [migrate.js](../../../server/scripts/migrate.js) (`MIGRATE_REMOTE_DATABASE=true`) after backups.
  - **Standalone Webhook Service:** Deployed to Railway using Railpack ([server/railway.webhook.toml](../../../server/railway.webhook.toml)) with `startCommand = "npm run start:webhook"`, `healthcheckPath = "/health"`, and `.railwayignore` stripping `.env*`, tests, backups, and `client/`/`prototype/` folders from uploads.
  - **Main Backend & Client:** Runs via `npm start` / `npm run dev` in `server/` and Vite build (`dist/`) in `client/` (development proxy `/api -> http://localhost:3000`; `VITE_API_BASE_URL` configures deployed frontend targets).
  - **CI/CD Workflows:** `.github/workflows/ci.yml` executes prototype tests (under `faketime`) and `server` unit + PostgreSQL 16 integration tests on pushes/PRs to `main`. `.github/workflows/deploy-pages.yml` deploys the static `./prototype` folder to GitHub Pages.
- **Secrets Management (Conceptual):** All confidential credentials (`DATABASE_URL`, `ENTRA_PLANNING_CLIENT_SECRET`, `GROQ_API_KEY`, `EMAIL_INTAKE_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`) remain strictly server-side in environment variables. Only public OIDC identifiers (`VITE_ENTRA_CLIENT_ID`, `VITE_ENTRA_TENANT_ID`, `VITE_API_SCOPE`) exist in client build variables (`client/.env.example`).

---

## 5. Supplementary Sequence Diagrams

### 5.1 Microsoft Entra ID Authentication & Session Recovery

```mermaid
sequenceDiagram
    autonumber
    actor User as Officer / Manager / Admin
    participant Login as Client SPA (msal.js / Workspace.jsx)
    participant Entra as Microsoft Entra ID
    participant API as Express Auth Middleware (auth.js)
    participant DB as PostgreSQL (users / activity)

    User->>Login: Click "Sign in with Microsoft"
    Login->>Entra: OIDC loginRedirect (openid, profile, User.Read, api scope)
    Entra-->>Login: Redirect with auth code & state -> Access Token + Account
    Login->>Login: Store account in sessionStorage + acquireTokenSilent(api scope)
    Login->>API: POST /api/signin { eventId, switched } + Bearer Token
    API->>Entra: Fetch signing keys (JWKS cached by jose)
    API->>API: Verify RS256 signature, tid allowlist, v2.0 issuer, audience, exp
    alt Invalid / Expired / Network Error
        API-->>Login: 401 token_expired / 403 tenant_not_allowed / 503 auth_service_unavailable
    else Valid Token
        API->>DB: Upsert user (first ADMIN_EMAILS as active admin, others as pending) and record activity
        API-->>Login: 200 OK { id, role, status, teams }
        Login->>API: POST /api/workspace-open { eventId }
        Login-->>User: Render AdminPortal or MemberPortal
    end
```
*Figure 2: Microsoft Entra ID sign-in, JWKS JWT verification, idempotent session audit logging, and portal routing.*

### 5.2 Smart Work Planning & Outlook OBO Scheduling

```mermaid
sequenceDiagram
    autonumber
    actor Officer as Officer / Manager
    participant Cal as TeamCalendar.jsx
    participant API as Express Planning Routes
    participant OBO as Planning Outlook Adapter (planningOutlook.js)
    participant Graph as Microsoft Graph API
    participant Sched as Smart Schedule Engine (smartSchedule.js)
    participant DB as PostgreSQL (duties / schedule_*)

    Officer->>Cal: Open My Plan / Request Draft Schedule
    par Client Visual Calendar Overlay
        Cal->>Graph: GET /v1.0/me/calendarView (browser Calendars.Read)
    and Server Planning State
        Cal->>API: GET /api/planning/calendar + GET /api/planning/drafts
        API->>DB: Query duties, duty_assignments, exceptions, preferences
        API-->>Cal: Return duties, active draft & progress
    end
    Officer->>Cal: Click "Generate schedule" -> POST /api/planning/drafts
    API->>OBO: Exchange user API token via OBO (ENTRA_PLANNING_CLIENT_SECRET)
    OBO->>Graph: GET /v1.0/me/calendarView ($select start,end,isAllDay,showAs)
    alt OBO Secret Missing / Consent Denied / Incomplete
        Graph-->>OBO: Error or incomplete paging
        OBO-->>API: Fail-closed { complete: false, issue }
    else Complete Outlook Free/Busy
        Graph-->>OBO: Busy intervals in Asia/Singapore
        API->>Sched: Compute capacity-aware day/week slots (splits, travel legs, lunch, SLA order)
        API->>DB: Persist draft in schedule_drafts + schedule_entries
        API-->>Cal: 201 Created { draft }
    end
```
*Figure 3: Smart Planning workflow combining direct client Graph calendar display with fail-closed server-side Outlook OBO availability checks.*

### 5.3 Case Creation & Transactional Operational Updates

```mermaid
sequenceDiagram
    autonumber
    actor Officer as Manager / Officer
    participant UI as CaseActionCentre / CaseDetails
    participant API as Express Case Routes
    participant Store as cases.js & caseRules.js
    participant DB as PostgreSQL

    Officer->>UI: Submit Case Create / Stage Move / Blocker / Evidence Upload
    UI->>API: POST /api/cases or /blockers or /evidence (Bearer JWT)
    API->>API: Authenticate JWT + Verify active manager/member role
    API->>Store: Load case scoped by team_memberships / owner_id (404 if out of scope)
    Store->>Store: Enforce caseRules invariants (version lock, editable state, closure gaps, safety gates)
    alt Business Rule or Permission Violated
        Store-->>API: RuleError (400 / 403 / 409 / 413 / 501)
        API-->>UI: JSON error { code, message }
    else Valid Mutation
        Store->>DB: BEGIN -> Update operational table + bump cases.version -> Insert case_history + Insert activity -> COMMIT
        API-->>UI: 200 OK / 201 Created (updated hydrated case + history)
    end
```
*Figure 4: Single-transaction operational mutation with optimistic version checking, scope isolation, and append-only audit persistence.*

### 5.4 Inbound Routing & Outbound WhatsApp Messaging with Live SSE Synchronisation

```mermaid
sequenceDiagram
    autonumber
    actor Contact as Resident / Contractor
    participant Meta as Meta WhatsApp Cloud API
    participant Hook as Standalone Webhook Receiver
    participant DB as Railway PostgreSQL
    participant Bus as Main API SSE Bus (whatsappStream.js)
    participant Officer as CaseCommsWorkspace.jsx

    Note over Officer,Bus: Persistent GET /api/whatsapp/stream (Bearer SSE) subscribed via LISTEN syncai_wa_sync
    Contact->>Meta: Send inbound WhatsApp message
    Meta->>Hook: POST /api/webhooks/whatsapp (X-Hub-Signature-256)
    Hook->>Hook: Verify HMAC-SHA256 rawBody + parse & normalize E.164 phones
    Hook->>DB: Dedup insert (whatsapp_webhook_events) + check active cases / whatsapp_conversation_routes
    alt Unambiguous Active Case or Designated Route
        Hook->>DB: Insert matched message into case_whatsapp_messages
    else Ambiguous Multi-Case or Unlinked Number
        Hook->>DB: Insert unmatched message with candidate_case_ids
    end
    DB-->>Bus: Trigger trg_case_whatsapp_messages_notify -> pg_notify('syncai_wa_sync')
    Bus->>DB: filterScopedCaseIds(subscriber.user, candidateIds)
    Bus-->>Officer: Push SSE event: wa_sync (contactId, senderUserId) -> mergeThreadMessages + per-user unread badge + stale-draft alert
    Officer->>Bus: Staff edits reply, ticks Confirm -> POST /api/cases/:id/whatsapp/send (client_request_id, sendMethod)
    Bus->>DB: Lock case/contact (consent, active, allowlist, 24h window) -> Insert status='sending' + sender_role/send_method
    Bus->>Meta: POST /{apiVersion}/{phoneNumberId}/messages
    Meta-->>Bus: 200 OK { messages: [{ id: wamid }] } (or error / timeout)
    Bus->>DB: Update status='accepted' (or failed/delivery_unknown) + update shared reply state + delete caller draft + case_history + activity
    Meta->>Hook: Async webhook status POST (sent -> delivered -> read)
    Hook->>DB: Monotonic status update -> trigger pg_notify -> SSE updates bubble & sidebar status across authorised staff
```
*Figure 5: End-to-end inbound webhook routing, cross-process PostgreSQL LISTEN/NOTIFY SSE push, shared company WhatsApp attribution/per-user unread tracking, and duplicate-safe outbound messaging.*

### 5.5 AI-Assisted Communication Drafting & Case Intelligence

```mermaid
sequenceDiagram
    autonumber
    actor Officer as Officer / Manager
    participant Comms as CaseCommsWorkspace.jsx
    participant API as Express Case Comms Routes
    participant Guard as Privacy Context Builder (caseComms.js)
    participant Groq as Groq API (openai/gpt-oss-120b)

    Officer->>Comms: Click Suggest Reply / Summarise / Translate / Identify Follow-ups
    Comms->>API: POST /api/cases/:id/whatsapp/draft (or summarize / translate / analyze)
    API->>Guard: buildDraftContext() — enforce case & contact scope
    Guard->>Guard: Replace contact name with [Recipient], redact NRIC/phone/email/block/unit, check prompt injection
    alt GROQ_API_KEY Configured
        API->>Groq: POST chat/completions (temperature 0.2, only sanitized payload & counts)
        Groq-->>API: Structured JSON { draft, cautions } (or summary / actions / translation)
    else Groq Unconfigured / Timeout / Failure
        API->>API: Execute deterministic fallback (buildDeterministicReply / Summary / Actions)
    end
    API-->>Comms: Return editable text + fallbackReason + privacy preview metadata
    Comms-->>Officer: Populate editable composer / review cards (human review required before Send or Save Checkpoint)
```
*Figure 6: Privacy-minimised AI communication workflow enforcing PII redaction, injection checks, deterministic fallbacks, and human confirmation before outbound or database commits.*
