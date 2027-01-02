# Week 13 Production Acceptance Test — Consolidated QA Findings (`QA-01` – `QA-22`)

**Baseline Audited:** `origin/main` commit `3f22269` (post PR #42 deployment on Railway)  
**Assessment Date:** 2 January 2027  
**Environments Exercised:** Production deployment (`syncai-frontend`, `syncai-api`, `syncai-webhook`) across real `Manager`, `Team Member`, and `Admin` accounts with live PostgreSQL, Microsoft Entra ID, Microsoft Graph, Groq AI, and Meta WhatsApp integrations.  
**Overall Acceptance Verdict:** Ready with conditions — core operational workflows function without regressions from PR #42; **22 findings** logged (**2 High**, **9 Medium**, **11 Low**).

---

## 1. GitHub Issue De-duplication & Branch Separation

### 1.1 Existing GitHub Issues Check (`gh issue list --state all`)
Checked on 2 January 2027 before proposing any new issues:
- `#38` (**CLOSED**): *"Fix dark mode UI inconsistencies on the My Plan page"*
- No open or closed issues currently exist covering `QA-01` through `QA-22`.

### 1.2 Remediation Branch Strategy (Clean PR Separation)

| Branch / PR Scope | Included Findings | Excluded / Teammate-Owned Findings |
| :--- | :--- | :--- |
| **`fix/shared-production-readiness`** (Phase 1 & 2) | This consolidated QA log + Shared Platform fixes: `QA-02`, `QA-13`, `QA-20`, `QA-21` | All Category B, G, and Category C feature changes |
| **`fix/category-c-production-readiness`** (Phase 3, 4 & 5) | Category C & coordinated B–C contract fixes: `QA-01`, `QA-03`, `QA-04`, `QA-06`, `QA-10`, `QA-12`, `QA-14`, `QA-17`, `QA-18`, `QA-19`, `QA-22`, plus earlier Category C backlog items + docs/OpenAPI updates | Category B UI/logic (`QA-05`, `QA-08`, `QA-09`, `QA-15`, `QA-16`), Category G UI/audit (`QA-07`, `QA-11`), shared platform changes |
| **Deferred to Category B / G Teammates** | — | `QA-05` (B), `QA-07` (G), `QA-08` (B), `QA-09` (B), `QA-11` (B & G), `QA-15` (B), `QA-16` (B) |

---

## 2. Summary Register (`QA-01` – `QA-22`)

| ID | Severity | Owner | Classification | Summary | Target PR | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **QA-01** | High | Category C | Confirmed defect | WhatsApp AI draft template placeholders (`[Recipient]`, `[Your Name]`) can be sent | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-02** | High | Shared | Confirmed risk | Global `300` req / 15 min per-IP rate limit, SSE reopens on nav, `/api/health` counted, shared Wi-Fi collision | `fix/shared-production-readiness` | Fixed & verified locally in branch |
| **QA-03** | Medium | Category C | Confirmed defect | AI suggestion preview box overflows horizontally (~2,400 px), clipping action buttons | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-04** | Medium | B & C | Known limitation + misleading text | Case-linked Category B duties (`duties.case_id`) not surfaced in Case Action Centre; raw `/api/tasks` error shown | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-05** | Medium | Category B | Confirmed defect | Officer name omitted on short/narrow calendar cards (`< 32 px` height rule) | Category B owner | Out of scope (teammate owned) |
| **QA-06** | Medium | Category C | Confirmed defect | Case Action Centre toolbar/heading squeeze and `Create case` cutoff around ~880 px with sidebar | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-07** | Medium | Category G | Confirmed defect | Admin People table overflows horizontally (~1,071 px in 879 px container) | Category G owner | Out of scope (teammate owned) |
| **QA-08** | Medium | Category B | Confirmed defect | Closing `Assign duty` modal moves focus to header Notifications bell | Category B owner | Out of scope (teammate owned) |
| **QA-09** | Medium | Category B | Known limitation | My Plan strings remain predominantly English in `zh` / `ms` / `ta` locales | Category B owner | Out of scope (teammate owned) |
| **QA-10** | Medium | Category C | Rule correct; wording misleads | Pre-closure cases (`open` / `in_progress`) display green `"Ready for closure"` pill prematurely | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-11** | Medium | B & G | Scope gap | Planning duty and task mutations missing from Admin Activity Log | B & G owners | Out of scope (teammate owned) |
| **QA-12** | Low | Category C | Confirmed defect | Case Action Centre stays stuck on error banner after transient/429 error clears | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-13** | Low | Shared | Outdated text | Overview `Your setup` and `My tasks` label working Microsoft To Do and Outlook as `"Coming soon"` | `fix/shared-production-readiness` | Fixed & verified locally & in Chromium |
| **QA-14** | Low | Category C | Confirmed defect | `"Identify follow-ups"` / `"Create follow-up"` shows no message when 0 actions are extracted | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-15** | Low | Category B | Missing warning | Expired schedule draft still allows `Accept schedule` without expiry warning | Category B owner | Out of scope (teammate owned) |
| **QA-16** | Low | Category B | Unclear wording | Outlook Calendar status wording mismatch between subtitle and connection banner | Category B owner | Out of scope (teammate owned) |
| **QA-17** | Low | Category C | Confirmed defect | `"WhatsApp draft saved"` Activity Log filter has no matching backend `activity` writes | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-18** | Low | Category C | Confirmed defect | Closed case header still displays deadline countdown and closure readiness badge | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-19** | Low | Category C | Misleading text | AI Case Brief footer always cites `"fixed templates"` even when generated live by Groq | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |
| **QA-20** | Low | Shared | Confirmed defect | Tamil workload pill (`myteam.workloadSummary`) overflows card badge in My Team | `fix/shared-production-readiness` | Fixed & verified locally & in Chromium |
| **QA-21** | Low | Shared | Confirmed defect | Light-theme muted/secondary grey text measures ~4.2–4.4:1 against WCAG AA 4.5:1 standard | `fix/shared-production-readiness` | Fixed & verified locally & in Chromium (`>= 5.75:1`) |
| **QA-22** | Low | Category C | Confirmed defect | Opening Insights drawer leaves focus on toolbar instead of moving into panel | `fix/category-c-production-readiness` | Fixed & verified locally in `fix/category-c-production-readiness` |

---

## 3. Detailed Findings, Reproduction Steps & Acceptance Criteria

### 3.1 Shared Platform Findings (`fix/shared-production-readiness`)

#### QA-02 — API Rate Limiting, SSE Navigation Lifecycle & `Retry-After` Handling
- **Severity / Owner / Classification:** High · Shared Platform · Confirmed risk
- **Affected Files:** `server/src/app.js`, `server/src/whatsappStream.js`, `client/src/lib/api.js`, `client/src/pages/MemberPortal.jsx`
- **Reproduction Steps:**
  1. Sign in across multiple browser tabs or behind a shared corporate/campus Wi-Fi NAT IP.
  2. Navigate repeatedly across Overview, My Plan, Team Calendar, and Case Action Centre tabs (`3–7` API reads plus a fresh `GET /api/whatsapp/stream` subscription per mount) alongside `/api/health` checks.
  3. Trigger >300 requests within 15 minutes -> all users sharing the IP receive `429 Too Many Requests` (`requestsPerWindow = 300` IP-keyed before `authenticate`).
- **Acceptance Criteria:**
  - Verify authenticated identity before browser API rate limiting and key authenticated browser API limits on `req.user.id` with a realistic workspace budget so users behind shared NAT do not exhaust each other's quotas.
  - Retain strict IP-based rate limiting on unauthenticated endpoints (`/api/webhooks/whatsapp`, `/api/integrations/email-intake`, unauthenticated `/api/*` probes).
  - Preserve tighter endpoint-specific limits for AI (`/whatsapp/draft`, `/summarize`, `/translate`, `/communications/analyze`, `/cases/:id/brief`, planning AI) and outbound WhatsApp send/retry routes.
  - Exempt `/api/health` probes from browser rate-limit exhaustion and avoid reopening `GET /api/whatsapp/stream` unnecessarily during in-portal tab navigation via a shared connection multiplexer.
  - Handle `Retry-After` and apply bounded retries for safe idempotent `GET` reads only (never auto-retrying writes).
  - Preserve `TRUST_PROXY` hop handling for Railway Edge + Caddy without trusting spoofed `X-Forwarded-For` hops.
- **Proposed GitHub Issue Title (if filing post-check):** `[Shared][High] Switch authenticated rate limiting to verified user keys, exempt health checks, and reuse single SSE stream across navigation (QA-02)` *(no existing duplicate)*.

#### QA-13 — Accurate Microsoft To Do & Outlook Connection Status Labels
- **Severity / Owner / Classification:** Low · Shared Platform · Outdated text
- **Affected Files:** `client/src/pages/MemberPortal.jsx`, `client/src/components/MicrosoftToDo.jsx`, `client/src/lib/strings.js`
- **Reproduction Steps:**
  1. Sign in as an active `member` or `manager` and view `Overview` -> `Your setup`, or open `My tasks` (`Microsoft To Do`).
  2. Observe `Coming soon` tags displayed alongside Microsoft To Do and Outlook Calendar even though live Microsoft Graph integration works.
- **Acceptance Criteria:**
  - Remove misleading `Coming soon` badges/wrappers from working Microsoft To Do and Outlook Calendar surfaces.
  - Show accurate dynamic connection state in `Your setup` (connected / not connected / off when Graph client ID unset) alongside truthful read-only Graph labels on `My tasks`.
- **Proposed GitHub Issue Title:** `[Shared][Low] Replace outdated "Coming soon" labels for Outlook Calendar and Microsoft To Do with live connection states (QA-13)` *(no existing duplicate)*.

#### QA-20 — Tamil Workload Badge Wrapping in My Team
- **Severity / Owner / Classification:** Low · Shared Platform · Confirmed defect
- **Affected Files:** `client/src/styles/site.css`, `client/src/components/MyTeam.jsx`
- **Reproduction Steps:**
  1. Switch portal language to Tamil (`ta`).
  2. Open `My Team` as a manager -> inspect `.managed-team-person-meta` workload badge (`myteam.workloadSummary`).
  3. Long Tamil label spills outside the fixed pill width/height.
- **Acceptance Criteria:**
  - Badge pill wraps cleanly across multiple lines with `height: auto`, proper line height, and zero clipping or horizontal spill across all supported locales (`en`, `zh`, `ms`, `ta`).
- **Proposed GitHub Issue Title:** `[Shared][Low] Fix Tamil workload badge text overflow in My Team (QA-20)` *(no existing duplicate)*.

#### QA-21 — Light-Theme Muted Text Contrast (`>= 4.5:1`)
- **Severity / Owner / Classification:** Low · Shared Platform · Confirmed defect
- **Affected Files:** `client/src/styles/tokens.css`, `client/src/styles/site.css`, `client/src/features/cases/cases.css`, `client/src/features/cases/caseTabs.css`
- **Reproduction Steps:**
  1. Inspect light-theme secondary labels (`--sync-text-muted: #64748B`, `#616161` / `--colorNeutralForeground3`) over subtle off-white surfaces (`#F8FAFC`, `#F1F5F9`, `#F5F7FA`).
  2. Contrast measures ~4.2–4.4:1, below WCAG 2.1 AA `4.5:1` for normal text.
- **Acceptance Criteria:**
  - Darken light-theme muted text variables (`--sync-text-muted` and Fluent/surface muted overrides) so all normal body/caption/label text achieves `>= 4.5:1` contrast on white and subtle light backgrounds while keeping dark-theme tokens legible.
- **Proposed GitHub Issue Title:** `[Shared][Low] Raise light-theme muted text contrast to meet WCAG 4.5:1 minimum (QA-21)` *(no existing duplicate)*.

---

### 3.2 Category C & Coordinated B–C Findings (`fix/category-c-production-readiness`)

#### QA-01 — WhatsApp AI Unresolved Placeholder Blocking & Safe Local Resolution
- **Severity / Owner / Classification:** High · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/caseLogic.js`, `client/src/features/cases/CaseCommsWorkspace.jsx`, `client/src/features/cases/caseStrings.js`, `server/src/caseComms.js`
- **Reproduction Steps:**
  1. Open a case WhatsApp thread with an eligible, consented contact inside a 24-hour window and generate an AI reply (`Suggest reply`).
  2. If the model outputs `[Recipient]` or `[Your Name]` (observed on `CAS-2026-0002` before manual send), tick confirmation and click `Send` -> message transmits verbatim with raw bracketed placeholder.
- **Acceptance Criteria:**
  - Resolve known safe context tokens locally in browser post-generation (`[Recipient]` -> local `contact.name`, `[Case Number]` -> `kase.number`) without ever sending resident/contractor names to Groq AI.
  - Detect unresolved AI template placeholders (`[Recipient]`, `[Your Name]`, `[Name]`, `[Block]`, `[Unit]`, `[Time]`, `[Date]`, `[Insert ...]`, `[Fill ...]`, `[Specify ...]`, etc.) without blocking ordinary square-bracketed text (e.g., `[Urgent]`, `[Block 12]`, `[2pm update]`).
  - Block sending on both frontend (clear inline error highlighting flagged tokens + disabled send while unresolved) and backend (`400` / `422` `unresolved_placeholder` on send & retry).
  - Never auto-send; keep explicit human confirmation, draft persistence, consent, and 24-hour window rules intact; cover with client and Postgres server regression tests.
- **Proposed GitHub Issue Title:** `[Category C][High] Block unresolved AI WhatsApp template placeholders on client & server and substitute known local context safely (QA-01)` *(no existing duplicate)*.

#### QA-03 — Responsive AI Suggestion Preview Layout
- **Severity / Owner / Classification:** Medium · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/caseTabs.css`, `client/src/features/cases/CaseCommsWorkspace.jsx`
- **Reproduction Steps:**
  1. Type a draft in WhatsApp composer, click `Suggest reply`, and receive a long AI suggestion.
  2. Single-line flex item inside `.comm-suggestion-preview` stretches ~2,400 px horizontally, hiding `Keep current draft` and `Review & Send`.
- **Acceptance Criteria:**
  - Wrap suggestion body text cleanly inside bounded scrollable area; wrap `.comm-colleague-row` and action buttons cleanly so `Replace draft`, `Insert suggestion`, `Keep current draft`, and `Review & Send` remain visible and accessible at desktop (`1440px`), tablet (`880px`/`894px`), and mobile (`390px`).
- **Proposed GitHub Issue Title:** `[Category C][Medium] Wrap AI suggestion preview box and keep action buttons accessible across viewports (QA-03)` *(no existing duplicate)*.

#### QA-04 — Display Authorised Case-Linked Planning Duties in Case Action Centre
- **Severity / Owner / Classification:** Medium · Categories B & C · Known limitation + misleading integration message
- **Affected Files:** `server/src/cases.js`, `client/src/features/cases/CaseTabs.jsx`, `client/src/features/cases/CaseCommsWorkspace.jsx`, `client/src/features/cases/CaseActionCentre.jsx`, `client/src/features/cases/caseStrings.js`, `client/src/pages/MemberPortal.jsx`
- **Reproduction Steps:**
  1. In `My Plan`, create or assign a duty linked to an active Category C case (`duties.case_id`).
  2. Open the case in Case Action Centre -> `Timeline & Notes` (`Linked Tasks & Dependencies (#026)`).
  3. Section shows `0` and displays `"Shared Smart Planning (/api/tasks) and Ripple Intelligence (/api/ripple) endpoints are not yet integrated."`
- **Acceptance Criteria:**
  - Reuse the existing Category B `duties.case_id` relational contract (no duplicate task storage).
  - Hydrate authorised linked planning duties (id, title, category, type, status, assignee, scheduled slot/deadline, effort progress) on `GET /api/cases` and `GET /api/cases/:id` while enforcing team and owner scope (`member` sees duties on own cases; `manager` sees duties on managed team cases).
  - Display linked planning duties and their live statuses in `TimelineTab`, provide navigation to `My Plan`, and remove raw `/api/tasks` / `/api/ripple` implementation paths from user-facing messages.
  - Verify cross-category contract via PostgreSQL integration tests.
- **Proposed GitHub Issue Title:** `[Category B/C][Medium] Surface authorised case-linked My Plan duties in Case Action Centre without raw endpoint text (QA-04)` *(no existing duplicate)*.

#### QA-06 — Responsive Case Action Centre Toolbar & `Create case` Button
- **Severity / Owner / Classification:** Medium · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/cases.css`, `client/src/features/cases/CaseActionCentre.jsx`
- **Reproduction Steps:**
  1. Open Case Action Centre at ~880 px viewport width with navigation sidebar expanded.
  2. `.case-list-panel > .panel-head` stays `nowrap` until `860px`, crushing the heading onto 1 word per line and pushing `Create case` off the right edge.
- **Acceptance Criteria:**
  - Toolbar and heading wrap cleanly inside narrow desktop/tablet viewports (`880 px` with sidebar) with zero horizontal overflow or cropped `Create case` button.
- **Proposed GitHub Issue Title:** `[Category C][Medium] Wrap Case Action Centre toolbar and prevent Create case overflow around 880px width (QA-06)` *(no existing duplicate)*.

#### QA-10 — Pre-Closure Readiness Wording Clarity
- **Severity / Owner / Classification:** Medium · Category C · Rule correct; wording misleads
- **Affected Files:** `client/src/features/cases/CaseDetails.jsx`, `client/src/features/cases/CaseTabs.jsx`, `client/src/features/cases/caseStrings.js`
- **Reproduction Steps:**
  1. Create or view an `open` / `in_progress` case with no mandatory failing checks (`readiness.ready === true`).
  2. Case header pill and overview render green `"Ready for closure"` even though stage is not `ready_for_closure`.
- **Acceptance Criteria:**
  - Keep existing closure rule logic unchanged.
  - Display neutral text (e.g. `"No closure requirements outstanding"` across all 4 languages) when `readiness.ready === true` on active stages prior to `ready_for_closure`; reserve `"Ready for closure"` strictly for cases in `ready_for_closure`.
- **Proposed GitHub Issue Title:** `[Category C][Medium] Clarify closure readiness badge wording on non-closure-ready stages without altering closure rules (QA-10)` *(no existing duplicate)*.

#### QA-12 — Safe Auto-Recovery After Transient Case API Errors
- **Severity / Owner / Classification:** Low · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/CaseActionCentre.jsx`
- **Reproduction Steps:**
  1. Experience a transient `429` or `503` on initial `GET /api/cases` load.
  2. Background polling stops permanently (`if (error) return`) until the user clicks `Try again`.
- **Acceptance Criteria:**
  - Add bounded automatic retry with backoff on safe read failures and clear the blocking error state automatically once subsequent read succeeds, while preserving manual Retry.
- **Proposed GitHub Issue Title:** `[Category C][Low] Add bounded automatic retry recovery to Case Action Centre after transient API errors (QA-12)` *(no existing duplicate)*.

#### QA-14 — Explicit Empty State When AI Identifies Zero Follow-Up Actions
- **Severity / Owner / Classification:** Low · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/CaseCommsWorkspace.jsx`, `client/src/features/cases/caseStrings.js`
- **Reproduction Steps:**
  1. Open Insights drawer on a simple acknowledgement message and click `Identify follow-ups` (`Create follow-up`).
  2. Endpoint returns `actions: []`; Insights drawer renders no feedback message.
- **Acceptance Criteria:**
  - Track whether follow-up extraction has run for the current selection and render an explicit message (e.g. `"No follow-up actions found in the selected messages."`) when `0` actions are returned.
- **Proposed GitHub Issue Title:** `[Category C][Low] Show explicit message in Insights drawer when follow-up extraction finds zero actions (QA-14)` *(no existing duplicate)*.

#### QA-17 — Record Reference-Only WhatsApp Draft Save & Discard Audit Events
- **Severity / Owner / Classification:** Low · Category C · Confirmed defect
- **Affected Files:** `server/src/caseComms.js`, `server/test/cases.test.js`
- **Reproduction Steps:**
  1. Save or discard a private WhatsApp draft on a case (`PUT` / `DELETE /api/cases/:id/whatsapp/drafts/:contactId`).
  2. Open Admin Activity Log and filter by `"WhatsApp draft saved"` -> `0` rows exist because `activity` table is never written.
- **Acceptance Criteria:**
  - Insert `case_whatsapp_draft_saved` when saving/updating a draft and `case_whatsapp_draft_discarded` when discarding an existing draft into `activity`.
  - Log reference metadata only (`{ caseId, contactType }`) and **never** store private draft body text, phone numbers, or contact names in `activity`.
- **Proposed GitHub Issue Title:** `[Category C][Low] Write de-identified case_whatsapp_draft_saved and case_whatsapp_draft_discarded events to activity log (QA-17)` *(no existing duplicate)*.

#### QA-18 — Hide Countdown & Readiness Pill on Closed (and Cancelled) Cases
- **Severity / Owner / Classification:** Low · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/CaseDetails.jsx`, `client/src/features/cases/CaseTabs.jsx`
- **Reproduction Steps:**
  1. Open a case in `closed` stage.
  2. Header still displays active deadline countdown (`Overdue by...` / `time left`) and closure readiness pill.
- **Acceptance Criteria:**
  - Hide deadline countdown and readiness pill once a case is `closed` (matching `cancelled`), displaying closed status cleanly without alarming overdue timers.
- **Proposed GitHub Issue Title:** `[Category C][Low] Hide deadline countdown and closure readiness pill on closed cases (QA-18)` *(no existing duplicate)*.

#### QA-19 — Accurate AI vs Deterministic Fallback Attribution in Case Brief
- **Severity / Owner / Classification:** Low · Category C · Misleading text
- **Affected Files:** `client/src/features/cases/CaseTabs.jsx`, `client/src/features/cases/caseStrings.js`
- **Reproduction Steps:**
  1. Generate a live Groq Case Brief (`aiSource === 'groq'`).
  2. Footer notice at bottom still reads `"Assembled by fixed templates from this case's records..."`.
- **Acceptance Criteria:**
  - Show AI-generated summary attribution notice when `brief.aiSource === 'groq'` and display the fixed-template notice only for deterministic fallback briefs.
- **Proposed GitHub Issue Title:** `[Category C][Low] Distinguish AI-generated vs deterministic fallback Case Brief notices (QA-19)` *(no existing duplicate)*.

#### QA-22 — Keyboard Focus Management Inside Communications Insights Drawer
- **Severity / Owner / Classification:** Low · Category C · Confirmed defect
- **Affected Files:** `client/src/features/cases/CaseCommsWorkspace.jsx`
- **Reproduction Steps:**
  1. Open a case's Communications tab and activate the `Insights` toolbar toggle via keyboard (`Enter`/`Space`).
  2. Focus stays on the toolbar toggle; pressing `Tab` moves to the next toolbar control rather than inside the Insights panel.
- **Acceptance Criteria:**
  - Move keyboard focus into the Insights panel when opened (panel heading or close control) and restore focus to the `Insights` toggle when dismissed (via Close button or `Escape`).
- **Proposed GitHub Issue Title:** `[Category C][Low] Move focus into Insights drawer on open and restore to trigger on close (QA-22)` *(no existing duplicate)*.

---

### 3.3 Teammate-Owned Findings (Tracked Only — Left Untouched)

| ID | Severity | Owner | Classification | Summary & Reproduction | Acceptance Criteria (for Owner) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **QA-05** | Medium | Category B | Confirmed defect | Short `< 32 px` calendar duty cards hide officer names in CSS (`planning.css`), making team duty owner invisible on brief blocks. | Keep officer name readable/accessible on compact duty cards or surface compact secondary badge/tooltip cleanly. |
| **QA-07** | Medium | Category G | Confirmed defect | Admin People table overflows (`~1,071 px` inside `879 px` viewport), clipping trailing columns horizontally. | Make Admin People table container horizontally scrollable or responsive without overflowing page bounds. |
| **QA-08** | Medium | Category B | Confirmed defect | Closing `Assign duty` dialog in `My Plan` returns focus to header `Notifications` bell instead of opener trigger. | Restore focus to the `Assign duty` button or originating slot trigger upon dialog close. |
| **QA-09** | Medium | Category B | Known limitation | `My Plan` UI strings remain mostly English under `zh`, `ms`, and `ta` locales (`2 / 26` i18n coverage). | Localise Smart Work Planning strings via `strings.js` (`en`, `zh`, `ms`, `ta`). |
| **QA-11** | Medium | Categories B & G | Scope gap | Planning duty/task mutations are not recorded in the Admin Activity Log (`activity`). | Emit de-identified duty lifecycle events into `activity` and expose filter options in `ActivityLog`. |
| **QA-15** | Low | Category B | Missing warning | Expired schedule draft still offers active `Accept schedule` without warning that source availability/time has passed. | Warn clearly when a schedule draft has expired and block or require regeneration before acceptance. |
| **QA-16** | Low | Category B | Unclear wording | Outlook card subtitle vs banner status wording differs between views (live vs not connected terminology). | Align Outlook Calendar live/disconnected status phrasing across `Overview`, `My Plan`, and `Team Calendar`. |

---

## 4. Earlier Category C Backlog Cross-Check (Phase 4)

| Backlog Item | Status Entering Week 13 PR | Resolution & Verification |
| :--- | :--- | :--- |
| **Default conversation selection (unread / recent without mid-draft switch)** | Hardened (`CaseCommsWorkspace.jsx`) | **Fixed & verified in `fix/category-c-production-readiness`:** `pickDefaultContactId` prefers unread (`unreadCount > 0` / `needs_reply`) then most recent active contact on initial selection only; never switches away during active drafting. |
| **AI suggestion controls overflow** | Overlapping `QA-03` | **Fixed & verified in `fix/category-c-production-readiness`:** Fixed container wrapping, bounded scrollable suggestion box, and responsive action button row (`caseTabs.css`); verified in Chromium at `1440px`, `880px`, and `390px`. |
| **Draft save / discard audit events** | Overlapping `QA-17` | **Fixed & verified in `fix/category-c-production-readiness`:** Emits `case_whatsapp_draft_saved` and `case_whatsapp_draft_discarded` without draft text or PII (`caseComms.js`, PG test in `whatsapp.test.js`). |
| **Responsive case tables & clipped case section tabs** | Hardened (`cases.css`, `caseTabs.css`) | **Fixed & verified in `fix/category-c-production-readiness`:** Wraps `.case-table-wrap` card rows (`<= 960px`), fixes toolbar wrap (`<= 1120px`), prevents clipped vertical/horizontal `.case-ws-nav` tab labels; verified in Chromium. |
| **Misleading `Reassign Case` actions for Team Members** | Closed (`CaseDetails.jsx`, `CaseTabs.jsx`) | **Fixed & verified in `fix/category-c-production-readiness`:** Team Members no longer see unavailable `Reassign Case` / `Request reassignment` controls while `approvalsApi` is unintegrated (`caseCrud.test.jsx`). |
| **Keyboard focus restoration after dialogs** | Covered (`CaseActionCentre.jsx`) | **Fixed & verified in `fix/category-c-production-readiness`:** Case Action Centre dialogs (`Create`, `Edit`, `Stage`, `Archive`, `Created`, `Unmatched`) and Insights drawer restore focus cleanly to trigger controls (`caseCrud.test.jsx`, `responsive-layout.mjs`). |
| **Earlier unexpected-send investigation** | **Resolved prior to Week 13** | Confirmed human clicked `Send`; not an auto-send defect. Manual confirmation & placeholder protection (`QA-01`) remain mandatory. |
