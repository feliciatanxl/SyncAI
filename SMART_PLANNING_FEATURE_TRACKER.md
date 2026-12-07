# Smart Planning feature tracker

Status describes the full-stack application after Phase 2D. Prototype behavior provides the functional reference. My Plan uses the existing FullCalendar workspace and refined event cards.

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| B011 | Daily auto-schedule | Fully implemented | Verified live with assigned duties and real Outlook availability. Tests cover hard constraints, stale drafts and atomic acceptance. |
| B012 | Weekly workload plan | Fully implemented | Generate a Monday–Sunday proposal across configured working days. Move proposals between days, return them to backlog, and inspect recalculated capacity and advisory warnings. |
| B013 | Calendar-aware time blocks | Fully implemented | Drafts use preferences, lunch, trusted Outlook, fixed duties, accepted entries and persisted unavailable periods or temporary working hours. Draft edits share the acceptance validator. Live Outlook verification is tracked under B014. |
| B014 | Meeting protection | Partially implemented | Verified own-account Outlook Busy protection in the live worker app, including drag rejection and fresh acceptance. Manager bookings that need another officer's Outlook verification still fail closed. |
| B015 | Repair appointment windows | Partially implemented | Flexible placement respects appointment windows, estimates and deadlines. Fixed appointments protect their times. Cross-mailbox availability verification stays outside this phase. |
| B016 | Field-visit travel buffers | Implemented | Managers configure each visit. Generation and edits account for travel in capacity and explain conflicts. Accepted travel persists in PostgreSQL. Verified with two test visits and an actual Outlook Busy event. |
| B017 | Flexible focus periods | Fully implemented | Duties marked for focus try preferred slots first. The proposed event explains fallback to an available ordinary slot. |
| B018 | Task splitting across slots | Implemented | An opted-in flexible office duty may use several slots when its full effort fits within the segment minimum and schedule constraints. A live 180-minute test duty persisted as three segments under one assignment. |
| B019 | Unfinished task carry-over | Implemented | Officers confirm actual effort per block. Eligible unfinished work returns under the same duty, net of active reservations. Fixed and field work require manager review. Live verification carried 60 minutes of a 180-minute duty across working days and completed it. |
| B020 | Schedule preference controls | Fully implemented | Officers and managers edit their own recurring preferences, unavailable periods and date-specific working-hour overrides. PostgreSQL persists exceptions and drafts go stale when the inputs change. |

See the [parity audit](SMART_PLANNING_PARITY.md) for prototype source mapping, verification boundaries and the proposed next phase.

## Phase 2D AI-assisted review

| Capability | Full-stack status | Evidence and remaining work |
| --- | --- | --- |
| Structured duty recommendations | Implemented for approved synthetic examples | Groq reviews operational considerations, priority, focus, splitting and missing information. Backend validation and a server-owned fixture allowlist gate the results. Real EMS processing requires approval. |
| Schedule explanations | Implemented | Draft review shows scheduler decisions for all duties and optional AI-selected highlights for approved synthetic examples. Staff can generate, edit and accept drafts independently of AI availability. |
| Human approval and audit | Implemented | Managers can approve supported changes to eligible duties in their scope. Approval checks the reviewed revision, records the recommendation and changes in duty history, and makes affected drafts stale. Verified live with a focus preference and tested with a manual priority change. |
| B019 progress correction | Future scope | Confirmed progress is preserved. The parity report describes a future correction workflow and the authority EMS needs to confirm. |
