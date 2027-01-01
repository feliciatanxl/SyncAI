# Phase 3C.4.1 — Smart Planning and Task Intelligence UI polish

## Audit and decisions

| Area | Observed inconsistency | Refinement |
| --- | --- | --- |
| Calendar cards and overflow | Timed cards, travel blocks and overflow rows used different accent widths and padding. | Consistent 3px accent, 8px corners, compact internal padding with extra breathing room for tall blocks, equal overlap row padding. Event dimensions and positioning are retained. |
| Header and toolbar | Mixed sizes between primary, secondary, segmented and icon actions. | Standard 36px labelled controls and 8px corners while compact segmented navigation remains appropriate for the calendar. |
| Assign Duty, Add to My Plan, manager approval and preferences | Pill-shaped inputs and buttons contrasted with rectangular selectors and textareas. Dialogs repeated separate layout rules. | Standard 40px inputs, rounded rectangles, shared dialog title/content/footer grid, responsive widths and fixed action footer. |
| Draft review, duty details and progress | Different title and action alignment, compact metric and recommendation cards. | Shared dialog frame, consistent padding and typography, wrapped footer actions and readable review cards. |
| Email task details and AI recommendations | Different card radii, field heights and label spacing. | Equal card space and aligned controls, visible missing information, consistent disclosure and footer. |
| My Microsoft To Do and manager requests | Due date and status positions varied, rows had uneven gutters. | Aligned title, date and status columns, wrapping mobile layout, consistent row padding, hover and keyboard focus treatment. |
| Unscheduled Tasks | Compact drawer cards had tighter spacing and smaller corner radius. | Consistent row padding, metadata hierarchy and corner radii, while the drawer remains collapsed on load. |

## Shared stylesheet

The feature-scoped stylesheet at client/src/styles/planning-task-ui.css declares 4/8/12/16/24/32px spacing, radius targets of 8/12/16px, 36px buttons and 40px inputs, 16px content-card padding and responsive dialog padding up to 24px. Colours, font sizes, weights, shadow, disabled states and primary/secondary appearances continue to use Fluent UI theme tokens. Selectors apply only to explicitly named planning and task intelligence containers and portaled surfaces. The shared site theme and other modules need no changes.

Calendar events continue to use the original category/status pastel palette. A 3px accent and adaptive inner padding keep short events selectable and preserve their duration. Large events use equal 6px inner padding where available. The overlap indicator retains reserved space and existing accessible interaction.

## Verification evidence

Synthetic screenshots from the identical fixtures are in .cache/syncai-design-polish. Each before/after pair includes the dense Work Week, short and long events, overlap, backlog, task list, AI recommendations, import review, manager review, draft review, preferences and mobile layouts. Additional after screenshots cover compact/spacious density, short-event details, Assign Duty, and a zoom-equivalent CSS viewport.

Measured 21 distinct event geometries before and after; the observed heights and top positions match. Browser checks covered 1440px, 1024px, 768px and 390px widths with no page or calendar toolbar horizontal overflow, keyboard Tab focus, short event selection, compact/spacious density and 125% zoom-equivalent reflow at 819px. Task review, AI-assisted and manual submission, manager approval and mobile dialogs were checked in the synthetic browser. Regression tests cover the real backend import, permissions, acceptance, duplicate prevention and progress workflow against isolated local PostgreSQL.

The synthetic-only browser control labelled Switch test account belongs to the ignored fixture harness. Production bundle inspection found no test-account switch or synthetic-token markers. Existing browser ResizeObserver diagnostics occurred in both baseline and polished captures; they did not prevent the checked interactions.

## Scope

Presentation changes are restricted to planning-task-ui.css, planning.css, MicrosoftToDo.css, MicrosoftToDo.jsx and MicrosoftTaskDetails.jsx. No scheduling, AI, import, manager approval, Graph, Case Action Centre or database implementation changes were introduced in this phase.

## Regression outcomes

Frontend default configuration: 191 passed, two pre-existing Category C workflows exceeded the 5-second timeout. The same suite passed all 193 tests with a 15-second timeout and two workers. The familiar jsdom/Tabster NodeFilter diagnostic was reported. Backend isolated PostgreSQL suite: 139 passed. Lint and final production build passed with existing warnings. The final product bundle contains no synthetic-account-switch markers.

## Final refinement (same phase)

The former Comfortable slot height (44px) is now the sole calendar scale. The density dropdown, component state, local-storage reads/writes and density-specific presentation rules were removed; legacy saved preferences are ignored. Navigation, scope and view controls form the left group, and fullscreen, filters and more options form the right group. The mobile toolbar reflows into compact rows.

Timed event cards use adaptive container-query spacing: short events prioritise a single title line and time where width permits, medium cards show time separately, and taller cards have greater inner padding and room for metadata. The outer event dimensions remain tied to FullCalendar time geometry. Short tasks remain keyboard-selectable and overlap popovers remain available. Planning textareas use bounded content sizing, retaining the ability to scroll or manually resize when a description is unusually long. Scrollbars are scoped and respect forced-colour mode.

The read-only isolated pilot database check confirmed the imported damaged handrail assignment has a 45-minute estimate, field-visit type and a configured travel buffer of 20 minutes. Its one accepted entry has zero linked travel minutes because the existing scheduler reserves travel only between field visits at different or unknown locations. The existing PostgreSQL email-import regression test now also asserts 20 minutes of travel in the two-location scenario, exactly 20 minutes deducted from remaining capacity and a persisted accepted travel block. The review and backlog show the configured buffer separately from the work estimate.

Final screenshot evidence is stored under .cache/syncai-final-refine. The handrail screenshots replay the sanitized stored pilot record; the database check itself was read-only. No scheduling business logic or database migration was changed.

Final verification: 193 frontend tests passed with an extended timeout (192 passed and one existing Category C workflow timed out at the default five seconds); 139 backend tests passed. Lint and final production build passed with existing warnings. Browser checks passed at 320, 390, 768, 1024 and 1440px, including keyboard short-event selection, overlap, legacy density preference and textarea growth from 64px to 192px. Production bundle inspection found no obsolete density selector or storage key.


## AI-specific visual polish (same phase)

The AI Task Intelligence section now uses the normal Fluent neutral surface, without a surrounding blue panel. Shared scoped AI accent and warning tokens mix into theme-neutral colours so light and dark themes retain readable text. Lavender sparkle indicators and recommendation icons identify AI content; amber-tinted missing-information panels and warning indicators highlight operational concerns. Analyse again and the other AI review actions use secondary outlined buttons; Add to My Plan, manager approval and schedule acceptance retain their existing primary action styling.

Editable recommendation cards remain two-column where space permits, with aligned labels, values and equal padding. Collapsed suggested steps, concerns and reasoning use simple divider rows. Smart Planning duty review and draft insights use the same accent and warning treatment. These changes are presentation-only; provider requests, eligibility, fields, approvals, source verification and scheduling remain unchanged.

Synthetic review screenshots are under .cache/syncai-ai-polish, including desktop and mobile email intelligence, duty review and draft insights. The reviewed task import, manual import and manager queue browser scenarios passed. Manager recommendation selections start unchecked.

AI styling regression results: 193 frontend tests passed with the 15-second timeout and two workers (191 passed and two existing Category C workflows exceeded the default timeout). All 139 backend tests passed against isolated local PostgreSQL. Lint and build passed with the existing warnings. Desktop and mobile email intelligence, flexible-duty AI review, draft insights, unselected approvals, import and manual review browser checks passed.

