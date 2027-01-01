# Category B — Smart Planning: API Documentation

**Student:** Charlisa Tan  
**Category:** Category B — Smart Planning (B011–B020), with the related Category A task intelligence work on this branch (A001, A003, A007, A010)  
**Source Branch & Commit:** `feature/smart-planning` at `3b1babe`, the merge of `main` at `ae8abf6` on 31 Dec 2026 (committed locally, not pushed). This documentation was written on 31 Dec 2026 and is not yet committed.

**Machine-Readable Specification:** [openapi.yaml](./openapi.yaml)  
**Companion Documents:** [use-cases.md](./use-cases.md) · [database-schema.md](./database-schema.md) · [traceability-matrix.md](./traceability-matrix.md) · [SMART_PLANNING_FINAL_AUDIT.md](./SMART_PLANNING_FINAL_AUDIT.md)

**How this was written.** It was written from the code only. No server was started, no test was run for this document and no database was connected. Claims link to the source lines they come from. **Code-derived** marks a claim read from the code that no test result confirms. Test results quoted here come from the local CI-equivalent run at the merge (audit [§16.4](./SMART_PLANNING_FINAL_AUDIT.md#164-tests-lint-and-build-local-ci-equivalent)).

All example values are synthetic. Ids such as `3f2a…` are made up, addresses use `example.test`, and titles start with "TEST".

---

## 1. API Overview

### 1.1 Architecture & Base Path

- SyncAI exposes a JSON API built on Express 5 (Node.js 22 or later, `server/package.json` engines `>=22`).
- **Base path `/api`.**
  - The planning, task intelligence and case intake routes sit on the `api` router ([app.js:256](../../../server/src/app.js#L256)), which is mounted at `/api` ([app.js:1077](../../../server/src/app.js#L1077)).
  - The Power Automate delivery route is registered on the app itself with its full path, before the shared JSON parser ([app.js:181](../../../server/src/app.js#L181)).
- **Client prefix.** The React client prefixes every path with `VITE_API_BASE_URL`, or `/api` when that is unset ([client/src/lib/api.js:3](../../../client/src/lib/api.js#L3)). In local development, Vite forwards `/api` to `http://localhost:3000` ([client/vite.config.js:12](../../../client/vite.config.js#L12)), so no CORS set-up is needed. The server sets no CORS headers. How production is hosted is not verified (§9.2).
- **Responses** are JSON, except `204 No Content` when an availability exception is deleted.
- **Times** are UTC ISO 8601 strings, such as `2027-01-04T01:00:00.000Z`. The one exception is the availability response, which gives its intervals as epoch milliseconds (§9.4, observation 6). Planning days are Singapore days (`Asia/Singapore`, UTC+8).

### 1.2 Authentication, RBAC & Team Scoping

**Entra ID bearer token.** Every planning, task intelligence and case intake route needs `Authorization: Bearer <token>`. The `authenticate` middleware is at [app.js:197-247](../../../server/src/app.js#L197-L247). The token verifier ([auth.js:197-277](../../../server/src/auth.js#L197-L277)) does the following:

- It requires a compact JWS with a `tid` claim. The tenant must be on `ALLOWED_TENANT_IDS` when that allow-list is configured.
- It checks the RS256 signature against Microsoft's common JWKS ([auth.js:3-4](../../../server/src/auth.js#L3-L4)).
- It checks the issuer `https://login.microsoftonline.com/<tid>/v2.0` and the audience `<clientId>` or `api://<clientId>` ([auth.js:250-254](../../../server/src/auth.js#L250-L254)).
- Failures are logged without the token ([app.js:211-223](../../../server/src/app.js#L211-L223)).

| Status | `code` | Message | When |
|---|---|---|---|
| 401 | `auth_required` | "Sign in to continue." | No bearer token ([app.js:198-201](../../../server/src/app.js#L198-L201)) |
| 401 | `token_invalid` | "Your sign-in has expired or is not valid. Sign in again." | Malformed or unverifiable token ([auth.js:177-192](../../../server/src/auth.js#L177-L192)) |
| 401 | `token_expired` | "Your Microsoft session has expired. Sign in again to continue." | Expired token ([auth.js:139-153](../../../server/src/auth.js#L139-L153)) |
| 401 | `token_not_before`, `invalid_audience`, `invalid_issuer`, `token_version_unsupported` | "Your Microsoft sign-in could not be verified. Sign in again." | Claim checks ([auth.js:155-175](../../../server/src/auth.js#L155-L175)) |
| 403 | `tenant_not_allowed` | "Your Microsoft account or organisation is not authorised for SyncAI." | Tenant not on the allow-list ([auth.js:233-246](../../../server/src/auth.js#L233-L246)) |
| 503 | `auth_service_unavailable` | "Microsoft authentication service is temporarily unreachable. Try again shortly." | JWKS unreachable ([auth.js:123-137](../../../server/src/auth.js#L123-L137)) |
| 503 | `database_unavailable` | "SyncAI database is temporarily unavailable. Try again shortly." | The user lookup fails because PostgreSQL is down ([app.js:195](../../../server/src/app.js#L195), [228-241](../../../server/src/app.js#L228-L241)) |

- On every request the user row is created or updated from the token ([db.js:423-460](../../../server/src/db.js#L423-L460)). A new user starts as role `member` with status `pending`, unless they are the bootstrap admin ([db.js:427-433](../../../server/src/db.js#L427-L433)).
- The handler receives `req.planningAuth = { officerId, tenantId, assertion }` ([app.js:245](../../../server/src/app.js#L245)). It is used only to read the caller's own Outlook calendar (§5.1).

**Roles with `allow()`.** `allow(...roles)` reads the role and status from the database row on each request, never from the browser ([app.js:249-254](../../../server/src/app.js#L249-L254)).

- `status` not `active` (pending or disabled): **403** `{ "message": "Your account is waiting for approval." }`, with no `code`.
- Role not allowed: **403** `{ "message": "You do not have access to this." }`, with no `code`.
- **Admins are refused on every planning route.** No planning, task intelligence or case intake route lists `admin`. The release route's tests check this ([app.test.js:730-745](../../../server/test/app.test.js#L730-L745)).

**Second check in the store.** Many store methods check the `users` table again with `activePlanner`: `status = 'active' AND role IN ('member', 'manager')`. Write paths take this row `FOR SHARE`. A failure is **403** `planning_forbidden` "You do not have access to planning." ([dutyStore.js:138-144](../../../server/src/dutyStore.js#L138-L144)). The calendar read has its own form of the check, with the message "You do not have access to this." ([dutyStore.js:588-589](../../../server/src/dutyStore.js#L588-L589)).

**Team scoping.**

| Caller | What the routes let them reach |
|---|---|
| Active member | Their own plan: preferences, exceptions, availability, draft, progress, release, their own tasks (A001) and their own email imports. In the calendar: their own assignments in full, and teammates' fixed bookings with limited fields only. |
| Active manager | Routes marked member/manager act on the manager's own account. Manager routes reach only teams where the manager holds a `manager` membership. They can create, edit, reassign within the team and cancel duties, approve AI advice, review email imports, and read case intake items for those teams. |
| Admin | Refused with 403 on every route in this document. |
| Pending or disabled | Refused with 403 everywhere. |
| Power Automate service | Only `POST /api/integrations/email-intake`, with the service secret (§7). |

- `authorisedTeam(manager, officer)` requires an active manager with a `manager` membership and an active `member` officer with a `member` membership in the **same team**. It locks the rows `FOR SHARE` ([dutyStore.js:62-79](../../../server/src/dutyStore.js#L62-L79)). A manager who names an officer outside their teams gets **403** `officer_out_of_scope`.
- An assignment the caller may not see answers **404** `assignment_not_found`, the same as a missing id ([dutyStore.js:58-60](../../../server/src/dutyStore.js#L58-L60)).
- Outlook is only ever read with the officer's own sign-in (§5.1).

### 1.3 Content Types, Limits & Error Format

- **Security headers** on every response ([app.js:158-169](../../../server/src/app.js#L158-L169)): `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Strict-Transport-Security: max-age=31536000; includeSubDomains` and `Cross-Origin-Resource-Policy: same-origin`. `x-powered-by` is turned off ([app.js:154](../../../server/src/app.js#L154)).
- **JSON only.** A POST, PUT or PATCH whose body is not `application/json` gets **415** `{ "message": "Send the request body as application/json." }` ([app.js:183-189](../../../server/src/app.js#L183-L189)). Case evidence uploads are exempt. The check is `req.is('application/json') === false`, and Express returns `null` for a request with no body, so a POST with no body passes. That is library behaviour and was not test-verified.
- **Body limit.** `express.json({ limit: '100kb' })` ([app.js:190-193](../../../server/src/app.js#L190-L193)). The parser runs in strict mode, so only an object or an array is accepted at the top level.
  - Malformed JSON: **400** `{ "message": "The request body is not valid JSON." }` ([app.js:1083](../../../server/src/app.js#L1083)).
  - Too large: **413** `{ "message": "The request body is too large." }` ([app.js:1084](../../../server/src/app.js#L1084)).
  - Case email intake has its own 48 kB parser (§3.9).
- **Error body: `{ message, code?, ...extra }`.**
  - Checks in a handler use `fail()`, which sends `{ "message": "..." }` only ([app.js:24](../../../server/src/app.js#L24)).
  - Rule errors (`RuleError`, [teams.js:6-14](../../../server/src/teams.js#L6-L14)) are sent as `{ message, code, ...extra }` ([app.js:1081](../../../server/src/app.js#L1081)). The extras used on planning routes are `conflicts`, `suggestions`, `fields`, `taskIndex`, `matches`, `reviewToken` and `ai`.
  - AI routes return a `status` field, such as `{ "status": "busy" }` (§6.2).
- **Database errors on `/api/planning/*`** that are not rule errors ([app.js:1091-1102](../../../server/src/app.js#L1091-L1102)):
  - PostgreSQL `42P01` or `42703` (missing table or column): **503** `{ "code": "planning_schema_unavailable", "message": "The scheduling database is missing required tables or columns. Ask an administrator to restart the current SyncAI API so it can run its migrations." }`
  - Codes starting `08`, or `57P01`, `57P02`, `57P03`, `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`: **503** `{ "code": "planning_database_unavailable", "message": "SyncAI could not connect to the scheduling database. Retry shortly. If it persists, ask an administrator to check PostgreSQL." }`
  - On a remote database the server checks the schema read-only at start-up and exits if migrations are pending ([index.js:36-47](../../../server/src/index.js#L36-L47); [db.js:351-370](../../../server/src/db.js#L351-L370)). So `planning_schema_unavailable` applies only if the schema drifts after start-up (code-derived).
- **Other errors.**
  - Under `/api/planning/email-imports*`: **503** `{ "message": "Email duty import is temporarily unavailable. Retry shortly." }` ([app.js:1103-1106](../../../server/src/app.js#L1103-L1106)). The server logs `Email duty import failed:` with only the method, the route pattern, `errorName` and `errorCode`: never the error's message, detail or stack, and never the import's id ([app.js:1113-1125](../../../server/src/app.js#L1113-L1125); PR review, 1 Jan 2027). See F-21 (§9.5).
  - Under `/api/integrations/email-intake` and `/api/case-intake*`: 415 "Use uncompressed JSON encoded as UTF-8.", other 400s "The request body is invalid.", and anything else **503** "Email intake is temporarily unavailable. Retry shortly." ([app.js:1085-1090](../../../server/src/app.js#L1085-L1090)).
  - Everything else: **500** `{ "message": "Something went wrong on our side." }` ([app.js:1107-1108](../../../server/src/app.js#L1107-L1108)).
- **405 and 404.**
  - Every path in `ALLOWED_METHODS` ([app.js:30-139](../../../server/src/app.js#L30-L139)) answers any other method with **405** `{ "message": "Method not allowed." }` and an `Allow` header ([app.js:1069-1075](../../../server/src/app.js#L1069-L1075)). The planning and task intelligence entries are at [app.js:43-68](../../../server/src/app.js#L43-L68) and the intake entries at [app.js:126-128](../../../server/src/app.js#L126-L128).
  - An unknown path answers **404** `{ "message": "Not found." }` ([app.js:1078](../../../server/src/app.js#L1078)).
  - No planning route is a `501` stub.

### 1.4 Rate Limits

All limiters use express-rate-limit 8.7.3 with its default in-memory store, so each counter is per process ([app.js:149-153](../../../server/src/app.js#L149-L153), [170-179](../../../server/src/app.js#L170-L179); [emailIntake.js:203-204](../../../server/src/emailIntake.js#L203-L204)).

| Limiter | Scope and key | Limit | Response |
|---|---|---|---|
| Global | Every `/api/*` request, per client IP | 300 per 15 minutes (`requestsPerWindow` default; `index.js` does not change it) | 429 `{ "message": "Too many requests. Wait a few minutes and try again." }` |
| `planningAiLimit` | Per signed-in user. **One shared counter** for E13, E21 and E35 ([app.js:495](../../../server/src/app.js#L495), [500](../../../server/src/app.js#L500), [524](../../../server/src/app.js#L524)) | 12 per 10 minutes | 429 `{ "status": "busy", "message": "AI review is busy. The schedule remains available." }` |
| Duplicate comparisons | Per signed-in user, inside the planning advisor. Only a comparison that would call Groq counts: not a cached answer, a restricted pair or a disabled assistant ([planningAdvisor.js:96](../../../server/src/planningAdvisor.js#L96), [129](../../../server/src/planningAdvisor.js#L129), [199-222](../../../server/src/planningAdvisor.js#L199-L222)) | 12 per 10 minutes | No 429. The pair's `ai` entry is `{ "status": "busy" }`, is not cached, and the response is otherwise unchanged |
| Case email intake | One global key, `email-intake` | 60 per minute (default; [index.js:78-90](../../../server/src/index.js#L78-L90) does not pass a value) | 429 `{ "message": "Too many email deliveries. Retry shortly." }` |

- `planningAiLimit` runs after `authenticate` and `allow`, so a refused sign-in or role does not use up the counter. A malformed id still counts, because the id is checked inside the handler.
- E22 calls no AI. The duplicate comparisons in E24 (409 path), E26 and E27 have their own per-person limit, added in the PR review of 1 Jan 2027 (F-42, §9.5).
- The rate-limit numbers are implementation assumptions, not EMS policy.

### 1.5 Concurrency and Stale Data

- **Transactions.** Every store method runs inside `transaction(work, begin)` ([dutyStore.js:196-209](../../../server/src/dutyStore.js#L196-L209)). Writes use `BEGIN`. Reads use `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`. Any error rolls back (see F-20, §9.5).
- **Per-officer advisory lock.** `lockOfficer` runs `pg_advisory_xact_lock(hashtextextended('planning:' || officerId, 0))` ([scheduleWorkflow.js:9-11](../../../server/src/scheduleWorkflow.js#L9-L11)). Every write that changes an officer's plan takes it: preferences, exceptions, draft writes, progress, release, task create and edit, assignment create and edit, AI approval and email approval. Draft writes take it through `write()` ([scheduleWorkflow.js:166-172](../../../server/src/scheduleWorkflow.js#L166-L172)).
- **Revision tokens (optimistic concurrency).**

| Token | Stored in | Sent by | Refusal when it is stale |
|---|---|---|---|
| Assignment revision | `duty_assignments.revision` ([database-schema.md §3.2](./database-schema.md#32-duty_assignments-who-does-the-duty-and-when)) | E16 and E18 body `revision`; E19 body `assignmentRevision` for fixed bookings; E22 through the cached recommendation | 409 `assignment_changed` |
| Draft revision | `schedule_drafts.edit_revision` ([§3.7](./database-schema.md#37-schedule_drafts-a-generated-plan-for-a-day-or-week)) | E10 (`previousDraftId` and `revision`), E11, E12, E13 | 409 `draft_changed` (E13: 409 with no code) |
| Exception revision | `planning_exceptions.revision` ([§3.6](./database-schema.md#36-planning_exceptions-one-off-absences-and-temporary-hours)) | E06 and E07 query `?revision=` | 409 `exception_changed` |
| Duplicate review token | Computed on each request, not stored ([duplicateIssues.js:115-116](../../../server/src/duplicateIssues.js#L115-L116)) | E24, E28 and E29 `duplicateReview.reviewToken` | 409 `duplicate_review_required` |

- **The `stale_schedule` inputs fingerprint.** A draft stores a SHA-256 hash of its inputs: preferences, tasks, commitments, accepted entries, visits, balances, exceptions (when there are any) and the Outlook status ([scheduleWorkflow.js:150-153](../../../server/src/scheduleWorkflow.js#L150-L153)).
  - Editing or accepting the draft recomputes the hash. If it differs, the response is **409** `stale_schedule` ([scheduleWorkflow.js:211](../../../server/src/scheduleWorkflow.js#L211), [239-241](../../../server/src/scheduleWorkflow.js#L239-L241)).
  - So any change to those inputs makes the open draft stale without writing to the draft row. Examples are a manager edit, a new task, recorded progress, a release, a preference or exception change, or a new Outlook meeting.
- **Row locks.** `FOR UPDATE` and `FOR SHARE` locks are noted per endpoint. The team check takes `FOR SHARE OF lead, member, manager, officer` ([dutyStore.js:62-74](../../../server/src/dutyStore.js#L62-L74)).

### 1.6 Shared Value Formats

| Name | Rule | Error |
|---|---|---|
| UUID | `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` ([duties.js:4](../../../server/src/duties.js#L4)) | Usually 404 with the route's own message; 400 on the email-import routes |
| `instant` (duty times, calendar ranges) | `YYYY-MM-DDTHH:MM:SS(.sss)?Z`, UTC only, must round-trip exactly, year ≥ 1 ([duties.js:25-35](../../../server/src/duties.js#L25-L35)) | 400 `invalid_duty` "*Label* must be a valid UTC timestamp." |
| `planningInstant` (exceptions, draft edits) | `YYYY-MM-DDTHH:MM:SS(.000)?Z`, on a whole minute, not year 0000 ([planningAvailability.js:85-93](../../../server/src/planningAvailability.js#L85-L93)) | 400 `invalid_planning_time` "Choose a valid date and time to the nearest minute." |
| `calendarRange` (query `start`, `end`) | Both required; `0 < end − start ≤ 62 days` ([duties.js:37-43](../../../server/src/duties.js#L37-L43)) | 400 `invalid_duty` "Select a calendar range of up to 62 days." |
| `dutyInput` | Every duty and task field. See `POST /api/planning/assignments` (§3.4) ([duties.js:45-119](../../../server/src/duties.js#L45-L119)) | 400 `invalid_duty` |

---

## 2. Endpoint Catalogue (29 Paths / 35 Operations)

| Group | Method & Path | Role / Scope | Status | Summary |
| :--- | :--- | :--- | :--- | :--- |
| **B013/B014** Calendar-aware blocks and meeting protection | `GET /api/planning/calendar` | Member / Manager (team-scoped) | Implemented — verified locally + live check 29 Dec 2026 | **E01** · My Plan calendar for up to 62 days: assignments, conflicts, accepted blocks, travel and exceptions |
| **B013/B014**, **B012** Weekly workload | `GET /api/planning/availability` | Member / Manager (own) | Implemented — verified locally + live check 29 Dec 2026 | **E08** · Working days, protected time, Outlook status and the daily and weekly workload |
| **B020** Preferences (with **B017** focus periods) | `GET /api/planning/preferences` | Member / Manager (own) | Implemented — verified locally | **E02** · Read the caller's working pattern |
| **B020** Preferences (with **B017** focus periods) | `PUT /api/planning/preferences` | Member / Manager (own) | Implemented — verified locally | **E03** · Save working days, hours, lunch, focus periods and the daily maximum |
| **B020** Exceptions | `GET /api/planning/exceptions` | Member / Manager (own) | Implemented — verified locally | **E04** · List all of the caller's availability exceptions |
| **B020** Exceptions | `POST /api/planning/exceptions` | Member / Manager (own) | Implemented — verified locally | **E05** · Add an unavailable period or temporary working hours |
| **B020** Exceptions | `PATCH /api/planning/exceptions/:id` | Member / Manager (own) | Implemented — verified locally | **E06** · Edit an exception, with its revision in the query |
| **B020** Exceptions | `DELETE /api/planning/exceptions/:id` | Member / Manager (own) | Implemented — verified locally | **E07** · Delete an exception, with its revision in the query |
| **B011** Daily schedule, **B012** week drafts | `GET /api/planning/drafts` | Member / Manager (own) | Implemented — verified locally + live check 29 Dec 2026 | **E09** · The caller's open draft, or `null` |
| **B011** Daily schedule, **B012** week drafts | `POST /api/planning/drafts` | Member / Manager (own) | Implemented — verified locally + live check 29 Dec 2026 | **E10** · Generate a day or week draft |
| **B011**/**B012** Drafts, **B014** meeting protection | `PATCH /api/planning/drafts/:id` | Member / Manager (own) | Implemented — verified locally + live check 29 Dec 2026 | **E11** · Accept the draft after a fresh Outlook check, or discard it |
| **B011** Daily schedule, **B018** splitting (`segmentIndex`) | `PUT /api/planning/drafts/:id/entries/:assignmentId` | Member / Manager (own) | Implemented — verified locally + live check 29 Dec 2026 | **E12** · Move or remove one segment of a duty in the draft |
| **B015** Appointment windows, **B016** travel | `POST /api/planning/assignments` | Manager (own teams) | Implemented — verified locally | **E15** · Create a duty and assign it to an officer on the manager's team |
| **B015** Appointment windows, **B016** travel | `PATCH /api/planning/assignments/:id` | Manager (own teams) | Implemented — verified locally | **E16** · Edit, reassign within the team, or cancel a duty |
| **A001** Quick task capture | `POST /api/planning/tasks` | Member (own) | Implemented — verified locally + live check 30 Dec 2026 | **E17** · Add 1 to 10 of the officer's own flexible tasks |
| **A001** Quick task capture | `PATCH /api/planning/tasks/:id` | Member (own) | Implemented — verified locally + live check 30 Dec 2026 | **E18** · Edit or delete one of the officer's own tasks |
| **B019** Carry-over, **B016** travel | `PUT /api/planning/assignments/:id/progress` | Member / Manager (own blocks) | Implemented — verified locally | **E19** · Record the minutes completed in a block or booking |
| **B013/B014** Meeting protection | `POST /api/planning/assignments/:id/release` | Member / Manager (own blocks) | Implemented — verified locally + live check 29 Dec 2026 | **E20** · Return an accepted block to Unscheduled Tasks |
| **Phase 2D** AI-assisted review | `POST /api/planning/drafts/:id/ai-review` | Member / Manager (own draft) | Implemented — synthetic pilot only | **E13** · Advisory highlights for synthetic duties in the open draft |
| **Phase 2D** AI-assisted review | `GET /api/planning/ai/fixtures` | Manager | Implemented — synthetic pilot only | **E14** · List the two synthetic AI duty examples |
| **Phase 2D** AI-assisted review | `POST /api/planning/assignments/:id/ai-review` | Member / Manager (officer or team manager) | Implemented — synthetic pilot only | **E21** · Advisory recommendation for one synthetic duty |
| **Phase 2D** AI-assisted review | `POST /api/planning/assignments/:id/ai-approval` | Manager (team) | Implemented — synthetic pilot only | **E22** · Apply the approved parts of a cached recommendation |
| **A003** Email-to-task pilot | `GET /api/planning/email-imports/status` | Member (own) | Implemented — synthetic pilot only | **E23** · Status of the officer's import for one To Do task |
| **A003** Email-to-task pilot, **A007** duplicates | `POST /api/planning/email-imports` | Member (own) | Implemented — synthetic pilot only | **E24** · Submit a verified synthetic email task for manager review |
| **A003** Email-to-task pilot | `GET /api/planning/email-imports` | Manager (led teams) | Implemented — synthetic pilot only | **E25** · Pending import queue for the manager's teams |
| **A007** Duplicate detection | `GET /api/planning/email-imports/:id/duplicates` | Manager (team) | Implemented — synthetic pilot only | **E26** · Possible duplicates for a request |
| **A007** Duplicate detection | `POST /api/planning/email-imports/:id/duplicates` | Manager (team) | Implemented — synthetic pilot only | **E27** · Check duplicates again for an edited duty |
| **A003** Email-to-task pilot | `POST /api/planning/email-imports/:id/approve` | Manager (team) | Implemented — synthetic pilot only | **E28** · Approve a request and create the duty |
| **A003** Email-to-task pilot, **A007** duplicates | `POST /api/planning/email-imports/:id/reject` | Manager (team) | Implemented — synthetic pilot only | **E29** · Reject a request generally or as a duplicate |
| **A007** Duplicate detection | `GET /api/planning/duplicate-duties/:id` | Member / Manager (team-scoped) | Implemented — synthetic pilot only | **E30** · Details of one possible duplicate duty |
| **Case email intake** (Case Action Centre, not planning) | `POST /api/integrations/email-intake` | Service secret (no user) | Implemented — no client caller | **E31** · Receive one email from Power Automate |
| **Case email intake** (Case Action Centre, not planning) | `GET /api/case-intake` | Manager (team or triage list) | Implemented — no client caller | **E32** · One page of the pending intake queue |
| **Case email intake** (Case Action Centre, not planning) | `GET /api/case-intake/:id` | Manager (team or triage list) | Implemented — no client caller | **E33** · One intake item; each read is audited |
| **A003** Email-to-task pilot | `GET /api/task-intelligence/ai-fixtures` | Member / Manager | Implemented — synthetic pilot only | **E34** · Whether AI is configured, and the approved fixture digests |
| **A003** Email-to-task pilot (**A010** steps) | `POST /api/task-intelligence/ai-review` | Member / Manager | Implemented — synthetic pilot only | **E35** · Advisory task suggestions for one approved synthetic email |

**Status legend.**

- **Implemented — verified locally:** the route is registered and covered by tests that passed in the local CI-equivalent run at the merge on 31 Dec 2026 (backend 319/319, frontend 320/320, 0 skipped). GitHub Actions has not run these changes.
- **+ live check 29 Dec 2026:** also exercised in the B014 live check with a personal Microsoft account: calendar, availability, drafts GET/POST/PATCH, draft entry PUT and release ([audit](./SMART_PLANNING_FINAL_AUDIT.md#live-microsoft-verification-b014-29-dec-2026-completed)).
- **+ live check 30 Dec 2026:** also exercised in the A001 live check with a personal account: the `POST` and `PATCH` task routes ([audit §15.8](./SMART_PLANNING_FINAL_AUDIT.md#158-a001-live-check-in-the-running-app-30-dec-2026)).
- **Implemented — synthetic pilot only:** the email import routes E23–E30, the task intelligence routes E34–E35 and the AI routes E13, E14, E21 and E22. Only approved synthetic fixtures can be processed. Live runs used synthetic emails and a *seeded local* manager; a live Microsoft manager sign-in is **not verified**.
- **Implemented — no client caller:** E31–E33, the server-to-server case email intake. It is verified by the DB test `server/test/emailIntake.test.js`. No React screen calls these routes yet.

**Counting.** 29 distinct paths carry 35 operations. Six paths have two methods: preferences (GET, PUT), exceptions (GET, POST), one exception (PATCH, DELETE), drafts (GET, POST), email imports (GET, POST) and an import's duplicates (GET, POST). Each summary starts with the route's reference number (E01–E35). The same number heads its entry in §3 and is used throughout this document.

---

## 3. Detailed Endpoint Specifications

Abbreviations used below:

- **Member/Manager:** `authenticate` + `allow('member', 'manager')`, with the 401, 403 and 503 responses in §1.2.
- **Planner check:** the store's `activePlanner` check (§1.2). "Locked" means the row is taken `FOR SHARE`.
- **Officer lock:** the per-officer advisory lock (§1.5).

Each route also has the global rate limit (§1.4), the JSON-only and size rules (§1.3), and the 405 handler.

### 3.1 My Plan Calendar and Availability

#### `GET /api/planning/calendar`

- **Ref:** E01. **Handler:** [app.js:333-335](../../../server/src/app.js#L333-L335), then `duties.list` ([dutyStore.js:586-681](../../../server/src/dutyStore.js#L586-L681)). Callers: [TeamCalendar.jsx:172](../../../client/src/features/planning/TeamCalendar.jsx#L172), [MemberPortal.jsx:164](../../../client/src/pages/MemberPortal.jsx#L164).
- **Auth & Role:** Member/Manager. The store checks the role again: 403 `planning_forbidden` "You do not have access to this." ([dutyStore.js:588-589](../../../server/src/dutyStore.js#L588-L589)).
- **Query & Validation:** `start` and `end` as `calendarRange` (§1.6). Errors are 400 `invalid_duty`: "Range start must be a valid UTC timestamp.", "Range end must be a valid UTC timestamp." or "Select a calendar range of up to 62 days."
- **Team scope (who sees what):**
  - `officers`: the caller, plus the active members of every team where the caller holds a membership of their own role's kind. `teamId` is filled in only for managers ([dutyStore.js:591-601](../../../server/src/dutyStore.js#L591-L601)).
  - `assignments`: the caller's own, plus assignments on the caller's team whose officer is still an active member there ([dutyStore.js:609-615](../../../server/src/dutyStore.js#L609-L615)).
  - **Full details** go only to the assignment's own officer and to the team's manager ([dutyStore.js:616-619](../../../server/src/dutyStore.js#L616-L619)). Everyone else sees a teammate's fixed booking with id, officer, type, times, title, category and status only, plus `location` when it is shared ([dutyStore.js:16-23](../../../server/src/dutyStore.js#L16-L23)). Flexible and cancelled duties appear only with full details ([dutyStore.js:631-634](../../../server/src/dutyStore.js#L631-L634)).
  - `linkedCase` `{ id, number, title, deadline, stage }` goes to the team's manager, or to a member for their own assignment when the case is theirs on the same team ([dutyStore.js:41-43](../../../server/src/dutyStore.js#L41-L43)).
  - `revision`, `teamId` and `canManage` go only to the team's manager. `progressRevision` goes only to the officer, on their own fixed booking. `taskRevision` is set only while `ownTask` is `'own'` ([dutyStore.js:46-55](../../../server/src/dutyStore.js#L46-L55)).
- **Example Request:** `GET /api/planning/calendar?start=2027-01-03T16:00:00.000Z&end=2027-01-10T16:00:00.000Z`
- **Success Response (`200 OK`, abridged):**

```json
{
  "officers": [
    { "id": "3f2a0000-0000-4000-8000-000000000011", "name": "TEST Officer A", "teamId": null }
  ],
  "assignments": [
    {
      "id": "3f2a0000-0000-4000-8000-000000000031",
      "officerId": "3f2a0000-0000-4000-8000-000000000011",
      "officerName": "TEST Officer A",
      "type": "flexible",
      "startAt": null,
      "endAt": null,
      "title": "TEST Pump room inspection",
      "category": "Inspection",
      "status": "unscheduled",
      "location": "Demo Block A",
      "durationMinutes": 60,
      "deadline": "2027-01-08T09:00:00.000Z",
      "windowStart": "2027-01-06T02:00:00.000Z",
      "windowEnd": "2027-01-06T06:00:00.000Z",
      "priority": "High",
      "fieldVisit": true,
      "travelMinutes": 30,
      "progress": { "requiredMinutes": 60, "completedMinutes": 0, "remainingMinutes": 60, "unscheduledMinutes": 60, "carryOver": false, "reviewRequired": false, "status": "outstanding" },
      "ownTask": null,
      "taskRevision": null
    }
  ],
  "fixedHistory": [],
  "conflicts": [],
  "accepted": [],
  "recordedTravel": [],
  "bookingTravel": [],
  "exceptions": [],
  "categories": ["Inspection", "Resident Feedback", "Cleaning", "Horticulture", "Contractor", "Maintenance", "Admin", "Other"],
  "priorityFactors": [{ "key": "service", "label": "Service impact" }, { "key": "safety", "label": "Safety" }]
}
```

- **Response fields:**
  - The full assignment field list is at [dutyStore.js:15-56](../../../server/src/dutyStore.js#L15-L56). Rows with full details also carry `progress`, `progressHistory` and `blockProgress` ([dutyStore.js:648-658](../../../server/src/dutyStore.js#L648-L658)).
  - `status` is `cancelled`, `protected`, `scheduled` or `unscheduled`. For flexible rows with full details it is worked out again as `completed`, `review`, `unscheduled` or `scheduled` ([dutyStore.js:651-653](../../../server/src/dutyStore.js#L651-L653)).
  - `progress` is the effort balance, with `status` one of `completed`, `review`, `in_progress` or `outstanding` ([dutyProgress.js:39-50](../../../server/src/dutyProgress.js#L39-L50)).
  - `ownTask` is `'own'`, `'changed'`, `'other_team'` or `null` ([dutyStore.js:620-629](../../../server/src/dutyStore.js#L620-L629)).
  - `conflicts` items are `{ code, date, refs, message, action?, actionRef?, resolution?, officerId }` ([planningBooking.js:119-125](../../../server/src/planningBooking.js#L119-L125)). They cover the caller's own commitments from now until their last one ends. For a manager they also cover the bookings they manage in the range for other officers ([dutyStore.js:662-674](../../../server/src/dutyStore.js#L662-L674)).
  - `exceptions` are the caller's exceptions in the range ([planningExceptions.js:5-12](../../../server/src/planningExceptions.js#L5-L12)).
- **Errors:** 400 `invalid_duty`; 401; 403 (role, status or `planning_forbidden`); 503.
- **Side effects:** none. The read runs in a `REPEATABLE READ READ ONLY` transaction ([dutyStore.js:680](../../../server/src/dutyStore.js#L680)). **External calls:** none. Conflicts use SyncAI data only ([dutyStore.js:304-307](../../../server/src/dutyStore.js#L304-L307)).

#### `GET /api/planning/availability`

- **Ref:** E08. **Handler:** [app.js:371-373](../../../server/src/app.js#L371-L373), then [dutyStore.js:566-585](../../../server/src/dutyStore.js#L566-L585) and `buildAvailability` ([planningAvailability.js:150-189](../../../server/src/planningAvailability.js#L150-L189)). Caller: [TeamCalendar.jsx:199](../../../client/src/features/planning/TeamCalendar.jsx#L199), which uses only `workload`.
- **Auth & Role:** Member/Manager, plus the planner check. Always the caller's own availability.
- **Query & Validation:** `start` and `end`, as for the calendar (at most 62 days).
- **Example Request:** `GET /api/planning/availability?start=2027-01-03T16:00:00.000Z&end=2027-01-10T16:00:00.000Z`
- **Success Response (`200 OK`, abridged; numbers illustrative):**

```json
{
  "timeZone": "Asia/Singapore",
  "outlookStatus": "confirmed",
  "commitments": [
    { "start": 1799028000000, "end": 1799031600000, "kind": "outlook" }
  ],
  "days": [
    {
      "date": "2027-01-04",
      "maxMinutes": 480,
      "working": { "start": 1799022600000, "end": 1799055000000 },
      "temporary": false,
      "protected": [
        { "start": 1799028000000, "end": 1799031600000, "kind": "outlook" },
        { "start": 1799037000000, "end": 1799040600000, "kind": "lunch" }
      ],
      "confirmedFree": [
        { "start": 1799022600000, "end": 1799028000000 },
        { "start": 1799031600000, "end": 1799037000000 },
        { "start": 1799040600000, "end": 1799055000000 }
      ],
      "unverifiedWindows": [],
      "focus": []
    }
  ],
  "visits": [],
  "travel": [],
  "bookings": [],
  "recordedWork": [],
  "maxMinutes": 480,
  "workload": {
    "days": [{ "date": "2027-01-04", "committedMinutes": 60, "proposedMinutes": 120, "limitMinutes": 480, "excessMinutes": 0 }],
    "period": { "workingDays": 5, "limitMinutes": 2400, "committedMinutes": 60, "proposedMinutes": 120, "overLimit": [] },
    "outlookStatus": "confirmed",
    "proposal": { "draftId": "3f2a0000-0000-4000-8000-000000000041", "revision": 1, "mode": "week", "date": "2027-01-04" }
  }
}
```

- **Response fields:**
  - `outlookStatus` is `'confirmed'` or `'unknown'`. `outlookIssue` appears only when the status is unknown and an issue was reported (§5.1).
  - **Intervals are epoch milliseconds (numbers)**, not ISO strings ([planningAvailability.js:60-63](../../../server/src/planningAvailability.js#L60-L63)). `commitments[].kind` is `outlook`, `fixed`, `accepted`, `completed`, `travel` or `exception` ([planningAvailability.js:145-151](../../../server/src/planningAvailability.js#L145-L151)).
  - `days` leaves out non-working days ([planningAvailability.js:152-175](../../../server/src/planningAvailability.js#L152-L175)). `confirmedFree` is filled only when Outlook is confirmed; otherwise the free time is in `unverifiedWindows`.
  - `workload.days` entries carry `date, recordedMinutes, travelMinutes, bookedMinutes, plannedMinutes, outlookMinutes, committedMinutes, recordedTravelMinutes, proposedMinutes, proposedTravelMinutes, actualMinutes, outlook, working, hours, workingMinutes, unavailableMinutes, limitMinutes, remainingMinutes, excessMinutes, freeMinutes` ([planningWorkload.js:74-94](../../../server/src/planningWorkload.js#L74-L94)).
  - `workload.period` carries `workingDays, limitMinutes, committedMinutes, proposedMinutes, remainingMinutes, excessMinutes, overLimit[{ date, excessMinutes }], freeMinutes, actualMinutes, outlook`. `freeMinutes` is `null` when any day is unverified ([planningWorkload.js:100-114](../../../server/src/planningWorkload.js#L100-L114)).
  - The open draft's blocks count as proposed, never as committed ([dutyStore.js:579-583](../../../server/src/dutyStore.js#L579-L583)).
- **Errors:** 400 `invalid_duty`; 401; 403; 503.
- **External calls:** Outlook on behalf of the caller (§5.1). There can be **two reads** per request: one for the range, and one for the whole Singapore days it touches when that differs ([dutyStore.js:571](../../../server/src/dutyStore.js#L571), [577-578](../../../server/src/dutyStore.js#L577-L578)). If Outlook fails, `outlookStatus` is `'unknown'` and the request still succeeds.
- **Side effects:** none (`REPEATABLE READ READ ONLY`, [dutyStore.js:584](../../../server/src/dutyStore.js#L584)).

### 3.2 Preferences and Exceptions

#### `GET /api/planning/preferences`

- **Ref:** E02. **Handler:** [app.js:337-339](../../../server/src/app.js#L337-L339), then [dutyStore.js:549-554](../../../server/src/dutyStore.js#L549-L554). Callers: [TeamCalendar.jsx:138](../../../client/src/features/planning/TeamCalendar.jsx#L138), [SchedulePreferencesDialog.jsx:69](../../../client/src/features/planning/SchedulePreferencesDialog.jsx#L69).
- **Auth & Role:** Member/Manager, plus the planner check.
- **Success Response (`200 OK`):** the stored preferences, or these defaults when none are stored ([planningAvailability.js:5-8](../../../server/src/planningAvailability.js#L5-L8); [dutyStore.js:146-149](../../../server/src/dutyStore.js#L146-L149)). The defaults are an implementation assumption, not EMS policy.

```json
{
  "days": [1, 2, 3, 4, 5],
  "workStart": "08:30",
  "workEnd": "17:30",
  "lunchStart": "12:30",
  "lunchEnd": "13:30",
  "lunchByDay": {},
  "focus": [],
  "maxMinutes": 480
}
```

- **Errors:** 401; 403 (including `planning_forbidden`); 503. **Side effects:** none (`REPEATABLE READ READ ONLY`). **External calls:** none.

#### `PUT /api/planning/preferences`

- **Ref:** E03. **Handler:** [app.js:341-344](../../../server/src/app.js#L341-L344), `preferencesInput` ([planningAvailability.js:17-55](../../../server/src/planningAvailability.js#L17-L55)), then `savePreferences` ([dutyStore.js:555-565](../../../server/src/dutyStore.js#L555-L565)). Caller: [SchedulePreferencesDialog.jsx:83](../../../client/src/features/planning/SchedulePreferencesDialog.jsx#L83).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock ([dutyStore.js:557-558](../../../server/src/dutyStore.js#L557-L558)).
- **Ownership:** preferences always belong to the caller. A body with an `officerId` property gets 400 `{ "message": "Schedule preferences apply to your own account." }` ([app.js:342](../../../server/src/app.js#L342)).
- **Body & Validation:**

| Field | Rule |
|---|---|
| `days` | Array of ISO weekday numbers 1–7, at least one. Duplicates are removed and the list is sorted. |
| `workStart`, `workEnd` | `HH:MM` from 00:00 to 23:59, with `workStart` before `workEnd`. |
| `lunchStart`, `lunchEnd` | Both left out or both `''` means no lunch. Otherwise both `HH:MM`, start before end, inside working hours. |
| `lunchByDay` | Object keyed by weekday. Only working days are read. Each value is `{ start, end }` under the lunch rules. An override equal to the default lunch is dropped. |
| `focus` | Array of `{ start, end }` inside working hours. Periods must not overlap each other, or lunch on any working day (B017). |
| `maxMinutes` | Integer 1–1440. |

  Any other field is not stored ([planningAvailability.js:54](../../../server/src/planningAvailability.js#L54)).
- **Example Request:**

```json
{
  "days": [1, 2, 3, 4, 5],
  "workStart": "08:30",
  "workEnd": "17:30",
  "lunchStart": "12:30",
  "lunchEnd": "13:30",
  "lunchByDay": { "5": { "start": "12:00", "end": "13:00" } },
  "focus": [{ "start": "09:00", "end": "10:30" }],
  "maxMinutes": 450
}
```

- **Success Response (`200 OK`):** the normalised preferences, in the same shape ([dutyStore.js:563](../../../server/src/dutyStore.js#L563)).
- **Errors:** 400 `invalid_schedule_preferences` ([planningAvailability.js:13-53](../../../server/src/planningAvailability.js#L13-L53)) with one of:
  - "Select at least one valid working day."
  - "Set working hours with the end after the start."
  - "Enter valid lunch and focus periods."
  - "*Label* must start and end within working hours.", where *Label* is "Lunch break", "*Weekday* lunch" or "Each focus period"
  - "Focus periods must be separate from each other."
  - "Focus periods must be separate from lunch on *Weekday*."
  - "Enter a maximum between 1 and 1440 minutes per day."
  
  Also 401, 403 and 503.
- **Side effects:** upserts `schedule_preferences` ([dutyStore.js:559-562](../../../server/src/dutyStore.js#L559-L562)). Any open draft becomes stale (§1.5). **External calls:** none.

#### `GET /api/planning/exceptions`

- **Ref:** E04. **Handler:** [app.js:346-348](../../../server/src/app.js#L346-L348), then [planningExceptions.js:16-21](../../../server/src/planningExceptions.js#L16-L21). Caller: [AvailabilityExceptionsDialog.jsx:18](../../../client/src/features/planning/AvailabilityExceptionsDialog.jsx#L18).
- **Auth & Role:** Member/Manager, plus the planner check.
- **Success Response (`200 OK`):** **all** of the caller's exceptions, with no range filter, ordered by start ([planningExceptions.js:5-12](../../../server/src/planningExceptions.js#L5-L12), [19](../../../server/src/planningExceptions.js#L19)). `date` is the Singapore date.

```json
{
  "exceptions": [
    {
      "id": "3f2a0000-0000-4000-8000-000000000061",
      "kind": "unavailable",
      "date": "2027-01-05",
      "start": "2027-01-05T01:00:00.000Z",
      "end": "2027-01-05T05:00:00.000Z",
      "revision": 1
    }
  ]
}
```

- **Errors:** 401; 403; 503. **Side effects:** none (`REPEATABLE READ READ ONLY`). **External calls:** none.

#### `POST /api/planning/exceptions`

- **Ref:** E05. **Handler:** [app.js:350-352](../../../server/src/app.js#L350-L352), `exceptionInput` ([planningAvailability.js:95-104](../../../server/src/planningAvailability.js#L95-L104)), then `saveException` ([planningExceptions.js:22-49](../../../server/src/planningExceptions.js#L22-L49)). Caller: [AvailabilityExceptionsDialog.jsx:30-34](../../../client/src/features/planning/AvailabilityExceptionsDialog.jsx#L30-L34).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock ([planningExceptions.js:24-25](../../../server/src/planningExceptions.js#L24-L25)).
- **Body & Validation:** `{ kind: 'unavailable' | 'hours', startAt, endAt }`, with `startAt` and `endAt` as `planningInstant` (§1.6). Temporary working hours must fit inside one Singapore day. An unavailable period can span up to 366 days. These limits are an implementation assumption, not EMS policy.
- **Example Request:**

```json
{ "kind": "unavailable", "startAt": "2027-01-05T01:00:00.000Z", "endAt": "2027-01-05T05:00:00.000Z" }
```

- **Success Response (`201 Created`):** `{ id, kind, date, start, end, revision: 1 }` ([planningExceptions.js:43-46](../../../server/src/planningExceptions.js#L43-L46)), as in the list above.
- **Errors:**
  - 400 `invalid_planning_time` for a bad time.
  - 400 `invalid_exception` "Choose an end after the start. Temporary working hours must fit within one Singapore day, and unavailable periods can span up to 366 days." ([planningAvailability.js:99-102](../../../server/src/planningAvailability.js#L99-L102))
  - 409 `hours_already_set` "Temporary working hours already exist for this date. Edit that exception instead." ([planningExceptions.js:36-42](../../../server/src/planningExceptions.js#L36-L42)). A unique index also allows one `hours` exception per officer and date ([dutySchema.js:103](../../../server/src/dutySchema.js#L103)).
  - 401, 403, 503.
- **Side effects:** inserts into `planning_exceptions`. The open draft becomes stale. **External calls:** none.

#### `PATCH /api/planning/exceptions/:id`

- **Ref:** E06. **Handler:** [app.js:354-364](../../../server/src/app.js#L354-L364). Caller: [AvailabilityExceptionsDialog.jsx:30-34](../../../client/src/features/planning/AvailabilityExceptionsDialog.jsx#L30-L34), which sends `?revision=`.
- **Auth & Role:** as for creating an exception.
- **Path, Query & Body:**
  - `:id` must be a UUID, else 404 `{ "message": "Availability exception not found." }` ([app.js:355](../../../server/src/app.js#L355)).
  - Query `revision` must be an integer ≥ 1, else 400 `{ "message": "Provide the current exception revision." }` ([app.js:356-357](../../../server/src/app.js#L356-L357)).
  - Body as for creating. It is checked before the exception is looked up ([app.js:363](../../../server/src/app.js#L363)).
- **Example Request:** `PATCH /api/planning/exceptions/3f2a0000-0000-4000-8000-000000000061?revision=1`

```json
{ "kind": "hours", "startAt": "2027-01-06T00:00:00.000Z", "endAt": "2027-01-06T08:00:00.000Z" }
```

- **Success Response (`200 OK`):** the updated exception with `revision` increased by 1 ([planningExceptions.js:44-45](../../../server/src/planningExceptions.js#L44-L45)).
- **Errors:**
  - 404 `exception_not_found` when the exception is not the caller's ([planningExceptions.js:27-28](../../../server/src/planningExceptions.js#L27-L28))
  - 409 `exception_changed` "This exception changed. Reopen availability exceptions and try again." ([planningExceptions.js:29](../../../server/src/planningExceptions.js#L29))
  - 409 `hours_already_set`, not counting this exception itself
  - 400 `invalid_planning_time` or `invalid_exception`; 401; 403; 503
- **Side effects:** updates `planning_exceptions`. The open draft becomes stale.

#### `DELETE /api/planning/exceptions/:id`

- **Ref:** E07. **Handler:** [app.js:366-369](../../../server/src/app.js#L366-L369). Caller: [AvailabilityExceptionsDialog.jsx:30-34](../../../client/src/features/planning/AvailabilityExceptionsDialog.jsx#L30-L34), with no body.
- **Auth & Role:** as for creating an exception. The same `:id` and `?revision=` checks as the PATCH route.
- **Example Request:** `DELETE /api/planning/exceptions/3f2a0000-0000-4000-8000-000000000061?revision=2`
- **Success Response (`204 No Content`):** no body.
- **Errors:** 404 (bad id, or `exception_not_found`); 400 (bad revision); 409 `exception_changed`; 401; 403; 503.
- **Side effects:** deletes the row ([planningExceptions.js:31-34](../../../server/src/planningExceptions.js#L31-L34)). The open draft becomes stale.

### 3.3 Schedule Drafts

#### `GET /api/planning/drafts`

- **Ref:** E09. **Handler:** [app.js:375-377](../../../server/src/app.js#L375-L377), then `activeDraft` ([scheduleWorkflow.js:175-182](../../../server/src/scheduleWorkflow.js#L175-L182)). Caller: [TeamCalendar.jsx:147](../../../client/src/features/planning/TeamCalendar.jsx#L147) through [scheduleApi.js:6-17](../../../client/src/features/planning/scheduleApi.js#L6-L17), which rejects an unexpected response shape.
- **Auth & Role:** Member/Manager, plus the planner check.
- **Success Response (`200 OK`, abridged):** the caller's open draft, or `{ "draft": null }`. There is at most one open draft per officer, enforced by a unique index ([dutySchema.js:90](../../../server/src/dutySchema.js#L90)).

```json
{
  "draft": {
    "id": "3f2a0000-0000-4000-8000-000000000041",
    "date": "2027-01-04",
    "mode": "day",
    "status": "draft",
    "revision": 1,
    "summary": {
      "availableMinutes": 420,
      "scheduledMinutes": 90,
      "scheduledDuties": 1,
      "scheduledSegments": 2,
      "unscheduledMinutes": 0,
      "outlookStatus": "confirmed",
      "warnings": [],
      "conflicts": [],
      "unscheduled": []
    },
    "entries": [
      {
        "id": "3f2a0000-0000-4000-8000-000000000051",
        "assignmentId": "3f2a0000-0000-4000-8000-000000000032",
        "segmentIndex": 1,
        "segmentCount": 2,
        "requiredMinutes": 90,
        "title": "TEST Draft the walkway report",
        "startAt": "2027-01-04T01:00:00.000Z",
        "endAt": "2027-01-04T01:45:00.000Z",
        "durationMinutes": 45,
        "priority": "Medium",
        "priorityReason": "Ordered by earliest recorded deadline or SLA, then recorded manual priority when supplied.",
        "deadline": "2027-01-07T09:00:00.000Z"
      }
    ],
    "omittedSegments": []
  }
}
```

- **Draft fields** ([scheduleWorkflow.js:73-102](../../../server/src/scheduleWorkflow.js#L73-L102)):
  - Entry fields come from `proposalEntry`: `assignmentId, title, startAt, endAt, durationMinutes, factors, placement, priority, priorityReason, deadline, slaDue, windowStart, windowEnd`, plus `carryOver` when set, and `fieldVisit, travelMinutes, location, assignmentRevision` for field visits ([smartSchedule.js:87-96](../../../server/src/smartSchedule.js#L87-L96)). A split duty adds `segmentCount, requiredMinutes, splitReason` (B018, [smartSchedule.js:153-154](../../../server/src/smartSchedule.js#L153-L154)). Entries may also carry `travel[]`.
  - Summary fields: `availableMinutes, scheduledMinutes, scheduledDuties, scheduledSegments, unscheduledMinutes, progress?, incompleteDuties, remainingMinutes, protectedMinutes, travelMinutes?, fixedTravel?, outlookStatus, warnings[], conflicts[], unscheduled[{ id, title, unscheduledMinutes, incomplete, deadlineRisk, reason }], days[], period` ([smartSchedule.js:204-215](../../../server/src/smartSchedule.js#L204-L215)).
- **Errors:** 401; 403; 503. **Side effects:** none (`REPEATABLE READ READ ONLY`). **External calls:** none.

#### `POST /api/planning/drafts`

- **Ref:** E10. **Handler:** [app.js:379-387](../../../server/src/app.js#L379-L387), then `generateDraft` ([scheduleWorkflow.js:184-201](../../../server/src/scheduleWorkflow.js#L184-L201)). Caller: [ScheduleDraftDialog.jsx:92-94](../../../client/src/features/planning/ScheduleDraftDialog.jsx#L92-L94).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock ([scheduleWorkflow.js:166-172](../../../server/src/scheduleWorkflow.js#L166-L172)).
- **Body & Validation:** `{ date: 'YYYY-MM-DD', mode: 'day' | 'week', previousDraftId: uuid | null (default null), revision?: integer ≥ 1 }`. Checked in this order:
  1. 400 `{ "message": "Provide a valid previous draft ID." }` ([app.js:381-383](../../../server/src/app.js#L381-L383))
  2. 400 `{ "message": "Provide the current draft revision." }` ([app.js:384-385](../../../server/src/app.js#L384-L385))
  3. 400 `invalid_schedule_range` "Choose a valid Singapore date and a daily or weekly schedule." ([smartSchedule.js:16-21](../../../server/src/smartSchedule.js#L16-L21))
- **Range:** `day` is that Singapore date (B011). `week` is the Monday-to-Sunday week that contains it (B012) ([smartSchedule.js:22-24](../../../server/src/smartSchedule.js#L22-L24)).
- **What goes into the draft** ([scheduleWorkflow.js:119-155](../../../server/src/scheduleWorkflow.js#L119-L155)):
  - preferences, fixed commitments, accepted entries, recorded blocks, past visits, exceptions and Outlook;
  - the caller's flexible, non-cancelled assignments that still have unscheduled minutes and are not awaiting rebooking review ([scheduleWorkflow.js:137-139](../../../server/src/scheduleWorkflow.js#L137-L139)).
  - Tasks are ordered by earliest deadline or SLA, then manual priority, then id ([smartSchedule.js:79-85](../../../server/src/smartSchedule.js#L79-L85)). This ordering is an implementation assumption, not EMS policy. Placement is done by `generateSchedule` ([smartSchedule.js:121-158](../../../server/src/smartSchedule.js#L121-L158)).
- **Example Request:**

```json
{ "date": "2027-01-04", "mode": "week", "previousDraftId": null }
```

- **Success Response (`201 Created`):** `{ draft }`, in the same shape as the GET route.
- **Errors:**
  - 400 as above, or 400 `past_schedule` "Choose today or a future planning period." ([scheduleWorkflow.js:186](../../../server/src/scheduleWorkflow.js#L186))
  - 409 `draft_changed` "Your active draft changed in another session. Reopen My Plan before generating again.", when the open draft is not `previousDraftId` or its revision is not `revision ?? 1` ([scheduleWorkflow.js:187-190](../../../server/src/scheduleWorkflow.js#L187-L190))
  - 401; 403; 503
- **Side effects:** discards any open draft, inserts `schedule_drafts` with the inputs hash and the summary, and inserts `schedule_entries` with `active = false` ([scheduleWorkflow.js:193-198](../../../server/src/scheduleWorkflow.js#L193-L198)).
- **External calls:** Outlook on behalf of the caller ([scheduleWorkflow.js:144](../../../server/src/scheduleWorkflow.js#L144)). If Outlook is unknown, the draft is **still created, with no blocks**, because there is no confirmed free time ([planningAvailability.js:171](../../../server/src/planningAvailability.js#L171); [smartSchedule.js:30](../../../server/src/smartSchedule.js#L30)). The warnings then include the Outlook message, and each unscheduled reason reads "Outlook availability is unverified." ([smartSchedule.js:166](../../../server/src/smartSchedule.js#L166), [183](../../../server/src/smartSchedule.js#L183)).

#### `PATCH /api/planning/drafts/:id`

- **Ref:** E11. **Handler:** [app.js:389-396](../../../server/src/app.js#L389-L396), then `resolveDraft` ([scheduleWorkflow.js:229-255](../../../server/src/scheduleWorkflow.js#L229-L255)). Caller: [ScheduleDraftDialog.jsx:98](../../../client/src/features/planning/ScheduleDraftDialog.jsx#L98).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock.
- **Path & Body:**
  - `:id` not a UUID: 404 `{ "message": "Schedule draft not found." }` ([app.js:390](../../../server/src/app.js#L390)).
  - `{ action: 'accept' | 'discard', revision?: integer ≥ 1 }`. Otherwise 400 "Choose whether to accept or discard the draft." or 400 "Provide the current draft revision." ([app.js:392-394](../../../server/src/app.js#L392-L394)).
- **Example Request:**

```json
{ "action": "accept", "revision": 2 }
```

- **Success Response (`200 OK`):**

```json
{ "id": "3f2a0000-0000-4000-8000-000000000041", "status": "accepted" }
```

- **Errors when opening the draft** ([scheduleWorkflow.js:157-164](../../../server/src/scheduleWorkflow.js#L157-L164)):
  - 404 `draft_not_found`
  - 409 `draft_resolved` "This draft was already resolved. Reopen My Plan to see the current schedule."
  - 409 `draft_changed` "This draft changed in another session. Reopen My Plan to review the latest version."
- **Errors on accept only.** A fresh snapshot is taken, including Outlook ([scheduleWorkflow.js:234-248](../../../server/src/scheduleWorkflow.js#L234-L248)):
  - 409 `outlook_unverified`, with the message for the Outlook issue (B014, §5.1)
  - 409 `stale_schedule` "Duty progress, tasks, preferences, commitments or time have changed. Regenerate before accepting."
  - 409 `incomplete_schedule` "Restore the missing duty segments or regenerate the draft before accepting."
  - 409 `stale_schedule` "Tasks, preferences, commitments or time have changed. Regenerate before accepting.", from `proposalFits`, which checks every stored interval again ([smartSchedule.js:221-272](../../../server/src/smartSchedule.js#L221-L272))
  - 409 `empty_schedule` "This draft has no blocks to accept."
  - Also 401, 403 and 503.
- **Side effects:** on accept, the draft's entries that are not omitted become active ([scheduleWorkflow.js:249](../../../server/src/scheduleWorkflow.js#L249)). In both cases the draft's `status` and `resolved_at` are set ([scheduleWorkflow.js:251-252](../../../server/src/scheduleWorkflow.js#L251-L252)).
- **External calls:** Outlook on accept only. Discard reads nothing external.

#### `PUT /api/planning/drafts/:id/entries/:assignmentId`

- **Ref:** E12. **Handler:** [app.js:398-406](../../../server/src/app.js#L398-L406), `editDraft` ([scheduleWorkflow.js:203-227](../../../server/src/scheduleWorkflow.js#L203-L227)), then `editProposal` ([smartSchedule.js:274-314](../../../server/src/smartSchedule.js#L274-L314)). Caller: [TeamCalendar.jsx:330-333](../../../client/src/features/planning/TeamCalendar.jsx#L330-L333).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock.
- **Path & Body:**
  - `:id` and `:assignmentId` must be UUIDs, else 404 `{ "message": "Draft or duty not found." }` ([app.js:400](../../../server/src/app.js#L400)).
  - `{ revision: integer ≥ 1 (required), startAt: planningInstant | null, segmentIndex: integer 1–1440 (default 1) }`. Errors: 400 "Provide the current draft revision.", 400 "Choose a valid duty segment." ([app.js:402-403](../../../server/src/app.js#L402-L403)), or 400 `invalid_planning_time`.
  - `startAt: null` removes that segment from the draft ([app.js:404](../../../server/src/app.js#L404)). `segmentIndex` picks one segment of a split duty (B018).
- **Example Request:**

```json
{ "revision": 1, "startAt": "2027-01-04T06:00:00.000Z", "segmentIndex": 2 }
```

- **Success Response (`200 OK`):** `{ draft }` with the new `revision`.
- **Errors:**
  - the draft-opening errors: 404 `draft_not_found`, 409 `draft_resolved`, 409 `draft_changed`
  - 409 `outlook_unverified`, **even when removing** a segment ([scheduleWorkflow.js:207-210](../../../server/src/scheduleWorkflow.js#L207-L210); [smartSchedule.js:286](../../../server/src/smartSchedule.js#L286))
  - 409 `stale_schedule` "Availability, duty progress, tasks or preferences have changed. Regenerate before editing." ([scheduleWorkflow.js:211](../../../server/src/scheduleWorkflow.js#L211))
  - 404 `proposal_duty_not_found` "This duty is no longer available for this draft." and 404 `proposal_segment_not_found` "This segment is no longer available for this draft." ([smartSchedule.js:276-281](../../../server/src/smartSchedule.js#L276-L281))
  - 409 `proposal_conflict`, with `suggestions` holding up to 3 ISO start times ([smartSchedule.js:301-312](../../../server/src/smartSchedule.js#L301-L312)). Its message is one of ([smartSchedule.js:227-256](../../../server/src/smartSchedule.js#L227-L256); [planningTravel.js:5](../../../server/src/planningTravel.js#L5), [88](../../../server/src/planningTravel.js#L88)):
    - "This change would duplicate a segment or change the required duty effort."
    - "Choose a future time that preserves the duty duration."
    - "This time falls outside the allowed appointment window."
    - "Choose a slot that ends by the deadline or SLA."
    - "Choose a slot within working hours and the selected draft period."
    - "This slot overlaps an unavailable period."
    - "This slot overlaps a protected commitment or lunch break."
    - "This slot overlaps another scheduled duty."
    - "This change exceeds the daily workload limit."
    - "There is not enough continuous travel time for this field visit. Choose a different time."
    - "This change exceeds the daily workload limit once field-visit travel is included."
  - 401; 403; 503

```json
{
  "message": "This slot overlaps another scheduled duty.",
  "code": "proposal_conflict",
  "suggestions": ["2027-01-04T07:00:00.000Z", "2027-01-04T08:00:00.000Z"]
}
```

- **Side effects:** upserts `schedule_entries` with `omitted = false`, or marks the segment `omitted = true` when `startAt` is null. Updates `schedule_drafts` with the new summary and `edit_revision + 1` ([scheduleWorkflow.js:217-224](../../../server/src/scheduleWorkflow.js#L217-L224)).
- **External calls:** Outlook on behalf of the caller (snapshot).

### 3.4 Duty Assignments (Manager)

#### `POST /api/planning/assignments`

- **Ref:** E15. **Handler:** [app.js:451-453](../../../server/src/app.js#L451-L453), `dutyInput` ([duties.js:45-119](../../../server/src/duties.js#L45-L119)), then `createAssignment` ([dutyStore.js:211-217](../../../server/src/dutyStore.js#L211-L217), [683-685](../../../server/src/dutyStore.js#L683-L685)). Caller: [TeamCalendar.jsx:398-402](../../../client/src/features/planning/TeamCalendar.jsx#L398-L402).
- **Auth & Role:** `authenticate` + `allow('manager')`.
- **Body & Validation (`dutyInput`).** Every error is **400 `invalid_duty`**, checked in this order ([duties.js:53-110](../../../server/src/duties.js#L53-L110)):

| Field | Rule and message |
|---|---|
| `officerId` | UUID, required. "Choose an officer." |
| `caseId`, `previousCaseId` | UUID, or null or left out. "Choose a valid case." / "Choose a valid previous case." |
| `category` | Inspection, Resident Feedback, Cleaning, Horticulture, Contractor, Maintenance, Admin or Other. "Choose a duty category." |
| `type` | `flexible` or `fixed`. "Choose Flexible or Fixed time." |
| `durationMinutes` | Integer 1–1440. "Estimated duration must be between 1 and 1440 minutes." |
| `shareLocation`, `approveRebooking` | Boolean, default false. |
| `aiFixture` | `corridor`, `report` or null. When set, the title, description and category must equal the fixture exactly. "Use an unchanged synthetic example or clear the synthetic example designation." |
| `fieldVisit`, `travelMinutes` | A field visit needs `travelMinutes` 1–1440; otherwise it must be 0. "Enter a travel buffer of 1 to 1440 minutes for a field visit. Office-based duties have no travel buffer." (B016) |
| `factors` | Object. Only `service`, `safety`, `residents` and `concern` are kept, each text of up to 500 characters. "Provide priority factors as text fields." |
| `splittable`, `minSegmentMinutes` | Only a flexible duty that is not a field visit may be split. When splittable, `minSegmentMinutes` is 1 to `durationMinutes`; otherwise null (B018). |
| `startAt`, `endAt` | Fixed duties only: required strict UTC, end after start ("End time must be after start time."). A flexible duty with a time gets "Flexible duties cannot have a booked time." |
| `requiresOutlook` | Boolean; fixed only. "Outlook verification applies only to fixed appointments." |
| `windowStart`, `windowEnd` | Both or neither, strict UTC (B015). |
| `deadline`, `slaDue` | Strict UTC, optional. |
| `priority` | Critical, High, Medium, Low or null. "Choose a valid manual priority." |
| `requiresFocus` | Boolean (B017). "Choose whether this duty needs focus time." |
| Window fit | "The appointment window must fit the estimated duration before the deadline." |
| Fixed booking | "The booked time is shorter than the estimated duration.", "The fixed booking must stay inside the appointment window." and "The appointment must end by its deadline or SLA." |
| `title`, `description`, `location`, `remarks` | Title 1–160 characters after trimming, no NUL. Description up to 4000, location up to 250, remarks up to 2000. |

  The code treats the earlier of the deadline and the SLA as a hard end for scheduled work ([duties.js:99-101](../../../server/src/duties.js#L99-L101)). That rule is an implementation assumption, not EMS policy. F-44 (§9.5): there is no bound on a fixed booking's date or span.
- **Team scope:** `authorisedTeam(manager, officer)`. Otherwise **403 `officer_out_of_scope`** "Choose an active officer on a team you manage." ([dutyStore.js:62-79](../../../server/src/dutyStore.js#L62-L79), [212](../../../server/src/dutyStore.js#L212)).
- **Case link:** the case must be on that team, read `FOR SHARE`. Otherwise **404 `duty_case_unavailable`** "Choose a case from the assigned officer’s team." or, for an inactive case, **409 `duty_case_archived`** "This case is archived. Choose an open case to link to this duty.", **409 `duty_case_cancelled`** "This case was cancelled. Choose an open case to link to this duty." (a cancellation time or the cancelled stage, as in Case Action Centre) or **409 `duty_case_closed`** "Choose an open case to link to this duty." ([dutyStore.js:81-86](../../../server/src/dutyStore.js#L81-L86), [dutyStore.js:996-1007](../../../server/src/dutyStore.js#L996-L1007)).
- **Locks:** the officer lock ([dutyStore.js:214](../../../server/src/dutyStore.js#L214)).
- **Booking check (fixed duties only):** `verifyBooking` ([dutyStore.js:285-302](../../../server/src/dutyStore.js#L285-L302)) and `requireBookingFits` ([planningBooking.js:215-221](../../../server/src/planningBooking.js#L215-L221)).
  - **409 conflict.** The code is the first conflict found, in the order `non_working_day`, `outside_hours`, `unavailable`, `lunch`, `outlook_busy`, `protected_overlap`, `travel_gap`, `travel_overlap`, `daily_limit`. The message joins every conflict message, and `conflicts` lists `{ code, message }` ([planningBooking.js:11-12](../../../server/src/planningBooking.js#L11-L12), [217](../../../server/src/planningBooking.js#L217)).
  - **409 `outlook_unverified`** when `requiresOutlook` is true. A manager's booking never has the officer's sign-in, so this is **always** refused (§5.3).
- **Example Request (a flexible field visit with an appointment window):**

```json
{
  "officerId": "3f2a0000-0000-4000-8000-000000000011",
  "caseId": null,
  "title": "TEST Pump room inspection",
  "description": "Synthetic example. Check the pump room at Demo Block A.",
  "category": "Inspection",
  "type": "flexible",
  "durationMinutes": 60,
  "location": "Demo Block A",
  "shareLocation": false,
  "fieldVisit": true,
  "travelMinutes": 30,
  "windowStart": "2027-01-06T02:00:00.000Z",
  "windowEnd": "2027-01-06T06:00:00.000Z",
  "deadline": "2027-01-08T09:00:00.000Z",
  "priority": "High",
  "requiresFocus": false,
  "splittable": false,
  "minSegmentMinutes": null,
  "factors": { "safety": "TEST note: loose fitting reported." }
}
```

- **Success Response (`201 Created`):**

```json
{ "id": "3f2a0000-0000-4000-8000-000000000031", "revision": 1 }
```

- **Example Error (`409 Conflict`, fixed booking with `requiresOutlook: true`):**

```json
{
  "message": "SyncAI can’t verify this officer’s Outlook calendar from your account, so this booking can’t be confirmed as free of Outlook conflicts. To keep Outlook verification, save an appointment window as flexible work so the officer schedules it against their own Outlook.",
  "code": "outlook_unverified"
}
```

- **Errors:** 400 `invalid_duty`; 401; 403 (role, status, `officer_out_of_scope`); 404 `duty_case_unavailable`; 409 (`duty_case_archived`, `duty_case_cancelled`, `duty_case_closed`, booking conflicts, `outlook_unverified`); 503.
- **Side effects:** inserts `duties`, `duty_assignments` (with `team_id` and `assigned_by`) and a `duty_assignment_history` row `created`, revision 1 ([dutyStore.js:221-230](../../../server/src/dutyStore.js#L221-L230)). The officer's open draft becomes stale. **External calls:** none.

#### `PATCH /api/planning/assignments/:id`

- **Ref:** E16. **Handler:** [app.js:455-458](../../../server/src/app.js#L455-L458), `dutyChange` ([duties.js:186-191](../../../server/src/duties.js#L186-L191)), then `update` ([dutyStore.js:876-992](../../../server/src/dutyStore.js#L876-L992)). Caller: [TeamCalendar.jsx:398-402](../../../client/src/features/planning/TeamCalendar.jsx#L398-L402) (edit) and [433-435](../../../client/src/features/planning/TeamCalendar.jsx#L433-L435) (cancel).
- **Auth & Role:** `authenticate` + `allow('manager')`.
- **Path & Body:**
  - `:id` not a UUID: 404 `{ "message": "Duty assignment not found." }` ([app.js:456](../../../server/src/app.js#L456)).
  - `revision`: integer 1–2147483646, required. Else 400 `invalid_duty` "Provide the current assignment revision."
  - `cancel`: optional boolean. Else 400 `invalid_duty` "Cancel must be true or false." With `cancel: true`, every other field is ignored.
  - Otherwise the **whole** duty, under every rule of the POST route. `caseId` left out keeps the link, `null` removes it and a UUID relinks. `previousCaseId` is an optional check against the current link.
- **Example Request:** `{ ...whole duty..., "revision": 1 }`, or to cancel:

```json
{ "revision": 2, "cancel": true }
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-000000000031", "revision": 3 }`
- **Processing order and errors** ([dutyStore.js:878-990](../../../server/src/dutyStore.js#L878-L990)):
  1. **404 `assignment_not_found`** unless the caller manages the assignment's team.
  2. Officer locks for the old and new officer, in sorted order.
  3. The row is read `FOR UPDATE`. The team check must still hold, else 404.
  4. **409 `assignment_changed`** "This assignment has changed. Refresh the calendar and try again." when the revision differs, the duty is cancelled, or the officer changed between the reads.
  5. Reassignment must stay in the **same** team, else **403 `officer_out_of_scope`**.
  6. **409 `duty_case_changed`** "The linked case changed. Refresh the calendar and try again." A relink runs the POST route's case checks.
  7. A change of only the case link updates `duties.case_id`. If progress is recorded, it is saved with no revision bump and no history row (§9.4, observation 4). Otherwise the revision is bumped and history `updated` is written with `{ source: 'case_link' }`.
  8. **409 `progress_effort_locked`** "Keep the original estimated effort once work has been confirmed."
  9. **409 `rebooking_required`** "Choose a new fixed time to rebook the unfinished appointment." or "Confirm rebooking for the unfinished field visit."
  10. A save that changes nothing returns `{ id, revision }` and writes nothing.
  11. **409 `progress_travel_locked`** when a recorded booking keeps its time but changes its field-visit setting, travel buffer or location.
  12. Every active `schedule_entries` row of the duty is turned off, so accepted blocks go back to the backlog ([dutyStore.js:962-964](../../../server/src/dutyStore.js#L962-L964)).
  13. Cancel sets `cancelled_at`, bumps the revision and writes history `cancelled`.
  14. If the booking changed, `verifyBooking` runs again, with the same 409 conflicts and `outlook_unverified` as the POST route.
  15. Updates `duties` and `duty_assignments` (revision + 1) and writes history `updated`.
- **Ownership effect:** any history row written by someone other than the officer ends the officer's own-task rights over that duty ([dutyStore.js:256-276](../../../server/src/dutyStore.js#L256-L276)).
- **External calls:** none.

### 3.5 Officer Tasks (A001)

#### `POST /api/planning/tasks`

- **Ref:** E17. **Handler:** [app.js:460-464](../../../server/src/app.js#L460-L464), `ownTaskBatch` ([duties.js:153-171](../../../server/src/duties.js#L153-L171)), then `createOwnTasks` ([dutyStore.js:690-699](../../../server/src/dutyStore.js#L690-L699)). Caller: [TeamCalendar.jsx:412-414](../../../client/src/features/planning/TeamCalendar.jsx#L412-L414).
- **Auth & Role:** `authenticate` + `allow('member')`. Managers get 403.
- **Body & Validation:** `{ tasks: [1 to 10 task objects], caseId?: uuid | null }`.
  - Only `tasks` and `caseId` are allowed at the top level. Any other key gives **400 `task_field_not_allowed`** with `fields` ([duties.js:129-137](../../../server/src/duties.js#L129-L137)).
  - A task may set only `title, description, category, durationMinutes, priority, deadline, windowStart, windowEnd, requiresFocus, splittable, minSegmentMinutes, fieldVisit, travelMinutes, location, remarks` ([duties.js:125-126](../../../server/src/duties.js#L125-L126)).
  - The server forces: officer = caller, `type: 'flexible'`, `factors: {}`, `slaDue: null`, `requiresOutlook: false`, `shareLocation: false`, `approveRebooking: false`, `aiFixture: null`. Each task then passes every `dutyInput` rule ([duties.js:139-145](../../../server/src/duties.js#L139-L145)).
  - Other 400 `invalid_duty` messages: "Provide the tasks as an object.", "Provide the task as an object.", "Add 1 to 10 tasks at a time." and "Choose a valid case."
  - With more than one task, a message starts "Task N: " and `taskIndex` is added ([duties.js:159-167](../../../server/src/duties.js#L159-L167)).
  - A `caseId` saves several tasks as a manual breakdown of one of the officer's own cases (A010).
- **Team and case scope:**
  - **403 `task_team_required`** "You need an active team membership to add tasks to your plan." ([dutyStore.js:238-246](../../../server/src/dutyStore.js#L238-L246))
  - **404 `task_case_unavailable`** "Choose one of your own open cases. This case isn’t available to you.", **409 `duty_case_cancelled`** or **409 `duty_case_closed`**. The case must be on the officer's team, owned by them, not archived (an archived case is hidden from its officer, so it gives 404), not cancelled and not closed ([dutyStore.js:248-254](../../../server/src/dutyStore.js#L248-L254), [dutyStore.js:996-1007](../../../server/src/dutyStore.js#L996-L1007)).
  - The officer lock ([dutyStore.js:694](../../../server/src/dutyStore.js#L694)).
- **Example Request:**

```json
{
  "caseId": null,
  "tasks": [
    {
      "title": "TEST Draft the walkway report",
      "category": "Admin",
      "durationMinutes": 90,
      "priority": "Medium",
      "deadline": "2027-01-07T09:00:00.000Z",
      "requiresFocus": true,
      "splittable": true,
      "minSegmentMinutes": 30
    }
  ]
}
```

- **Success Response (`201 Created`):**

```json
{ "tasks": [{ "id": "3f2a0000-0000-4000-8000-000000000032", "revision": 1 }] }
```

- **Example Error (`400 Bad Request`):**

```json
{
  "message": "A task you add is flexible work for you only. It can’t set the assigned officer, a booked time, Outlook verification, an SLA deadline, EM Services priority factors, location sharing, rebooking approval or an AI example.",
  "code": "task_field_not_allowed",
  "fields": ["officerId"]
}
```

- **Side effects:** for each task, a `duties` row, a `duty_assignments` row (`assigned_by` = caller) and a history row `created` with `{ source: 'officer_task' }` ([dutyStore.js:696](../../../server/src/dutyStore.js#L696)). All tasks are saved in one transaction, or none are. Nothing is scheduled. The open draft becomes stale.
- **External calls:** none. No AI is used.

#### `PATCH /api/planning/tasks/:id`

- **Ref:** E18. **Handler:** [app.js:465-468](../../../server/src/app.js#L465-L468), `ownTaskChange` ([duties.js:175-184](../../../server/src/duties.js#L175-L184)), then `changeOwnTask` ([dutyStore.js:705-740](../../../server/src/dutyStore.js#L705-L740)). Callers: [TeamCalendar.jsx:412-414](../../../client/src/features/planning/TeamCalendar.jsx#L412-L414) (edit) and [425](../../../client/src/features/planning/TeamCalendar.jsx#L425) (delete).
- **Auth & Role:** `authenticate` + `allow('member')`.
- **Path & Body:**
  - `:id` not a UUID: 404 `{ "message": "Duty assignment not found." }` ([app.js:466](../../../server/src/app.js#L466)).
  - `revision`: integer 1–2147483646, else 400 `invalid_duty` "Provide the current task revision."
  - `cancel`: boolean, else "Cancel must be true or false." Sending `cancel: true` with any other field gives "Send only the revision to delete a task."
  - Otherwise the whole task, under the POST route's rules. `caseId` left out keeps the link, `null` removes it and a UUID relinks.
- **Example Request (delete):**

```json
{ "revision": 1, "cancel": true }
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-000000000032", "revision": 2 }`
- **Errors** ([dutyStore.js:707-726](../../../server/src/dutyStore.js#L707-L726)):
  - 403 `task_team_required`
  - **404 `assignment_not_found`** when the row is not the caller's (read `FOR UPDATE`)
  - **403 `task_not_own`** "Your manager assigned or has changed this duty, so only they can edit or delete it." A task is the officer's own only while they added it and nobody else has changed it ([dutyStore.js:261-274](../../../server/src/dutyStore.js#L261-L274)).
  - **409 `assignment_changed`** "This task has changed. Refresh My Plan and try again."
  - **403 `task_not_own`** "This task is no longer on your team’s plan."
  - **409 `task_progress_locked`** "Work has been recorded on this task, so it stays as it is."
  - **409 `task_scheduled`** "This task is in your accepted schedule. Return it to Unscheduled Tasks first."
  - A relink gives 404 `task_case_unavailable`, 409 `duty_case_cancelled` or 409 `duty_case_closed`. Keeping the same case, or leaving `caseId` out, is not a relink, so a task whose case was cancelled after linking can still be edited.
  - Also 400, 401 and 503.
- **Side effects:** cancel sets `cancelled_at`, bumps the revision and writes history `cancelled`. An edit updates the duty, bumps the revision (even if nothing changed) and writes history `updated`. Both use `{ source: 'officer_task' }` ([dutyStore.js:718-738](../../../server/src/dutyStore.js#L718-L738)).

### 3.6 Progress and Release

#### `PUT /api/planning/assignments/:id/progress`

- **Ref:** E19. **Handler:** [app.js:470-476](../../../server/src/app.js#L470-L476), `progressInput` ([dutyProgress.js:56-64](../../../server/src/dutyProgress.js#L56-L64)), `recordProgress` ([dutyStore.js:439-445](../../../server/src/dutyStore.js#L439-L445)), then `recordDutyProgress` ([dutyProgress.js:69-114](../../../server/src/dutyProgress.js#L69-L114)). Caller: [TeamCalendar.jsx:352-354](../../../client/src/features/planning/TeamCalendar.jsx#L352-L354).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock.
- **Ownership:** the assignment's officer must be the caller and it must not be cancelled ([dutyProgress.js:80](../../../server/src/dutyProgress.js#L80)). Duties are assigned only to members, so a manager would normally get 404 (code-derived).
- **Path & Body:**
  - 404 `{ "message": "Scheduled duty not found." }` when `:id` is not a UUID, or `entryId` is present but not a UUID string ([app.js:471-474](../../../server/src/app.js#L471-L474)).
  - `entryId`: uuid or null. Null or left out means a fixed booking.
  - `completedMinutes`: integer 0–1440, else 400 `invalid_progress` "Enter the actual completed effort as whole minutes from 0 to 1440."
  - `assignmentRevision`: optional integer ≥ 1, else 400 `invalid_progress` "Provide the current appointment revision." It is needed for fixed bookings.
- **Example Request (an accepted block):**

```json
{ "entryId": "3f2a0000-0000-4000-8000-000000000051", "completedMinutes": 45 }
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-0000000000a1", "completedMinutes": 45 }`
- **Errors** ([dutyProgress.js:82-106](../../../server/src/dutyProgress.js#L82-L106)):
  - **404 `progress_target_not_found`** "This scheduled duty was not found in your calendar."
  - **409 `assignment_changed`** "This appointment changed. Reopen its details before recording progress."
  - Sending the **same** `completedMinutes` again returns the existing record, so a retry is safe.
  - **409 `progress_already_recorded`** "Progress was already confirmed for this calendar block." for a different value
  - **409 `progress_not_active`** "This calendar block is no longer active."
  - **400 `invalid_progress`** "Completed effort cannot exceed the effort in this block or the duty’s remaining effort."
  - Also 401, 403 and 503.
- **Side effects (B019 carry-over, B016 travel):** inserts a `duty_progress` row. For a field visit, a travel snapshot is taken under the lock ([dutyStore.js:353-357](../../../server/src/dutyStore.js#L353-L357)). An accepted office block is turned off ([dutyProgress.js:112](../../../server/src/dutyProgress.js#L112)). When less than the block's planned effort is recorded, the remaining minutes stay on the duty and its effort balance sets `carryOver` ([dutyProgress.js:10](../../../server/src/dutyProgress.js#L10), [39-50](../../../server/src/dutyProgress.js#L39-L50)). An unfinished field visit waits for the manager's rebooking review instead. The assignment revision is **not** bumped. The open draft becomes stale.
- **External calls:** none. Travel is worked out from SyncAI data only.

#### `POST /api/planning/assignments/:id/release`

- **Ref:** E20. **Handler:** [app.js:478-485](../../../server/src/app.js#L478-L485), then `releaseEntry` ([dutyStore.js:454-498](../../../server/src/dutyStore.js#L454-L498)). Caller: [TeamCalendar.jsx:363-365](../../../client/src/features/planning/TeamCalendar.jsx#L363-L365).
- **Auth & Role:** Member/Manager, plus the locked planner check and the officer lock. The assignment row is read `FOR UPDATE`.
- **Body:** `{ entryId: uuid }`, required. A non-UUID `:id` or `entryId` gives 404 `{ "message": "This block was not found in your plan." }` ([app.js:480-483](../../../server/src/app.js#L480-L483)).
- **Example Request:**

```json
{ "entryId": "3f2a0000-0000-4000-8000-000000000051" }
```

- **Success Response (`200 OK`):**

```json
{ "id": "3f2a0000-0000-4000-8000-000000000032", "revision": 3, "releasedMinutes": 45 }
```

- **Errors:**
  - **404 `release_not_found`** when the block is not found or the assignment is not the caller's
  - **409 `release_not_active`** "This block is no longer in your accepted plan. Refresh My Plan to see the current schedule."
  - **409 `release_not_allowed`**, with one of: "Progress is recorded for this block, so it stays in your calendar.", "Fixed appointments stay protected. Ask your manager to move or reassign it.", "Only blocks that haven’t started can be returned to Unscheduled Tasks." or "This field visit is awaiting rebooking review by your manager."
  - **409 `release_travel_gap`**, with `conflicts`, when returning the block would leave another visit without enough travel time. Nothing is saved.
  - Also 401, 403 (tested for pending and admin accounts) and 503.
- **Side effects:** the entry is turned off, the revision is bumped, and history `updated` is written with `{ source: 'officer_release', entryId, segmentIndex, startAt, endAt, minutes }`. An open draft and any manager's editor become stale.
- **Tests:** [app.test.js:730-745](../../../server/test/app.test.js#L730-L745) checks 401, 403 (pending and admin), 405 for GET and 404 for bad ids.

### 3.7 AI-Assisted Review (Phase 2D)

All four routes only process the approved synthetic fixtures. See §6 for the model, the statuses and the cache.

#### `POST /api/planning/drafts/:id/ai-review`

- **Ref:** E13. **Handler:** [app.js:524-529](../../../server/src/app.js#L524-L529), then `aiDraft` ([dutyStore.js:505-516](../../../server/src/dutyStore.js#L505-L516)) and `reviewDraft` ([planningAdvisor.js:173-195](../../../server/src/planningAdvisor.js#L173-L195)). Caller: [PlanningAdvice.jsx:139](../../../client/src/features/planning/PlanningAdvice.jsx#L139), from a button.
- **Auth & Role:** Member/Manager, plus `planningAiLimit` (§1.4) and the planner check.
- **Body:** `{ revision: integer }`. It must equal the draft's revision exactly, so it is in effect required.
- **Example Request:**

```json
{ "revision": 2 }
```

- **Success Response (`200 OK`):**

```json
{
  "status": "available",
  "highlights": [{ "assignmentId": "3f2a0000-0000-4000-8000-000000000033", "signal": "deadline_risk" }]
}
```

- **Statuses:** `restricted` (no synthetic duty in the draft), `disabled`, `available`, `invalid`, `busy`, `timeout` or `unavailable`. `signal` is one of `priority`, `slot`, `split`, `travel`, `carry_over`, `unscheduled` or `deadline_risk`, with at most 4 highlights ([planningAdvisor.js:12](../../../server/src/planningAdvisor.js#L12), [180-190](../../../server/src/planningAdvisor.js#L183-L193)).
- **Errors:**
  - `:id` not a UUID: 404 `{ "message": "Schedule draft not found." }`
  - 404 `draft_not_found` when the caller's open draft is not `:id`
  - 409 `{ "message": "The draft changed. Reopen it before requesting AI review." }`, with no code ([app.js:527](../../../server/src/app.js#L527))
  - 429 `{ "status": "busy", ... }` from `planningAiLimit`; 401; 403; 503
- **What Groq receives:** for up to 8 synthetic duties, `{ dutyId: 'duty-N', signals: [...] }` only. No titles, descriptions or times are sent ([planningAdvisor.js:74-89](../../../server/src/planningAdvisor.js#L74-L89)).
- **Side effects:** no database writes.

#### `GET /api/planning/ai/fixtures`

- **Ref:** E14. **Handler:** [app.js:487-489](../../../server/src/app.js#L487-L489). Caller: [AssignDutyDialog.jsx:87](../../../client/src/features/planning/AssignDutyDialog.jsx#L87), from the "Load synthetic AI examples" button.
- **Auth & Role:** `authenticate` + `allow('manager')`.
- **Success Response (`200 OK`, descriptions shortened):** the two fixtures in [planningAiFixtures.js:1-10](../../../server/src/planningAiFixtures.js#L1-L10).

```json
{
  "fixtures": [
    { "id": "corridor", "title": "TEST AI — Corridor obstruction", "category": "Inspection", "description": "Synthetic exercise. A routine patrol reported boxes obstructing an estate corridor. …" },
    { "id": "report", "title": "TEST AI — Service follow-up report", "category": "Admin", "description": "Synthetic exercise. Prepare the estate service follow-up report. …" }
  ]
}
```

- **Errors:** 401; 403. **Side effects:** none. No database access and no external calls.

#### `POST /api/planning/assignments/:id/ai-review`

- **Ref:** E21. **Handler:** [app.js:500-508](../../../server/src/app.js#L500-L508), `aiDuty` ([dutyStore.js:422-434](../../../server/src/dutyStore.js#L422-L434)), then `reviewDuty` ([planningAdvisor.js:155-165](../../../server/src/planningAdvisor.js#L155-L165)). Caller: [PlanningAdvice.jsx:49](../../../client/src/features/planning/PlanningAdvice.jsx#L49), from a button.
- **Auth & Role:** Member/Manager, plus `planningAiLimit` and the planner check. The caller must be the duty's officer or a manager authorised for the officer's team.
- **Body:** none is read.
- **Eligibility:** `aiFixture` must be set, and the title, description and category must still equal the server fixture and pass the guardrails. Otherwise `{ "status": "restricted" }` ([planningAdvisor.js:58-62](../../../server/src/planningAdvisor.js#L58-L62)).
- **Success Response (`200 OK`):**

```json
{
  "status": "available",
  "recommendation": {
    "priority": "High",
    "factors": ["safety"],
    "rationale": "safety",
    "risks": ["safety"],
    "focus": "leave",
    "split": "leave",
    "missing": ["deadline"],
    "uncertainty": "review",
    "assignmentId": "3f2a0000-0000-4000-8000-000000000033",
    "revision": 1,
    "id": "3f2a0000-0000-4000-8000-000000000091"
  },
  "current": { "priority": null, "requiresFocus": false, "minSegmentMinutes": null },
  "canApprove": true
}
```

  `current` and `canApprove` appear only when the status is `available`. `canApprove` is true for a manager who is not the officer, on a flexible duty that is not booked ([app.js:503-507](../../../server/src/app.js#L503-L507)).
- **Errors:** `:id` not a UUID: 404 `{ "message": "Duty assignment not found." }`; **404 `assignment_not_found`** when the duty is missing, cancelled or out of scope ([dutyStore.js:431-433](../../../server/src/dutyStore.js#L431-L433)); 429; 401; 403; 503.
- **What Groq receives:** `{ dutyId: 'duty-1', description, category, recorded_priority, allow_focus, allow_split, missing_candidates }`, where `description` is the server's own fixture text ([planningAdvisor.js:63-71](../../../server/src/planningAdvisor.js#L63-L71)).
- **Side effects:** no database writes. The result is cached under `duty:<id>:<revision>` for every user (§6.3).

#### `POST /api/planning/assignments/:id/ai-approval`

- **Ref:** E22. **Handler:** [app.js:510-522](../../../server/src/app.js#L510-L522), `approval` ([planningAdvisor.js:167-171](../../../server/src/planningAdvisor.js#L167-L171)), then `approveAdvice` ([dutyStore.js:517-548](../../../server/src/dutyStore.js#L517-L548)). Caller: [PlanningAdvice.jsx:61-64](../../../client/src/features/planning/PlanningAdvice.jsx#L61-L64).
- **Auth & Role:** `authenticate` + `allow('manager')`. The manager must be authorised for the officer's team. **`planningAiLimit` does not apply**, because no AI call is made.
- **Body & Validation:** `{ recommendationId: uuid, changes: 1 to 3 unique values from 'priority' | 'focus' | 'split', minSegmentMinutes?: integer }`. A bad body gives 400 `{ "message": "Select the recommended changes to approve." }` ([app.js:512-517](../../../server/src/app.js#L512-L517)).
- **Example Request:**

```json
{ "recommendationId": "3f2a0000-0000-4000-8000-000000000091", "changes": ["priority"] }
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-000000000033", "revision": 2 }`
- **Errors:**
  - `:id` not a UUID: 404 `{ "message": "Duty assignment not found." }`; 404 `assignment_not_found` when out of scope
  - **409 `ai_recommendation_expired`** "The recommendation expired or the duty changed. Request a new review." when no cached recommendation with that id exists for the duty's current revision ([app.js:519-520](../../../server/src/app.js#L519-L520)). This also happens after a restart or on another instance (§6.3).
  - With the officer lock held: **409 `assignment_changed`** "The duty changed. Request a fresh recommendation.", **409 `ai_duty_booked`** "Use the assignment editor for booked duties. AI approval leaves accepted bookings in place." and **400 `invalid_ai_approval`** "Select valid recommended changes and enter a segment minimum when enabling splitting."
  - Also 401, 403 and 503.
- **Side effects:** updates `duties.manual_priority`, `requires_focus` and `min_segment_minutes`, bumps the revision and writes history `updated` with `{ source: 'planning_ai', recommendationId, before, after }` ([dutyStore.js:540-546](../../../server/src/dutyStore.js#L540-L546)).

### 3.8 Email to Smart Planning (A003, A007)

The pilot path is Outlook → Power Automate → Microsoft To Do → the browser → server source check → manager approval → backlog. Only tasks whose body matches an **approved synthetic fixture** can be submitted. See [email-to-smart-planning.md](./email-to-smart-planning.md) and [email-duplicate-review.md](./email-duplicate-review.md).

#### `GET /api/planning/email-imports/status`

- **Ref:** E23. **Handler:** [app.js:408-412](../../../server/src/app.js#L408-L412), then `emailImportStatus` ([dutyStore.js:742-760](../../../server/src/dutyStore.js#L742-L760)). Caller: [MicrosoftTaskDetails.jsx:56](../../../client/src/components/MicrosoftTaskDetails.jsx#L56).
- **Auth & Role:** `authenticate` + `allow('member')`. There is no planner check. Only the caller's own submissions are read.
- **Query & Validation:** `listId` and `taskId`, each a string of 1–1024 characters. Else 400 `{ "message": "Invalid task reference." }`.
- **Example Request:** `GET /api/planning/email-imports/status?listId=TEST-list-0001&taskId=TEST-task-0001`
- **Success Response (`200 OK`):**

```json
{
  "import": {
    "id": "3f2a0000-0000-4000-8000-000000000071",
    "imported": false,
    "duplicateDecision": "no_matches",
    "rejected": false,
    "rejectionType": null,
    "rejectionReason": null,
    "rejectedAt": null,
    "assignmentId": null,
    "startAt": null
  }
}
```

  `import` is `null` when the task was never submitted. `rejectionType` is `'general'`, `'duplicate'` or null. `assignmentId` and `startAt` appear only while the assignment is the caller's and not cancelled.
- **Errors:** 400; 401; 403; 503. **Side effects:** none.

#### `POST /api/planning/email-imports`

- **Ref:** E24. **Handler:** [app.js:414-424](../../../server/src/app.js#L414-L424), `readEmailSource` ([emailPlanning.js:91-117](../../../server/src/emailPlanning.js#L91-L117)), then `submitEmailImport` ([dutyStore.js:761-800](../../../server/src/dutyStore.js#L761-L800)). Caller: [EmailPlanningReview.jsx:92-95](../../../client/src/components/EmailPlanningReview.jsx#L92-L95). The browser first gets a Graph token with `User.Read` and `Tasks.Read`.
- **Auth & Role:** `authenticate` + `allow('member')`.
- **Body:**
  - `source`: `{ graphToken: string of up to 20000 characters, listId: 1–1024 characters, taskId: 1–1024 characters, version: a date string }`
  - `duty`: the `dutyInput` fields. `officerId` is optional but must be the caller. `caseId`, `aiFixture` and `slaDue` are not allowed.
  - `duplicateReview?`: `{ reviewToken, justification }`. Required when matches exist; the justification is 1–500 characters after trimming.
- **Example Request:**

```json
{
  "source": {
    "graphToken": "<delegated Microsoft Graph token, never stored>",
    "listId": "TEST-list-0001",
    "taskId": "TEST-task-0001",
    "version": "2027-01-04T01:20:00.000Z"
  },
  "duty": {
    "title": "TEST Handrail inspection",
    "category": "Inspection",
    "type": "flexible",
    "durationMinutes": 45,
    "fieldVisit": true,
    "travelMinutes": 15,
    "location": "Demo Block A",
    "priority": "Medium",
    "deadline": "2027-01-08T09:00:00.000Z"
  },
  "duplicateReview": null
}
```

- **Success Response (`201 Created`):** `{ "id": "3f2a0000-0000-4000-8000-000000000071", "assignmentId": null }`. `assignmentId` stays null until a manager approves. Replays also return 201 and may add `rejected` and `rejectionType`.
- **Source check with Microsoft Graph.** The server calls Graph with the **delegated token the browser supplied**. Each call has a 12-second timeout, and redirects are refused ([emailPlanning.js:97-106](../../../server/src/emailPlanning.js#L97-L106)). In order:
  1. **400 `invalid_source`** "A current Microsoft task reference is required."
  2. `GET /v1.0/me?$select=id`. A network failure gives **503 `source_unavailable`** "Microsoft task verification is temporarily unavailable." A non-OK answer gives **401**, **404** or otherwise **403**, with code `source_unavailable` and "Microsoft task access could not be verified. Reconnect and retry." (see F-18, §9.5).
  3. **403 `source_account_mismatch`** "The Microsoft task account must match your SyncAI sign-in."
  4. The To Do list must be the caller's own, else **403 `source_not_owned`** "Use a Microsoft To Do list owned by your account."
  5. **409 `source_changed`** "The Microsoft task changed. Reopen it before importing." when the task's `lastModifiedDateTime` is not the same instant as `version`.
  6. The task body must match an approved synthetic fixture, else **403 `source_restricted`** "Only approved synthetic email tasks can be imported in this pilot." ([emailPlanning.js:44-78](../../../server/src/emailPlanning.js#L44-L78))
- **Checks in the store:**
  - **403 `import_team_required`** "You need an active team membership to submit a duty for manager review." ([dutyStore.js:763-765](../../../server/src/dutyStore.js#L763-L765))
  - `reviewedEmailDuty` ([emailPlanning.js:119-125](../../../server/src/emailPlanning.js#L119-L125)): **403 `import_officer_mismatch`** "The import must remain assigned to the submitting officer."; **400 `invalid_import`** "Email imports are standalone duties with manually reviewed scheduling details."; 400 `invalid_duty`; and **400 `invalid_import`** "This inspection requires a field visit, location and confirmed travel buffer." for the field-visit fixtures.
  - **Replays.** The same (caller, list, task) returns the existing import. The same message reached through another task adds an alias row and replays ([dutyStore.js:769-798](../../../server/src/dutyStore.js#L769-L798)).
  - **Duplicates (A007).** Unreviewed matches give **409 `duplicate_review_required`** "Review the potential related duties and enter a short justification to continue.", with `matches`, `reviewToken` and `ai` ([duplicateIssues.js:122-133](../../../server/src/duplicateIssues.js#L122-L133)). `ai` holds `[{ id, status, recommendation? }]` for up to 3 pairs where both sides are fixtures ([app.js:418-421](../../../server/src/app.js#L418-L421)).
- **Other errors:** 401; 403; errors with no code become 503 "Email duty import is temporarily unavailable. Retry shortly." (§1.3).
- **Side effects:** inserts `planning_email_imports` and `planning_email_import_sources` ([database-schema.md §3.9](./database-schema.md#39-planning_email_imports-an-officers-email-to-duty-request)). **No duty or assignment is created.** The Graph token is not stored.
- **External calls:** three Graph GETs. On the 409 path, Groq `compareDuplicate` with approved fixture facts only ([planningAdvisor.js:123-137](../../../server/src/planningAdvisor.js#L123-L137)). The duplicate-comparison limit applies (§1.4).

#### `GET /api/planning/email-imports`

- **Ref:** E25. **Handler:** [app.js:426-428](../../../server/src/app.js#L426-L428), then `emailImportQueue` ([dutyStore.js:802-816](../../../server/src/dutyStore.js#L802-L816)). Caller: [EmailPlanningReview.jsx:185](../../../client/src/components/EmailPlanningReview.jsx#L185).
- **Auth & Role:** `authenticate` + `allow('manager')`. No planner check.
- **Scope:** pending requests (not approved, not rejected) from **active members** of teams the caller leads, oldest first.
- **Success Response (`200 OK`, abridged):**

```json
{
  "imports": [
    {
      "id": "3f2a0000-0000-4000-8000-000000000071",
      "reviewed": { "officerId": "3f2a0000-0000-4000-8000-000000000011", "title": "TEST Handrail inspection", "category": "Inspection", "type": "flexible", "durationMinutes": 45 },
      "facts": { "issue": "TEST loose handrail", "location": "Demo Block A" },
      "submittedAt": "2027-01-04T01:25:00.000Z",
      "duplicateReview": { "officer": { "decision": "no_matches" } },
      "officerName": "TEST Officer A"
    }
  ]
}
```

- **Errors:** 401; 403; 503. **Side effects:** none.

#### `GET /api/planning/email-imports/:id/duplicates`

- **Ref:** E26. **Handler:** [app.js:430-436](../../../server/src/app.js#L430-L436), then `emailImportDuplicates` ([dutyStore.js:818-826](../../../server/src/dutyStore.js#L818-L826)). Caller: [EmailPlanningReview.jsx:177](../../../client/src/components/EmailPlanningReview.jsx#L177), which calls it automatically when a manager opens a request.
- **Auth & Role:** `authenticate` + `allow('manager')`. The caller must be authorised for the request's officer and team.
- **Path:** `:id` not a UUID gives **400** `{ "message": "Invalid review reference." }`, not 404 ([app.js:431](../../../server/src/app.js#L431)).
- **Success Response (`200 OK`):**

```json
{
  "matches": [
    {
      "id": "3f2a0000-0000-4000-8000-000000000034",
      "kind": "duty",
      "title": "TEST Handrail check",
      "category": "Inspection",
      "officerName": "TEST Officer B",
      "durationMinutes": 30,
      "location": "Demo Block A",
      "status": "unscheduled",
      "startAt": null,
      "endAt": null,
      "slots": [],
      "reasons": ["same asset"],
      "historical": false
    }
  ],
  "reviewToken": "<64-character SHA-256 hex>",
  "ai": [{ "id": "3f2a0000-0000-4000-8000-000000000034", "status": "disabled" }]
}
```

  A request match has `kind: 'request'` and `status: 'pending review'`. `description` and `facts` are **not** returned ([duplicateIssues.js:59-86](../../../server/src/duplicateIssues.js#L59-L86), [97-114](../../../server/src/duplicateIssues.js#L97-L114)). Candidates come from up to 120 duties and 80 pending requests on the team. The `reasons` values above are illustrative.
- **Errors:** 400 (bad id); **404 `assignment_not_found`** "Duty assignment not found." when missing or out of scope; **409 `import_decided`** "This request has already been decided."; 401; 403; 503.
- **External calls:** Groq `compareDuplicate` for up to 3 pairs where both sides are approved fixtures ([app.js:433](../../../server/src/app.js#L433)). Results are cached. Past the duplicate-comparison limit (§1.4) a pair is `busy` and shows no assessment, and the review still opens.
- **Side effects:** no database writes.

#### `POST /api/planning/email-imports/:id/duplicates`

- **Ref:** E27. **Handler:** [app.js:437](../../../server/src/app.js#L437), the same handler as the GET route. Caller: [EmailPlanningReview.jsx:248](../../../client/src/components/EmailPlanningReview.jsx#L248).
- **Auth & Role:** as the GET route.
- **Body:** the edited duty, checked by `reviewedEmailDuty` (403 `import_officer_mismatch`, 400 `invalid_import`, 400 `invalid_duty`). The GET route uses the stored duty instead ([dutyStore.js:823](../../../server/src/dutyStore.js#L823)).
- **Example Request:** the duty object from the import submission example, with the manager's edits.
- **Success Response (`200 OK`):** `{ matches, reviewToken, ai }`, as for the GET route.
- **Errors, external calls and side effects:** as for the GET route.

#### `POST /api/planning/email-imports/:id/approve`

- **Ref:** E28. **Handler:** [app.js:439-442](../../../server/src/app.js#L439-L442), then `approveEmailImport` ([dutyStore.js:832-845](../../../server/src/dutyStore.js#L832-L845)). Caller: [EmailPlanningReview.jsx:251](../../../client/src/components/EmailPlanningReview.jsx#L251).
- **Auth & Role:** `authenticate` + `allow('manager')`. A non-UUID id gives 400 "Invalid review reference." The import row is read `FOR UPDATE`.
- **Body:** the duty fields plus `duplicateReview`. They pass through `reviewedEmailDuty`, and the officer is forced to be the submitting officer.
- **Example Request:**

```json
{
  "title": "TEST Handrail inspection",
  "category": "Inspection",
  "type": "flexible",
  "durationMinutes": 45,
  "fieldVisit": true,
  "travelMinutes": 15,
  "location": "Demo Block A",
  "duplicateReview": { "reviewToken": "<64-character SHA-256 hex>", "justification": "TEST: different handrail on another floor." }
}
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-000000000071", "assignmentId": "3f2a0000-0000-4000-8000-000000000035" }`. An already approved request returns the same 200, so a retry is safe.
- **Errors:**
  - **404 `assignment_not_found`**; **409 `import_rejected`** "This email duty request has already been rejected."
  - **409 `duplicate_review_required`** with `matches` and `reviewToken` (no `ai` on this route)
  - Then every rule of `POST /api/planning/assignments`: 403 `officer_out_of_scope`, the case checks, the booking conflicts and `outlook_unverified` (§5.3), with the officer lock
  - Also 400, 401, 403 and 503.
- **Side effects:** creates the duty, the assignment and history `created`, and sets the import's `assignment_id`, `reviewed`, `approved_at`, `approved_by` and `duplicate_review.manager` ([dutyStore.js:841-842](../../../server/src/dutyStore.js#L841-L842)). **External calls:** none.

#### `POST /api/planning/email-imports/:id/reject`

- **Ref:** E29. **Handler:** [app.js:443-446](../../../server/src/app.js#L443-L446), then `rejectEmailImport` ([dutyStore.js:846-875](../../../server/src/dutyStore.js#L846-L875)), with `managerRejection` and `rejectionReason` ([emailPlanning.js:131-152](../../../server/src/emailPlanning.js#L131-L152)). Caller: [EmailPlanningReview.jsx:207-211](../../../client/src/components/EmailPlanningReview.jsx#L207-L211).
- **Auth & Role:** `authenticate` + `allow('manager')`. A non-UUID id gives 400 "Invalid review reference."
- **Body, one of:**
  - **General rejection:** `{ rejection: { type: 'general', reason } }`, with no other keys inside `rejection`. Otherwise **400 `invalid_rejection`** "Choose a valid rejection type." `reason` is trimmed and must be 1–500 characters with no control characters other than newline and tab. Otherwise **400 `invalid_rejection_reason`** "Enter a rejection reason of up to 500 characters."
  - **Duplicate rejection (A007):** no `rejection` key; the duty fields plus `duplicateReview: { reviewToken, justification }`.
- **Example Request:**

```json
{ "rejection": { "type": "general", "reason": "TEST: already handled by the estate team." } }
```

- **Success Response (`200 OK`):** `{ "id": "3f2a0000-0000-4000-8000-000000000071", "rejected": true, "rejectionType": "general" }`
- **Processing order and errors:** the row is read `FOR UPDATE`; **404 `assignment_not_found`**; body checks; **409 `import_approved`** "This request has already been approved."
  - General: an identical retry returns 200; a request decided another way gives **409 `import_decided`**.
  - Duplicate: a repeat returns 200; a generally rejected request gives 409 `import_decided`; then `reviewedEmailDuty`; then **409 `duplicate_review_required`** with "No current equivalent duty is available. Review the request again." or the token and justification message ([duplicateIssues.js:125-130](../../../server/src/duplicateIssues.js#L125-L130)).
  - Also 401, 403 and 503.
- **Side effects:** writes `duplicate_review.manager` with `decision: 'reject_general'` and the reason, or `decision: 'reject_duplicate'` with the justification and candidates ([dutyStore.js:861-872](../../../server/src/dutyStore.js#L861-L872)). **External calls:** none. A general rejection reads no Graph and calls no AI ([app.test.js:694-700](../../../server/test/app.test.js#L694-L700)).

#### `GET /api/planning/duplicate-duties/:id`

- **Ref:** E30. **Handler:** [app.js:447-450](../../../server/src/app.js#L447-L450), then `readDuplicateDuty` ([duplicateIssues.js:88-93](../../../server/src/duplicateIssues.js#L88-L93)). Caller: [EmailPlanningReview.jsx:28](../../../client/src/components/EmailPlanningReview.jsx#L28).
- **Auth & Role:** Member/Manager. No planner check.
- **Visibility** ([duplicateIssues.js:59-86](../../../server/src/duplicateIssues.js#L59-L86)): the caller must hold a membership on the assignment's team (`manager` for managers, `member` for members), and the officer must be an active member. Members see their own assignments and teammates' fixed bookings. Cancelled duties are visible only to managers and to the duty's own officer.
- **Success Response (`200 OK`):**

```json
{
  "duty": {
    "id": "3f2a0000-0000-4000-8000-000000000034",
    "kind": "duty",
    "title": "TEST Handrail check",
    "category": "Inspection",
    "description": "Synthetic example. Check the handrail at Demo Block A.",
    "officerName": "TEST Officer B",
    "durationMinutes": 30,
    "location": "Demo Block A",
    "status": "unscheduled",
    "startAt": null,
    "endAt": null,
    "slots": []
  }
}
```

  `description` and `durationMinutes` go to managers and the officer, and are null otherwise. `location` goes to managers, the officer, or anyone when it is shared. `facts` is removed.
- **Errors:** a non-UUID id gives 404 `{ "message": "Duty assignment not found." }`; a duty the caller may not see gives **404 `assignment_not_found`**; 401; 403; 503.

### 3.9 Case Email Intake (Power Automate)

These routes feed the Case Action Centre's pending intake queue, **not** planning duties. See §7.

#### `POST /api/integrations/email-intake`

- **Ref:** E31. **Handler:** [app.js:181](../../../server/src/app.js#L181), then `emailIntakeReceiver` ([emailIntake.js:192-214](../../../server/src/emailIntake.js#L192-L214)) and `receive` ([emailIntake.js:141-162](../../../server/src/emailIntake.js#L141-L162)). Not called by the React client.
- **Auth:** the integration bearer secret. **No user sign-in.**
- **Processing order:**
  1. The global `/api` rate limit.
  2. **503** `{ "message": "Email intake is not enabled." }` when `EMAIL_INTAKE_SECRET` is not configured.
  3. **401** `{ "message": "Email intake credentials are required." }` unless `Authorization: Bearer <64 hex>` equals the secret, compared with `timingSafeEqual` ([emailIntake.js:196-200](../../../server/src/emailIntake.js#L196-L200)).
  4. The intake limiter: 60 per minute, one shared key. **429** `{ "message": "Too many email deliveries. Retry shortly." }`
  5. **415** `{ "message": "Send the request body as application/json." }` unless the body is JSON. An empty body also gets 415 here (code-derived).
  6. `express.json({ limit: '48kb', inflate: false })` ([emailIntake.js:208](../../../server/src/emailIntake.js#L208)).
- **Body & Validation:** only the keys below. Any other key gives "Provide a valid email payload." Every error is **400 `invalid_email_intake`** "Provide a valid *field*." ([emailIntake.js:70-104](../../../server/src/emailIntake.js#L70-L104)).

| Field | Rule |
|---|---|
| `sourceMailbox` | Email address, up to 254 characters, lower-cased. Must be on the allow-list. |
| `messageId` | Printable ASCII, 1–1024 characters |
| `receivedAt` | ISO 8601 with `Z` or `±hh:mm`, optional 1–7 fractional digits, a real calendar date, not year 0000 |
| `senderAddress` | Optional email address |
| `conversationId` | Optional printable ASCII, 1–1024 characters |
| `subject` | String up to 512 characters. Control and bidirectional-override characters are removed and spaces are collapsed. |
| `bodyText` | String up to 16000 characters, cleaned the same way |

- **Example Request:**

```json
{
  "sourceMailbox": "estate-intake@example.test",
  "messageId": "<TEST-0001@example.test>",
  "subject": "TEST Walkway report",
  "bodyText": "Issue: Loose grate\nLocation: Demo Block A\nConcern: The grating shifts underfoot",
  "receivedAt": "2027-01-04T01:15:00Z",
  "senderAddress": "resident@example.test",
  "conversationId": "TEST-conversation-0001"
}
```

- **Success Responses:**
  - **201 Created** for a new email: `{ "id": "3f2a0000-0000-4000-8000-000000000081", "status": "pending", "duplicate": false }`
  - **200 OK** for a repeat of the same mailbox and message id: `{ "id": "3f2a0000-0000-4000-8000-000000000081", "status": "pending", "duplicate": true }`
- **Errors:** **403 `mailbox_not_allowed`** "This mailbox is not configured for intake."; **503 `email_intake_retry`** "Intake is temporarily unavailable. Retry shortly."; 400 "The request body is not valid JSON."; 413 over 48 kB; 415 "Use uncompressed JSON encoded as UTF-8." for a compressed body or another charset; anything else 503 ([app.js:1083-1090](../../../server/src/app.js#L1083-L1090)).
- **Side effects:** inserts `case_email_intake` and an audit row `received` ([database-schema.md §3.11](./database-schema.md#311-case_email_intake-inbound-case-emails-from-power-automate)). The team comes from the mailbox mapping. On a repeat of `(source_mailbox, message_id)` nothing is inserted ([emailIntake.js:145-155](../../../server/src/emailIntake.js#L145-L155)). The stored extraction is deterministic only ([emailIntake.js:106-126](../../../server/src/emailIntake.js#L106-L126)).
- **External calls:** none. No AI is used.

#### `GET /api/case-intake`

- **Ref:** E32. **Handler:** [app.js:1055-1063](../../../server/src/app.js#L1055-L1063), then `list` ([emailIntake.js:164-172](../../../server/src/emailIntake.js#L164-L172)). Not called by the React client.
- **Auth & Role:** `authenticate` + `allow('manager')`. **503** "Email intake is not enabled." when intake is not configured.
- **Query:** `before`, a UUID cursor. Else 400 `{ "message": "Provide a valid queue cursor." }`.
- **Scope:** the caller must be an active manager of the item's team. Items with no team are visible only to managers listed in `EMAIL_INTAKE_TRIAGE_MANAGER_IDS` ([emailIntake.js:128-133](../../../server/src/emailIntake.js#L128-L133)).
- **Success Response (`200 OK`):** 50 items per page, newest first. A cursor that does not exist or is not visible gives an empty page (code-derived).

```json
{
  "items": [
    {
      "id": "3f2a0000-0000-4000-8000-000000000081",
      "teamId": "3f2a0000-0000-4000-8000-000000000021",
      "subject": "TEST Walkway report",
      "receivedAt": "2027-01-04T01:15:00.000Z",
      "createdAt": "2027-01-04T01:15:02.000Z",
      "status": "pending"
    }
  ],
  "nextBefore": null
}
```

- **Errors:** 400; 401; 403; 503 (not enabled, or any unexpected error).

#### `GET /api/case-intake/:id`

- **Ref:** E33. **Handler:** [app.js:1064-1067](../../../server/src/app.js#L1064-L1067), then `get` ([emailIntake.js:174-188](../../../server/src/emailIntake.js#L174-L188)). Not called by the React client.
- **Auth & Role:** as the list route.
- **Success Response (`200 OK`, extraction abridged):**

```json
{
  "id": "3f2a0000-0000-4000-8000-000000000081",
  "teamId": "3f2a0000-0000-4000-8000-000000000021",
  "subject": "TEST Walkway report",
  "receivedAt": "2027-01-04T01:15:00.000Z",
  "createdAt": "2027-01-04T01:15:02.000Z",
  "status": "pending",
  "sourceMailbox": "estate-intake@example.test",
  "messageId": "<TEST-0001@example.test>",
  "bodyText": "Issue: Loose grate\nLocation: Demo Block A\nConcern: The grating shifts underfoot",
  "senderAddress": "resident@example.test",
  "conversationId": "TEST-conversation-0001",
  "extraction": {
    "method": "deterministic",
    "reported": { "subject": "TEST Walkway report", "issue": "Loose grate", "location": "Demo Block A", "operationalConcerns": ["The grating shifts underfoot"] },
    "suggested": { "title": "TEST Walkway report", "category": null, "operationalConcerns": [] },
    "missingInformation": ["category"]
  }
}
```

- **Errors:** **404** `{ "message": "Intake item not found." }` for a non-UUID id or an item that is not visible; 401; 403; 503.
- **Side effects:** **every successful read inserts an audit row `opened`** with the reader's id ([emailIntake.js:181-185](../../../server/src/emailIntake.js#L181-L185)).

### 3.10 Task Intelligence (A003, A010)

#### `GET /api/task-intelligence/ai-fixtures`

- **Ref:** E34. **Handler:** [app.js:491-493](../../../server/src/app.js#L491-L493), then [planningAdvisor.js:138-140](../../../server/src/planningAdvisor.js#L138-L140). Caller: [EmailTaskAdvice.jsx:85](../../../client/src/components/EmailTaskAdvice.jsx#L85).
- **Auth & Role:** Member/Manager.
- **Success Response (`200 OK`):** whether AI is configured, and the SHA-256 digests of the approved synthetic fixtures ([emailTaskAi.js:40-43](../../../server/src/emailTaskAi.js#L40-L43)). The browser compares a task's digest with this list before it offers AI review.

```json
{ "configured": false, "digests": ["<64-character SHA-256 hex>", "<64-character SHA-256 hex>"] }
```

- **Errors:** 401; 403. **Side effects:** none. No database access and no external calls.

#### `POST /api/task-intelligence/ai-review`

- **Ref:** E35. **Handler:** [app.js:495-498](../../../server/src/app.js#L495-L498), then `reviewEmailTask` ([planningAdvisor.js:142-153](../../../server/src/planningAdvisor.js#L142-L153)). Caller: [EmailTaskAdvice.jsx:108](../../../client/src/components/EmailTaskAdvice.jsx#L108), from a button.
- **Auth & Role:** Member/Manager, plus `planningAiLimit` (the shared counter).
- **Body & Validation:** exactly `{ digest: 64 lowercase hex characters }` ([emailTaskAi.js:44-48](../../../server/src/emailTaskAi.js#L44-L48)).
- **Example Request:**

```json
{ "digest": "<64-character SHA-256 hex of an approved synthetic fixture>" }
```

- **Success Response (`200 OK`):**

```json
{
  "status": "available",
  "recommendation": {
    "title": "TEST Inspect loose walkway grate",
    "category": "Inspection",
    "priority": "unchanged",
    "priorityExplanation": "TEST explanation.",
    "effortMinutes": 30,
    "effortScope": "initial inspection",
    "effortExplanation": "TEST explanation.",
    "dutyType": "flexible",
    "requiresFocus": false,
    "steps": ["TEST step one", "TEST step two"],
    "missingInformation": [],
    "operationalConcerns": []
  }
}
```

  - The status is `disabled`, `available`, `invalid`, `busy`, `timeout` or `unavailable`.
  - `priority` is never `Critical` and may be `unchanged`. `effortMinutes` is 1–1440. `steps` holds 1 to 5 items (A010); `missingInformation` and `operationalConcerns` hold up to 5 each ([emailTaskAi.js:56-62](../../../server/src/emailTaskAi.js#L56-L62)). Never suggesting Critical is an implementation assumption, not EMS policy.
  - The server checks the recommendation before returning it: text limits, no prompt-injection text, no dates or "within N hours" phrases, and any "Block N" must be in the fixture's location ([emailTaskAi.js:77-96](../../../server/src/emailTaskAi.js#L77-L96)).
- **Errors:** **403** `{ "status": "restricted" }` for a digest that is not approved or fails the guardrails ([app.js:497](../../../server/src/app.js#L497)); 429 `{ "status": "busy", ... }`; 401; 403; 503.
- **What Groq receives:** the server-owned fixture facts only. Results are cached per caller and fixture.
- **Side effects:** no database writes. The officer reviews and edits the suggestion before submitting an import, and a manager still approves it.

---

## 4. HTTP Status Codes Reference

| Code | Meaning | Smart Planning usage |
| :--- | :--- | :--- |
| `200 OK` | Request succeeded | Reads, edits, draft accept or discard, progress, release, AI results (any advisory status except restricted email review), safe retries of approval and rejection, a repeated intake delivery |
| `201 Created` | Resource created | New exception, draft, assignment, own tasks, email import submission (and its replays), new intake email |
| `204 No Content` | Deleted | Deleting an availability exception |
| `400 Bad Request` | Validation error | `invalid_duty`, `invalid_planning_time`, `invalid_schedule_preferences`, `invalid_exception`, `invalid_schedule_range`, `past_schedule`, `invalid_progress`, `task_field_not_allowed`, `invalid_import`, `invalid_source`, `invalid_rejection`, `invalid_rejection_reason`, `invalid_ai_approval`, `invalid_email_intake`; malformed JSON; non-UUID email-import ids |
| `401 Unauthorized` | Sign-in failure | `auth_required`, `token_invalid`, `token_expired` and the other token codes; Graph 401 during import (`source_unavailable`); missing intake secret |
| `403 Forbidden` | Permission denied | Pending or disabled account; wrong role, including every admin; `planning_forbidden`; `tenant_not_allowed`; `officer_out_of_scope`; `task_team_required`; `task_not_own`; `import_team_required`; `import_officer_mismatch`; `source_account_mismatch`; `source_not_owned`; `source_restricted`; other Graph failures (`source_unavailable`); `mailbox_not_allowed`; restricted email AI review |
| `404 Not Found` | Unknown or out-of-scope id | Unknown path; non-UUID ids on most planning routes; `assignment_not_found`, `draft_not_found`, `exception_not_found`, `proposal_duty_not_found`, `proposal_segment_not_found`, `progress_target_not_found`, `release_not_found`, `duty_case_unavailable`, `task_case_unavailable`; Graph 404 during import; intake item not found |
| `405 Method Not Allowed` | Wrong method on a known path | Any method not in `ALLOWED_METHODS`, with an `Allow` header |
| `409 Conflict` | Stale data or a rule conflict | `assignment_changed`, `draft_changed`, `draft_resolved`, `exception_changed`, `hours_already_set`, `stale_schedule`, `incomplete_schedule`, `empty_schedule`, `outlook_unverified`, `proposal_conflict`, booking conflicts (`non_working_day` … `daily_limit`), `duty_case_archived`, `duty_case_cancelled`, `duty_case_closed`, `duty_case_changed`, `progress_effort_locked`, `rebooking_required`, `progress_travel_locked`, `task_progress_locked`, `task_scheduled`, `progress_already_recorded`, `progress_not_active`, `release_not_active`, `release_not_allowed`, `release_travel_gap`, `ai_recommendation_expired`, `ai_duty_booked`, `duplicate_review_required`, `import_decided`, `import_rejected`, `import_approved`, `source_changed`; a changed draft on draft AI review (no code) |
| `413 Content Too Large` | Body too large | JSON over 100 kB; intake JSON over 48 kB |
| `415 Unsupported Media Type` | Wrong content type | Non-JSON writes; a compressed or non-UTF-8 intake body |
| `429 Too Many Requests` | Rate limit | Global 300 per 15 minutes; `planningAiLimit` 12 per 10 minutes (body `status: 'busy'`); intake 60 per minute |
| `500 Internal Server Error` | Unexpected fault | Unhandled errors on planning routes other than email imports |
| `503 Service Unavailable` | Dependency unavailable | `auth_service_unavailable`, `database_unavailable`, `planning_schema_unavailable`, `planning_database_unavailable`; generic email-import failure; Graph unreachable during import (`source_unavailable`); intake not enabled; `email_intake_retry`; intake failures |

No route in this document returns `501` or `504`. A Groq timeout is reported as `status: 'timeout'` with HTTP 200 (§6.2).

---

## 5. Microsoft Graph and Outlook

### 5.1 Server reads Outlook on behalf of the signed-in officer

- **Wiring:** `createPlanningOutlook` ([planningOutlook.js:39-118](../../../server/src/planningOutlook.js#L39-L118)), set up at [index.js:81-83](../../../server/src/index.js#L81-L83).
- **Only the officer's own sign-in.** The reader returns `null` (Outlook "unknown") unless the request carries the caller's token **and** the caller is the officer whose calendar is needed ([planningOutlook.js:44](../../../server/src/planningOutlook.js#L44)).
- **Token exchange:** an on-behalf-of exchange at `https://login.microsoftonline.com/<tenantId>/oauth2/v2.0/token`, with `ENTRA_CLIENT_ID` and `ENTRA_PLANNING_CLIENT_SECRET`, for the delegated scope `Calendars.Read` ([planningOutlook.js:56-64](../../../server/src/planningOutlook.js#L56-L64)).
- **Busy metadata only:** `GET https://graph.microsoft.com/v1.0/me/calendarView` with `$select=start,end,isAllDay,isCancelled,showAs` and `$top=100`, up to 12 pages, inside one 12-second limit ([planningOutlook.js:72-112](../../../server/src/planningOutlook.js#L72-L112)). Subjects and attendees are not requested. Free and cancelled events are skipped. Any other `showAs`, including a missing one, counts as busy.
- **Used by:** availability, draft generation, draft edits and draft acceptance (§3.1, §3.3).
- **A failure never becomes an error.** The reader returns `{ complete: false, issue }`. Availability then shows `outlookStatus: 'unknown'` with `outlookIssue`. The issues are `setup_required`, `credential_rejected`, `consent_required`, `sign_in_required`, `mailbox_unavailable`, `calendar_access_denied`, `incomplete` and `upstream_unavailable`, each with a message ([planningOutlook.js:5-25](../../../server/src/planningOutlook.js#L5-L25)).
  - A draft is still generated, with no blocks.
  - **Draft writes then return 409 `outlook_unverified`**: accepting a draft and editing a draft entry, even when removing a segment.
- **No tokens are stored.** Logs leave out tokens, identities and event data ([planningOutlook.js:49](../../../server/src/planningOutlook.js#L49)). See F-19 (§9.5): these Graph calls run inside an open database transaction.

### 5.2 Browser reads Graph directly

The browser calls Graph with delegated MSAL tokens. All calls are read-only ([client/src/lib/graph.js](../../../client/src/lib/graph.js); scopes at [msal.js:40-45](../../../client/src/auth/msal.js#L40-L45)).

| Call | Scope | Used for |
|---|---|---|
| `/v1.0/me/calendarView` (`$top=50`, up to 12 pages, Singapore time zone header) | `Calendars.Read` | Showing Outlook events in My Plan ([graph.js:174-188](../../../client/src/lib/graph.js#L174-L188)) |
| `/v1.0/me/todo/lists` | `Tasks.Read` | The Microsoft To Do panel ([graph.js:203-208](../../../client/src/lib/graph.js#L203-L208)) |
| `/v1.0/me/todo/lists/{id}/tasks?$top=100` | `Tasks.Read` | Tasks in a To Do list ([graph.js:231-240](../../../client/src/lib/graph.js#L231-L240)) |
| `/v1.0/me/todo/lists/{id}/tasks/{taskId}` | `Tasks.Read` | Email task details and AI eligibility ([graph.js:243-255](../../../client/src/lib/graph.js#L243-L255)) |

- SyncAI stores no Microsoft token. The MSAL library keeps its own sign-in cache in the browser's session storage ([msal.js:99](../../../client/src/auth/msal.js#L99)).
- For an email import, the browser sends its Graph token in the request body. The server uses it for three Graph GETs and does not keep it (§3.8).

### 5.3 Manager bookings cannot be checked against the officer's Outlook

- **Manager bookings cannot be checked against the officer's Outlook.** The booking check never passes the officer's sign-in ([dutyStore.js:298](../../../server/src/dutyStore.js#L298)), so Outlook is always "unknown" there.
- A fixed booking with `requiresOutlook: true` is therefore **always refused** with 409 `outlook_unverified` on `POST /api/planning/assignments`, `PATCH /api/planning/assignments/:id` and `POST /api/planning/email-imports/:id/approve` ([planningBooking.js:212-221](../../../server/src/planningBooking.js#L212-L221)).
- This is the documented policy, not a gap: SyncAI makes no cross-mailbox checks ([tracker Q2](./SMART_PLANNING_FEATURE_TRACKER.md)).
- The UI offers "Let the officer schedule it" instead ([AssignDutyDialog.jsx:238](../../../client/src/features/planning/AssignDutyDialog.jsx#L238)). That turns the booking into flexible work with an appointment window, which the officer plans against their own Outlook (F-51, [audit Batch 4B](./SMART_PLANNING_FINAL_AUDIT.md#batch-4b-meeting-protection-post-booking-conflicts-and-officer-release-f-06-f-11-f-51-f-52-f-53-f-54-2627-dec-2026)).

### 5.4 Tenant consent

- The live check on 29 Dec 2026 used a personal Microsoft account. The school tenant refused the Outlook connection because it needs administrator approval before an app may read calendars.
- The school or EMS tenant may need **administrator consent for `Calendars.Read`**. This is **not verified**.

---

## 6. AI-Assisted Review

### 6.1 Model and data sent

- **Model:** Groq `openai/gpt-oss-120b` at `https://api.groq.com/openai/v1/chat/completions` ([assistant.js:8-9](../../../server/src/assistant.js#L8-L9)).
- **Call settings:** a strict JSON schema response, `max_completion_tokens: 1300`, and an 8-second abort. A result is dropped unless the model stopped normally, the content is at most 7000 characters and the JSON is valid ([assistant.js:457-467](../../../server/src/assistant.js#L457-L467)).
- **Used only for approved synthetic fixtures.** Only server-owned fixture text or signal names are sent:
  - duty review: the server's fixture description, category and a few flags ([planningAdvisor.js:58-72](../../../server/src/planningAdvisor.js#L58-L72));
  - draft review: signal names for fixture duties only, with no titles or times ([planningAdvisor.js:74-89](../../../server/src/planningAdvisor.js#L74-L89));
  - email task review and duplicate comparison: fixture facts only ([planningAdvisor.js:123-153](../../../server/src/planningAdvisor.js#L123-L153); [emailTaskAi.js:18-48](../../../server/src/emailTaskAi.js#L18-L48)).
- **AI routes:** E13, E21 and E35 (behind `planningAiLimit`), and the duplicate comparison inside E24 (409 path), E26 and E27 (the duplicate-comparison limit, §1.4). E14 and E34 only list fixtures. E22 calls no AI.

### 6.2 Advisory statuses

| `status` | Meaning | HTTP |
|---|---|---|
| `available` | A checked recommendation or set of highlights | 200 |
| `disabled` | `GROQ_API_KEY` is not set, so no call is made ([planningAdvisor.js:106](../../../server/src/planningAdvisor.js#L106)) | 200 |
| `restricted` | The input is not an approved synthetic fixture, or fails the guardrails | 200 (403 on E35) |
| `busy` | Groq answered 429, `planningAiLimit` was reached, or the duplicate-comparison limit was reached | 200 (429 from `planningAiLimit`) |
| `timeout` | Groq timed out | 200 |
| `unavailable` | Any other Groq failure | 200 |
| `invalid` | The answer failed the schema or the server's checks | 200 |

Error mapping is at [planningAdvisor.js:110-113](../../../server/src/planningAdvisor.js#L110-L113).

- **AI never blocks planning.** AI results are advisory. A disabled, busy, failed or invalid AI call still returns a status, and no schedule, booking or approval depends on it. The duplicate comparison on E24, E26 and E27 is awaited, but it is bounded by the 8-second abort and its failure only changes the `ai` entry. The limiter's message says the same: "AI review is busy. The schedule remains available."
- **Every change needs human approval.** Only `POST /api/planning/assignments/:id/ai-approval` applies AI advice. It is manager only, bound to the duty's current revision, and applies only the changes the manager picks (§3.7). Email task suggestions are reviewed by the officer before submission, and a manager approves the import (§3.8).

### 6.3 In-memory cache

- The cache is an in-process `Map` of up to 256 entries. Successes are kept 10 minutes and failures 45 seconds ([planningAdvisor.js:16-17](../../../server/src/planningAdvisor.js#L16-L17), [94-119](../../../server/src/planningAdvisor.js#L94-L120)).
- It is not shared between instances and is lost on restart (code-derived).
- **Approval fails after a restart or on another instance.** Approval looks up the recommendation in this cache, so it then returns 409 `ai_recommendation_expired` and the manager must ask for a fresh review (F-43).
- The duty-review cache key is `duty:<id>:<revision>`, shared by every user who may see that duty ([planningAdvisor.js:91](../../../server/src/planningAdvisor.js#L91)).

### 6.4 Data rule

**External AI processing is restricted to approved synthetic data; real EMS data needs approval.**

---

## 7. Power Automate Case Email Intake

- **Purpose.** A Power Automate flow posts each email from an approved mailbox to `POST /api/integrations/email-intake`. It **feeds the Case Action Centre's pending queue**, not Smart Planning. Pending items have no case number or officer, and they do not appear in the My Plan case picker. The manager review and decision workflow belongs to the Case Action Centre and is not built yet.
- **Service bearer secret.** `EMAIL_INTAKE_SECRET` must be a 64-character lowercase hexadecimal value. The route compares it in constant time. When it is unset, intake is off and the routes answer 503 ([emailIntake.js:44-47](../../../server/src/emailIntake.js#L44-L47), [192-200](../../../server/src/emailIntake.js#L192-L200)).
- **Body limit.** 48 kB, no compression, UTF-8 JSON only, separate from the 100 kB API parser ([emailIntake.js:208](../../../server/src/emailIntake.js#L208)).
- **Mailbox allow-list and team mapping.** `EMAIL_INTAKE_MAILBOXES` is a JSON object that maps each mailbox address to a team UUID, or to `null` for no team. At least one mailbox is required. Mail from any other mailbox gets 403 `mailbox_not_allowed` ([emailIntake.js:48-62](../../../server/src/emailIntake.js#L48-L62), [144](../../../server/src/emailIntake.js#L144)).
- **Triage managers.** `EMAIL_INTAKE_TRIAGE_MANAGER_IDS` lists user UUIDs, separated by commas. Only these managers see items with no team. Mapped items are visible to the team's managers ([emailIntake.js:63-68](../../../server/src/emailIntake.js#L63-L68), [128-133](../../../server/src/emailIntake.js#L128-L133)).
- **Invalid settings stop the server at start-up** ([index.js:23-30](../../../server/src/index.js#L23-L30)).
- **Deduplication.** `(source_mailbox, message_id)` is unique. A repeat delivery returns 200 with `duplicate: true` and inserts nothing, so the flow can safely retry ([emailIntake.js:145-161](../../../server/src/emailIntake.js#L145-L161)).
- **Audit.** Each new receipt writes a `received` audit row. Each manager read of one item writes an `opened` audit row.
- **Rate limit.** 60 deliveries per minute in total.
- **No AI.** The extraction (issue, location, concerns) is deterministic.
- **Verification.** No client caller exists. The routes are verified by the DB test `server/test/emailIntake.test.js`.

---

## 8. Proposed, Not Implemented

- **My Tasks (Phase 5B)** is a proposal awaiting decisions D1–D14 in [MY_TASKS_PROPOSAL.md](./MY_TASKS_PROPOSAL.md#11-outstanding-decisions).
- **No route exists for it.** A search of `server/src` for "5B", "My Tasks" and "my-tasks" finds nothing.
- The only officer-owned task API is A001 (§3.5).

---

## 9. Verification Status and Known Limitations

### 9.1 What has been verified

- **Local CI-equivalent run at the merge, 31 Dec 2026:** backend 319/319 and frontend 320/320, 0 skipped. Lint had 0 errors and the build passed ([audit §16.4](./SMART_PLANNING_FINAL_AUDIT.md#164-tests-lint-and-build-local-ci-equivalent)).
- **B014 live check, 29 Dec 2026,** with a personal Microsoft account against a local API and database. It exercised calendar, availability, drafts GET/POST/PATCH, draft entry PUT and release ([audit](./SMART_PLANNING_FINAL_AUDIT.md#live-microsoft-verification-b014-29-dec-2026-completed)). The manager was seeded locally. No AI service, email intake or Railway was used.
- **A001 live check, 30 Dec 2026,** with a personal account: the `POST` and `PATCH` task routes ([audit §15.8](./SMART_PLANNING_FINAL_AUDIT.md#158-a001-live-check-in-the-running-app-30-dec-2026)).
- **Synthetic pilot:** the email import, task intelligence and AI routes only process approved synthetic fixtures. Live runs used synthetic emails and a *seeded local* manager.

### 9.2 Not verified

- **GitHub Actions has not run** these changes.
- **PostgreSQL 18 was not run locally.** It is left to CI, whose matrix covers PostgreSQL 16 and 18.
- **The school or EMS tenant is not verified**, including administrator consent for `Calendars.Read` (§5.4).
- **A live Microsoft manager sign-in is not verified.** The manager side is verified locally only.
- **Configuration in any deployment is unknown.** Environment files were not read. Whether `ENTRA_PLANNING_CLIENT_SECRET`, `GROQ_API_KEY`, `EMAIL_INTAKE_SECRET`, `EMAIL_INTAKE_MAILBOXES`, `EMAIL_INTAKE_TRIAGE_MANAGER_IDS`, `ALLOWED_TENANT_IDS` and `TRUST_PROXY` are set decides whether Outlook is confirmed, whether AI is `disabled`, whether intake answers 503, and how the IP rate limit groups requests.
- **Production topology is unknown.** Whether the client and API share an origin, or the client uses `VITE_API_BASE_URL`, was not checked, so the effect of having no CORS headers in production is not verified.
- **Library behaviour** was read from the code, not tested: what a POST with no body gets from the JSON-only check, how `OPTIONS` requests are answered (code-derived: the 405 handler), and the body-parser error objects.
- **Tests were not run for this document.** The PostgreSQL suites skip without a test database unless `SYNCAI_REQUIRE_DB_TESTS=true` ([databaseGuard.js:8](../../../server/test-support/databaseGuard.js#L8)). The merge run above reported 0 skipped.

### 9.3 Deployment blockers

- **Railway's migration history is unverified.** Migrations 12–14 were renumbered from 7, 8 and 10 on 31 Dec 2026 (F-55). Railway was not accessed, so whether its `schema_migrations` matches is unknown ([audit §16.5](./SMART_PLANNING_FINAL_AUDIT.md#165-railway-the-recorded-migration-history-is-unverified); [database-schema.md §6](./database-schema.md#6-migration-history)).

| Version | Name | Earlier number |
|---|---|---|
| 12 | `planning_email_imports` | 7 |
| 13 | `planning_email_duplicate_review` | 8 |
| 14 | `planning_progress_travel_snapshot` | 10 |

- **Migrations 12–14 are not applied to Railway.** On a remote database the server checks the schema read-only and exits if migrations are pending ([index.js:36-47](../../../server/src/index.js#L36-L47)), so a deployment against an unmigrated Railway would refuse to start.
- **F-55 and F-30 stay open as deployment safeguards** until Railway's history is checked read-only, the database is backed up and the team approves.

### 9.4 Observations from the code

These are facts about current behaviour that a reader may need. They are not bug reports.

1. **A fixed booking that requires Outlook is always refused.** A manager cannot save a fixed booking with `requiresOutlook: true` on E15, E16 or E28. The answer is 409 `outlook_unverified`, and its message points to an appointment window instead. This is the documented policy (§5.3).
2. **Some Groq calls sit outside the AI rate limit.** E26, E27, and E24 on its 409 path call Groq outside `planningAiLimit`. They are bounded by the cache, by the rule that both sides must be approved fixtures, and by the global IP limit. E22 makes no AI call.
3. **AI approval depends on process memory.** It works only on the process that produced the review, within 10 minutes. The cached recommendation is shared by every user for a given duty revision.
4. **A case-link change on recorded work leaves no history.** On a duty with recorded progress, changing only the case link is saved with no revision bump and no history row ([dutyStore.js:920-922](../../../server/src/dutyStore.js#L920-L922)).
5. **Email-import errors use duty wording.** The email-import routes answer "not found" with `assignment_not_found` and "Duty assignment not found." A malformed id there gets 400, while other planning routes answer 404.
6. **Responses mix time formats.** The availability route gives its intervals as epoch milliseconds. The other routes use ISO strings.
7. **The exceptions list ignores ranges.** `GET /api/planning/exceptions` returns every exception the caller has.
8. **No My Tasks route exists.** A001 Quick Task Capture (E17, E18) is the only officer self-service task API.

### 9.5 Open findings that affect the API

From the [audit](./SMART_PLANNING_FINAL_AUDIT.md#7-security-and-data-integrity-findings), with the codes as recorded there. The audit's line numbers predate the merge; the links below point to the current lines.

| Finding | Severity | What it means for the API | Where |
|---|---|---|---|
| F-08 | Medium | Fake-store route-level authorisation tests exist only for the email-import and release routes. The other `/planning/*` routes are covered by the DB-backed suites only. | [app.test.js:676-700](../../../server/test/app.test.js#L676-L700), [730-745](../../../server/test/app.test.js#L730-L745) |
| F-18 | Medium | A Graph 429 or 5xx during import source checks is reported as 403 "Reconnect and retry", and `Retry-After` is dropped. | [emailPlanning.js:103-104](../../../server/src/emailPlanning.js#L103-L104) ([audit §10](./SMART_PLANNING_FINAL_AUDIT.md#10-code-quality-findings)) |
| F-21 | Medium (**partly resolved locally**, PR review, 1 Jan 2027) | Any unexpected email-import error still becomes a generic 503. The server log now names the route and the error's kind and code, so a bug can be told from an outage there. | [app.js:1103-1106](../../../server/src/app.js#L1103-L1106), [1113-1125](../../../server/src/app.js#L1113-L1125) |
| F-42 | Low (**resolved locally**, PR review, 1 Jan 2027) | The duplicate-comparison Groq calls now have their own per-person limit of 12 in 10 minutes (§1.4). | [planningAdvisor.js:199-222](../../../server/src/planningAdvisor.js#L199-L222) |
| F-43 | Low | AI approval depends on the in-memory recommendation cache, so it needs a fresh review after a restart or on another instance. | [planningAdvisor.js:94-120](../../../server/src/planningAdvisor.js#L94-L120) |
| F-44 | Low | Fixed bookings have no bound on span or date. | [duties.js:80-101](../../../server/src/duties.js#L80-L101) |
| F-19 | Medium | Graph and Outlook calls (up to about 12 seconds) run inside open database transactions while the officer lock and a pooled connection are held. | [scheduleWorkflow.js:144](../../../server/src/scheduleWorkflow.js#L144), [dutyStore.js:571](../../../server/src/dutyStore.js#L571), [planningOutlook.js:56](../../../server/src/planningOutlook.js#L56) |
| F-20 | Medium | `ROLLBACK` runs without a catch. If the connection has dropped, its error replaces the original one, so a retryable outage can become a 500 instead of 503 `planning_database_unavailable`. | [dutyStore.js:196-209](../../../server/src/dutyStore.js#L196-L209) |
