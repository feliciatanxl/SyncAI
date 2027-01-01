# Contributing to SyncAI

Thanks for helping build **SyncAI — Smart Work Planner** (EM Services Challenge PS 12i). This guide explains our development workflow, standards, and review process.

By contributing, you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md), and that your contributions are licensed under the [MIT License](LICENSE).

---

## Repository Layout

| Path | What it is |
| --- | --- |
| `prototype/` | Interactive HTML/CSS/JS design prototype with explainable rules, What-If simulator, Attendance reshuffle, Operational Ripple Intelligence, and Approvals Queue (no build step). See [`prototype/README.md`](prototype/README.md). |
| `client/` | Production React 19 + Vite frontend with Fluent UI, MSAL Entra ID auth, Admin Portal, Case Action Centre (Category C), Smart Planning (Category B), and Caddy deployment artifacts. See [`client/README.md`](client/README.md). |
| `server/` | Production Node.js 22 + Express 5 API and standalone WhatsApp webhook receiver with PostgreSQL (34 tables across V1–V14), JWT verification, RBAC, cases, WhatsApp Cloud API/SSE, planning engine, email intake, and Groq AI. See [`server/README.md`](server/README.md). |
| `docs/` | Week 13 assessment architecture, ERD, category specs, Railway deployment guide, and demonstration scripts. |
| `LICENSE`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md` | Project governance and policies. |

The production application is implemented across `client/` and `server/`, covering Entra ID authentication, RBAC/teams/audit governance, full Category C Case Action Centre + Meta WhatsApp Cloud API + SSE, and Category B Smart Planning + email intake pilot. Ripple Intelligence (Category D), Attendance reshuffling, Case Email Intake UI, and full hierarchical case approval queues (`501` backend stubs) remain prototype-only or planned for future integration.

---

## Getting Started

1. Clone the repository and start from the latest `main` branch:

   ```bash
   git checkout main
   git pull
   git checkout -b feature/short-description
   ```

2. Run the static prototype locally:

   ```bash
   python prototype/serve.py
   ```

   Then open <http://localhost:8765>. `serve.py` disables caching so your edits show up on refresh.

3. Run the full-stack application (requires Node.js 22+ and PostgreSQL):

   ```bash
   # Terminal 1: Backend API
   cd server && npm install && npm run dev

   # Terminal 2: React Frontend
   cd client && npm install && npm run dev
   ```

   Then open <http://localhost:5173>.

---

## Team 24 Workstreams & Feature Ownership

SyncAI is developed by **IT2134 Team 24** as **one connected Smart Work Planner**. Development is organised across four primary feature areas:

| Team Member | Feature Workstream | Scope & Primary Focus |
| --- | --- | --- |
| **Charlisa Tan** | **Smart Planning (Category B)** | Calendar-aware scheduling, daily and weekly planning, officer availability, and realistic workload arrangements. |
| **Felicia Tan** | **Task Visibility (Category C)** | Task and case visibility, Case Action Centre, Operational Loose-End Intelligence, case progress, blockers, outstanding commitments, and follow-ups. |
| **Shamreen Rizmiya** | **Ripple Intelligence (Category D)** | Task dependency analysis, disruption impact and downstream consequences, alternative scheduling and reassignment strategies. |
| **Nann** | **Approvals & Audit (Category G)** | Management approval workflows, approval hierarchy, decision tracking, and auditability. |

> *Note on Team Ownership:* These areas define primary responsibility. Individual subfeatures remain subject to implementation feasibility (not every exploratory brainstorming idea is required to be built). Team members contribute across the entire full-stack lifecycle—frontend, backend, testing, and documentation.

### Shared Integration Workflow

All four workstreams integrate around a unified, closed-loop workflow:
1. **Task Visibility** surfaces operational cases, blockers, and outstanding commitments.
2. **Smart Planning** schedules tasks into achievable time blocks around Outlook meetings and buffers.
3. **Ripple Intelligence** assesses disruption cascades and proposes 3 side-by-side alternatives.
4. **Approvals & Audit** routes reassignment and schedule shifts to the assigned manager, recording an immutable audit trail.
5. **Approved changes feed back** directly into task visibility, schedules, case histories, and audit records.

Shared task IDs (`t101`), case IDs (`case-001`), officer IDs (`o1`), team IDs (`team-1`), deadline timestamps, and approval states serve as the intended integration foundation.

---

## Automated Testing Expectations

Before opening a pull request, run the automated suites matching [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
# 1. Prototype test suite (21 files; planning-issues.test.mjs expects Monday/Tuesday date or Linux faketime '2026-11-16 09:00:00')
node --test "prototype/tests/*.test.mjs"

# 2. Client frontend lint, Vitest suite, and production build
cd client && npm run lint && npm test && npm run build

# 3. Server API & isolated PostgreSQL integration suite (set TEST_DATABASE_URL to a disposable *test* DB to prevent skipping DB suites)
cd server && npm test
```

Ensure `npm run lint`, `npm run build`, and all targeted automated tests pass with zero skipped required DB suites (`SYNCAI_REQUIRE_DB_TESTS=true` in CI) before requesting review.

---

## Branch Naming

| Prefix | Use for | Example |
| --- | --- | --- |
| `feature/` | New functionality | `feature/ripple-intelligence` |
| `fix/` | Bug fixes | `fix/planner-lunch-overlap` |
| `prototype/` | Design and prototype exploration | `prototype/simulator-alternatives` |
| `docs/` | Documentation updates | `docs/align-architecture-spec` |
| `chore/` | Tooling, config, and dependency updates | `chore/update-oxlint` |

---

## Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org):

```text
feat(planner): skip buffers before back-to-back meetings
fix(tasks): keep search focus when filtering
docs: align documentation with ripple intelligence
```

Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`. Keep the subject line concise (under 72 characters) and use the message body to explain *why* the change was made.

---

## Pull Requests

1. Keep each pull request focused on one logical change.
2. Provide a clear description of what changed, why, and how it was tested. Attach screenshots or screen recordings for UI changes.
3. Reference relevant issues or requirements where applicable.
4. Obtain at least **one approving review** from a team member before merging.
5. Merge using **squash and merge** into the target branch.
6. **Never force-push** to `main` or shared development branches.

### Review Checklist

- [ ] Works in current Chromium browsers (Edge and Chrome) at desktop and mobile widths
- [ ] No console errors or unhandled promise rejections
- [ ] Dynamic user-supplied text is properly escaped
- [ ] Accessible markup: labelled controls, keyboard navigable, visible focus states
- [ ] Status is never communicated by colour alone
- [ ] AI suggestions explain *why* and preserve human review (Accept / Modify / Dismiss)
- [ ] No secrets, real passwords, or personal resident data committed
- [ ] Automated tests pass across modified components
- [ ] Documentation updated if features, schemas, or endpoints changed

---

## Coding Standards

### General

- Prefer clear, domain-driven naming (`officer`, `task`, `plan`, `capacity`, `ripple`).
- Keep business logic (scoring, scheduling, ripple dependency analysis) deterministic and testable.
- Document *why*, not just *what*.

### Prototype (`prototype/`)

- Vanilla HTML5, CSS3, and JavaScript ES modules only. No external build steps or frameworks.
- Format with standard conventions: 2-space indentation, single quotes, semicolons.
- State updates must route through `update()` in `js/state.js` to ensure consistency.
- Render dynamic HTML using the `html` tagged template in `js/ui.js`.
- Use Fluent 2 CSS custom properties from `css/style.css`.
- Keep simulated intelligence deterministic (no random seeds in business logic).

### React Client (`client/`)

- React 19 functional components with hooks.
- Fluent UI components (`@fluentui/react-components`) for Microsoft 365 alignment.
- Translations in `src/lib/strings.js` across English, Chinese, Malay, and Tamil.
- Client `.env` files must never contain secrets or API keys.

### Express Server (`server/`)

- Modular Express 5 route handlers with parameterized SQL queries via `pg`.
- Cryptographic token verification via `jose`.
- Strict RBAC enforcement and append-only audit logging for security events.

---

## Data Protection & Responsible Disclosure

- **Fictional Data Only:** Use fictional sample data in code, tests, and documentation. Never commit real resident names, unit addresses, phone numbers, or NRIC/FIN numbers.
- **Privacy (PDPA):** Absences must be recorded only as generic categories (MC or leave), never medical details.
- **Security Vulnerabilities:** Do not file public issues for security vulnerabilities. Follow the reporting procedure in [SECURITY.md](SECURITY.md).

---

## Questions & Support

Reach out in the team chat or open a GitHub Discussion.
