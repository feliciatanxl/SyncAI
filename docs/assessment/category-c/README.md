# Category C — Operations Command & Case Action Centre

- **Student Name:** Tan Xiu Li Felicia
- **Team:** Team 24
- **Individual Contribution:** Category C — Operations Command & Case Action Centre
- **Baseline & Deployment Status:** `origin/main` (`f156e7c`, PR #40) + Railway full-stack preparation on `feature/railway-fullstack-deployment` ([PR #42](https://github.com/feliciatanxl/SyncAI/pull/42): `syncai-webhook` live on Railway; `Postgres` V1–V14 live; `syncai-api` & `syncai-frontend` deployment config CI/Docker/CodeQL verified on `060d884`, live deploy pending approval)

---

## Scope & Feature Overview

Category C encompasses SyncAI's operational estate case command centre and integrated resident/contractor communications workflow:

- **Operations Command & Case Lifecycle:** Case creation (`CAS-YYYY-XXXX`), summary KPI workload tracking, `Next up` priority ranking, Follow-Up Radar deterministic rule checks, List/Kanban boards, Case Details overlay workspace, manager-controlled edits (`expectedVersion`), team reassignment, workflow stage closure gates (`closureGaps`), case cancellation/reinstatement (with critical safety & statutory protections), archival/restoration, and persistent operational notifications.
- **Operational Sub-Entity Tracking:** Full backend-persisted CRUD lifecycle with logical withdrawals and revision retention across blockers (`case_blockers`), checkpoints & prerequisite dependency graphs (`case_checkpoints`), magic-byte-verified attachments & verification versions (`case_evidence`, `case_evidence_files`, `case_evidence_revisions`), manual progress notes, manual communication logs (`case_events`, `case_event_revisions`), and immutable audit records (`case_history`).
- **WhatsApp Business Cloud API & Communication Intelligence:** Single centrally managed company WhatsApp Business line shared across authorised managers and officers, with contact directory & consent/opt-out tracking, privacy masking and audited phone reveal, dedicated Railway webhook ingress ([webhookServer.js](../../../server/src/webhookServer.js)), E.164 inbound normalisation, persistent multi-case conversation routing (`whatsapp_conversation_routes`), grouped unmatched conversation assignment, custom customer-initiated messaging inside open 24h windows, independent per-employee read tracking (`case_whatsapp_message_reads`), shared reply status, employee name/role/send-method attribution, private per-user composer drafts (`case_whatsapp_drafts`), duplicate-safe outbound retries/reconciliation, live PostgreSQL `LISTEN/NOTIFY` Server-Sent Events (`GET /api/whatsapp/stream`), Admin-configured non-secret org diagnostics ([WhatsAppIntegrationCard.jsx](../../../client/src/components/WhatsAppIntegrationCard.jsx)), and Groq-powered Case Briefs, reply drafts, summaries, translations, and follow-up extractions with deterministic fallbacks.

---

## Mandatory Assessment Deliverables

1. **[Use Cases](./use-cases.md)** — Actor model, Category C Mermaid use case diagram (`UC-C-01` to `UC-C-15`), full tabular use case specifications, and verified backend business rules.
2. **[Database Schema](./database-schema.md)** — Category C focused Mermaid ER diagram, complete column/constraint/index data dictionary across 18 Category C tables plus shared references (`users`, `teams`, `activity`, `duties`, `case_email_intake*`), design decisions, and V1–V14 migration registry.
3. **[API Documentation](./api-documentation.md)** — Complete REST & SSE endpoint documentation (64 paths / 71 operations including explicit `501` stubs and Admin org WhatsApp endpoints), request/response schemas, HTTP status matrix, Meta webhook security, Groq AI contracts, and cross-category integrations.

## Supplementary Technical Documentation

- **[OpenAPI 3.0.3 Specification](./openapi.yaml)** — Machine-readable YAML contract aligned with [API Documentation](./api-documentation.md).
- **[Feature Traceability Matrix](./traceability-matrix.md)** — Bidirectional mapping from Category C features and use cases to React components, API paths, Express stores, PostgreSQL tables, tests, and implementation state.

## Shared Application Dependencies

- **Group Architecture & Full Schema:** [Group System Architecture](../group/system-architecture.md) and [Group Entity Relationship Diagram](../group/entity-relationship-diagram.md).
- **Identity & Governance (Category G):** Depends on Entra ID JWT validation (`server/src/auth.js`), `users`, `teams`, `team_memberships`, and governance `activity`. Officer-initiated closure requests, reopening closed cases, approval decisions, and member reassignment requests return `501 Not Implemented` pending Approvals workflow integration.
- **Smart Work Planning & Email Intake (Category B):** Exposes `cases` to `duties.case_id` (`PLANNING_DUTY_CASE_LINK_SQL` V5 / V10) for duty-to-case linkage in My Plan (`DutyCasePicker.jsx`, `TaskCasePicker.jsx`), and hydrates authorised linked planning duties read-only into Case Action Centre's Timeline tab (`linkedDuties`, `integrations.tasksApi = true`, direct **Open in My Plan** jump). Separately, the Power Automate email intake backend (`POST /api/integrations/email-intake`, `GET /api/case-intake*`, V6) populates `case_email_intake` awaiting a Category C manager triage UI ([handover specification](../category-b/case-action-centre-email-handover.md)).
