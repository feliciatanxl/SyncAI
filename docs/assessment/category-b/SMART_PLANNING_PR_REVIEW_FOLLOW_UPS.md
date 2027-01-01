# Smart Planning Pull Request Review: Changes and Follow-up Items

**Review:** independent review of `feature/smart-planning` at `30d2a82`, 1 Jan 2027. Decision: Request Changes.  
**Prepared by:** Charlisa Tan (Category B — Smart Planning), 1 Jan 2027.  
**Status:** the changes in §1 are made and checked locally. GitHub Actions has not run on them. The items in §2 are proposals for the team to agree; nothing in §2 has been changed.

Evidence for §1 is in [audit §17](./SMART_PLANNING_FINAL_AUDIT.md#17-pull-request-review-of-30d2a82-1-jan-2027).

---

## 1. Changed in response to the review

| # | Finding | Change | Regression tests |
| :--- | :--- | :--- | :--- |
| 1 | **Blocking.** Team Calendar cards no longer name the assigned officer | The officer is back on the card's time line, where it was before 27 Dec 2026 (`9d3ee8d`). The location, or else the category, follows as secondary detail when the card has room. The officer stays in the card's accessible description. | `teamCalendarOfficer.test.jsx` |
| 2 | **Blocking.** Tasks can be linked to cancelled cases | One rule in `dutyStore.js` for every new or changed case link, on the officer's and the manager's routes: archived, cancelled and closed cases are refused, and nothing is saved. "Cancelled" means what it means in Case Action Centre: a cancellation time or the cancelled stage. A link made while its case was active is kept when the case later becomes inactive, so existing tasks can still be edited. | `caseLinkRules.test.js` |
| 3 | Focus is lost when the Cancel duty or Delete task confirmation opens | Focus moves to the question, as it already does when a block is returned from a draft. Escape still closes the dialog from there. | `dutyDetailsConfirmation.test.jsx` |
| 4 | The duplicate review's AI comparisons have no rate limit (audit finding **F-42**, now resolved locally) | The same per-person limit as the other planning AI reviews: 12 AI comparisons in 10 minutes. Only a comparison that would ask the AI counts. Past the limit, a pair is marked busy and shows no AI assessment. The review itself still opens, for the manager to compare the pair by hand. | `emailImportReview.test.js` |
| 5 | Unexpected email-import failures leave no useful server log (audit finding **F-21**, now partly resolved: the response is still a generic 503) | The log line now gives the method, the route pattern (without the import's ID), the error's name and its code. It never includes the error's message, detail or stack, because an import holds email text and those can repeat it. | `emailImportReview.test.js`, and the existing check in `emailPlanning.test.js` that a rejection reason is never logged |
| 6 | Some documentation references are out of date | Eight links to the two intake documents are corrected: they moved into this folder on 31 Dec 2026 (`188c7b2`). `docs/architecture.md` line 365 is a shared file, so its link is proposed in [proposed-changes-for-fel.md §3](./proposed-changes-for-fel.md), not changed. | — |
| 7 | Follow-on to finding 2, approved the same day: the case pickers filtered cases by a different rule from the server | Both case pickers (the officer's task picker and the manager's duty picker) now offer only the cases the server accepts for a new or changed link, by the same rule: archived, cancelled (a cancellation time or the cancelled stage) and closed cases are left out. Case Action Centre's list already leaves out archived and cancelled cases, so this is a safeguard rather than a visible change. A task or duty still shows its existing link to a case that became inactive, and other edits save without replacing it. The server still checks every new or changed link when it is saved, and the app shows its refusal. | `casePickerEligibility.test.jsx` |

**The error codes for finding 2:**

| Case | Officer's own task | Manager's duty |
| :--- | :--- | :--- |
| Cancelled | 409 `duty_case_cancelled` | 409 `duty_case_cancelled` |
| Closed | 409 `duty_case_closed` (unchanged) | 409 `duty_case_closed` (unchanged) |
| Archived | 404 `task_case_unavailable` (unchanged) | 409 `duty_case_archived` (new) |

An officer gets "not available" for an archived case because Case Action Centre hides archived cases from them. The app already shows each refusal's message.

---

## 2. Follow-up items, not changed here

These are recorded for the team to agree. Each says whether the same behaviour is on `main`.

| Item | Where | On `main`? | Why it is not changed here | Proposed next step |
| :--- | :--- | :--- | :--- | :--- |
| "Outlook loaded" and "Outlook unverified" appear together, without saying how they differ | `TeamCalendar.jsx:275` (the browser read the officer's Outlook). `workload.js:48, 73` and `DailyWorkload.jsx:128` (the server has not confirmed the free time) | "Outlook loaded" is. "Outlook unverified" was added by this branch (Sub-batch 4D) | New wording in a frozen feature needs agreement first | Agree wording that names the two checks: what the browser loaded, and what the server confirmed |
| An outdated schedule draft still shows an active Accept schedule button | `ScheduleDraftDialog.jsx:184`. The server refuses with `409 stale_schedule` (`scheduleWorkflow.js:211, 240, 246`) | Yes: the same button and the same refusal | Safe as it is: nothing outdated can be accepted, and the person sees the server's message | Show that the draft is outdated and disable Accept. This needs a way to tell a draft is outdated before accepting it, so it needs a design first |
| My Plan shows English labels when Chinese, Malay or Tamil is selected | Most of `client/src/features/planning/` | Yes: 2 of 14 My Plan components use the translation system on `main`. This branch adds 12 components, also English only (2 of 26) | A translation pass across My Plan is larger than this review's fixes | Move My Plan's labels into the translation system, then add them to the native-speaker review that the Chinese, Malay and Tamil translations already need |
| Progress can be recorded on a future work block | `dutyProgress.js` | Yes | Already recorded as **F-35**, open. Since Batch 2, early recording no longer frees the block's time or capacity. Whether to refuse it is a rule for the team and EMS to set | A decision on whether officers may record work before a block's time |
| A fixed booking can be made in the past | `planningBooking.js` and `dutyStore.js` (`verifyBooking`) | Yes | Already recorded as **F-44**, open (fixed bookings have no date bounds), and as a decision (audit §14, Batch 4A, implementation decision 3): past bookings are checked like any other, with no "now" cut-off. Changing it is a rule for the team and EMS to set | A decision on whether a manager may record a booking after the fact |
| Calendar dates are formatted in different ways | My Plan | — | The review does not list the places | Ask the reviewer for the examples, then use one format, through `Intl` in the selected language |

---

## 3. Before merge and deployment

- **F-55 and F-30 stay mandatory pre-merge and deployment blockers** until the team confirms Railway's migration ledger and approves.
- **Railway's migration ledger.** The review asks for confirmation that versions 12–14 are recorded. Someone with approved access runs this read-only query and ticks the pull request's checkbox:

  ```sql
  SELECT version, name FROM schema_migrations ORDER BY version;
  ```

  Versions 12–14 must read `planning_email_imports`, `planning_email_duplicate_review` and `planning_progress_travel_snapshot`. Railway was not accessed for this review.
- **Still outstanding, as the review notes:** live server-side Outlook verification. Microsoft To Do email submission was verified through isolated API tests, not a complete live Microsoft account workflow.
- **After these changes are pushed:** GitHub Actions must run again, and the reviewer then carries out the second review.
