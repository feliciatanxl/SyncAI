# SyncAI System Architecture Specification

**Project:** SyncAI — EM Services 12i Smart Work Planner  
**Team:** Team 24  
**Scope:** Authoritative Group System Architecture (Full Integrated Application & Deployment Topology)  
**Baseline:** `origin/main` at `f156e7c` (PR #40) + Railway full-stack production preparation on `feature/railway-fullstack-deployment` ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42); deployment build/Caddy/CI/CodeQL verified on `060d884`, live Railway deployment pending approval)

---

## 1. Architecture Overview

### 1.1 Purpose and Operational Problem

SyncAI is an AI-assisted smart work planning and case management platform developed for **EM Services** and Singapore **Town Council** estate operations. Town Council Property Officers and Managers oversee reactive resident complaints, cyclical inspections, contractor dependencies, and statutory safety deadlines while balancing Outlook calendars and resident/contractor communications. Generic to-do tools lack estate-specific safety prioritisation, mandatory closure checklists, auditable communication trails, and protection against overloaded schedules.

### 1.2 User Roles, Personas & External Actors

| Actor / Role | Type / Auth | Access Scope & Core Responsibilities |
| :--- | :--- | :--- |
| **Administrator (`admin`)** | Active Entra account (`role = 'admin'`) | Manages user account approvals (`pending` -> `active` / `disabled`), role assignments, `teams` & `team_memberships`, non-secret organisation WhatsApp settings and live Meta verification probes (`GET`/`PATCH /api/admin/whatsapp/settings`, `POST /api/admin/whatsapp/verify`), and reads the governance `activity` log (`GET /api/activity`). Administrators are blocked (`403`) from operational casework, WhatsApp threads/streams, planning calendars, and resident data. |
| **Manager / Supervisor (`manager`)** | Active Entra account (`role = 'manager'`) | Leads one or more teams (`team_memberships.kind = 'manager'`). Oversees team cases, edits case details (`expectedVersion`), reassigns within managed teams, closes ready cases (`closed`), cancels/reinstates/archives/restores cases, verifies/rejects evidence, signs off mandatory checkpoints, manages WhatsApp routes, assigns/edits team duties, approves planning AI advice on synthetic fixtures, and reviews team email intake (`GET /api/planning/email-imports*`, `GET /api/case-intake*`). Also uses own My Plan calendar and read-only To Do. |
| **Team Member / Property Officer (`member`)** | Active Entra account (`role = 'member'`, max 1 team) | Manages cases assigned to self (`cases.owner_id = user.id`). Creates self-assigned cases, adds notes/manual comms/contacts/evidence/non-mandatory checkpoints/blockers, replies on WhatsApp within open 24h windows, manages private drafts, requests WhatsApp triage/routing for own cases, updates own planning preferences/exceptions/drafts/progress, creates own flexible tasks (`A001`), submits synthetic To Do email duties (`A003`), and views read-only team calendar & Outlook/To Do. |
| **Pending / Disabled Account** | `status IN ('pending', 'disabled')` | Pending accounts access only onboarding profile (`GET /api/me`), Settings, and non-operational Ask SyncAI usage help. Disabled accounts receive `403` across operational APIs. |
| **External Residents & Contractors** | External (No SyncAI login) | Exchange WhatsApp messages via Meta Cloud API against SyncAI's connected company WhatsApp Business line, or submit complaint emails routed through Power Automate. |

### 1.3 System Topology & Deployment Verification State

SyncAI strictly distinguishes **currently live Railway services**, **prepared full-stack production deployment artifacts**, and **prototype-only / stubbed capabilities**:

| Layer / Service | Status in Repository & Railway | Host / Runtime & Security Boundary |
| :--- | :--- | :--- |
| **`Postgres` (Shared Database)** | **Live on Railway** (PostgreSQL 18, migrations `V1–V14` applied) | Railway private network (`postgres.railway.internal:5432`) with `verifySchema` read-only check on startup; hosts **34 tables** (`33` application tables + `schema_migrations`) and `pg_notify('syncai_wa_sync')` trigger. |
| **`syncai-webhook` (Webhook Receiver)** | **Live on Railway** (`https://syncai-webhook-production.up.railway.app`) | Isolated Node.js 22 / Express 5 process ([`server/src/webhookServer.js`](../../../server/src/webhookServer.js), [`railway.webhook.toml`](../../../server/railway.webhook.toml)). Mounts **only** `GET /health` and `GET`/`POST /api/webhooks/whatsapp` (HMAC-SHA256 raw-body verified). Holds **zero** Entra, Groq, Email Intake, or outbound Meta access tokens; sets `TRUST_PROXY=1`. |
| **`syncai-api` (Main Express Backend)** | **Deployment Prepared** ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42); CI passed at `060d884`; pending merge & live Railway env/deploy) | Private Node.js 22 / Express 5 process ([`server/src/index.js`](../../../server/src/index.js), [`railway.api.toml`](../../../server/railway.api.toml), port `3000`, `syncai-api.railway.internal:3000`, `TRUST_PROXY=2`, health check `/api/health`). Enforces Entra ID JWT verification (`jose`), RBAC, planning engine, Outlook OBO, Groq AI, outbound Meta sending, email intake, and PostgreSQL `LISTEN` SSE bus. |
| **`syncai-frontend` (Production SPA + Reverse Proxy)** | **Deployment Prepared** ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42); Docker build + `caddy-ci` smoke check passed at `060d884`; pending merge & live Railway deploy) | Multi-stage Docker build ([`client/Dockerfile`](../../../client/Dockerfile)) serving React 19 + Vite `dist/` via **Caddy 2** ([`client/Caddyfile`](../../../client/Caddyfile)) on Railway `PORT`. Terminates Railway Edge HTTPS -> Caddy (`trusted_proxies` + `trusted_proxies_strict`) -> proxies `/api/*` privately to `syncai-api.railway.internal:3000` with `flush_interval -1` (unbuffered SSE + streamed AI responses), preserves `Authorization` headers and multipart uploads/downloads, serves SPA fallbacks (`/login`, `/app`, `/status/*`), enforces security headers/CSP, and receives **only** public `VITE_*` variables (`VITE_API_BASE_URL=/api`). |
| **Static Prototype (`prototype/`)** | **Live on GitHub Pages** (`deploy-pages.yml` from `main`) & local `python prototype/serve.py` | Standalone zero-backend ES modules demonstrating full UI workflows plus **prototype-only** Category D (Ripple Intelligence, Attendance/MC reshuffle) and Category G (hierarchical Approvals Queue). |

### 1.4 Module Implementation Maturity Classification

| Capability | Classification | Verification Evidence |
| :--- | :--- | :--- |
| **Entra ID Auth, RBAC, Users, Teams & Governance Audit (`Category G` core)** | **Fully Implemented** | End-to-end across [`msal.js`](../../../client/src/auth/msal.js), [`auth.js`](../../../server/src/auth.js), [`AdminPortal.jsx`](../../../client/src/pages/AdminPortal.jsx), [`teams.js`](../../../server/src/teams.js), and [`db.js`](../../../server/src/db.js). |
| **Case Action Centre (`Category C` CRUD, Evidence Revisions, Checkpoints, Blockers, Comms)** | **Fully Implemented** | End-to-end across [`cases.js`](../../../server/src/cases.js), [`caseRules.js`](../../../server/src/caseRules.js), [`caseComms.js`](../../../server/src/caseComms.js), [`evidenceFiles.js`](../../../server/src/evidenceFiles.js), and [`CaseActionCentre.jsx`](../../../client/src/features/cases/CaseActionCentre.jsx). |
| **WhatsApp Cloud API, Routing, Per-User Unreads, Private Drafts & SSE Push (`Category C`)** | **Implemented & Webhook Live-Verified** *(API/Frontend awaiting full-stack Railway deploy)* | [`whatsapp.js`](../../../server/src/whatsapp.js), [`whatsappStream.js`](../../../server/src/whatsappStream.js), [`webhookServer.js`](../../../server/src/webhookServer.js), [`WhatsAppIntegrationCard.jsx`](../../../client/src/components/WhatsAppIntegrationCard.jsx). Live `syncai-webhook` verified; outbound template UI kept hidden (`SHOW_WHATSAPP_TEMPLATES = false`) in MVP while template routes remain active. |
| **Smart Planning & Duty Scheduling (`Category B`: `B011–B020`, `A001` Quick Tasks, Travel, Splits)** | **Implemented (Verification Gaps Noted)** | [`dutyStore.js`](../../../server/src/dutyStore.js), [`smartSchedule.js`](../../../server/src/smartSchedule.js), [`TeamCalendar.jsx`](../../../client/src/features/planning/TeamCalendar.jsx). `B014` verified on a personal Microsoft account; school/EMS tenant consent, live MS manager sign-in, and Railway `syncai-api` runtime verification for V12–V14 remain open (`F-55`, `F-30`). |
| **Email-to-Smart-Planning Pilot (`A003`, `A007`, `A010`)** | **Implemented (Synthetic Pilot Only)** | Restricted strictly to approved synthetic To Do tasks ([`emailPlanning.js`](../../../server/src/emailPlanning.js), [`duplicateIssues.js`](../../../server/src/duplicateIssues.js), [`emailTaskAi.js`](../../../server/src/emailTaskAi.js)). |
| **AI Services (Ask SyncAI, Case Briefs, Comms Intelligence, Planning AI)** | **External Groq Optional (with Deterministic / Restricted Fallback)** | Calls Groq `openai/gpt-oss-120b` ([`assistant.js`](../../../server/src/assistant.js)) when `GROQ_API_KEY` is configured; deterministic fallbacks handle unconfigured/timeout states on Ask SyncAI & Cases. Planning AI (`planningAdvisor.js`) runs strictly on synthetic fixtures. |
| **Microsoft Graph Read-Only (Outlook Calendar, Microsoft To Do, Profile) & Server OBO** | **Client Read-Only Implemented; Server OBO Requires Secret + Consent** | Client executes `GET /v1.0/me/*` ([`graph.js`](../../../client/src/lib/graph.js)) without server persistence; [`planningOutlook.js`](../../../server/src/planningOutlook.js) exchanges OBO `Calendars.Read` when `ENTRA_PLANNING_CLIENT_SECRET` + tenant consent exist. |
| **Power Automate Case Email Intake** | **Backend Implemented (UI Pending)** | `POST /api/integrations/email-intake` and `GET /api/case-intake*` implemented in [`emailIntake.js`](../../../server/src/emailIntake.js); Case Action Centre intake triage UI not yet built ([handover](../category-b/case-action-centre-email-handover.md)). |
| **My Tasks (`Phase 5B`), Ripple Intelligence (`Category D`), Attendance & Case Approvals (`Category G` workflow)** | **Proposed / Prototype-Only / `501` Stubs** | Client `tasks` tab hosts Microsoft To Do inside a `ComingSoon` shell ([`MY_TASKS_PROPOSAL.md`](../category-b/MY_TASKS_PROPOSAL.md)). Ripple (`ripple.js`) & Attendance (`attendance.js`) & Approval Queue (`approval-governance.js`) run in `prototype/`; full-stack `/request/decision`, `/reassignment`, member closure requests & closed reopen return `501` ([`app.js`](../../../server/src/app.js)). |

---

## 2. Authoritative Group System Architecture Diagram

```mermaid
flowchart TB
    subgraph Users["Users & External Actors"]
        Admin["Admin User<br/>(Account, Team, Audit & Org WA Governance)"]
        Manager["Manager / Supervisor<br/>(Team Cases, Planning Approvals, Intake Queue)"]
        Member["Team Member / Property Officer<br/>(Own Cases, Personal Plan, Own Tasks, To Do)"]
        Resident["External Resident / Contractor<br/>(WhatsApp Mobile & Email Sender)"]
    end

    subgraph DevOps["CI/CD & Source Delivery"]
        GitHub["GitHub Repository (feliciatanxl/SyncAI)<br/>main + feature/railway-fullstack-deployment"]
        GHA["GitHub Actions CI/CD<br/>.github/workflows/ci.yml (Proto/Server PG 16&18/Client Docker)<br/>deploy-pages.yml (Prototype -> GitHub Pages)"]
    end

    subgraph EdgeHost["Production Frontend Host & Reverse Proxy — syncai-frontend (Prepared)"]
        RailwayEdge["Railway Edge TLS Proxy<br/>Public HTTPS Domain"]
        Caddy["Caddy 2 Web Server (client/Dockerfile + Caddyfile)<br/>• Serves React 19 + Vite Static dist/<br/>• SPA Fallbacks (/login, /app, /status/*) & /healthz<br/>• Security Headers, CSP, Cache Policy<br/>• Unbuffered Reverse Proxy /api/* (flush_interval -1)"]
        subgraph ClientSPA["React 19 + Vite SPA (Browser Runtime — Only VITE_* Public Config)"]
            MSAL["MSAL Browser (@azure/msal-browser)<br/>OIDC PKCE + Incremental Graph Consent"]
            Portals["PortalShell, Auth Gate, AdminPortal, MemberPortal,<br/>CaseActionCentre, TeamCalendar, AssistantChat,<br/>MicrosoftToDo, EmailPlanningReview, Notifications"]
        end
    end

    subgraph PrivateNet["Railway Private Network (Zero Public Ingress on API & DB)"]
        subgraph MainAPI["Express 5 API Backend — syncai-api:3000 (Prepared; TRUST_PROXY=2)"]
            SecMW["Rate Limits (300/15m IP, AI/WA/Intake), Headers,<br/>JSON 100KB / Intake 48KB / Multipart 5MB"]
            AuthMW["Entra JWT Verifier (auth.js: RS256 JWKS)<br/>+ Active DB Role/Status Check"]
            CaseDomain["Case Action Centre & Comms<br/>(cases.js, caseRules.js, caseComms.js,<br/>evidenceFiles.js, whatsapp.js)"]
            PlanDomain["Smart Planning & Email Intake<br/>(dutyStore.js, smartSchedule.js, duties.js,<br/>scheduleWorkflow.js, emailPlanning.js, emailIntake.js)"]
            SSEBus["Real-Time Stream Bus (whatsappStream.js)<br/>GET /api/whatsapp/stream + PG LISTEN<br/>POST /api/assistant (Streaming Text)"]
            AIAdapter["AI Orchestrator & Guardrails<br/>(assistant.js, planningAdvisor.js, guardrails.js)<br/>PII Redaction & Deterministic Fallbacks"]
            OBOAdapter["Outlook OBO Client (planningOutlook.js)<br/>+ Graph Task Verifier"]
        end

        PG[("Railway Postgres (LIVE — postgres.railway.internal:5432)<br/>34 Tables Across V1-V14 + Baseline SCHEMA & DUTY_SCHEMA<br/>• Core: users, teams, team_memberships, activity<br/>• Category C: cases, case_*, user_notification_reads, whatsapp_*<br/>• Category B: duties, duty_*, schedule_*, planning_*, case_email_intake*<br/>• Trigger: notify_whatsapp_sync() -> NOTIFY syncai_wa_sync")]
    end

    subgraph WebhookIsolated["Isolated Public Webhook Service — syncai-webhook (LIVE on Railway)"]
        HookApp["Standalone Express Ingress (webhookServer.js — TRUST_PROXY=1)<br/>• Mounts ONLY GET /health, GET/POST /api/webhooks/whatsapp<br/>• Zero Entra, Groq, Email Intake, or Outbound WA Tokens<br/>• HMAC-SHA256 Raw Body Check + dbRetry Exponential Backoff"]
    end

    subgraph ExternalServices["External Cloud & Microsoft 365 Services"]
        EntraID["Microsoft Entra ID<br/>(OIDC Login, JWKS Public Keys, OBO Token Exchange)"]
        GraphCal["Microsoft Graph: Outlook Calendar<br/>(/me/calendarView — Browser Display & Server OBO Busy Free/Busy)"]
        GraphToDo["Microsoft Graph: Microsoft To Do<br/>(/me/todo/lists — Browser Display & Import Source Check)"]
        PowerAuto["Power Automate Cloud Flow<br/>(Shared Mailbox -> HTTP POST 64-Hex Bearer)"]
        GroqAPI["Groq AI API<br/>(openai/gpt-oss-120b JSON & Stream)"]
        MetaWA["Meta WhatsApp Cloud API<br/>(Outbound Send/Templates & Inbound/Status Webhooks)"]
    end

    Admin & Manager & Member -->|HTTPS SPA + Bearer SSE| RailwayEdge
    RailwayEdge --> Caddy
    Caddy --> ClientSPA
    Caddy -->|Private HTTP /api/* + SSE Stream| SecMW

    MSAL <-->|OIDC + Scope Tokens| EntraID
    Portals -->|Direct Read-Only GET Bearer Token| GraphCal
    Portals -->|Direct Read-Only GET Bearer Token| GraphToDo

    SecMW --> AuthMW
    AuthMW -->|Validate JWKS| EntraID
    AuthMW --> CaseDomain & PlanDomain & SSEBus & AIAdapter

    CaseDomain <-->|Outbound Send / Templates| MetaWA
    PlanDomain --> OBOAdapter
    OBOAdapter -->|OBO Grant| EntraID
    OBOAdapter -->|Calendars.Read & Task Verify| GraphCal & GraphToDo
    AIAdapter -->|Sanitised Non-PII / Synthetic Only| GroqAPI
    PowerAuto -->|HTTPS POST /api/integrations/email-intake| SecMW

    Resident <-->|WhatsApp Mobile| MetaWA
    Resident -->|Email| PowerAuto
    MetaWA -->|Signed Webhook POST| HookApp

    CaseDomain & PlanDomain -->|Parameterized SQL pg| PG
    HookApp -->|Private SQL + Retry Backoff| PG
    PG -.->|AFTER INSERT/UPDATE NOTIFY syncai_wa_sync| SSEBus
    SSEBus -.->|SSE wa_sync Frames & Stream Chunks| Caddy

    GitHub -->|Push / PR| GHA
    GHA -.->|Wait for CI Deploy| EdgeHost & MainAPI
```
*Figure 1: Authoritative SyncAI Group System Architecture showing production React/Caddy hosting, private Express API & Postgres networking, live isolated WhatsApp webhook ingress, Microsoft 365 & Entra boundaries, Groq guardrails, SSE real-time flow, and CI/CD pipeline.*

---

## 3. Architecture Communication & Security Flows

| Flow | Source -> Destination | Protocol & Security Boundary | Key Behaviour & Ownership |
| :--- | :--- | :--- | :--- |
| **Entra Authentication & RBAC** | Browser MSAL -> Entra ID -> `syncai-frontend` -> `syncai-api` | OAuth 2.0 PKCE + `RS256` Bearer JWT (`api://<ENTRA_CLIENT_ID>/access_as_user`) checked against Entra JWKS (`jose`) | New sign-ins enter as `pending` (`member` role); `admin` approves accounts and manages `teams`/`team_memberships`. DB role/status overrides every request; `admin` receives `403` on cases, comms, and planning. |
| **Production Reverse Proxy & Streaming** | Browser -> Railway Edge -> `syncai-frontend` (Caddy 2) -> `syncai-api` (`syncai-api.railway.internal:3000`) | Public HTTPS -> Private HTTP (`TRUST_PROXY=2`, `API_UPSTREAM`, `flush_interval -1`) | Preserves `/api/*` paths, Bearer headers, 5 MB multipart uploads/downloads, `GET /api/whatsapp/stream` SSE frames, and `POST /api/assistant` `text/plain` streaming without proxy buffering or CORS cross-origin exposure. |
| **Outlook Calendar & Microsoft To Do** | Browser (`graph.js`) & `syncai-api` (`planningOutlook.js`, `emailPlanning.js`) -> Microsoft Graph | Direct delegated browser GET (`User.Read`, `Calendars.Read`, `Tasks.Read`) & Server OBO (`ENTRA_PLANNING_CLIENT_SECRET`, `Calendars.Read`) | Client calendar/To Do lists remain transient display only (not persisted in PG). Server OBO fails closed (`outlookStatus: 'unknown'`) when unavailable, blocking schedule edits/acceptance safely (`409 outlook_unverified`). |
| **Groq AI & PDPA Guardrails** | Case / Planning / Ask SyncAI -> `guardrails.js` / `caseComms.js` / `planningAdvisor.js` -> Groq API | HTTPS `POST` (`GROQ_API_KEY`, server-side only, `openai/gpt-oss-120b`) | Strips NRIC/FIN, phones, emails, blocks, units, and postal codes; rejects prompt injections; restricts Planning AI & Email Task AI strictly to approved synthetic fixtures; uses deterministic fallbacks if unset/timeout. |
| **Inbound WhatsApp Webhook & Live SSE** | Meta Cloud API -> `syncai-webhook` -> Railway `Postgres` -> `syncai-api` (`whatsappStream.js`) -> Client | Raw-byte `X-Hub-Signature-256` (`HMAC-SHA256`) + `pg_notify('syncai_wa_sync')` + Bearer `fetch` SSE (`25s` keepalive, `60ms` coalesce) | `syncai-webhook` holds no Entra/Groq/outbound WA secrets; deduplicates via `whatsapp_webhook_events`; routes via `whatsapp_conversation_routes`; DB trigger wakes `syncai-api`, which scope-filters `wa_sync` frames per user. |
| **Outbound WhatsApp Send & Attribution** | Officer/Manager -> `syncai-api` -> Meta Cloud API -> Webhook Receipts | Entra Bearer + `confirmed: true` + `client_request_id` + 24h customer-initiated window -> HTTPS `POST` | Checks active contact, `consent_status = 'granted'`, allowlist, and 24h window; inserts `'sending'` row before calling Meta; tracks per-user unreads (`case_whatsapp_message_reads`), private drafts, and retries. |
| **Power Automate Case Email Intake** | Power Automate -> `syncai-frontend` / `syncai-api` `/api/integrations/email-intake` -> `Postgres` | HTTPS JSON (`48 KB`, UTF-8) + constant-time `64-hex` `EMAIL_INTAKE_SECRET` (`60 req/min`) | Maps allowlisted mailbox to `team_id`; deduplicates `(source_mailbox, message_id)`; stores deterministic extraction in `case_email_intake` (`GET /api/case-intake*` for managers; intake review UI pending). |

---

## 4. Infrastructure, Secrets Isolation & CI/CD

### 4.1 Secrets Separation Across Services

- **`syncai-frontend` (Public Build Only):** Contains `VITE_ENTRA_CLIENT_ID`, `VITE_ENTRA_TENANT_ID`, `VITE_API_BASE_URL=/api`, optional `VITE_ENTRA_REDIRECT_URI`/`VITE_API_SCOPE`, and private `API_UPSTREAM`. Zero server credentials (`DATABASE_URL`, `GROQ_API_KEY`, Meta tokens, client secrets).
- **`syncai-api` (Private Express Container):** Holds `DATABASE_URL`, `ENTRA_CLIENT_ID`, `ALLOWED_TENANT_IDS`, `ADMIN_EMAILS`, `ENTRA_PLANNING_CLIENT_SECRET`, `GROQ_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, and optional `EMAIL_INTAKE_*`. Configured with `TRUST_PROXY=2` and read-only startup `verifySchema()`.
- **`syncai-webhook` (Public Isolated Webhook Ingress):** Holds only `DATABASE_URL`, `PORT`, `TRUST_PROXY=1`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_RETENTION_DAYS`.

### 4.2 CI/CD Pipeline & Deployment Runbook

- **GitHub Actions ([`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)):** Runs `prototype/tests/*.test.mjs` under `faketime '2026-11-16 09:00:00'`, runs `server` unit & PostgreSQL `16-alpine` + `18-alpine` integration suites with `SYNCAI_REQUIRE_DB_TESTS=true` (`skipped 0` gate), runs `client` `oxlint`, Vitest, and `vite build`, validates `docker build` for `client/Dockerfile` (`caddy validate`), and executes a live `caddy-ci` container runtime check (SPA routing, security headers, streaming, and proxy header handling). Verified green on PR #42 (`060d884`, CI run `53153470085`) alongside CodeQL (`53153468311`, `0` alerts).
- **GitHub Pages ([`.github/workflows/deploy-pages.yml`](../../../.github/workflows/deploy-pages.yml)):** Publishes static `prototype/` on pushes to `main`.
- **Railway Deployment Runbook:** See [`docs/railway-deployment.md`](../../railway-deployment.md) for service root directories, reference variables (`${{Postgres.DATABASE_URL}}`, `${{syncai-api.RAILWAY_PRIVATE_DOMAIN}}`), Entra SPA production redirect URI registration, smoke checks, and rollback procedures.
- **Database Safeguard (F-55 / F-30):** Remote deployments never run automatic schema migrations (`verifySchema()` fails closed on mismatch); migrations V12–V14 are recorded in the shared PostgreSQL deployment ledger, and live `verifySchema` confirms database readiness when `syncai-api` starts.

---

## 5. Supplementary Sequence Diagrams

### 5.1 Microsoft Entra ID Authentication & Session Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User as Officer / Manager / Admin
    participant SPA as syncai-frontend (MSAL + Caddy)
    participant Entra as Microsoft Entra ID
    participant API as syncai-api (auth.js)
    participant DB as Railway PostgreSQL (users / activity)

    User->>SPA: Open /login -> "Sign in with Microsoft"
    SPA->>Entra: OIDC PKCE (openid, profile, User.Read, access_as_user)
    Entra-->>SPA: Access Token & Account (cached in sessionStorage)
    SPA->>API: POST /api/signin { eventId, switched } (via Caddy /api/*)
    API->>Entra: Fetch JWKS public signing keys (jose)
    API->>API: Verify RS256 signature, tid, v2.0 issuer, audience, scope
    alt Invalid / Expired / Network Error
        API-->>SPA: 401 token_expired / 403 tenant_not_allowed / 503 auth_service_unavailable
    else Valid Token
        API->>DB: Upsert user (pending unless bootstrap ADMIN_EMAILS) + idempotent activity row
        API-->>SPA: 200 OK { id, role, status, teams }
        SPA->>API: POST /api/workspace-open { eventId }
        SPA-->>User: Render AdminPortal or MemberPortal
    end
```
*Figure 2: Microsoft Entra ID sign-in, JWKS JWT verification, idempotent session audit logging, and portal routing.*

### 5.2 Smart Work Planning & Outlook OBO Scheduling

```mermaid
sequenceDiagram
    autonumber
    actor Officer as Officer / Manager
    participant Cal as TeamCalendar.jsx
    participant API as syncai-api Planning Routes
    participant OBO as planningOutlook.js
    participant Graph as Microsoft Graph API
    participant Sched as smartSchedule.js
    participant DB as Railway PostgreSQL (duties / schedule_*)

    Officer->>Cal: Open My Plan / Request Draft Schedule
    par Client Visual Overlay
        Cal->>Graph: GET /v1.0/me/calendarView (browser Calendars.Read)
    and Server Planning State
        Cal->>API: GET /api/planning/calendar + GET /api/planning/drafts
        API->>DB: Query duties, assignments, exceptions, preferences, progress
        API-->>Cal: Return duties, active draft & progress
    end
    Officer->>Cal: Click "Generate schedule" -> POST /api/planning/drafts
    API->>OBO: Exchange user token via OBO (ENTRA_PLANNING_CLIENT_SECRET)
    OBO->>Graph: GET /v1.0/me/calendarView ($select start,end,isAllDay,showAs)
    alt OBO Secret Missing / Consent Denied / Incomplete
        Graph-->>OBO: Error or incomplete paging
        OBO-->>API: Fail-closed { complete: false, issue }
    else Complete Outlook Free/Busy
        Graph-->>OBO: Busy intervals in Asia/Singapore
        API->>Sched: Place day/week slots (splits, travel legs, lunch, SLA order)
        API->>DB: Persist schedule_drafts + schedule_entries
        API-->>Cal: 201 Created { draft }
    end
```
*Figure 3: Smart Planning workflow combining direct client Graph calendar display with fail-closed server Outlook OBO availability checks.*

### 5.3 Inbound WhatsApp Webhook, PostgreSQL NOTIFY & Live SSE Flow

```mermaid
sequenceDiagram
    autonumber
    actor Contact as Resident / Contractor
    participant Meta as Meta WhatsApp Cloud API
    participant Hook as syncai-webhook (LIVE)
    participant PG as Railway Postgres (LIVE)
    participant API as syncai-api (whatsappStream.js)
    participant Caddy as syncai-frontend (Caddy flush_interval -1)
    participant UI as CaseCommsWorkspace.jsx

    Note over UI,API: Active GET /api/whatsapp/stream (Bearer SSE) listening on syncai_wa_sync
    Contact->>Meta: Send inbound WhatsApp message
    Meta->>Hook: POST /api/webhooks/whatsapp (X-Hub-Signature-256)
    Hook->>Hook: Verify HMAC-SHA256 + normalizeWebhookPhone (E.164)
    Hook->>PG: Dedup (whatsapp_webhook_events) + check active cases / whatsapp_conversation_routes
    Hook->>PG: Insert matched or unmatched row into case_whatsapp_messages
    PG-->>API: Trigger notify_whatsapp_sync() -> NOTIFY syncai_wa_sync
    API->>PG: filterScopedCaseIds(subscriber.user, candidateIds)
    API-->>Caddy: SSE event: wa_sync (60ms coalesce, unbuffered)
    Caddy-->>UI: Stream frame -> update thread, unread badge & notifications
    Officer->>Caddy: Confirm reply -> POST /api/cases/:id/whatsapp/send
    Caddy->>API: Private HTTP forward (Authorization + requestId preserved)
    API->>PG: Lock case/contact (consent, allowlist, 24h window) -> insert 'sending' + attribution
    API->>Meta: POST /{version}/{phoneNumberId}/messages
    Meta-->>API: 200 OK { messages: [{ id: wamid }] }
    API->>PG: Update 'accepted' + clear caller draft + case_history + activity
```
*Figure 4: End-to-end inbound webhook routing (`syncai-webhook`), cross-process PostgreSQL `LISTEN/NOTIFY` SSE streaming through Caddy, and duplicate-safe outbound Meta delivery (`syncai-api`).*

### 5.4 AI Communication Intelligence, Synthetic Planning AI & Email Intake

```mermaid
sequenceDiagram
    autonumber
    actor User as Officer / Manager
    participant Client as React SPA (CaseComms / EmailReview)
    participant Flow as Power Automate
    participant API as syncai-api
    participant Guard as guardrails.js / caseComms.js / planningAdvisor.js
    participant Groq as Groq API (openai/gpt-oss-120b)
    participant DB as Railway Postgres

    Flow->>API: POST /api/integrations/email-intake (64-hex Bearer Secret, 48 KB limit)
    API->>DB: Dedup + deterministic extraction -> case_email_intake (+ audit)
    User->>Client: Request Case Brief / WA Draft / Summary / Translation / Follow-ups
    Client->>API: POST /api/cases/:id/brief or /whatsapp/draft etc.
    API->>Guard: Redact PII ([Recipient], strip NRIC/phone/email/block/unit) + injection filter
    alt GROQ_API_KEY Configured
        API->>Groq: POST chat/completions (temperature 0.2, sanitized payload / synthetic fixtures only)
        Groq-->>API: Strict JSON response
    else Unconfigured / Timeout / Failure
        API->>API: Deterministic fallback response (or status: disabled/unavailable in Planning)
    end
    API-->>Client: Editable proposal (human confirmation required before Send or DB commit)
```
*Figure 5: Power Automate email intake ingestion alongside PII-redacted Case AI and synthetic-fixture Planning AI workflows.*
