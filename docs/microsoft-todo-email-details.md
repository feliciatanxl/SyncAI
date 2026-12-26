# Microsoft To Do email task details (Phase 3C.2)

The personal Microsoft account workflow is a proof of concept using approved synthetic estate-management emails. Power Automate creates an Outlook-derived task in Microsoft To Do. SyncAI reads the signed-in individual's task and interprets the source text locally when the person opens its details.

## Graph contract and access

The task list uses delegated `Tasks.Read` and `/me/todo/lists/{listId}/tasks`. Opening an individual task triggers a separate read:

```http
GET /me/todo/lists/{listId}/tasks/{taskId}
```

The Graph response supplies the task ID, title, body content and type, creation and modification times, status, importance and optional due date. The list ID is retained from the selected list. Both identifiers are encoded in the request path. Microsoft documents delegated `Tasks.Read` for work/school and personal accounts. [Microsoft Graph get todoTask](https://learn.microsoft.com/en-us/graph/api/todotask-get?view=graph-rest-1.0)

During live personal-account testing, adding a field selection to the task list returned HTTP 400 `invalidRequest`. The original list request and standard single-task GET worked, so the implementation uses those supported request forms.

The UI uses the existing MSAL account and token provider. Detail requests are aborted when the dialog closes, and the task panel is keyed to the signed-in SyncAI and Microsoft accounts. Graph requests go to the signed-in person's `/me` endpoints.

## Email envelope and extraction

The parser identifies a leading metadata envelope with an explicit `Email Body:` boundary, distinct metadata labels, and sufficient evidence of the expected format. An ordinary task title or a matching subject prefix alone is insufficient. Missing or malformed fields remain visible for review. The metadata is source-reported.

The browser extracts labelled issue, location, concern and requested action fields. Conservative patterns can identify literal maintenance descriptions, explicit block/level phrases and direct operational requests in unstructured text. A suggested duty title is derived from the subject or extracted issue. Ambiguous or absent facts are shown as missing information. Recognisable external-sender notices and explicit signature/legal footers can be excluded from extraction while the original email and full task body remain available.

The server's existing pending case intake extraction follows similar labelled-field conventions. This browser feature does not call that API. The original server utility lives within the server intake module and handles its own validation and persistence contract.

## Data handling and limitations

- All Graph actions are GET requests using existing delegated access. Task content is held in browser memory while the selected task is open.
- Untrusted HTML is parsed in a detached template and converted to text. Active markup, scripts, links and embedded resources are never rendered as live content.
- Extraction uses deterministic local text parsing. There are no LLM calls, case or duty creation requests, or database writes for task details.
- The personal Microsoft account demonstration uses synthetic email. Production EMS tenant permissions, retention policies, email template variations and operational review remain separate deployment considerations.
- Review broad or ambiguous unstructured messages manually. The parser cannot authenticate claims, infer missing operational deadlines, determine priority or estimate effort.

## Synthetic acceptance example

For the handrail test email, the expected issue is “Loose and damaged staircase handrail.”, the location is “Block 120, Level 3.”, the concern is the reported safety risk to elderly residents, and the requested action is inspection and repair coordination. The suggested title is “Damaged handrail at Block 120”. All five fields were recovered in the synthetic browser fixture.

On 22 December 2026, the same approved test task was opened from the real **SyncAI Email Intake** list using the previously connected personal Microsoft account. Microsoft Graph returned a plain-text body, task and list identifiers, creation and modification timestamps, normal importance, not-started status and no due date. The actual body contained a flattened NYP unfamiliar-sender warning, external-email notice, greeting and inline labelled fields. The browser removed the known warning prefixes for extraction and recovered the five expected fields from the live body. Original email text remained inspectable. No source email addresses or task identifiers are recorded here.

Phase 3C.3 adds a separately initiated, synthetic-fixture-only AI review. See [email task intelligence](email-task-intelligence.md) for its API and data boundary.

