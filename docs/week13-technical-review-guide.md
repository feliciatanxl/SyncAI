# SyncAI — Week 13 Technical Review & Single-Laptop Demonstration Guide

**Project:** SyncAI — EM Services Challenge PS 12i Smart Work Planner (Microsoft-based)  
**Team:** IT2134 Team 24 (Charlisa Tan, Felicia Tan, Shamreen Rizmiya, Nann)  
**Repository & Branch:** [`feliciatanxl/SyncAI`](https://github.com/feliciatanxl/SyncAI) · Branch `feature/railway-fullstack-deployment` ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42), built on integrated `origin/main` `f156e7c`)  
**Format:** Live integrated demonstration on **one laptop** (no slides required). Each member has **5 minutes to demonstrate** their features followed by **3 minutes of technical Q&A**.

---

## 1. One-Laptop Unified Startup Architecture (Zero Branch Switching)

All four workstreams run simultaneously on a single laptop with zero port conflicts and zero Git branch switching:

| Process / Terminal | Directory & Command | Listening URL / Port | Purpose During Assessment |
| :--- | :--- | :--- | :--- |
| **1. Isolated Local PostgreSQL** *(recommended over shared Railway during live demos)* | Local PostgreSQL 16 or 18 (e.g. port `5432` or Docker `postgres:18-alpine` on `55432` with DB `syncai_local_demo`) | `localhost:5432` (or `55432`) | Holds full **34-table schema (`V1–V14`)**. Automatically migrated by `server/src/index.js` on startup when pointed at localhost. **Never modify shared Railway production data or re-run remote migrations during demos.** |
| **2. Express Backend API** *(Optional sibling Webhook)* | `cd server && npm run dev` *(optional local webhook test: `npm run start:webhook` on separate port e.g. `PORT=3001`)* | `http://localhost:3000/api` | Serves Entra JWT auth, Admin RBAC/Teams/Audit, Category C Case Action Centre + WhatsApp + SSE + Groq AI, Category B Smart Planning + Outlook OBO + Email Imports + Email Intake backend. |
| **3. React 19 + Vite Frontend** *(or Local Caddy Production Preview)* | `cd client && npm run dev` | `http://localhost:5173` (proxies `/api` -> `localhost:3000`) | Primary full-stack demonstration UI for **Category C**, **Category B**, and **Category G Core (Identity, RBAC, Teams, 12M Audit)**. Uses `VITE_API_BASE_URL=/api` and MSAL PKCE. |
| **4. Static Prototype Server** | `python prototype/serve.py` | `http://localhost:8765` | Independent static server with zero backend conflicts, used on the same laptop to demonstrate **Category D (Operational Ripple Intelligence + Attendance/MC Reshuffle)** and **Category G (Hierarchical Manager Approval Queue)** which are implemented in `prototype/` and stubbed (`501`) in `server/`. |

### Quick Startup Commands (PowerShell / Bash)

```bash
# Terminal 1 — Start isolated local PostgreSQL (if not already running) and seed local fictional cases (optional)
cd server
npm install
# Configure server/.env pointing DATABASE_URL to your isolated local DB (not Railway prod!)
npm run dev

# Optional helper once local DB has an active team (refuses remote DBs automatically):
# node --env-file=.env scripts/seed-cases.js --team "Zone A Team" --yes
```

```bash
# Terminal 2 — React + Vite full-stack client
cd client
npm install
# Configure client/.env with VITE_ENTRA_CLIENT_ID, VITE_ENTRA_TENANT_ID, VITE_API_BASE_URL=/api
npm run dev
```

```bash
# Terminal 3 — Standalone static prototype (Category D & Category G Approval Queue)
python prototype/serve.py
```

*(Health verification before judges arrive: check `http://localhost:5173/api/health` returns `{"ok":true,"db":"up"}`, `http://localhost:8765/site/index.html` loads cleanly, and `https://syncai-webhook-production.up.railway.app/health` returns `200 ok` if internet is available.)*

---

## 2. Test Accounts, Roles & Access Isolation

### 2.1 Full-Stack Application (`http://localhost:5173/login`)

The full-stack app uses real **Microsoft Entra ID passwordless PKCE** (`no SyncAI passwords`). Prepare 2–3 isolated test Microsoft accounts (or switch accounts cleanly via **Profile Menu -> Switch Microsoft account**):

| Account Persona | Role & DB State | Where Managed | Capabilities Visible During Demo |
| :--- | :--- | :--- | :--- |
| **Bootstrap System Admin** | `role = 'admin'`, `status = 'active'` | Email listed in `ADMIN_EMAILS` (`ALLOWED_TENANT_IDS` set) | **AdminPortal:** Overview approval queue, People (approve/role/disable), Teams (`one_team_per_member`), 12-month Activity Log, Settings + `WhatsAppIntegrationCard` org settings/verify. Blocked (`403`) from cases, planning & calendars. |
| **Supervisory Manager** | `role = 'manager'`, `status = 'active'`, assigned as `kind = 'manager'` on Demo Team | Approved & placed by Admin in Teams | **MemberPortal (Manager):** Overview KPIs, Case Action Centre (all team cases, Edit `expectedVersion`, Reassign, Close `ready_for_closure`, Cancel/Archive, Verify/Reject Evidence, Sign-off checkpoints, WhatsApp comms & routing), My Plan (Team Calendar, assign/edit duties, approve Planning AI & Email Imports), My Team. |
| **Property Officer** | `role = 'member'`, `status = 'active'`, assigned as `kind = 'member'` on Demo Team | Approved & placed by Admin in Teams | **MemberPortal (Officer):** Own cases only, Add Task (`A001`), My Plan personal schedule drafts & progress recording (`B011–B020`), Read-only Outlook Calendar & Microsoft To Do, Synthetic Email Import submission, WhatsApp replies inside 24h window. |
| **New / Pending User** | `role = 'member'`, `status = 'pending'` | Auto-provisioned on first Entra sign-in | Sees only Onboarding Waiting Status + non-operational Ask SyncAI usage help (`403` on operational routes). |

### 2.2 Static Prototype Accounts (`http://localhost:8765/site/login.html` or Top Bar Quick Switcher)

Microsoft sign-in is **100% simulated** in the prototype—**no password or Microsoft login is required**:

- **Team Member:** Aisyah Rahman (`member` — Zone A Operations)
- **Estate Manager:** Jennifer Ong (`manager` — Multi-Zone Supervisor)
- **System Administrator:** Alex Tan / `TAN, ALEX` (`admin` — Governance & Audit only)
- **Pending / Disabled Previews:** David (`pending`) and Siti (`disabled`)

---

## 3. Safe Synthetic Demonstration Data Policy

- **Strict PDPA & Synthetic Hygiene:** Never use real Town Council resident names, NRIC/FIN numbers, real unit numbers, or private phone numbers. Use clearly synthetic identifiers (`DEV-CAS-001`, `Demo Block A`, `Unit (fictional)`, `+6500000001` or allowlisted test handset).
- **WhatsApp Pilot Safety:** When using a live test WhatsApp phone, configure `WHATSAPP_TEST_RECIPIENT_ALLOWLIST` on the backend so outbound sends only reach team test devices, and record explicit `consentStatus = 'granted'` on the fictional case contact (`+65 •••• 1234`).
- **AI Synthetic Fixture Enforcement:** Planning AI (`corridor`, `report` fixtures) and Email-to-Planning Task Intelligence only transmit server-owned `TEST` synthetic fixtures to Groq. Case WhatsApp AI redacts resident names (`[Recipient]`), phones, NRICs, emails, block/unit numbers, and postal codes prior to inference.

---

## 4. Five-Minute Feature Demonstration Outlines (Per Member)

### 4.1 Category B — Smart Planning, Quick Tasks & Email Pilot (Charlisa Tan · 5 Minutes)

- **Environment:** Full-Stack App (`http://localhost:5173/app`, Manager & Officer browser profiles/tabs).

| Minute | Action / Screen | Expected Result & Technical Evidence |
| :--- | :--- | :--- |
| **0:00–1:15** | **My Plan — Preferences, Exceptions & Manager Duty Assignment (`Manager` view -> `My Plan` -> `Team Calendar`)** | Assign a **Field Visit** duty with `travelMinutes`, deadline, priority factors, and an optional active Category C Case link (`DutyCasePicker`, `POST /api/planning/assignments`). Show conflict refusal (`409`) if overlapping a protected booking or exceeding daily limits, and show `"Let the officer schedule it"` (`appointment_window`) explanation when Outlook cannot be checked cross-mailbox (`Q2`). |
| **1:15–2:30** | **Officer Personal Plan — Outlook Overlay, Generate & Edit Weekly Draft (`Officer` view -> `My Plan`)** | Click **Connect Outlook** (delegated `Calendars.Read` client overlay), update **Schedule Preferences** (`PUT /planning/preferences` with focus window & lunch by day) or add an **Exception** (`POST /planning/exceptions`), then click **Generate Weekly Schedule** (`POST /planning/drafts`). Show server Outlook OBO check (`planningOutlook.js`), travel leg reservation, task splitting across free slots, and drag/edit segment (`PUT /drafts/:id/entries/:assignmentId`). Accept draft (`PATCH /drafts/:id`). |
| **2:30–3:30** | **Carry-Over Progress, Release & Officer Quick Task Capture (`A001`)** | Click **Record Progress** on an accepted block (`PUT /planning/assignments/:id/progress`) logging partial minutes -> only remaining minutes return to Unscheduled Tasks (`carryOver`), travel snapshot saved in `duty_progress.travel` (V14). Click **Add task** (`POST /api/planning/tasks`) to capture an officer flexible task (`ownTask = 'own'`). |
| **3:30–4:30** | **Synthetic Email-to-Smart-Planning & Duplicate Review (`A003`, `A007`, `A010`)** | Open **My Tasks -> Microsoft To Do** (`Tasks.Read`). Open a synthetic email task -> **Check AI Task Intelligence** (`POST /task-intelligence/ai-review`) -> **Submit for Manager Review** (`POST /planning/email-imports`), triggering `409 duplicate_review_required` if a similar duty exists. Switch to Manager -> review duplicates & click **Approve** (`POST /email-imports/:id/approve`). |
| **4:30–5:00** | **Phase 2D Synthetic Planning AI & Power Automate Intake Summary** | Show synthetic Planning AI review (`POST /assignments/:id/ai-review` + Manager `ai-approval` bound to revision) and summarise Power Automate `POST /api/integrations/email-intake` + `GET /api/case-intake*` (`emailIntake.js`, V6) awaiting Category C triage UI. Flag **My Tasks Phase 5B** (`MY_TASKS_PROPOSAL.md`) honestly as a design proposal. |

---

### 4.2 Category C — Operations Command, Case Action Centre & WhatsApp (Felicia Tan · 5 Minutes)

- **Environment:** Full-Stack App (`http://localhost:5173/app`, Manager + Officer + Admin tabs, plus optional test handset / simulated signed webhook).

| Minute | Action / Screen | Expected Result & Technical Evidence |
| :--- | :--- | :--- |
| **0:00–1:00** | **Overview KPIs & Case Action Centre (`Member`/`Manager` -> `Case Action Centre`)** | Point out live Overview KPI workload strip deep-linking directly into filtered Case Action Centre views. Expand **Next Up** (top 3 urgent items) and **Follow-Up Radar** (click *"Why was this flagged?"* to show deterministic facts vs deductions vs missing info). Toggle **List** and single-column **Kanban Board**, then click **+ Create case** (`POST /api/cases` returning `201 Created` `CAS-YYYY-NNNN` with `requestId` deduplication). |
| **1:00–2:15** | **Operational CRUD, Linked My Plan Duties & Closure Readiness Gates** | Open **CaseDetails** overlay: show linked **My Plan** duties inside **Timeline & Notes** (`linkedDuties` hydrated read-only via Category B `duties` with **Open in My Plan** navigation), add a **Blocker** (`POST /blockers` automatically shifting case into `Blocked` / `pending_external`), try moving to **Ready for closure** via drag/dialog -> refused (`409`) by `closureGaps`! Resolve blocker (seeing accurate `"No closure items pending"` prior to manager stage change), add an **Acyclic Checkpoint** (`POST /checkpoints`), upload a **≤5 MB PDF/Image Evidence** (`POST /evidence/file` validating magic bytes & SHA-256), have **Manager verify** it (`POST /evidence/:id/verify`), then test replacing verified evidence (`revision_number = 2` created with mandatory reason). Demonstrate **Edit (`expectedVersion`)**, **Progress Note revision**, **Close case** (`stage = 'closed'`, hiding active countdown/readiness pills), and show critical safety block on `Cancel` (`409 critical_safety_obligation`). |
| **2:15–3:30** | **WhatsApp Communications, Persistent Routing & Unmatched Triage** | Open **Communications** tab (`CaseCommsWorkspace`): show masked phone (`+65 •••• ...`), click **Reveal number** (`POST /contacts/:id/phone` audited in `case_history`), confirm documented opt-in consent (`granted`). Show an inbound WhatsApp message (arriving via `syncai-webhook` -> `Postgres NOTIFY` -> `GET /api/whatsapp/stream` Bearer SSE without page refresh!), show **unmatched conversation grouping** (`GET /api/whatsapp/unmatched` -> batch assign + `whatsapp_conversation_routes` persistent routing), and show **per-employee independent unread counts** + **private drafts** (`case_whatsapp_drafts` with de-identified `case_whatsapp_draft_saved`/`discarded` audit metadata) + colleague sending attribution (`senderLabel`, `senderRole`, `sendMethod`). |
| **3:30–4:30** | **Privacy-Safe Groq AI, Placeholder Protection & Human-Confirmed Outbound Send** | Click **Brief** (`POST /cases/:id/brief`, distinguishing Groq-generated briefs from deterministic fallbacks) and inside WhatsApp composer click **Preview Privacy Context** (`POST /whatsapp/draft-context`) -> point out `[Recipient]` anonymisation & NRIC/block/unit masking -> click **Suggest Reply** (client locally fills `[Recipient]`/`[Case Number]`/`[Your Name]` without leaking PII to Groq and blocks any remaining `[Time]`/`{{slot}}` via `422 unresolved_placeholder` while allowing `[URGENT]`/`[Blk 12]`) / **Translate** / **Summarise** / **Identify Follow-ups** (`POST /communications/analyze` -> explicit notice when none found or manual **Save checkpoint**; Insights drawer restores keyboard focus on close). Tick **Confirm recipient & message** and click **Send** (`POST /whatsapp/send` enforcing active 24h window & `client_request_id` outbox state -> webhook `sent`/`delivered` receipt via SSE; earlier unexpected-send report verified as manual Send). |
| **4:30–5:00** | **Admin Company WhatsApp Controls & Architecture Isolation** | Switch to Admin view **Settings -> WhatsAppIntegrationCard**: show non-secret display settings & **Test WhatsApp Connection** (`POST /api/admin/whatsapp/verify`), while noting Admin receives `403` on all case/WhatsApp conversation routes and `syncai-webhook` runs live on Railway with zero Entra/Groq/WA access tokens. |

---

### 4.3 Category D — Operational Ripple Intelligence & Attendance/MC (Shamreen Rizmiya · 5 Minutes)

- **Environment:** Static Prototype (`http://localhost:8765/site/login.html` -> select **Manager — Jennifer Ong**). State upfront cleanly that Category D is implemented and tested in the prototype (`prototype/js/ripple.js`, `rippleBoard.js`, `attendance.js`) and represented as `integrations.rippleApi = false` on the full-stack server.

| Minute | Action / Screen | Expected Result & Technical Evidence |
| :--- | :--- | :--- |
| **0:00–1:15** | **Team Attendance Strip & MC Absence Trigger (`#/attendance`)** | Inspect Team Today strip (Present / Not In Yet / On MC / Away — note **no medical diagnoses stored**, only `MC` or `Leave`). Mark **Aisyah Rahman** on **MC / Unavailable**. |
| **1:15–2:15** | **Automatic MC Reshuffle Proposal & Ripple Deep Link** | Immediately inspect the red MC Alert (*"Aisyah Rahman is away today — open tasks need a new owner"*). Review proposed officer matches and click **See knock-on effects** (`#/ripple`). |
| **2:15–3:45** | **5-Step Operational Ripple Intelligence (`#/ripple` — Step 1 to Step 3)** | Run **The Ripple Effect (Urgent Lift Incident at Blk 214, 2.5h)** scenario. Walk judges through:<br/>• **Step 1 (Disruption):** Capacity deficit on Officer Aisyah.<br/>• **Step 2 (Affected Tasks):** Displaced scheduled & flexible work.<br/>• **Step 3 (Downstream Cascade):** Multi-level cycle-safe dependency chain (`t103 Ceiling Seepage` -> `t104 Resident Callback` -> `t112 Contractor Work Order`), highlighting statutory BCA deadline exposure (`t111`) and long-term concrete spalling risk. |
| **3:45–5:00** | **Three Alternatives & Skill Certification Guard (Step 4 to Step 5)** | Compare side-by-side:<br/>• **Alt A (No Action):** Infeasible — SLA & statutory breaches.<br/>• **Alt B (Reschedule Lower-Impact Work):** Protects safety & fixed appointments while deferring admin.<br/>• **Alt C (Reassign Eligible Work):** Recommends lift-certified officer (`Daniel Lim`), **explicitly flagging unqualified officer (`Priya Nair`) despite free capacity**. Approve selected decision in **Step 5**, routing through audit state. |

---

### 4.4 Category G — Enterprise Identity, RBAC, Teams, Approvals & Audit (Nann · 5 Minutes)

- **Environment:** Part 1 in **Full-Stack App (`http://localhost:5173/app`)**, Part 2 in **Static Prototype (`http://localhost:8765`)**. Clarify cleanly that Core Identity, Entra ID JWT verification, RBAC, Team Management, and 12-Month Audit Log run in full-stack React/Express (`client/` + `server/`), while the hierarchical operational Change/Reassignment Approval Queue runs in `prototype/` (`approval-governance.js`) and answers `501 Not Implemented` on the full-stack API stubs.

| Minute | Action / Screen | Expected Result & Technical Evidence |
| :--- | :--- | :--- |
| **0:00–1:30** | **Entra ID Auth, Account Approval Gate & RBAC (`http://localhost:5173` — Admin & Pending Accounts)** | Show passwordless Entra login (`/login`), then inspect an unapproved account (`status = 'pending'`) seeing only waiting status + non-operational Ask SyncAI (`403` on `/cases`, `/planning`). Switch to **Active Admin**: in **People**, approve account & assign `member`/`manager`; prove an Admin cannot deactivate/demote self (`400`), and prove Admin sees **zero resident cases or officer calendars** (`403` PDPA data minimisation). |
| **1:30–2:30** | **Team Governance & Immutable Governance Audit (`AdminPortal` -> `Teams` & `Activity Log`)** | Create/expand a team in **Teams**, place a `manager` and `member` (`POST /api/teams/:id/members`), demonstrate the DB partial unique index `one_team_per_member` refusing double-placement (`409 member_has_team`), and show `staleKinds` cleanup on role change. Open **Activity Log** (`GET /api/activity`): filter by person/action/Singapore date, highlight daily summary cards and de-identified case/WhatsApp/AI metadata (`no PII leaked`), and mention `ACTIVITY_RETENTION_DAYS=365` (`scripts/purge-activity.js`). |
| **2:30–3:15** | **Ask SyncAI & Explicit `501` Full-Stack Workflow Boundaries** | Briefly demonstrate **Ask SyncAI** streaming (`/api/assistant` `stream: true`) returning role-aware guidance with `Go to` navigation & anonymous thumbs feedback (`/assistant/feedback`), plus explain why `POST /api/cases/:id/request/decision` and `/reassignment` return explicit `501 Not Implemented` instead of faking persistence. |
| **3:15–5:00** | **Hierarchical Operational Change & Closure Approval Queue (`http://localhost:8765/#/approvals`)** | Switch to Prototype (`member` **Aisyah** -> propose operational change / schedule adjustment -> try self-approve -> blocked!). Switch to Manager **Jennifer Ong** -> **Manager Approvals Queue** (`approval-governance.js`): inspect structured impact fields (`unexpectedSituation`, `proposedChanges`, `potentialScheduleImpact`), demonstrate **Request Additional Info**, then **Approve** / **Escalate** with mandatory rationale -> show updated schedule/case ownership & immutable audit timeline (`SUBMITTED -> INFORMATION_REQUESTED -> APPROVED`). |

---

## 5. Likely Three-Minute Assessor Q&A & Honest Technical Answers

| # | Likely Assessor Question | Verified, Honest Technical Answer |
| :--- | :--- | :--- |
| **1** | **Why are Ripple Intelligence (Category D) and the Operational Approval Queue (Category G) in `prototype/` while Cases (C), Planning (B), and Auth/Teams (G) are in React + Express?** | Team 24 prioritised moving core high-risk production domains—Entra ID auth/RBAC/audit, transactional Case Action Centre + Meta WhatsApp + SSE (Category C), and Smart Planning + Outlook OBO + Email Intake (Category B)—into the React 19 + Express 5 + 34-table PostgreSQL stack first (`331` server tests, `334` client tests verified locally). Rather than faking partial backend persistence or silent no-ops, unmigrated officer approval/reassignment endpoints (`POST /cases/:id/request/decision`, `/reassignment`, member closure requests, closed reopen) fail transparently with `501 Not Implemented`, while validated deterministic Ripple (`ripple.js`), Attendance (`attendance.js`), and Approval Governance (`approval-governance.js`) workflows remain fully runnable in `prototype/`. |
| **2** | **Is your AI scheduling a black-box LLM, and how do you stop hallucinations from endangering public safety?** | **No.** All priority ordering (`smartSchedule.js`, `ai.js`), blocker/closure readiness checks (`caseRules.js`), Follow-Up Radar alerts (`caseLogic.js`), and Ripple cascades (`ripple.js`) are **100% deterministic rule engines**—repeat complaints never outrank physical safety or statutory deadlines. Groq (`openai/gpt-oss-120b`) is used strictly as an advisory text/structuring layer for Ask SyncAI, Case Briefs, WhatsApp reply drafting/translation, and synthetic planning fixtures, always behind PII redaction, prompt-injection filters, deterministic fallbacks, and mandatory human confirmation before any message is sent or DB row written. |
| **3** | **How do you prevent race conditions or double-sending on shared WhatsApp chats and multi-step planning edits?** | Case updates use row locks (`FOR UPDATE`) and optimistic `expectedVersion` checks; Smart Planning serialises officer plan edits via PostgreSQL transaction advisory locks (`pg_advisory_xact_lock('planning:' || officer_id)`) plus `revision` tokens (`409` on stale writes). WhatsApp outbound sends use an **outbox pattern**: inserting `status = 'sending'` keyed by `UNIQUE (case_id, client_request_id)` *before* calling Meta outside the transaction, then updating outcome and storing per-user reads (`case_whatsapp_message_reads`) and private drafts (`case_whatsapp_drafts`) independently per employee. |
| **4** | **Why did you split `syncai-webhook` from `syncai-api` on Railway?** | Blast-radius isolation and reliability. `syncai-webhook` (`server/src/webhookServer.js`) exposes only `GET /health` and Meta webhook verification/ingestion with HMAC-SHA256 raw-body validation and `dbRetry` exponential backoff, and holds **zero** Entra ID, Groq, Email Intake, or outbound Meta access tokens. It writes inbound webhooks/receipts to shared Railway `Postgres`, firing trigger `notify_whatsapp_sync()` (`pg_notify`), which wakes `syncai-api` to push scoped `wa_sync` SSE frames through Caddy (`flush_interval -1`) to connected browsers. |
| **5** | **How does remote deployment avoid accidental schema changes or data loss?** | `server/src/index.js` and `webhookServer.js` check whether `DATABASE_URL` targets localhost vs a remote host (`dbTarget.js`). Local hosts run `migrate()` automatically; remote Railway hosts execute a strictly **read-only `verifySchema()`** check (comparing `schema_migrations` V1–V14 and required columns/tables, exiting on mismatch) unless an operator explicitly runs `MIGRATE_REMOTE_DATABASE=true node scripts/migrate.js --yes` after taking a backup. Note limitation **F-31**: 6 planning tables from `DUTY_SCHEMA` and later columns are not yet in `verifySchema().REQUIRED_TABLES` (documented openly for post-PR hardening). |
| **6** | **What did you verify with live Microsoft 365 accounts vs what remains unverified?** | Delegated Entra ID login, incremental Graph Calendar/To Do reads, server OBO (`B014`), Quick Task Capture (`A001`), and the synthetic To Do email pilot (`A003`/`A007`) were verified live against a **personal Microsoft account** on a local Express + PostgreSQL setup. **Not yet verified:** admin consent for `Calendars.Read` on the school/EM Services organisational tenant, a live Microsoft-signed-in Manager session (tested via locally assigned manager roles), and live end-to-end execution on the prepared Railway `syncai-frontend` + `syncai-api` services (deployment awaits PR approval). |
| **7** | **Why does `client/src/features/cases/CaseActionCentre` share code patterns cleanly with `server/src/caseRules.js` instead of relying on browser checks?** | Browser helpers (`caseLogic.js`, `planning.js`) only drive fast UI state and inline explanations; the browser is never treated as a security boundary. Every Express route validates the Entra JWT (`jose` JWKS), reads current user `role` and `status` fresh from PostgreSQL on every request, and re-enforces identical workflow, closure, statutory cancellation, and team/ownership isolation (`scopeOf`) inside SQL transactions. |

---

## 6. Integration Dependencies, Known Limitations & External Fallbacks

### 6.1 Integration Dependencies

| Dependency | Required Env Vars | Live / Assessment Status |
| :--- | :--- | :--- |
| **PostgreSQL 16 / 18** | `DATABASE_URL` (`server`) | **Live on Railway** (`V1–V14`) & runnable locally via Docker / native Postgres 18. |
| **Microsoft Entra ID** | `ENTRA_CLIENT_ID`, `VITE_ENTRA_CLIENT_ID`, `VITE_ENTRA_TENANT_ID` | **Required** for full-stack login (`503 auth_service_unavailable` if offline; prototype works 100% offline). |
| **Microsoft Graph / OBO** | `ENTRA_PLANNING_CLIENT_SECRET` + `Calendars.Read` / `Tasks.Read` consent | **Optional for startup:** omitting OBO secret degrades `outlookStatus` safely to `unknown` (blocks server draft accept/edit as designed while preview works if browser consented). |
| **Groq AI API** | `GROQ_API_KEY` | **Optional:** omitting falls back cleanly to deterministic rule responses on Ask SyncAI & Case AI; Planning AI answers `status: 'disabled'`. |
| **Meta WhatsApp Cloud API** | `WHATSAPP_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | **Webhook live on Railway** (`syncai-webhook`); when disabled/unconfigured locally, `whatsappStatus` surfaces setup state honestly and inbound flows can be tested via HMAC-signed test requests or seeded case threads. |
| **Power Automate** | `EMAIL_INTAKE_SECRET`, `EMAIL_INTAKE_MAILBOXES`, `EMAIL_INTAKE_TRIAGE_MANAGER_IDS` | **Optional:** when unset, intake routes answer `503 Email intake is not enabled.` |

### 6.2 Known Open Technical Limitations & Team Decisions Pending

- **F-31 (`verifySchema` partial coverage):** `db.js` `verifySchema` checks core/case/WhatsApp/intake tables but omits 6 `DUTY_SCHEMA` tables (`duty_assignments`, `duty_assignment_history`, `schedule_preferences`, `schedule_drafts`, `schedule_entries`, `planning_exceptions`) and V14/segment columns.
- **Category D & G Full-Stack Gap:** Ripple Intelligence, Attendance/MC, Case Closure Requests, and Case Reassignment Requests (`POST /cases/:id/request/decision`, `/reassignment`) remain prototype-only / `501` stubs.
- **Case Email Intake UI Handover:** `GET /api/case-intake*` backend exists; Category C intake queue UI awaits design ([handover](assessment/category-b/case-action-centre-email-handover.md)).
- **My Tasks (`Phase 5B`):** Proposed in [`MY_TASKS_PROPOSAL.md`](assessment/category-b/MY_TASKS_PROPOSAL.md) awaiting team decisions D1–D14; currently `MemberPortal` displays read-only Microsoft To Do under a `ComingSoon` notice.
- **Category B Pending Team/EMS Policy Decisions (from PR #40):** Q1–Q7, F-05, F-27, F-35 (recording progress on future blocks), F-44 (past fixed booking bounds), My Plan non-English UI translations (`2/26` components translated), and in-process Planning AI cache invalidation across multi-instance restarts (`F-43`).
- **Missing Individual Assessment Docs for Category D & G:** Neither `docs/assessment/category-d/` nor `docs/assessment/category-g/` currently exists in the integrated repository (tracked in [`docs/assessment/README.md`](assessment/README.md)).
- **Date-Sensitive Prototype Suite:** `prototype/tests/planning-issues.test.mjs` asserts against weekly deadlines relative to wall-clock today and expects Monday/Tuesday (CI pins `faketime '2026-11-16 09:00:00'`).

### 6.3 External Integration Fallback Playbook (Live Demo Day)

| Failure Scenario During Live Assessment | Immediate Fallback Action (<30 Seconds) |
| :--- | :--- |
| **University / Venue Wi-Fi blocks Microsoft Graph or Groq API** | Ask SyncAI & Case AI continue working using **deterministic fallbacks**. Show `client/src/features/cases/` CRUD, blockers, checkpoints, evidence upload/verification, WhatsApp drafts, and Prototype (`http://localhost:8765`) locally—Postgres + React + Express + Prototype all run 100% locally. |
| **School Microsoft Tenant blocks `Calendars.Read` consent** | Switch browser demo account to pre-consented personal test Microsoft account, or demonstrate deterministic availability/draft error handling (`409 outlook_unverified`) honestly while showing pre-captured verified B014 evidence. |
| **Meta WhatsApp API or Live Handset Signal Drops** | Trigger a local HMAC-signed webhook test payload via Node/curl against `http://localhost:3000/api/webhooks/whatsapp` using `WHATSAPP_APP_SECRET` to prove real-time `Postgres -> NOTIFY -> SSE` delivery live without external internet, or use seeded conversation threads. |
| **Local PostgreSQL Service Fails Unexpectedly** | Prototype (`http://localhost:8765`) remains completely unaffected; for React UI preview in an emergency only, start `client` with `VITE_CASE_DATA=demo` on an isolated terminal and disclose clearly to assessors that live Postgres is offline. |
