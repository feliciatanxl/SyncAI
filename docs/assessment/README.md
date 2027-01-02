# SyncAI — Week 13 Technical Assessment Documentation Index

- **Project Name:** SyncAI
- **Client / Project Reference:** EM Services — Challenge PS 12i Smart Work Planner (Microsoft-based)
- **Team:** IT2134 Team 24 (Charlisa Tan, Felicia Tan, Shamreen Rizmiya, Nann)
- **Baseline Branch & Commit:** `origin/main` at `f156e7c` (PR #40 merged) + Railway full-stack preparation on `feature/railway-fullstack-deployment` ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42); CI & CodeQL verified on `060d884`, live Railway deployment pending approval)
- **Schema Baseline:** **34 PostgreSQL tables** (`33` application tables + `schema_migrations`, migrations `V1–V14` validated directly against isolated PostgreSQL 18)

---

## Purpose

This directory organises SyncAI's academic **Week 13 Technical Assessment Deliverables**, separating **Part A (Group Deliverables)**, **Part B (Individual Deliverables by Category)**, and **Part C (Technical Review, Deployment & Engineering Guides)**. All architectural claims, entity counts, columns, constraints, business rules, and API contracts are cross-checked against actual source files in `client/`, `server/`, `prototype/`, and a migrated PostgreSQL 18 database, without altering teammates' historical audit records or inventing unbuilt features.

---

## Part A — Group Deliverables (Integrated System)

1. **[Group System Architecture Diagram & Specification](./group/system-architecture.md)** — Authoritative end-to-end architecture covering Admin/Manager/Team Member roles, React 19 + Vite SPA, prepared `syncai-frontend` Caddy reverse proxy (`flush_interval -1`) & Railway private networking, prepared `syncai-api` Express backend, live `Postgres` (34 tables, `V1–V14`), live isolated `syncai-webhook` ingress, Microsoft Entra ID, Microsoft Graph (`Outlook Calendar` + `Microsoft To Do`), Groq AI (`openai/gpt-oss-120b`), Meta WhatsApp Cloud API, Power Automate intake, Server-Sent Events, and GitHub Actions CI/CD, plus 4 supplementary sequence diagrams.
2. **[Group Entity Relationship Diagram (ERD)](./group/entity-relationship-diagram.md)** — Reconciled PostgreSQL data model across all **34 implemented tables** (`V1–V14` + `SCHEMA` + `DUTY_SCHEMA`), Crow's Foot `erDiagram`, complete foreign key & cardinality summary table (including `NO ACTION` vs `SET NULL` rules), and supplementary domain ER models.

---

## Part B — Individual Deliverables by Category

### Category B — Smart Planning (Owner: Charlisa Tan)

- **[Category B Overview & Index](./category-b/README.md)** *(Baseline: `feature/smart-planning` `3b1babe` / PR #40 `f156e7c`)*
1. **[Use Cases (`UC-B-01` – `UC-B-16`)](./category-b/use-cases.md)** — Actor model, Mermaid use case diagram, detailed specifications (`B011–B020`, `A001`, `A003`, `A007`, `A010`, `Phase 2D`, Email Intake; `UC-B-16` My Tasks is a proposal and not implemented), and business rules.
2. **[Database Schema & Data Dictionary](./category-b/database-schema.md)** — Smart Planning ERD, data dictionary for 10 planning + 2 case email intake tables, JSONB structures, design rationale, `V1–V14` migration status, and `verifySchema` verification limitations.
3. **[REST API Documentation](./category-b/api-documentation.md)** — Complete contract across **35 operations** (`30` `/api/planning`, `2` `/api/task-intelligence`, `3` email intake), Graph/Outlook OBO rules, synthetic AI constraints, and known limitations.
- **Supplementary Category B Artefacts:**
  - **[OpenAPI 3.0.3 Specification](./category-b/openapi.yaml)** — YAML contract aligned 1:1 with the 35 implemented planning/intake routes.
  - **[Feature Traceability Matrix](./category-b/traceability-matrix.md)** — Bidirectional requirement-to-source-to-test matrix for B011–B020 and Category A pilot items.
  - **Supporting Development & Audit History (preserved):** [Final Audit](./category-b/SMART_PLANNING_FINAL_AUDIT.md), [PR Review Follow-Ups](./category-b/SMART_PLANNING_PR_REVIEW_FOLLOW_UPS.md), [Feature Tracker](./category-b/SMART_PLANNING_FEATURE_TRACKER.md), [Batch 4 Gap Analysis](./category-b/SMART_PLANNING_BATCH4_GAP_ANALYSIS.md), [Parity Report](./category-b/SMART_PLANNING_PARITY.md), [DB Test Guide](./category-b/smart-planning-database-tests.md), [My Tasks Proposal](./category-b/MY_TASKS_PROPOSAL.md), [Power Automate Email Intake Guide](./category-b/power-automate-email-intake.md), [Case Email Handover](./category-b/case-action-centre-email-handover.md), and [Proposed Group Doc Changes (reviewed & applied)](./category-b/proposed-changes-for-fel.md).

### Category C — Operations Command & Case Action Centre (Owner: Tan Xiu Li Felicia)

- **[Category C Overview & Index](./category-c/README.md)**
1. **[Use Cases (`UC-C-01` – `UC-C-15`)](./category-c/use-cases.md)** — Actor model, Mermaid use case diagram, 15 detailed specifications (CRUD, lifecycle, closure gates including WhatsApp reply readiness, blockers, acyclic checkpoints, 5 MB magic-byte evidence & revisions, progress notes, contact consent/deactivation, persistent WhatsApp routing, unmatched triage, SSE collaboration, AI communication intelligence, manual comms), cross-category duty link & email intake handover context, and backend business rules.
2. **[Database Schema & Data Dictionary](./category-c/database-schema.md)** — Focused Category C ERD, complete column-level dictionary across 18 Category C tables plus shared references (`users`, `teams`, `activity`, `duties`, `case_email_intake*`), outbox & revision design decisions, and `V1–V14` shared migration ledger.
3. **[REST API Documentation](./category-c/api-documentation.md)** — Complete REST & SSE contract across **64 paths / 71 operations** (including Admin company WhatsApp settings/verify, `501` stubs, Meta webhook HMAC verification, SSE sync, Groq fallback contracts, and cross-category interfaces).
- **Supplementary Category C Artefacts:**
  - **[OpenAPI 3.0.3 Specification](./category-c/openapi.yaml)** — YAML contract aligned 1:1 with all 71 implemented Category C & webhook operations.
  - **[Feature Traceability Matrix](./category-c/traceability-matrix.md)** — Feature-to-source-to-test matrix across React UI, Express stores, PostgreSQL tables, tests, and cross-category duty/intake interfaces.

### Category D — Operational Ripple Intelligence & Attendance (Owner: Shamreen Rizmiya)

- **Codebase Status:** **Implemented interactively in `prototype/`** ([`ripple.js`](../../prototype/js/ripple.js), [`rippleBoard.js`](../../prototype/js/rippleBoard.js), [`attendance.js`](../../prototype/js/attendance.js), [`pages/ripple.js`](../../prototype/js/pages/ripple.js), [`pages/attendance.js`](../../prototype/js/pages/attendance.js)) with unit/workflow tests ([`ripple.test.mjs`](../../prototype/tests/ripple.test.mjs), [`ripple-attendance.test.mjs`](../../prototype/tests/ripple-attendance.test.mjs)). **Not implemented in `client/` or `server/`** (`integrations.rippleApi = false`).
- **Assessment Documentation Status (`docs/assessment/category-d/`):** **Missing** on `origin/main` (no `use-cases.md`, `database-schema.md`, or `api-documentation.md` submitted in repository for Category D).

### Category G — Enterprise Identity, Governance, Approvals & Audit (Owner: Nann / Shared Core)

- **Codebase Status (Split):**
  - **Identity, Entra ID Auth, RBAC, Admin Users/Teams & 12-Month `activity` Audit Log:** **Fully Implemented** across `client/` (`Login.jsx`, `Workspace.jsx`, `AdminPortal.jsx`, `TeamsAdmin.jsx`, `ActivityLog.jsx`) and `server/` (`auth.js`, `db.js`, `teams.js`, `activity.js`, `app.js` — 17 core/admin/assistant routes), documented in [`group/system-architecture.md`](./group/system-architecture.md), [`group/entity-relationship-diagram.md`](./group/entity-relationship-diagram.md), and [`server/README.md`](../../server/README.md).
  - **Hierarchical Case Approval Queue & Reassignment Workflow:** **Prototype-only** in [`approval-governance.js`](../../prototype/js/pages/approval-governance.js) ([`operational-change-approval.test.mjs`](../../prototype/tests/operational-change-approval.test.mjs)); full-stack endpoints return explicit **`501 Not Implemented`** (`POST /cases/:id/request/decision`, `/reassignment`, member closure request, closed reopen).
- **Assessment Documentation Status (`docs/assessment/category-g/`):** **Missing** on `origin/main` (no standalone individual `docs/assessment/category-g/` folder containing `use-cases.md`, `database-schema.md`, or `api-documentation.md` for Core Identity/Admin/Approvals).

---

## Part C — Week 13 Technical Demonstration & Deployment Guides

- **[Week 13 Technical Review & Demonstration Guide](../week13-technical-review-guide.md)** — Single-laptop startup guide (`server/` + `client/` + `prototype/`), test accounts, synthetic data rules, 5-minute demo scripts for Categories B, C, D & G, 3-minute Q&A preparation, dependencies, and external fallbacks.
- **[Railway Full-Stack Production Deployment Guide](../railway-deployment.md)** — Service root directories, `syncai-frontend` Caddy Dockerfile, `syncai-api` Express config, private networking, Entra SPA production redirect URI, CI/CD, smoke checklist, and rollback plan.
- **[Domain Architecture Reference](../architecture.md)** — EMS domain rationale and cross-workstream history.
- **[Historical Prototype Ripple Demo Script](../demo-script.md)** — Early 7-minute static prototype demo script.

---

## Final Assessment Submission Checklist

| Deliverable | Scope / Owner | Status | Notes & Verification Basis |
| :--- | :--- | :--- | :--- |
| **Group System Architecture Diagram & Spec** | Team 24 (Reconciled) | **Complete** | Updated [`group/system-architecture.md`](./group/system-architecture.md); covers all 16 required components, auth boundaries, private networking, live vs prepared Railway deployment. |
| **Group Entity Relationship Diagram (ERD)** | Team 24 (Reconciled) | **Complete** | Updated [`group/entity-relationship-diagram.md`](./group/entity-relationship-diagram.md); 34 tables across `V1–V14` verified directly against migrated PostgreSQL 18 schema. |
| **Week 13 Production Acceptance QA Findings (`QA-01`–`QA-22`)** | Team 24 (Consolidated) | **Tracked** | [`week13-qa-findings.md`](./week13-qa-findings.md); consolidates severity, ownership, repro steps, acceptance criteria & PR separation on `3f22269`. |
| **Category B Use Cases** | Charlisa Tan | **Complete** | [`category-b/use-cases.md`](./category-b/use-cases.md) (`UC-B-01`–`UC-B-16`, `UC-B-16` clearly marked proposed). |
| **Category B Database Schema** | Charlisa Tan | **Complete** | [`category-b/database-schema.md`](./category-b/database-schema.md) (10 planning + 2 intake tables, `V1–V14`). |
| **Category B API Documentation & OpenAPI** | Charlisa Tan | **Complete** | [`category-b/api-documentation.md`](./category-b/api-documentation.md) + [`openapi.yaml`](./category-b/openapi.yaml) (35/35 operations matched against `server/src/app.js`). |
| **Category C Use Cases** | Tan Xiu Li Felicia | **Complete** | [`category-c/use-cases.md`](./category-c/use-cases.md) (`UC-C-01`–`UC-C-15`, closure WA gate + duty/intake cross-references verified). |
| **Category C Database Schema** | Tan Xiu Li Felicia | **Complete** | [`category-c/database-schema.md`](./category-c/database-schema.md) (18 Category C tables + shared references + `V1–V14`). |
| **Category C API Documentation & OpenAPI** | Tan Xiu Li Felicia | **Complete** | [`category-c/api-documentation.md`](./category-c/api-documentation.md) + [`openapi.yaml`](./category-c/openapi.yaml) (71/71 operations matched against `server/src/app.js` + `webhookServer.js`). |
| **Category D Individual Docs (Use Cases, DB Schema, API)** | Shamreen Rizmiya | **Missing** | Category D implemented in `prototype/` (`ripple.js`, `attendance.js`); no `docs/assessment/category-d/` files present on `main` (planned DB/API docs do not exist because backend port was deferred). |
| **Category G Individual Docs (Use Cases, DB Schema, API)** | Nann | **Missing / Partial in Shared Docs** | Identity/Auth/Teams/Activity (`17` API routes, `4` core tables) are implemented full-stack and covered in Group Architecture/ERD & `server/README.md`, and Approval Queue exists in `prototype/`, but dedicated `docs/assessment/category-g/` individual deliverables are absent from `main`. |
| **Core Identity / Admin / Assistant Standalone API Reference** | Shared Core (`17` operations) | **Partially Complete** | Documented in table form in [`server/README.md`](../../server/README.md) rather than a standalone OpenAPI file (`17` routes: `/health`, `/me`, `/signin`, `/signout`, `/workspace-open`, `/users*`, `/teams*`, `/my-teams`, `/activity`, `/assistant*`). |
| **Week 13 Single-Laptop Technical Review & Demo Guide** | Team 24 | **Complete** | [`docs/week13-technical-review-guide.md`](../week13-technical-review-guide.md) (5-min demos, 3-min Q&A, dependencies, fallbacks). |
