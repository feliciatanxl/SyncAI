# Phase 3C.4 — Email-to-Smart Planning import

## Workflow and permissions

My Tasks shows the live, read-only Microsoft To Do task and deterministic email extraction. An officer may optionally request a Groq review of an approved synthetic fixture. The revised recommendation panel retains editable cards, prioritises missing information, and defers detailed action steps, operational concerns and reasoning to expandable sections.

The existing duty creation endpoint permits active managers to assign duties to active officers in their own teams. This phase preserves that permission model. Officers submit reviewed duty details for manager approval via Add to My Plan. Managers open Email duty requests in My Tasks, review the same Assign Duty form, and approve the duty through the existing assignment creation transaction. The officer cannot choose another assignee. An imported flexible duty enters the existing backlog, and accepted calendar blocks and progress use the original scheduling lifecycle.

Manual import is available without Groq. The review requires a category and confirmed initial effort; field visits also require a visit location and travel buffer. Initial inspection or assessment effort is distinct from total repair effort. Flexible and fixed appointment settings remain separate from work location. Existing fixed booking, split eligibility, focus, travel, deadline and working-hour rules remain in effect. Email import is standalone and creates no case.

## API

Every endpoint requires the existing authenticated SyncAI access token and an active account.

| Method | Endpoint | Role | Contract |
| --- | --- | --- | --- |
| GET | /api/planning/email-imports/status?listId=...&taskId=... | Officer | Source-account scoped request status. Returns import ID, imported state, and authorised assignment ID and fixed start when available. |
| POST | /api/planning/email-imports | Officer | Accepts source with delegated Graph token, listId, taskId and version, and duty with reviewed fields from the existing duty schema. Returns pending or existing import ID and assignment reference. |
| GET | /api/planning/email-imports | Manager | Pending requests from active officers currently in the manager's authorised submission team. Returns reviewed duty fields and canonical source facts. |
| POST | /api/planning/email-imports/:id/approve | Manager | Existing validated duty payload. The authorised manager explicitly confirms the reviewed data. Returns request ID and assignment ID. |

Submission re-reads Microsoft Graph /me, /me/todo/lists/{listId} and the individual task using the same delegated read token. The server compares the Graph account against the verified SyncAI identity, requires an owned list, compares the source modification timestamp, and recognises only approved synthetic fixture content. Account comparison uses exact GUID matching for organisational accounts. For the personal Microsoft tenant, the verified zero-prefixed Entra GUID and the exact 16-hex-digit Graph CID form of the same identifier are accepted; all other mismatches are rejected.

The Graph token is transmitted to the SyncAI API over the existing authenticated connection for this action and is used only for immediate read-only Microsoft Graph calls. It is never stored or sent to Groq. The application uses existing User.Read and Tasks.Read delegated permissions. [Microsoft Graph permissions](https://learn.microsoft.com/graph/permissions-reference), [Microsoft Graph user endpoint](https://learn.microsoft.com/graph/api/user-get), [Microsoft identity token claims](https://learn.microsoft.com/entra/identity-platform/access-token-claims-reference).

## Migration 7 — planning_email_imports

Two additive tables are required.

- planning_email_imports stores authenticated source user, original list/task IDs, hashed email Message ID, source version, reviewed duty JSON, minimal canonical source facts, team reference, and manager approval metadata. A unique assignment foreign key references the existing duty assignment. Unique keys enforce source-account-scoped task and Message ID uniqueness.
- planning_email_import_sources stores each verified list/task alias and source version with a primary key on source account, list ID and task ID. Its composite foreign key keeps aliases tied to their source-account import.

Submission serializes requests for the same account in PostgreSQL. Exact task repeats and multiple tasks representing the same email resolve to the original import. Manager approval locks the pending record and performs duty creation, assignment history, and approval state update atomically. Failed transactions roll back. Changed source content requires a new review before submission; existing duties are never overwritten by a repeated import.

No original raw email, sender address, Graph access token or Groq result blob is stored in these tables. The officer's reviewed operational description, including any selected AI suggestion wording, is stored only as duty content. Existing migrations 1–6 are retained. Migration 7 was tested on a fresh schema and in an upgrade from migration 6 with an existing duty. Only isolated local PostgreSQL databases were migrated. Railway needs coordinated migration 7 before using this version.

## Verification

Live synthetic Microsoft To Do handrail task (22 December 2026, Singapore time):

- Read the task and extracted the reported issue, explicit location and potential resident safety risk through Microsoft Graph.
- Requested Groq analysis using approved fixture facts. The AI suggested Medium priority, Inspection, 30 minutes initial effort and a flexible duty. The reviewer confirmed 45 minutes and a 20-minute travel buffer for a field visit.
- Submitted via live source ownership verification. The local pilot had the previously approved personal test officer and a seeded synthetic manager solely for the test.
- Approved as the synthetic manager through the same duty store transaction. One flexible assignment was created; approval retry returned the same assignment.
- Reopened the Microsoft task and verified Imported to My Plan state; opened the backlog and saw the 45-minute duty.
- Generated the next-day draft through the live Outlook-aware workflow. It offered 08:30–09:15 SGT on 23 December with one duty, zero unscheduled duties and zero blocking conflicts. Explicit acceptance succeeded. After refresh the accepted event retained its date and time.
- The original Microsoft To Do item remained read-only. The live account was used only for the approved test fixture. Manager approval was exercised through the seeded test manager in the isolated store, while manager API permission checks were exercised with synthetic authenticated test identities.

Isolated backend tests include mismatched personal and organisational accounts, unowned lists, malformed or altered fixture content, expired access, stale version, unlawful officer assignment, cross-team permission denial, concurrent duplicate submission and approval, repeated email alias, atomic rollback on a simulated database failure, travel-buffer-aware scheduling around a protected synthetic Outlook meeting, accepted duty progress, and the existing regression suite.

Screenshots under .cache/syncai-email-import show the compact recommendation interface, mobile view, import review, travel controls, pending confirmation, and the calendar before and after acceptance. Calendar screenshots replay the sanitized verified local database record. The on-screen live calendar was also checked separately.

## Limitations

Only approved synthetic fixtures can be imported in this pilot. The server cannot establish the provenance of a real original Outlook email solely from editable To Do metadata; expanding the intake boundary requires separate agreement. Manager approvals remain necessary for officer-created proposals. The original source account retains its import history, but a duty reassigned or cancelled later may no longer be directly accessible to that account. Imported reviewed duty content is not automatically designated as a Groq planning fixture because managers and officers can edit it. It participates in deterministic scheduling and progress tracking. Phase 3C.5 adds [semantic duplicate review across different messages](email-duplicate-review.md).

## Regression results

- Final frontend normal configuration: 193 tests passed across 23 files. An earlier concurrent run timed out in an existing Category C workflow at five seconds; the rerun passed.
- Final frontend extended configuration: 193 tests passed with a 15-second timeout and two workers. The existing jsdom/Tabster NodeFilter console diagnostic remains.
- Backend full isolated PostgreSQL suite: 139 tests passed. Focused import tests additionally cover injected transaction failures, travel buffers, progress and source alias persistence.
- Frontend lint and production build completed with existing lint and bundle-size warnings.
- Live source, approval persistence, accepted schedule and the direct authorised My Plan duty link were verified in the local application.

The final synthetic browser run verified manual import with the AI service disabled, manager review and approval, pending confirmation, retention of reviewed AI values on returning from the duty form, and mobile layouts. The final focused backend rerun also verified that a source account retains imported history without receiving a duty link after reassignment.

