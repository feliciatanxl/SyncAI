# Email intake handover for the Case Action Centre

Power Automate delivers email to a separate pending intake queue. The Case Action Centre owner will define the review, confirmation and rejection workflow. Pending receipts have no case number or officer, and they do not appear in the My Plan case picker.

## Available API

| Endpoint | Request and access | Success response |
| --- | --- | --- |
| `POST /api/integrations/email-intake` | Dedicated service bearer. JSON requires `sourceMailbox`, `messageId`, `subject`, `bodyText` and `receivedAt` as strings. Optional `senderAddress` and `conversationId` may be strings or null. See the [delivery contract](power-automate-email-intake.md#delivery-payload). | `201` with `{ id, status: "pending", duplicate: false }`. Replays return `200` with the same `id` and `duplicate: true`. |
| `GET /api/case-intake?before=<id>` | Signed-in active manager. Omit the UUID cursor on the first request. | `200` with `{ items, nextBefore }`. Up to 50 items ordered newest first. Each item has `id`, `teamId` (UUID or null), `subject`, `receivedAt`, `createdAt` and `status`. Timestamps are ISO 8601 strings. The last page has `nextBefore: null`. |
| `GET /api/case-intake/:id` | Signed-in active manager. `id` is the receipt UUID. Out-of-scope receipts return `404`. | `200` with the summary fields plus `sourceMailbox`, `messageId`, `bodyText`, nullable `senderAddress` and `conversationId`, and `extraction`. |

Mapped receipts are visible only to managers currently authorised for the team. When `teamId` is null, access is limited to active managers listed in `EMAIL_INTAKE_TRIAGE_MANAGER_IDS`. The service credential can submit only. Officer and administrator accounts cannot review the queue. Review clients must render email as text. Detail reads write an `opened` audit event with the actor and receipt ID.

## Pending record and extraction

Migration 6 creates `case_email_intake` and `case_email_intake_audit`. Each receipt stores the sanitised email, routing, timestamps and JSON extraction. All receipts are pending in this phase. The status is returned by the API and the database does not yet store decisions or a confirmed case ID.

```json
{
  "method": "deterministic",
  "reported": {
    "subject": "[SyncAI synthetic] Walkway report",
    "issue": "Loose grate",
    "location": "Demo Block A",
    "operationalConcerns": ["The grating shifts underfoot"]
  },
  "suggested": {
    "title": "[SyncAI synthetic] Walkway report",
    "category": null,
    "operationalConcerns": []
  },
  "missingInformation": ["category"]
}
```

`reported.subject`, `reported.issue`, `reported.location` and `suggested.title` can be null. Reported concerns are optional and absent in older receipts and email without labelled concerns. The issue, location and concerns are sender claims. Unlabelled text stays available in `bodyText` for manual review. Missing information is a list from `title`, `issue`, `location` and `category`. The extractor leaves priority, deadline and SLA decisions to the normal case workflow.

## Decisions for the Case Action Centre owner

1. **Confirm or reject.** Agree on manager-only mutation endpoints, validation, authorisation and error responses. Show the sanitised email next to editable case fields. On confirmation, require the normal case fields and check current team and officer eligibility. Decide how designated triage managers can route unmapped items to a team. On rejection, record the actor, timestamp and agreed reason.
2. **Record decisions atomically.** Agree on an additive migration for intake decision state, decision audit and the linked case ID. A confirmation should lock the intake row, recheck actor scope and pending state, then write the normal case, case audit and intake decision within one transaction through the existing case creation rules. Decide the replay response for a recorded decision and return a conflict for an incompatible stale decision. A failed transaction should leave the receipt pending.
3. **Preserve duplicate protection.** The mailbox and message ID unique constraint protects intake delivery and will not by itself protect confirmation. The decision transaction must permit only one case per receipt under concurrent requests. Agree on retention, rejected-item handling and deduplication after email content is purged before using real mail.
4. **Hand over to Smart Planning.** After confirmation, the normal case becomes available in **My Plan → Assign Duty → Link to a case** for authorised managers. They select an eligible officer and create the duty explicitly. The case picker applies its existing team and case-stage rules.

Decision endpoints, transaction changes to case creation, a review interface and decision schema changes await agreement with the Case Action Centre owner.
