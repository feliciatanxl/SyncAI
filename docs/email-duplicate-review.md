# A007 Smart duplicate issue detection

## Workflow

An officer submits a Microsoft To Do email duty through the existing verified synthetic source workflow. Exact source task or Message ID replays still return the existing import before semantic matching. For a new report, the server compares reviewed fields against authorised recent duties and pending requests. A match triggers a review within the same form. The officer can inspect timing, status, location and matching reasons, or close the review. Continuing requires a short justification. Managers see the officer's decision, retrieve current candidates and recheck on approval. Candidate changes invalidate the review token. A successful approval uses the existing duty creation transaction.

## Matching and permissions

Rules normalise `Blk` and `Block`, numeric levels and ordinal floors, plus asset synonyms including handrail/railing, lift/elevator and leak/leaking pipe. A shared asset or issue is required. Explicitly different blocks, floors or dissimilar assets are excluded. Missing location remains an uncertainty signal. Identical categories add a secondary explanation. These are potential related reports and can represent separate incidents. Active duties are prioritised and completed or cancelled matches are identified as historical. Each request examines up to 120 assignments and 80 pending requests ordered by recency. The same team membership restrictions apply, with private peer descriptions and non-shared locations excluded. Flexible peer duties and private Microsoft tasks are excluded from officer candidate retrieval.

Groq comparison is optional when configured. At most three matching pairs whose stored source data exactly matches the server-owned synthetic fixture registry are submitted using only canonical facts. Structured responses contain one of three advisory labels. Unavailable or invalid results leave deterministic findings intact. The model receives no duty text, employee details, Graph credentials or arbitrary email content. The detector has limited vocabulary and bounded history, and it cannot establish incident identity, inspect all real-world email or infer unstated location. It requires human judgement before further action.

## API

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/planning/email-imports` | Existing officer request accepts optional `duplicateReview: { reviewToken, justification }`. A potential match requiring review returns HTTP 409 and `code: duplicate_review_required`, `matches`, `reviewToken`, and optional `ai`. Exact source replay retains prior behaviour. |
| `GET /api/planning/email-imports/status` | Existing officer status includes their recorded `duplicateDecision`, allowing a concise no-match confirmation after submission. Since Batch 3 it also returns `rejectionType` (`general` or `duplicate`), `rejectionReason` and `rejectedAt` for a rejected request. |
| `GET /api/planning/email-imports` | Authorised manager queue includes the persisted `duplicateReview` officer decision. |
| `GET /api/planning/email-imports/:id/duplicates` | Authorised manager retrieves current potential matches and review token. |
| `POST /api/planning/email-imports/:id/duplicates` | Authorised manager rechecks edited reviewed duty fields without creating or changing a duty. |
| `POST /api/planning/email-imports/:id/approve` | Existing duty fields plus optional `duplicateReview`. The server validates the current candidates before creating a duty. Returns `409 import_rejected` once the request has been rejected in either way. |
| `POST /api/planning/email-imports/:id/reject` | Authorised manager rejects a request. With `{ rejection: { type: 'general', reason } }` it is rejected for an operational reason (see [General rejection](#general-rejection-phase-3d2-batch-3)). Without a `rejection` key it is rejected as a duplicate, as before, using current reviewed fields, a current duplicate review token and a short rationale. Existing duties remain untouched. |
| `GET /api/planning/duplicate-duties/:id` | Authorised officer or manager retrieves a permitted existing assignment for the inline read-only detail view. Peer visibility follows the calendar's fixed-duty and shared-location restrictions. |

Match records include an authorised identifier, kind, title, category, permitted location, status, scheduling times, historical flag and matching reasons. Review tokens are recomputed server-side for the current actor, team, duty details and candidate list. No existing duty is modified as a result of a duplicate finding.

Editing the duty title, description, category or location clears the review token and previous rationale in the form. Officers receive a fresh review on submission; managers can explicitly recheck edits without making a decision. Both final approval and rejection re-run server-side matching. A rejected request retains its original source protection, leaves the pending queue, and cannot subsequently be approved. Exact-source replay returns the recorded rejected state, and the submitting officer can see the manager's rationale. Rejection uses the existing migration-8 JSONB decision storage with `decision: reject_duplicate`, `actorId`, matching reasons, rationale and timestamp. No additional migration is needed. The inline existing-duty details remain in the same form, with independent permission checks on every fetch.

## General rejection (Phase 3D.2, Batch 3)

Before Batch 3, a request could be rejected only as a duplicate, so a request with no match could only be approved (audit finding F-03). A manager can now reject **any** pending request for an operational reason. Duplicate rejection is unchanged and is still offered only when matches exist.

### Decisions

A request ends in one of three final states: approved, rejected by manager, or rejected as duplicate. The first committed decision is final. Nothing moves out of a final state and nothing is overwritten.

| Request | Body | Result |
| --- | --- | --- |
| General rejection | `{ "rejection": { "type": "general", "reason": "…" } }` | `200 { id, rejected: true, rejectionType: "general" }`. No duty body, review token or justification is needed, with or without matches |
| Duplicate rejection (existing clients) | Duty fields plus `duplicateReview: { reviewToken, justification }`, and no `rejection` key | Unchanged; the response adds `rejectionType: "duplicate"` |
| Malformed `rejection`: not an object, a type other than `general`, or extra keys | — | `400 invalid_rejection`. It never falls back to the duplicate path |
| Invalid reason: missing, not text, blank after trimming, over 500 characters, or containing control characters other than newline and tab | — | `400 invalid_rejection_reason` |
| Identical general retry (same trimmed reason, any authorised manager) | — | `200`, no write. The first manager and timestamp are kept |
| A different reason, or the other rejection kind, after a rejection | — | `409 import_decided` |
| Repeated duplicate rejection | — | `200`, no write (unchanged) |
| Any rejection after approval | — | `409 import_approved` |
| Approval after any rejection | — | `409 import_rejected` |
| Manager of another team | Any | `404`, identical to an unknown ID, whatever the payload |
| Member, admin or pending user | Any | `403` from the route, before the store is called |
| Database failure | — | `503`; the transaction rolls back and the request stays pending |

The server checks in this order: lock the row (`SELECT … FOR UPDATE`), check the team (404), validate the payload (400), check for an existing decision (409), then write. Approval takes the same row lock, so concurrent approval and rejection produce exactly one committed decision.

### Storage

There is no new migration. The decision is written into the existing `duplicate_review` column, under the `manager` key:

```json
"manager": { "decision": "reject_general", "reason": "<trimmed text>", "actorId": "<manager id>", "reviewedAt": "<database now()>" }
```

- The update uses `duplicate_review || jsonb_build_object('manager', …)`. The officer's decision, `reviewed`, `source_facts` and the source aliases are unchanged.
- `reviewedAt` comes from the database clock. Duplicate rejection still records the app server's time.
- Existing `reject_duplicate` records are unchanged and still recognised.
- One shared definition, `REJECTED_DECISIONS` in `server/src/duplicateIssues.js`, recognises both decisions everywhere: officer status, both replay paths, the queue, the duplicates endpoint, approval, rejection and candidate retrieval.

### Replay, resubmission and candidates

| Scenario | Behaviour |
| --- | --- |
| The same To Do task is resubmitted | Returns the rejected record (`rejected: true` with its `rejectionType`); no new row or duty |
| The same email arrives through a copied To Do task | The new alias links to the rejected record, which is returned |
| A corrected request | Must come as a new email. The same message cannot be resubmitted, because `message_hash` is unique per user |
| Duplicate candidates | Rejected requests of both kinds are excluded. They cannot be the basis of a duplicate rejection, and a reason never appears as a candidate or reaches the AI comparison |

### Privacy

- The reason is shown only to the submitting officer, through their own source alias. The manager queue never contains it.
- The manager's identity is stored but not shown to the officer.
- The reason is not logged: the email error handler logs a fixed message only.
- The Microsoft To Do task and Outlook email are not changed; the To Do scope stays `Tasks.Read`.

### Interface

- **Manager.** The review dialog's footer has one "Reject…" button in the existing red-text style; approval stays the blue primary action. "Reject…" opens a compact dialog:
  - "Operational reason" is always offered.
  - "Duplicate of a related duty" is offered only while the duplicate review is current and the duty details are valid.
  - The reason field has a 500-character counter. Whitespace-only text cannot be submitted, and double submission is blocked.
  - Closing the dialog, or a failed request, keeps the typed reason and the form.
- **Conflicts.** A final decision (`import_decided`, `import_approved`, `import_rejected`) or a `404` removes the request from the queue with a notice. A stale duplicate review (`409 duplicate_review_required`) keeps the request pending and refreshes the review without losing the rationale.
- **Officer.** The To Do task details show "Pending manager review", "Imported to My Plan", "Rejected by manager" or "Rejected as duplicate". A rejected state adds the manager's reason as plain text.

### Not included

These are recorded as separate proposals:

- returning a request for correction;
- showing previously rejected requests to managers as historical candidates (a new email that repeats a rejected request is not flagged);
- officer withdrawal;
- re-homing requests orphaned by a team change (F-17). Such a request still returns 404 to every manager, so it cannot be rejected either.

## Database migration 8

`planning_email_duplicate_review` adds a non-null JSONB `duplicate_review` column with `{}` as the default to `planning_email_imports`. Existing import history remains intact. New records contain the officer decision, candidate identifiers, statuses, reasons, justification and timestamp. Approval atomically adds the manager decision. The existing import row records the source officer and approving manager IDs. Migration 8 must follow migration 7. Apply through the standard migration runner on an approved target after backup. Removing the column would discard the review history, so retain it in rollback unless an explicit data-retention decision has been made.

No Case Action Centre changes or shared Railway migrations were made. The source task and message uniqueness constraints remain in place.

## Verification

The isolated PostgreSQL integration test covers exact task replay and aliases, separate canonical handrail reports, pending and completed candidates, officer continuation with justification, manager review, a candidate introduced before approval, cross-team exclusion, transactional approval and audit persistence. It also checks migration 8 applied over a pre-existing version-7 import, with its reviewed duty and source preserved. Matching unit cases cover different blocks, floors and issues, incomplete location, synonym handling and rejected or stale acknowledgements. AI tests cover exact canonical data, hostile content rejection, malformed structured output and unconfigured provider operation.

The full regression run passed 142 backend tests including local PostgreSQL integration and 194 frontend tests. Lint and production build completed with existing warnings. The frontend console includes the existing jsdom/Tabster `NodeFilter` diagnostic. Local synthetic browser verification exercised officer continuation and manager review at 1280×900 and 390×844 without horizontal page overflow. Screenshots are in `.cache/syncai-duplicates/` with the `review-officer-*` and `review-manager-*` names. Microsoft To Do and Groq were simulated for these browser checks; a new live mailbox flow was not exercised during Phase 3C.5.

### Final refinements

196 frontend tests and 142 backend tests passed, including the isolated PostgreSQL rejection and authorised duty-detail flow, stale token refusal, exact-source replay of a rejected request, and edits that change potential matches. Lint passed with existing warnings, and the production build succeeded. The synthetic desktop and mobile browser checks opened an existing duty, returned to the retained form, rechecked edits and rejected a duplicate. The updated captures are in `.cache/syncai-duplicates-final/`.

A live Groq comparison of the two approved server-owned canonical synthetic handrail fixtures returned `potentially related`. The same comparison with the provider disabled and malformed-response tests retained deterministic matching.

### Live end-to-end verification (23 December 2026, Singapore time)

The user sent the two approved synthetic fixtures separately from her approved sender account to the Outlook mailbox watched by the existing Power Automate flow. Both distinct email-derived tasks appeared in the personal Microsoft To Do `SyncAI Email Intake` list via Microsoft Graph. Both passed source eligibility and returned live AI task recommendations for an initial inspection. The first was submitted while a previous local backend process was still listening. The pilot backend was restarted using the current checkout and the verified local database override before testing the second, newly approved fixture. No eligibility restrictions were changed.

The second report triggered a live warning identifying two candidates: the previously scheduled handrail inspection and the newly submitted pending report. Deterministic signals identified the same asset, block and floor; live Groq returned `potentially related` for both canonical fixture comparisons. The signed-in officer opened the authorised scheduled duty, returned to the form with both the title and 20-minute travel buffer retained, and submitted a separate report justification. The local seeded synthetic manager then used the actual review store to recheck both requests and reject them as duplicates of the scheduled inspection. Both manager decisions and the second officer's justification persisted. The first request predates the restarted duplicate-review backend and consequently has no officer duplicate-review audit entry. The manager recheck still recorded its current match and rejection rationale.

After rejection, both exact source references were replayed through the local store, returning their original rejected import IDs. The import count remained three (including the earlier pilot import), the assignment count remained one, and neither rejected request could be approved. The officer's live browser displayed `Rejected as duplicate` and the manager rationale. Manager decisions used the seeded local manager store because a separate live manager Microsoft login was not provisioned; manager UI and API permissions were independently covered by synthetic browser and backend tests. The cross-team, different-floor/block/issue and historical completed-duty scenarios were verified in isolated regression tests, and the disabled Groq scenario was verified through the deterministic fallback tests. There was no shared Railway access or deployment.

### General rejection verification (Phase 3D.2 Batch 3, 26 December 2026, local)

- **PostgreSQL.** A new PostgreSQL test in `server/test/emailPlanning.test.js` runs on a guarded, disposable local database. It covers:
  - validation and malformed payloads;
  - 401, 403 and the cross-team 404;
  - stored fields and database time;
  - late approval;
  - identical and conflicting retries;
  - removal from the queue, candidates and the duplicates endpoint;
  - replay of the same and a copied task;
  - officer status;
  - both orders of concurrent approval and rejection, and concurrent identical rejections;
  - a forced database failure that leaves the request pending;
  - persistence after re-migration;
  - no Microsoft, Outlook or AI call during decisions.
- **Other server tests.** Pure tests check the payload rules and the shared rejection definition. A route test in `server/test/app.test.js` covers role gating for the six email-import endpoints.
- **Frontend.** 15 new tests: the manager dialog, conflicts, focus, stale reviews and the officer status.
- **Results.** Local CI-equivalent backend run: 173/173 pass, 0 skipped. Default run without a database: 119 tests, 115 pass, 4 skipped. Frontend planning and email tests: 146/146. All ten server mutations were caught. Six of seven client mutations were caught; the seventh is equivalent.
- **Browser.** The screens were checked with synthetic data in a local harness with stubbed API and Microsoft responses, at desktop width and in a 390 px frame (`.cache/phase-3d2-batch3/screenshots/`). Live verification with a Microsoft manager sign-in was not performed, and GitHub Actions has not run these changes.

Details are in [audit §14, Batch 3](../SMART_PLANNING_FINAL_AUDIT.md#14-phase-3d2-remediation-log).
