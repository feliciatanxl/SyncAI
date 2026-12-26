# Phase 3C.3 — My Tasks email intelligence

My Tasks uses the existing delegated Microsoft Graph read flow. Opening an email-generated task extracts the source-reported fields locally. The new AI review is explicitly triggered with Analyse with SyncAI and is advisory. It presents an editable suggested title, priority, initial effort, category, duty type and focus preference, followed by actions, missing information, concerns and expandable reasoning. Edits last only for the current dialog.

## API and AI infrastructure

The existing planning advisor, Groq structured JSON response adapter (openai/gpt-oss-120b), rate limiting, validation and in-memory request deduplication are reused.

| Method | Endpoint | Contract |
| --- | --- | --- |
| GET | /api/task-intelligence/ai-fixtures | Active authorised member or manager. Returns configured and digests (approved SHA-256 values). Does not call Groq. |
| POST | /api/task-intelligence/ai-review | Active authorised member or manager. Accepts exactly one JSON key, digest. Successful response has status available and recommendation. Other outcomes report restricted, disabled, busy, timeout, invalid or unavailable. |

The recommendation contains title, category, priority, priorityExplanation, effortMinutes, effortScope, effortExplanation, dutyType, requiresFocus, steps, missingInformation and operationalConcerns. Effort is an estimate for initial inspection, assessment or administrative follow-up. Reviewers must determine the eventual resolution effort, urgency and operational policy.

## Synthetic-only data boundary

The browser compares a digest of the complete normalized email subject and body against the approved fixture registry. The server validates the digest and selects its own static synthetic facts. Browser-provided text, email sender, message identifiers, Graph tokens and task identifiers never reach Groq. Added instructions, altered content, unknown digests and extra API fields are rejected. An authenticated user could manually submit a known fixture digest, but this can only select canonical synthetic facts. The digest is not independent proof of Graph task ownership or provenance. Real resident email analysis would require a separately approved design.

The UI reads the source task again immediately before and after analysis. If the task changes, the response is discarded and details refreshed. Closing the dialog or changing accounts cancels the browser request and clears review state. Cached server results are in memory and scoped to the actor and fixture. No changes to Graph tasks, duties, cases or database records occur during review.

## Live synthetic examples

The existing live Microsoft To Do handrail task was recognised and analysed through the My Tasks interface. Groq suggested High priority for review and 45 minutes of initial inspection, explained the potential fall risk to elderly residents, and requested further details about site access and repair needs.

A subsequent live run using the final prompt produced these validated recommendations. These are model suggestions and can vary across calls.

| Fixture | Category | Priority | Initial minutes | Scope |
| --- | --- | --- | --- | --- |
| Damaged handrail | Inspection | Medium | 30 | Initial inspection |
| Routine common-area inspection | Inspection | Low | 30 | Initial inspection |
| Water leakage | Inspection | Medium | 30 | Initial assessment |
| Unspecified resident complaint | Resident Feedback | Requires review | 30 | Administrative follow-up |
| Maintenance records | Admin | Medium | 30 | Administrative follow-up |
| Unverified safety concern | Resident Feedback | Requires review | 30 | Initial assessment |

The handrail was classified as Maintenance in the live UI and Inspection in the subsequent run. Both describe plausible review classifications, and users can edit the category locally. No model-generated result is an approved EM Services priority or schedule. The full structured outputs are available in the ignored local verification artifact .cache/syncai-email-ai/live-examples.json.

## Regression and rollout

No database migration, new Microsoft permission, scheduler change or Case Action Centre change is needed. The existing Groq configuration is required to enable the explicit analysis action. Phase 3C.4 import remains a separate review decision.

Verification results:

- Frontend default run: 189 passed, two existing Category C workflows exceeded the 5-second timeout.
- Frontend repeat with 15-second timeout and two workers: 191 passed. The existing jsdom/Tabster NodeFilter console warning was observed.
- Lint and production build completed with existing lint and bundle-size warnings.
- Backend: 137 passed against isolated local PostgreSQL.
- Synthetic browser verification: desktop and 390px mobile, explicit request, local edit, invalid or busy provider response, changed task, account switch and restricted email.
- Server-side fixture tests confirm unknown digests, modified or injected messages, unexpected fields and unauthorised accounts produce zero provider calls. Concurrent duplicate requests produce one call.

Phase 3C.4 adds manager-reviewed import to the existing Smart Planning backlog. See [Email-to-Smart Planning import](email-to-smart-planning.md).

