# Power Automate email intake

Phase 3B.1 provides a pending email queue and read-only manager review API. The Case Action Centre requires an officer, category, location, urgency and deadline to create an operational case. Pending email therefore lives in its own intake tables until a manager can supply and confirm the required case fields. My Plan continues to link confirmed cases using the existing case picker.

## API and access

| Endpoint | Authentication | Result |
| --- | --- | --- |
| `POST /api/integrations/email-intake` | Dedicated service bearer secret over HTTPS | `201` for a new receipt, `200` for a duplicate. Both return `{ "id": "...", "status": "pending", "duplicate": false }` with the appropriate duplicate flag. |
| `GET /api/case-intake?before=<id>` | Normal SyncAI sign-in and active manager role | Up to 50 in-scope summaries and a `nextBefore` cursor. Omit `before` for the first page. |
| `GET /api/case-intake/:id` | Normal SyncAI sign-in and active manager role | Stored plain text and extraction for an in-scope receipt. Out-of-scope IDs return `404`. Successful detail reads are audited. |

The service secret is accepted only on the delivery endpoint. Manager access is checked against current team membership for a mapped mailbox. An approved mailbox configured with a null team, an obsolete team mapping, or a deleted team leaves receipts available to explicitly designated, active triage managers. Unapproved source addresses return `403`. A route change applies to new deliveries and does not move previously received items. A retry keeps the original receipt, original routing and original payload.

### Delivery payload

```json
{
  "sourceMailbox": "reports@example.test",
  "messageId": "Synthetic-Outlook-Item-1",
  "subject": "Fictional walkway inspection",
  "bodyText": "Issue: Loose grate.\nLocation: Demo Block A",
  "receivedAt": "2026-12-10T04:30:00Z"
}
```

- `sourceMailbox` is the configured source address (maximum 254 characters), normalised to lowercase. Set it from flow configuration, never from sender-controlled mail fields.
- `messageId` is the original Outlook item ID, case-sensitive, 1–1,024 printable ASCII characters without whitespace. Preserve it for retries and manual replays. Optional `conversationId` follows the same format and is never the deduplication key. Outlook's default item ID can change if a message moves. Use the original trigger value throughout the pilot and evaluate Graph immutable IDs before building a move-and-replay workflow. [Microsoft Graph immutable IDs](https://learn.microsoft.com/en-us/graph/outlook-immutable-id)
- `subject` and `bodyText` are required strings and may be empty for manual triage. They are limited to 512 and 16,000 UTF-16 code units. The HTTP body limit is 48 KiB of uncompressed JSON. Route oversized messages to manual triage.
- `receivedAt` is the Outlook received date and time in ISO 8601 with an offset, for example UTC `Z`. Optional `senderAddress` is a single email address. Omit sender and conversation fields unless permitted and needed. Additional fields are rejected.

The receipt records sanitised text and a structured deterministic extraction. Explicit `Issue:`, `Location:`, `Concern:` and `Operational concern:` lines are sender claims for manager verification. The subject supplies the suggested title. The extractor lists missing title, issue, location and category fields and leaves category and inferred concerns for manual review. Render mail and extraction as text. Intake does not send mail to Groq or calculate deadlines, SLA, urgency, officer assignments or duties.

PostgreSQL enforces uniqueness on mailbox and message ID across concurrent requests. Creation and the receipt audit event commit together. The audit tables record IDs, action and time, without copying mail content. The service route is limited to 60 requests per minute per API process, in addition to the API's existing per-IP limit.

## Configure a synthetic pilot

### Check access first

1. Sign in to [Power Automate](https://make.powerautomate.com/) with the pilot account, select the intended environment, then open **Settings → View my licenses**. Check for a suitable Premium licence or ask the flow owner whether a Process licence is assigned to the flow. Ask the environment owner to verify that Office 365 Outlook, Content Conversion and outbound HTTP can run together and that the staging HTTPS endpoint is permitted. A visible HTTP action alone does not verify that the flow can run. [Microsoft licence and limits guide](https://learn.microsoft.com/en-us/power-automate/limits-and-config) · [Connector policy guidance](https://learn.microsoft.com/en-us/power-platform/admin/advanced-connector-policies)
2. Ask the mailbox owner to approve a dedicated test mailbox. For a shared mailbox, verify the same account used by the Outlook connection can open that mailbox and read its Inbox. Ask the Exchange owner for access if it cannot. Send As permission alone does not grant read access. [Office 365 Outlook connector](https://learn.microsoft.com/en-us/connectors/office365/)
3. Obtain an approved staging API that Power Automate can reach over HTTPS with migration 3 already applied to its isolated database. On that server, set `EMAIL_INTAKE_SECRET` to a generated 32-byte random secret encoded as 64 lowercase hexadecimal characters. Set `EMAIL_INTAKE_MAILBOXES` to JSON such as `{"reports@example.test":null}`. Use an existing staging team UUID as the value for team routing. Set `EMAIL_INTAKE_TRIAGE_MANAGER_IDS` to the staging manager user UUIDs allowed to review null routes. Store the same secret in a tenant-approved flow secret store.

### Create and test the flow

1. In Power Automate, choose **Create → Automated cloud flow**. Select **Office 365 Outlook → When a new email arrives in a shared mailbox (V2)**. Set **Original Mailbox Address** to the allowlisted shared mailbox, **Folder** to **Inbox**, and both attachment options to **No**. Set **Subject Filter** to `[SyncAI synthetic]` for the pilot and send only synthetic messages. For an approved test mailbox owned by the connector account, use **When a new email arrives (V3)** instead and set the source address to that mailbox in the request. Send new mail directly to the watched folder. Protected or oversized messages may be skipped. [Office 365 Outlook trigger reference](https://learn.microsoft.com/en-us/connectors/office365/#when-a-new-email-arrives-in-a-shared-mailbox-v2)
2. Add **Content Conversion → Html to text**. Set **Content** to the trigger's **Body**. For an empty body, the expression `coalesce(triggerBody()?['body'], '')` passes an empty string. Name the action `Html to text` before referencing its output. Formatting and some line breaks may change, so verify the pilot's labelled lines after conversion. [Content Conversion connector](https://learn.microsoft.com/en-us/connectors/conversionservice/)
3. Add **Data Operations → Compose** and name it **Build intake payload**. In **Inputs → Expression**, paste the expression below and replace the synthetic address with the configured pilot mailbox. It builds a JSON object, so quotation marks and newlines in mail remain string values. Use the Outlook item's **Message Id** and **Received Time**, not **Conversation Id** or the flow run time. Leave optional sender and conversation fields out of the pilot.

   ```text
   setProperty(
     setProperty(
       setProperty(
         setProperty(
           setProperty(json('{}'), 'sourceMailbox', 'reports@example.test'),
           'messageId', triggerBody()?['id']),
         'subject', coalesce(triggerBody()?['subject'], '')),
       'bodyText', coalesce(body('Html_to_text'), '')),
     'receivedAt', triggerBody()?['receivedDateTime'])
   ```

4. Add the outbound **HTTP** action. Set **Method** to **POST**, **URI** to `https://<staging-api-host>/api/integrations/email-intake`, **Body** to **Outputs** from **Build intake payload**, and **Authentication** to **None** because the bearer header supplies authentication. Add `Content-Type` = `application/json` and `Authorization` = `Bearer ` followed by the secret-store value. Enable **Secure inputs** and **Secure outputs** on actions carrying secrets or mail wherever supported, and limit flow and run-history access. Keep the secret out of Compose, literal flow definitions, URLs and frontend config. [Secure data used in cloud flows](https://learn.microsoft.com/en-us/power-automate/guidance/coding-guidelines/use-secure-inputs-outputs-triggers)
5. Open HTTP **Settings → Retry policy**. Use **Exponential interval**, **Count** `3`, and **Interval** `PT30S` as a pilot starting point. Retain the same mailbox and message ID on every retry. Add an error scope or notification action and set **Run after** to **has failed** and **has timed out**. Retry transient timeouts, `429` and `5xx`. For `400`, `401`, `403`, `413` or `415`, correct the configuration or payload before replaying. Include only status and flow run reference in operator alerts. [Microsoft flow error handling](https://learn.microsoft.com/en-us/power-automate/guidance/coding-guidelines/error-handling)
6. Save the flow, choose **Test → Manually**, and send a new email to the approved mailbox. Use subject `[SyncAI synthetic] Walkway report` and separate body lines for `Issue: Loose grate`, `Location: Demo Block A` and `Concern: The grating shifts underfoot`. Use the run history to confirm a successful HTTP action. A signed-in, authorised manager can read the receipt through `GET /api/case-intake` and `GET /api/case-intake/:id`. Expect one pending record and all three claims in the extraction. Where run history masks output, use the manager endpoint to verify persistence.
7. Replay the same trigger inputs from run history if **Resubmit** is available. Otherwise replay the captured synthetic JSON from the test client with the same mailbox and message ID. Expect `201` on the first delivery and `200` on replay, one pending record, and the same receipt ID. Sending a second email with the same subject creates a different Outlook ID and is a separate delivery. Test missing labels with a newly sent synthetic email and verify omissions are listed. Test a wrong bearer against staging and expect `401`.

### Licensing and tenant access

The outbound HTTP action in a Power Automate cloud flow is Premium. Confirm a qualifying Power Automate licence for the pilot or a Process licence allocated to the flow, plus environment and data policy permission for HTTP and Outlook. The HTTP with Microsoft Entra ID and custom connector options also require Premium and the former would need an Entra-authenticated API. The SyncAI service credential in this phase does not require a new Entra registration. [Power Automate licence types](https://learn.microsoft.com/en-us/power-platform/admin/power-automate-licensing/types) · [HTTP with Microsoft Entra ID](https://learn.microsoft.com/en-us/connectors/webcontentsv2/) · [Custom connector licensing](https://learn.microsoft.com/en-us/connectors/custom-connectors/faq)

If Premium is unavailable, an approved Azure Logic Apps workflow can use the Office 365 Outlook connector and its built-in HTTP action against the same API. This requires Azure access and separate billing. Without either approval, exercise the endpoint using synthetic JSON and continue manual case intake. A Microsoft 365 account alone does not establish mailbox permission, flow licensing or permission to export mail. [Azure Logic Apps billing](https://learn.microsoft.com/en-us/azure/logic-apps/logic-apps-pricing)

## Deployment and rollback

Migration 3, `case_email_intake_foundation`, follows migration 1 for cases and migration 2 for linked duties. It creates two new tables, their indexes and foreign keys to existing team and user IDs. It does not alter existing case or duty records or backfill historical mail. DDL and the migration ledger entry commit together. The new server's remote schema check requires all three migrations even if the intake secret is blank. The baseline migration runner also performs existing schema DDL. Rehearse migrations 2 and 3 sequentially against staging, verify a recoverable backup, and agree on the shared database deployment window before migrating or deploying the new server.

First roll out with the intake secret unset. Verify existing cases and My Plan, then enable only a synthetic mailbox and confirm manager and triage access. Agree retention, deletion and audit handling with the Case Action Centre and data owners before receiving real email. This phase stores plain text in PostgreSQL and defines no automatic purge. The API's existing activity retention job does not cover these tables.

To stop intake, disable the flow and remove the API secret. Roll back the app with the additive database objects retained so pending receipts and duplicate protection survive. Dropping the tables or altering the ledger is a separate data operation requiring approval and a backup. No shared database inspection or migration is required for local tests.

## Case Action Centre handover

Use the [Case Action Centre intake handover](case-action-centre-email-handover.md) for the queue contract and decisions that need agreement before implementation.
