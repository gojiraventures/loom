# Admin visual review and next implementation pass

22 December 2026 · Production review against GitHub main `d354de0` · Proposed work

## Start with the screens where decisions get lost

Keep the teal sidebar, light workspace, Inter typography and current routes. The largest remaining usability cost is finding the right record, understanding what is pending, then returning to the same place. Start with Profiles and Investigations. Use those two screens to establish the row and detail layouts before applying them elsewhere.

I inspected the signed-in production console in Chrome, measured rendered workspaces at 1366 × 844 and 390 × 844 CSS pixels, and checked the relevant components in `unraveled/src/app/admin`. I also checked screenshots of Investigations on desktop and Profiles, Promo codes, Citation issues and article detail on mobile. Measurements are snapshots of the loaded records. A tall list alone is not a defect. The concern is what happens to names, actions and navigation when the list narrows. Counts below describe the sample, not permanent product limits.

## Release 1 — Fix four mobile layouts

### [Profiles](https://www.unraveledtruth.com/admin/library/people) · knowledge/page.tsx

The loaded list grew from 3,701 to 35,592 pixels tall and exceeded the mobile workspace by 33 pixels. A phone screenshot showed a name wrapping one character per line and filters breaking mid-word. Both people and institutions put a fixed type label and a nonshrinking group of counts and controls beside a flexible name and bio. Enrichment review separately reserves 280 pixels for its queue.

- Desktop row order should be name and type, review state, linked articles, relationships, then a specific action such as Review changes. Put the bio, flags and history in expandable detail. Keep essential flags visible beside the name.
- On phones give the name a full line, followed by state and counts. Put actions below. Let long names wrap normally. Open enrichment details as a full-width view with Back to profiles, preserving query, selected row and scroll.
- Test a long institution name, missing bio, multiple flags, zero links and a failed save. At 320 and 390 pixels the name, state and action must remain readable without lateral scrolling. A failed save keeps edits and focus.

### [Investigations](https://www.unraveledtruth.com/admin/research/projects) · studio/page.tsx and studio/Investigation.tsx

The board showed 4 needing review alongside 23 items under Needs you. The former counts a board column. The latter also includes profile decisions, failures and stalled work. On desktop the list was 13,955 pixels tall. On mobile the workspace overflowed by 39 pixels and the board had another 1,164 pixels of internal horizontal travel. A fixed 224-pixel action label competes with the truncated title, age and Open link. Bright teal approval text is hard to read against white.

- Put a compact task list first. Label the two units explicitly as investigations awaiting approval and actions across investigations. Break actions down by approval, profile review, failed step and stalled run. Provide a filter for each nonempty group. Show ten actions initially with a visible total and paging.
- Make the topic the first line. Put action, age and a descriptive link below. Use Review 6 profiles when opening a review screen. Reserve Approve for the actual decision. Keep Search history and Start investigation accessible above the list.
- On mobile replace the multi-column board with a status selector and one list. On desktop retain the board as a secondary view. Preserve selection through refresh, drawer close and browser Back.
- Test the same fixture with four approvals and nineteen other tasks. Both totals must reconcile. A keyboard user can open the oldest task, inspect its full title and return to that row. A failed job must show the reason and any retry cost before a retry.

### [Citation issues](https://www.unraveledtruth.com/admin/editorial/citations) · _components/CommandCenterView.tsx

The queue showed 1–50 of 3,887 open issues. At phone width it was 29,647 pixels tall and 96 pixels wider than its container. Some fieldsets extended past the right edge. The heading also combines Today, Command Center and a second Citation issues label.

- Start with fieldset minimum width, wrapping on long references and flexible controls. Confirm the elements actually fit before considering clipping. Use one breadcrumb. Display the article, issue type and first two lines of the claim with a clearly labelled Show evidence control. Keep full evidence available before a decision.
- Give search the full first row. Collapse secondary filters behind a button showing the number applied. Keep selection count, page position and clear-selection action visible during triage. Make cross-page selection scope explicit.
- Test a long unbroken URL, multi-paragraph claim, page two and a failed decision. The claim, reason, selection and count must survive the failure. A successful retry removes exactly one open item.

### [Promo codes](https://www.unraveledtruth.com/admin/growth/promotions) · PromoCodesTab.tsx

The seven-column grid exceeded the phone workspace by 268 pixels. Description ran vertically one letter at a time, the duration field was clipped and right-hand controls were outside the viewport.

- Keep the table on wide screens. Switch to a labelled record on narrow screens with code and status first, usage and expiry underneath, then description and management actions. Stack duration and date inputs. Keep disable actions separate from copying a code.
- Check long descriptions, unlimited uses, no expiry and expired codes. All fields and controls must be visible at 320 pixels without truncating values or exposing an active code in test screenshots.

## Release 2 — Make editorial state understandable

### [All articles](https://www.unraveledtruth.com/admin/editorial/articles) · dossiers/page.tsx

The page says All articles, Content and 44 dossiers. The list occupied 8,389 pixels on mobile. The Needs review filter displays a sum of enhancement batches but returns article rows. Two batches on one article can therefore look like two articles.

- Use one heading and one count line. Add title or slug search. Keep publication status, review status and sort separate. Replace repeated synthesis, slug, question and overview checkmarks with the first missing item and an expandable checklist.
- Count distinct matching articles on the filter. Show batch totals inside the review view. With three batches across two articles, expect two rows and three batches. Restore the search, status, page and focus after opening a row and going Back.

### Article detail · dossiers/[topic]/page.tsx

At 390 pixels the step rail used about 270 pixels above the title and required 212 pixels of sideways scrolling. On a draft, People & groups said Complete with three unpublished drafts beneath it. The step rail, preparation tiles and publishing checklist repeat related information. The visual treatment implies that finishing a review and publishing its results are the same event.

- Keep one compact step navigator and a single current task. Show the article title, publication state, revision and one primary action. Move history into a disclosure. Use a step selector on phones. Keep required blockers above recommendations.
- Use “Review finished · 3 drafts unpublished” when applicable. For missing data show “Check unavailable” with Retry. Show “No linked investigation” separately. Keep existing publishing rules intact.
- Test published and draft articles, stale revision, missing hero, unavailable profiles and a deep link to people review. The selected step must survive delayed loads. No failed check can display a completion mark.

### [Editorial checks](https://www.unraveledtruth.com/admin/editorial/checks) · EditorialTab.tsx

The screen repeats Editorial checks and Editorial Review, followed by an uppercase taxonomy. Start with the article, severity and passage. Show original and suggested text side by side on desktop and stacked on phones. Keep evidence and rationale beside Apply and Dismiss. After a decision advance to the next unresolved flag. On failure preserve the passage, draft and visible count. Verify a revision conflict cannot silently overwrite a newer edit.

## Release 3 — Carry context through distribution

| Screen | Observed friction | Build and verify |
| --- | --- | --- |
| [Social content](https://www.unraveledtruth.com/admin/distribution/content) | A six-stage horizontal board mixes design progress and publication state. With no topic in the URL the first published article is selected. | Show the selected title above a searchable article picker. Keep the topic and post in the URL. Offer a compact list grouped by delivery state with design and QA in separate columns. On phones show one state at a time. A direct post link must open the correct preview after refresh. |
| [Generate & QA](https://www.unraveledtruth.com/admin/distribution/generate) | The subtitle promises scheduling while scheduling is available on Social content. | Group generation, QA findings and the handoff to preview in reading order. Keep the same article selected. Show the blocking issue next to disabled actions. Test a failed check, edited copy and a passing result. Passing QA must leave approval explicit. |
| [Calendar](https://www.unraveledtruth.com/admin/distribution/calendar) | An empty December showed 118 dated posts in the all-time strip. Scope labels exist but the larger summary competes with the selected month. | Put month, Eastern time, platform and monthly scheduled/published counts together. Collapse all-time totals. Offer a jump to the nearest populated month. Default to agenda on phones. Verify two posts on one date, month boundaries and an unavailable fetch. |
| [Engagement](https://www.unraveledtruth.com/admin/distribution/engagement) | The empty screen leads with three zero counters and keyboard instructions. | Put the current queue, last successful fetch and next action first. Put shortcuts in Help with visible touch equivalents. Test an empty queue, failed fetch and a reply draft that survives a failed send. |
| [Performance](https://www.unraveledtruth.com/admin/distribution/performance) | Performance, Engagement analytics and Intelligence Loop compete for the heading. | Use Performance and one date-range control. Separate observed results from recycling suggestions. Show comparison dates and data coverage. Missing analytics must remain distinct from zero engagement. |

Use test accounts or mocked delivery responses. Simulate a failed second thread segment and verify the first is never replayed. Verify that the preview and scheduled payload match before enabling a send. No live posting is needed for this review.

## Release 4 — Complete the secondary tools

- **Media library** — 1,251 matching records in the sample. Keep applied filters, matching total and current range together. Prioritize thumbnail, article, rights and placement. Show attribution and source in detail. Return from a no-license record to the same filtered page.
- **Analytics** — the sampled 30 links and controls were under 30 pixels tall on mobile. Give ranked article links a full tappable row. Separate account totals from time-bounded activity. Show the date range by each trend.
- **Maintenance and Service health** — link between coverage, external dependencies and failed jobs with the selected problem intact. Lead with affected services and last successful check. Keep bulk repair actions in a separate section with scope and confirmation. Test stale data and partial outages.
- **Agents** — the sample listed 69 agents across five layers. Add name search beside layer filters and put model identifiers and configuration in expandable details. A search must retain the selected layer and disclose the matching count.
- **Submissions and Feedback** — use a shared inbox row with source, age, state and next action. Keep the selected filter in empty-state copy. Remove the extra Back to Admin link where the breadcrumb already goes to Today. Both sampled inboxes were empty, so inspect populated and failed states using fixtures.
- **Jobs and Entity review** — both repeat the old Command Center label below the Today breadcrumb. Remove the second path in `_components/CommandCenterView.tsx`. Show the selected queue, scoped totals and age. Replace terse repeated links with actions tied to the record. Verify a job deep link and a failed entity save.
- **Relationships and Graph review** — Relationships describes private decisions. The standalone Graph review page handles evidence and direction for proposed edges. Keep these effects distinct. Give Graph review the shared shell, an explicit route from Relationships and a clear statement of who can see each decision. Confirm direction and evidence before approval. Leave graph logic unchanged.
- **Today and Topic leads** — retain the new layouts. Clarify Refresh versus Refresh audit with separate timestamps. When there are no new pitches, surface pending connections with a direct link and a scoped count. Never trigger a scan to populate an empty screen automatically.

## Implementation and review checklist

1. Start from current GitHub main. Preserve concurrent publishing and research changes. Capture sanitized reference screenshots and fixed test data before changing layout. Ship the four mobile fixes in separate reviewable commits, starting with Profiles, then Investigations, Citation issues and Promo codes.
2. Use shared patterns in `console.css` and `_components`. Keep a single page heading, a 14–16 pixel reading size, 12–13 pixel metadata, sentence-case labels, dark teal actions and text plus icons for status. Aim for 44-pixel touch targets. Use a smaller border and spacing scale for adjacent rows than for independent sections. Avoid global overrides that change the public site.
3. Measure at 320, 390, 768, 1024 and 1366 pixels in Chromium and WebKit. Check the workspace and nested panels separately. Require zero unintended horizontal travel, readable names, full controls and no character-by-character labels. Inspect 200% zoom, keyboard order, visible focus, Escape and focus return. Include a real phone check before declaring mobile work complete.
4. Compare the same task before and after each release. From Today, open an issue, inspect evidence, return and recover the originating filter and position. From an investigation, identify the next decision, open the corresponding article step and return. From an article, find the correct post and verify its date and delivery state. Record missed actions and lost context alongside screenshots.
5. Run type checks, unit tests and component tests, then verify the deployed commit and affected routes. Exercise destructive, paid and publishing paths only with controlled fixtures. No production mutations were tested in this review.

This is a visual and interaction plan. The visual samples cover initial loaded states, with some empty queues. Full keyboard, contrast, performance, device and mutation tests remain implementation work.
