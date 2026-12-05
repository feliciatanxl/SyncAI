# Smart Planning feature tracker

Status describes the full-stack application after Phase 2B. Prototype behavior provides the functional reference. My Plan continues to use the existing FullCalendar workspace.

| ID | Feature | Full-stack status | Evidence and remaining work |
| --- | --- | --- | --- |
| B011 | Daily auto-schedule | Fully implemented | Generate, review and accept day proposals using verified availability. Tests cover hard constraints, stale drafts and atomic acceptance. Live Microsoft tenant setup is pending. |
| B012 | Weekly workload plan | Fully implemented | Generate a Monday–Sunday proposal across configured working days. The review dialog shows capacity, warnings, unscheduled reasons and deadline risks. |
| B013 | Calendar-aware time blocks | Partially implemented | Drafts use preferences, lunch, trusted Outlook, fixed duties and persisted accepted entries. The canonical builder accepts availability exceptions, but there is no production exception source. |
| B014 | Meeting protection | Partially implemented | Trusted Outlook events and protected appointments reserve time during scheduling, including on acceptance. The own-account OBO integration requires tenant verification. Manager bookings that need an officer's Outlook verification still fail closed. |
| B015 | Repair appointment windows | Partially implemented | Flexible placement respects appointment windows, estimates and deadlines. Fixed appointments protect their times. Cross-mailbox availability verification stays outside this phase. |
| B016 | Field-visit travel buffers | Not implemented | Earlier prototype planner estimates trips by area. Confirm the production policy, then implement it in the canonical scheduler. |
| B017 | Flexible focus periods | Fully implemented | Duties marked for focus try preferred slots first. The proposed event explains fallback to an available ordinary slot. |
| B018 | Task splitting across slots | Not implemented | Active prototype My Plan requires a continuous slot. The earlier planner contains splitting behavior. Confirm eligible duties, minimum part size, and deadline semantics before enabling it. |
| B019 | Unfinished task carry-over | Not implemented | Flexible duties remain in backlog. Carry-over needs task completion or elapsed-work data, accepted-block reconciliation and dedicated scheduling rules. |
| B020 | Schedule preference controls | Fully implemented | Officers and managers edit their own days, work times, default and weekday lunch, focus periods and daily workload limit. The server validates and persists preferences per account. |

See the [parity audit](SMART_PLANNING_PARITY.md) for prototype source mapping, verification boundaries and the proposed next phase.
