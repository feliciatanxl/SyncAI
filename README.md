# SyncAI — Smart Work Planner

**Know what matters. Understand what changes. Choose the safer plan.**

SyncAI is an AI-enabled **Smart Work Planner** developed for Town Council Property Officers and their supervisory managers. Built by **IT2134 Team 24** for the **EM Services (EMS) Challenge PS 12i — Smart Work Planner (Microsoft-based)** (NYP School of IT × SCCCI × EM Services Techno Semester, October–November 2026).

---

## The Operational Problem

Town Council Property Officers operate in high-density residential estates, managing 2,500 to 2,700 housing units each. In their daily operations, officers face heavy, competing demands:

- **Genuine public safety hazards:** Lift faults, concrete spalling, exposed electrical wiring, and chute fire risks that demand immediate physical response.
- **Strict statutory and compliance deadlines:** Periodic inspections, lift certifications (BCA), fire safety compliance (SCDF), and Town Council co-funding claim cut-offs that cannot slip without legal exposure.
- **Real service impact vs. loudest-voice bias:** Demanding residents frequently escalate complaints; however, complaint frequency alone does not indicate genuine risk or urgency.
- **Long-term consequences of deferral:** Unaddressed minor defects (such as ceiling seepage) can rapidly penetrate structural rebar, resulting in concrete spalling and major emergency repair expenditures.
- **Time and capacity bottlenecks:** Officers spend substantial portions of their day on resident communication, contractor inspections, and administrative invoice verification, leaving tight margins when emergencies arise.

**SyncAI does not replace the Operations Command Centre (OCC).** The OCC provides situational oversight of where officers are and what events are active. SyncAI complements this by providing forward-looking operational planning and impact intelligence: helping officers and managers structure achievable days and understand the ripple effect before schedules change.

---

## Four Team Workstreams & Interconnected Architecture

SyncAI is **one interconnected Smart Work Planner**, not four independent tools. Developed by **IT2134 Team 24**, the system unites four primary feature workstreams into a single operational workflow:

| Team Member | Feature Workstream | Primary Responsibilities |
| --- | --- | --- |
| **Charlisa Tan** | **Smart Planning** | Calendar-aware scheduling, daily and weekly planning, officer availability, and realistic workload arrangements around meetings and travel buffers. |
| **Felicia Tan** | **Task Visibility** | Task and case visibility, Case Action Centre, Operational Loose-End Intelligence, case progress, blockers, outstanding commitments, and follow-ups. |
| **Shamreen Rizmiya** | **Ripple Intelligence** | Task dependency analysis, disruption impact and downstream consequences, alternative scheduling, and reassignment strategies. |
| **Nann** | **Approvals & Audit** | Management approval workflows, approval hierarchy, decision tracking, and immutable auditability. |

> *Note on Team Allocation:* These areas define primary ownership. Individual subfeatures remain subject to implementation feasibility (not every exploratory brainstorming idea is required to be built). All members contribute across full-stack development, testing, and documentation.

### The Interconnected Operational Loop

The four workstreams connect into a continuous closed-loop operational cycle:

```
    ┌────────────────────────────────────────────────────────┐
    │ 1. Task Visibility (Felicia Tan)                       │
    │    • Surfaces operational cases, blockers, commitments │
    │    • Follow-Up Radar flags unresolved loose ends       │
    └───────────────────────────┬────────────────────────────┘
                                │ Tasks & Case Checkpoints
                                ▼
    ┌────────────────────────────────────────────────────────┐
    │ 2. Smart Planning (Charlisa Tan)                       │
    │    • Fits work around Outlook meetings & travel buffer │
    │    • Generates realistic daily and weekly schedules    │
    └───────────────────────────┬────────────────────────────┘
                                │ Schedule Conflicts & Delays
                                ▼
    ┌────────────────────────────────────────────────────────┐
    │ 3. Ripple Intelligence (Shamreen Rizmiya)              │
    │    • Traces downstream dependency cascade              │
    │    • Evaluates 3 alternatives (No Action/Shift/Assign) │
    └───────────────────────────┬────────────────────────────┘
                                │ Selected Reassignment / Shift
                                ▼
    ┌────────────────────────────────────────────────────────┐
    │ 4. Approvals & Audit (Nann)                            │
    │    • Routes restricted changes to assigned manager     │
    │    • Enforces self-approval guardrails & audit trail   │
    └───────────────────────────┬────────────────────────────┘
                                │ Authorised Decision Applied
                                ▼
       [Updates Case Journey, Officer Schedule & Audit Log]
```

1. **Task Visibility** identifies cases, blockers, and outstanding commitments.
2. **Smart Planning** builds realistic plans using tasks, calendars, and officer availability.
3. **Ripple Intelligence** analyses disruption consequences and compares feasible alternatives.
4. **Approvals & Audit** routes changes requiring authorisation to the correct manager and records the decision.
5. **Approved changes feed back** into task visibility, schedules, case histories, and audit records.

Shared task IDs (`t101`), case IDs (`case-001`), officer IDs (`o1`), team IDs (`team-1`), deadline timestamps, and approval states serve as the unified data foundation connecting these workstreams.

### Operational Reality & Client Criteria Alignment

SyncAI's architecture aligns with essential Town Council operating principles:

- **Client Prioritisation Criteria:** Reflects EM Services' four-tier framework (**1. Service → 2. Safety → 3. Residents' well-being → 4. Actual concern / urgency**).
- **Statutory & Safety Non-Negotiables:** Routine service requests **never** override imminent physical danger (lift breakdowns, falling concrete) or statutory compliance deadlines (BCA, SCDF). Repeat complaint volume awards **0 priority points** to prevent loudest-voice bias.
- **SLA & Appointment Protection:** Monitors strict SLA cut-offs and locks in fixed resident appointments during disruption rescheduling.
- **Authorised Management Hierarchy:** Front-line officers cannot self-approve restricted schedule changes or cross-officer reassignments; decisions require supervisory review.
- **Auditable Communications:** Simulated notification adapters across In-App, Microsoft Teams (proposed), and WhatsApp (proposed) omit sensitive resident data and route users to authenticated in-app approval links (`syncai://approval/...`).
- **OCC Complementarity:** SyncAI complements the Operations Command Centre by providing forward-looking schedule planning and consequence forecasting, without duplicating the OCC's real-time situational tracking.

---

## Flagship USP & Signature Differentiator

### Flagship USP: Operationally Aware AI Scheduling

Unlike generic productivity apps that sort tasks merely by due date or complaint volume, SyncAI plans work around operational reality across three core capabilities:

1. **Consequence-Aware Prioritisation:** Ranks tasks by evaluating genuine safety hazards (+20 pts), mandatory statutory compliance (+25 / +15 pts), service impact (+8 pts), and long-term consequences of delay (+12 pts). Repeat complaints award **0 priority points**—keeping volume visible without distorting operational focus.
2. **Capacity-Aware Scheduling:** Validates task duration estimates against an officer's actual working hours, Outlook meetings, lunch breaks, and travel buffers, proactively flagging mathematically impossible conflicts.
3. **Operational Ripple Intelligence (Signature Proposed Differentiator):** Evaluates how disruptions, delays, or reassignments propagate across multi-level task dependencies, officer capacity, and statutory deadlines before any changes are committed.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      OPERATIONAL RIPPLE INTELLIGENCE                    │
├───────────────────┬─────────────────────────┬───────────────────────────┤
│ 1. Disruption     │ 2. Cascade Evaluation   │ 3. Three Alternatives     │
│    Trigger        │    & Dependencies       │    Side-by-Side           │
├───────────────────┼─────────────────────────┼───────────────────────────┤
│ • Urgent safety   │ • Multi-level traversal │ • Alternative A:          │
│   incident (lift) │   (t103 → t104 → t112)  │   No Action               │
│ • Officer medical │ • Capacity deficits     │ • Alternative B:          │
│   leave (MC)      │ • Protected statutory   │   Reschedule Lower-Impact │
│ • Extra compliance│   deadlines (BCA/SCDF)  │ • Alternative C:          │
│   assignment      │ • Potential defect risk │   Reassign Eligible Work  │
└───────────────────┴─────────────────────────┴───────────────────────────┘
```

### Three-Alternative Scenario Comparison

When an operational disruption occurs, SyncAI evaluates three distinct operational paths:

- **Alternative A: No Action (Baseline):** Demonstrates the operational exposure of doing nothing—highlighting unmitigated deadline slips, breached compliance dates, and customer friction.
- **Alternative B: Reschedule Lower-Impact Work:** Retains work with the assigned officer by deferring routine admin or non-critical inspections to protect mandatory compliance deadlines.
- **Alternative C: Reassign Eligible Work:** Identifies alternative officers with spare capacity and enforces domain certifications (e.g. lift specialist), flagging unqualified officers even if they have available hours.

> **Human-in-the-Loop Decision Support:** AI generates explainable recommendations, but estate managers and property officers review and approve every schedule adjustment before it takes effect.

---

## Current Implementation Status

SyncAI maintains a strict separation between its interactive proof-of-concept prototype and the production full-stack application:

| Capability / Tier | Static Prototype (`prototype/`) | Full-Stack Application (`client/` & `server/`) | Deployment / Roadmap Notes |
| --- | --- | --- | --- |
| **User Interface** | HTML5, CSS3, vanilla JavaScript ES modules (Fluent 2 inspired) | React 19, Vite 8, Microsoft Fluent UI 9 Web Components | Responsive desktop & mobile portal shell; Caddy SPA host (`client/Dockerfile`) prepared |
| **Authentication & RBAC (Category G core)** | Simulated role switching (`localStorage` session, 5 demo accounts) | **Implemented:** Microsoft Entra ID (MSAL PKCE) + `jose` JWKS JWT verification + DB RBAC (`admin`, `manager`, `member`, `pending`, `disabled`) | Multi-tenant or `ALLOWED_TENANT_IDS` tenant restriction configured per deployment |
| **Data Persistence** | Browser `localStorage` seeded with fictional Town Council data | **Implemented:** Shared Railway PostgreSQL (`pg` parameterized SQL, `34` tables across baseline `SCHEMA`, `DUTY_SCHEMA`, and migrations `V1–V14`) | Read-only `verifySchema` startup check on remote DBs (`syncai-api` + `syncai-webhook`) |
| **Team Governance & Audit (Category G core)** | Hard-coded officer zones, simulated audit log | **Implemented:** Admin user approvals, role changes, team placement (`one_team_per_member`), 12-month append-only `activity` trail + explicit retention cleanup (`scripts/purge-activity.js`) | Hierarchical manager approval queue & case reassignment request routes (`POST /cases/:id/request/decision`, `/reassignment`) remain `501` stubs in full-stack |
| **Case Action Centre & WhatsApp Cloud API (Category C)** | **Implemented:** Case Action Centre, List & Kanban views, Follow-Up Radar, simulated multi-channel comms | **Implemented:** Full PostgreSQL CRUD (`cases`, `case_blockers`, `case_checkpoints`, `case_evidence` + 5 MB binary files & revisions, `case_events` + revisions, `case_history`), cancel/archive workflows, Meta WhatsApp Cloud API send/retry/reconcile, persistent routing, unmatched conversation triage, per-user unread tracking, private drafts, live `LISTEN/NOTIFY` SSE (`/api/whatsapp/stream`), and standalone webhook receiver (`server/src/webhookServer.js`) | `syncai-webhook` live on Railway; case email intake backend (`POST /integrations/email-intake`, `GET /case-intake*`) implemented (UI pending handover); outbound WhatsApp template UI hidden in MVP (`SHOW_WHATSAPP_TEMPLATES = false`) |
| **Smart Planning (Category B)** | **Implemented:** Daily & weekly schedule generator, time-blocking around meetings/appointments, schedule preferences | **Implemented:** `B011–B020` daily/weekly schedule drafts, Outlook OBO busy-time check, travel buffers, focus & task splitting, carry-over progress, Quick Task Capture (`A001`), read-only Outlook Calendar (`Calendars.Read`) & To Do (`Tasks.Read`), and synthetic email-to-planning pilot with duplicate review (`A003`, `A007`, `A010`) | Verified on personal Microsoft account (`B014`); school/EMS tenant consent & live MS manager sign-in unverified; My Tasks (`Phase 5B`) proposed (`MY_TASKS_PROPOSAL.md`, not built) |
| **Ripple Intelligence & Attendance (Category D)** | **Implemented:** Multi-level dependency cascade, attendance/MC reshuffle (`attendance.js`), capacity deficit evaluation, and 3-alternative comparisons (`ripple.js`, `rippleBoard.js`) | Conceptual overview in `How SyncAI Decides` (`integrations.rippleApi: false`) | Porting dependency/ripple simulation engine to Express API remains future roadmap |
| **Hierarchical Approvals (Category G workflow)** | **Implemented:** Operational change/schedule/reassignment/closure approval queue (`approval-governance.js`), self-approval prevention, simulated alerts | Admin account approvals implemented; manager case closure works directly via `POST /cases/:id/stage`; member closure request, closed-case reopen, `/request/decision`, `/reassignment` return `501` | Power Automate email intake backend (`POST /api/integrations/email-intake`) implemented; full Team Approvals queue & Teams Adaptive Cards planned |
| **OCC Complementarity** | Fictional mock records labelled `OCC (Mock)` | Not connected | Future operational telemetry integration |
| **AI Assistance** | Deterministic keyword/rule engine | **Implemented (Groq + Deterministic Fallback):** Ask SyncAI streaming chat (`/api/assistant`), Case Briefs, PII-masked WhatsApp reply drafting/summary/translation/follow-ups, and synthetic planning fixtures (`openai/gpt-oss-120b` when `GROQ_API_KEY` set) | Deterministic rules/fallbacks operate automatically without `GROQ_API_KEY`; PDPA redaction & injection guardrails active |

*Note: Priority scoring and scheduling feasibility algorithms are deterministic and explainable; generative AI (Groq `openai/gpt-oss-120b`) assists only on explicitly triggered, PII-minimised or synthetic workflows with human confirmation before commits or sends.*

---

## System Architecture

See the authoritative consolidated [Group System Architecture Specification](docs/assessment/group/system-architecture.md), [Group Entity Relationship Diagram](docs/assessment/group/entity-relationship-diagram.md), [Architecture Overview & Historical Evolution](docs/architecture.md), and [Railway Deployment Guide](docs/railway-deployment.md).

```mermaid
flowchart TB
    Users["Users (Admin, Manager, Officer) & Residents / Contractors"]
    M365["Microsoft Entra ID + Microsoft Graph (Outlook / To Do) + Power Automate"]
    Meta["Meta WhatsApp Cloud API"]
    Groq["Groq AI API (openai/gpt-oss-120b)"]

    subgraph Railway["Railway Platform (Production Target & Live Services)"]
        Frontend["syncai-frontend (Prepared: Caddy 2 SPA + /api/* Proxy)"]
        API["syncai-api (Prepared: Express 5 Private API on :3000)"]
        Hook["syncai-webhook (Live: Isolated Webhook Ingress)"]
        PG[("Postgres (Live: 34 Tables, V1-V14, LISTEN/NOTIFY)")]
    end

    Users -->|HTTPS| Frontend
    Users -.->|MSAL PKCE & Read-Only Graph| M365
    Users <-->|WhatsApp Mobile| Meta
    M365 -->|Email Intake Secret| API
    Frontend -->|Private /api/* + Bearer SSE| API
    API -->|JWT JWKS & OBO| M365
    API <-->|Outbound Send & Templates| Meta
    API -->|Sanitised JSON / Stream| Groq
    Meta -->|Signed Webhook POST| Hook
    API -->|Parameterized SQL + LISTEN| PG
    Hook -->|Parameterized SQL| PG
```

---

## Role-Based Access Control

SyncAI supports three distinct application roles:

| Application Role | Operational Persona | Key Capabilities |
| --- | --- | --- |
| **System Administrator** (`admin`) | Technical Administrator | Approves new accounts, assigns roles, manages team memberships, monitors 12-month audit activity log. In accordance with data minimisation principles, administrators inspect compliance aggregates and audit logs, with zero access to private officer calendars or operational resident casework. |
| **Manager** (`manager`) | Supervisory Manager / Estate Manager | Oversees assigned team members across supervised zones, reviews team capacity, evaluates What-If disruption simulations, reviews reassignment requests, and manages statutory compliance risks. |
| **Team Member** (`member`) | Property Officer / Front-Line Staff | Manages personal daily schedules, views recommended task priorities with explainable score breakdowns, performs site inspections, tracks case checkpoints, and requests emergency schedule adjustments. Operates under strict case isolation (sees only own work). |

> **Account Statuses vs. Roles:** `pending` and `disabled` are account lifecycle states, not roles. New sign-ins enter a `pending` state awaiting administrator role assignment. Disabled accounts are blocked from operational features.  
> **Human-in-the-Loop Governance:** Front-line officers cannot self-approve restricted schedule changes or cross-officer reassignments. Management sign-off is mandatory for all schedule shifts affecting SLAs. Browser-only prototype access controls demonstrate UI behaviour; production security is cryptographically enforced on the Express backend.

---

## Repository Structure

```text
SyncAI/
├── client/                 # Full-stack React 19 + Vite 8 frontend (Fluent UI 9, MSAL, Caddy production container)
│   ├── src/                # Portals, Case Action Centre, Smart Planning, Ask SyncAI, i18n, MSAL
│   ├── Caddyfile           # Production static SPA + unbuffered /api/* reverse proxy config
│   ├── Dockerfile          # Multi-stage Node 22 build + Caddy 2 runtime for Railway syncai-frontend
│   ├── railway.toml        # Railway service config for syncai-frontend
│   └── README.md           # Client setup, environment variables, and components
├── server/                 # Full-stack Node.js 22 + Express 5 backend API & standalone webhook receiver
│   ├── src/                # Auth, RBAC, cases, WhatsApp Cloud API, SSE, planning engine, AI, email intake
│   ├── scripts/            # migrate.js (explicit remote runner), purge-activity.js, seed-cases.js
│   ├── railway.api.toml    # Railway service config for syncai-api
│   ├── railway.webhook.toml# Railway service config for standalone syncai-webhook
│   └── README.md           # Server setup, V1-V14 database migrations, and security
├── prototype/              # Interactive proof-of-concept prototype (vanilla HTML/CSS/ES modules)
│   ├── js/                 # ai.js, planner.js, smartSchedule.js, ripple.js, attendance.js, approval-governance.js
│   ├── site/               # Prototype landing site, demo sign-in, HTTP status code pages
│   ├── tests/              # Automated Node.js tests across rules, planning, cases, ripple & approvals
│   └── README.md           # Prototype user guide and walkthroughs
├── docs/                   # Engineering, deployment, and academic assessment documentation
│   ├── assessment/         # Week 13 Group Architecture, ERD, Category B & Category C deliverables
│   ├── architecture.md     # System overview & Nov 2026 baseline architecture context
│   ├── railway-deployment.md # Full-stack Railway production runbook (frontend + API + webhook + Postgres)
│   ├── week13-technical-review-guide.md # Single-laptop 5-min demo + 3-min Q&A preparation guide
│   └── demo-script.md      # Historical 7-minute Prototype Ripple Intelligence script
├── CONTRIBUTING.md         # Contribution standards, branch conventions, review checklist
├── SECURITY.md             # Vulnerability disclosure, PDPA compliance, secret handling
└── CODE_OF_CONDUCT.md      # Community standards (Contributor Covenant v2.1)
```

---

## Getting Started

### 1. Interactive Static Prototype

The prototype requires no build steps or runtime dependencies (Python 3 standard library only for local serving):

```bash
# Start local prototype web server
python prototype/serve.py
```

- **Website:** <http://localhost:8765/site/>
- **Sign-In:** <http://localhost:8765/site/login.html> (Demo accounts provided on page)
- **Portal:** <http://localhost:8765/>

Run the automated prototype test suite (Node.js 20+ built-in test runner; `planning-issues.test.mjs` pins Monday `2026-11-16 09:00:00` via `faketime` in Linux CI):

```bash
node --test "prototype/tests/*.test.mjs"
# 21 suites under prototype/tests/ (see .github/workflows/ci.yml for faketime pinning)
```

### 2. Full-Stack Application

Requires **Node.js 22 or later** and an accessible PostgreSQL database (local PostgreSQL 16/18 or isolated test instance).

#### Backend Setup (`server/`)

```bash
cd server
npm install
cp .env.example .env
# Configure DATABASE_URL and ENTRA_CLIENT_ID in server/.env
npm run dev
# Starts Express API at http://localhost:3000/api (also supports npm run start:webhook for webhookServer.js)
```

Run backend unit and PostgreSQL integration tests (requires an isolated DB whose name contains `test`, e.g. `syncai_test`):

```bash
npm test
# Unit + PostgreSQL integration suites covering auth, RBAC, teams, audit, cases, WhatsApp, planning, and email intake
```

#### Frontend Setup (`client/`)

```bash
cd client
npm install
cp .env.example .env
# Configure VITE_ENTRA_CLIENT_ID and VITE_ENTRA_TENANT_ID in client/.env
npm run dev
# Starts Vite dev server at http://localhost:5173
```

Run frontend lint, Vitest unit/component tests, and production bundle:

```bash
npm run lint
npm test
npm run build
```

---

## Demonstration & Documentation Links

- **Main Repository:** <https://github.com/feliciatanxl/SyncAI>
- **Static Prototype (GitHub Pages):** <https://feliciatanxl.github.io/SyncAI/site/index.html>
- **Live Standalone Webhook Health:** `https://syncai-webhook-production.up.railway.app/health` *(existing Railway deployment alongside shared `Postgres`; `syncai-frontend` and `syncai-api` deployment prepared in [Railway Deployment Guide](docs/railway-deployment.md))*
- **Week 13 Assessment Index:** [docs/assessment/README.md](docs/assessment/README.md)
- **Week 13 Demo & Q&A Guide:** [docs/week13-technical-review-guide.md](docs/week13-technical-review-guide.md)

---

## Scope Boundary & Problem Statement Alignment

SyncAI is specifically engineered for **EM Services Challenge PS 12i — Smart Work Planner (Microsoft-based)**.

- **In Scope (PS 12i):** Property Officer task scheduling, explainable priority scoring, capacity-aware planning, What-If disruption simulations, and Operational Ripple Intelligence.
- **Out of Scope:**
  - PS 12g Operations Hub (resident multi-channel complaint intake and case consolidation).
  - PS 12h Project Tracker (management-level capital project Gantt tracking and contractor procurement).
  - Payroll, HR records, medical diagnoses (absences record only general categories such as MC or leave).
  - Production write access to live Town Council Enterprise systems without explicit EMS authorization.

*(Note: Historical prototype exploratory pages `hub.js`, `sources.js`, and `projects.js` have been retired from primary navigation to maintain strict PS 12i focus while preserving foreign-key data integrity.)*

---

## Development Roadmap

```mermaid
flowchart LR
    Phase1["Phase 1: Proof of Concept<br/>• Static prototype (HTML/JS)<br/>• Deterministic priority & rules<br/>• Ripple & Approval UI<br/>[Completed]"] --> Phase2["Phase 2: Foundation & Core Apps<br/>• React 19 + Express 5 + PG (V1-V14)<br/>• Entra ID Auth, RBAC & Teams<br/>• Case Action Centre + WhatsApp + SSE<br/>• Smart Planning + Email Intake Pilot<br/>[Implemented]"]
    Phase2 --> Phase3["Phase 3: Full-Stack Railway Rollout<br/>• Live Postgres + syncai-webhook<br/>• Prepared syncai-frontend + syncai-api<br/>• Pending PR & Entra URI approval<br/>[In Progress]"]
    Phase3 --> Phase4["Phase 4: Remaining Modules & EMS<br/>• Port Ripple & Approval Queue (Category D/G)<br/>• Build Case Email Intake UI<br/>• Verify School/EMS Tenant Consent<br/>[Planned]"]
```

---

## Documentation Navigation

- [Week 13 Assessment Deliverables](docs/assessment/README.md) — Group System Architecture, 34-table ERD, and Individual Deliverables.
- [Week 13 Technical Review & Demo Guide](docs/week13-technical-review-guide.md) — Single-laptop demonstration setup, 5-minute feature scripts, and Q&A guide.
- [Railway Deployment Guide](docs/railway-deployment.md) — Production service topology (`syncai-frontend`, `syncai-api`, `syncai-webhook`, `Postgres`).
- [System Architecture](docs/architecture.md) — High-level overview and baseline EMS requirements context.
- [Historical Prototype Demo Script](docs/demo-script.md) — Early 7-minute walkthrough of Prototype Ripple Intelligence.
- [Prototype Guide](prototype/README.md) — Developer documentation, rules logic, and scenario references.
- [Client Frontend Guide](client/README.md) — React architecture, MSAL integration, and component library.
- [Server Backend Guide](server/README.md) — Express API routes, PostgreSQL schema, and security controls.
- [Contributing Guidelines](CONTRIBUTING.md) — Git workflow, coding standards, and review checklists.
- [Security Policy](SECURITY.md) — Responsible disclosure, secret management, and PDPA safeguards.
- [Code of Conduct](CODE_OF_CONDUCT.md) — Community standards and professional expectations.
- [License](LICENSE) — MIT License.
