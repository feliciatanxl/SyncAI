# SyncAI — Week 13 Technical Assessment Documentation

- **Project Name:** SyncAI
- **Client / Project Reference:** EM Services — PS 12i Smart Work Planner
- **Team:** Team 24
- **Student (Category C):** Tan Xiu Li Felicia
- **Documented Branch:** `feature/whatsapp-webhook`
- **Documented Commit Hash:** `e5c9cd6fd8f508c7f6e0b04ce892d9d3cad03f70` (+ final assessment-readiness documentation alignment on `feature/whatsapp-webhook`; live `syncai-webhook` deployment `bbf1aa79`)
- **Revision Date:** 22 December 2026

---

## Purpose

This directory contains submission-ready Markdown and OpenAPI 3.x technical design documentation reflecting the actual implemented codebase on `feature/whatsapp-webhook` (with zero unintegrated commits remaining on `origin/main`). All documented architectures, entities, constraints, business rules, API contracts, and integration maturity classifications are verified directly against source files in `client/` and `server/`.

---

## Deliverable Index

### Part A — Group Component (Entire Integrated Application)

1. **[System Architecture Specification](./group/system-architecture.md)** — End-to-end architecture overview, maturity classification (`Implemented` / `External Config Required` / `Partial` / `501 Stub`), Mermaid system architecture diagram covering all portals, main API, standalone webhook receiver, Railway PostgreSQL, CI/CD, and Microsoft Graph / Meta / Groq integrations, plus 5 supplementary workflow sequence diagrams.
2. **[Entity Relationship Diagram](./group/entity-relationship-diagram.md)** — Reconciled PostgreSQL data model spanning all 32 implemented tables (31 application tables + `schema_migrations`), Crow's Foot `erDiagram`, foreign key & cardinality summary table, and supplementary domain ER diagrams.

### Part B — Individual Component (Category C: Operations Command & Case Action Centre)

- **[Category C Overview & Index](./category-c/README.md)**
1. **[Use Cases (`UC-C-01` – `UC-C-15`)](./category-c/use-cases.md)** — Actors, Mermaid UML-style use case diagram, 15 detailed tabular specifications, and backend-enforced business rules.
2. **[Database Schema & Data Dictionary](./category-c/database-schema.md)** — Category C focused ERD, full column-level definitions across 18 Category C tables + 4 shared references, design rationale, and V1–V9 migration status.
3. **[REST API Documentation](./category-c/api-documentation.md)** — Complete endpoint catalogue and specifications across 64 paths (71 operations), status code matrix, Meta Cloud API webhook/sync architecture, and AI guardrail contracts.

#### Supplementary Category C Artefacts

- **[OpenAPI 3.0.3 Specification](./category-c/openapi.yaml)** — Validated YAML contract aligned with the Category C API documentation.
- **[Feature Traceability Matrix](./category-c/traceability-matrix.md)** — Feature-to-source-to-test matrix mapping Category C requirements across React components, Express endpoints, PostgreSQL tables, and automated test files.
