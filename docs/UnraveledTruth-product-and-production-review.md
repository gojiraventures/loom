# UnraveledTruth | Product, operations and media review

15 December 2026 · Working tree and public-site review

## The decision

Keep the research engine. Redesign the path from a question to an answer a reader can check. Rebuild the admin experience around the decisions an editor must make along that path. Pilot one recurring video series before expanding the production infrastructure.

The most compelling product here is the moment a reader changes their mind about a piece of evidence. Two traditions can share a striking detail. Finding out that one source may depend on the other changes how much that detail counts. The site, a social card and a film can each deliver that experience at a different depth.

### How to read this review

I inspected the current source, including local work in progress, product and brand materials, the documentary proposal, the live signed-out homepage at desktop and narrow browser widths, and the public flood report's heading structure. Chrome constrained the narrow window to 500px. Admin and member findings are based on code paths. I did not run a signed-in usability test, spend generation credits, publish anything, inspect private analytics or evaluate a representative set of final exported media. The friction estimates are hypotheses. The observed code paths and browser measurements provide starting points for testing them.

## 1 · What the project is building

UnraveledTruth combines a publication, a research archive and a production desk. It investigates contested claims across traditions, texts, history and physical evidence. It uses specialist research, comparison, adversarial review, synthesis and quality checks to produce readable reports. People and institutions connect those reports over time. Independent membership funds deeper exploration and gives the audience a voice in the next investigation. Creator distribution and documentary production can extend that work beyond the site.

The strongest strategic choice is letting the reader inspect competing explanations. The biggest editorial risk is implying that two explanations have equal support because each gets equal space. Give each its strongest argument, then describe the quality, independence and limits of the evidence separately. A score for convergence is easy to mistake for a probability that an event happened.

| Layer | Where it lives | Assessment |
|---|---|---|
| Product and editorial direction | docs, including the v10 strategy set, brand guide, research examples, graph prototypes and documentary v2 | Ambitious and unusually well documented. Add a one-page index separating shipped, experimental and proposed features. Keep prototypes out of the current specification. |
| Reading and discovery | unraveled/src/app, components/topic, graph, interactive, viz | Reports are the natural entry point. People, institutions, places and links become valuable in context. Make them paths out of a report. |
| Research | src/lib/research, including agents, raci, jobs, llm, scoring, integrity, qa, storage | Good separation of specialist responsibilities. Give each published claim a traceable path back to sources and an accountable reviewer. Keep operational details out of reader copy. |
| Data and operations | unraveled/supabase, src/app/api, vercel.json, scripts | Scheduled processing, repair scripts and service integrations allow substantial automation. Document which actions are safe to replay and how to tell whether a job is still running. |
| Editorial control | src/app/admin and api/admin | Capability is broad. Route ownership and status meanings diverge across screens. This is the main usability debt. |
| Production and reach | lib/media, lib/social, lib/external, social API and cron routes | Static rendering and distribution have a significant head start. Documentary v2 is a design proposal. I found no complete scene-to-final-film pipeline in the app. |

**Repository changes.** Add a root map with the app working directory, authoritative migration location, job lifecycle, test commands and operating guide. Explain the top-level supabase directory alongside the nested project. Replace the generic onboarding path with one worked example from research session to published revision. Keep one glossary for topic, report, dossier, finding, claim, source, entity, campaign and piece. Use stable IDs internally and slugs for public URLs. Avoid a mass rename of stored data.

Four admin pages alone contain 7,387 lines in this checkout. Extract shared navigation, status rules, data loading and action handling first. Split each large page by task as it changes. Keep the existing routes and jobs working behind the new screens until their replacements pass workflow tests. A new framework would leave the main usability problems intact.

## 2 · Public experience

### First visit

The dark editorial palette, Newsreader headlines, Plex typography and gold/teal accents suit a serious publication. The visual hierarchy weakens when too many facts use tiny, tracked uppercase type. On the live homepage I counted 34 visible spans smaller than 11px at 1,388px width. Treat that as a readability warning, not a formal accessibility result.

The first report link began about 736px down the desktop page. At 500px wide it began around 632px and the next report around 1,682px. The page measured 519px across in that narrow window. The Locations button extended beyond the viewport. The local hero video is about 4.2 MB and removes its section after playback. That can move the page while someone starts reading.

**Proposed first screen**

> UnraveledTruth     Reports     Explore     Method     Search     Sign in
>
> **Why do distant cultures tell similar flood stories?**
>
> Compare two accounts, see where they overlap, and check whether they were independent.
>
> **Read the short answer**     Compare the sources
>
> Featured investigation · Updated [date] · [verified source count]

Use whichever live report makes the best invitation. Put the brand proposition in one supporting line. Keep a stable image area with optional playback, a poster and a reduced-motion path. Show the next two questions immediately below. Move the long method demonstration, full graph pitch and membership detail down or onto dedicated pages. Wrap the dossier tabs or constrain scrolling to the tab strip. Verify at 320, 390, 768 and 1440px, with keyboard navigation and 200% zoom.

### Trust and discoverability come first

* In src/app/page.tsx the featured source count can depend on the number of published reports. Another line prints 47, continents are fixed and open questions prints 8. Replace these with published-revision queries. Hide unknown values. Test a report with zero sources, one with duplicates and one without a comparable score. Reuse the same counts in cards, reports and exports.
* The homepage and Reports route declare noindex and nofollow. I confirmed that directive on the live homepage. The root layout otherwise permits indexing. Confirm whether this is a launch hold. If public acquisition is intended, remove the overrides, verify rendered metadata, canonical URLs and sitemap, and check actual indexing in Search Console. Keep drafts and private previews excluded.
* The homepage says “Every suppression has a name.” That assumes intent before the evidence is presented. Try “Who recorded the account, who challenged it, and what survives?” Distinguish an association from responsibility in every graph edge and biography.
* The homepage graph preview uses hand-drawn example geometry. Label illustrative relationships or populate a small, verified subgraph. Every edge should explain the relationship, date, source and uncertainty.

### Navigation and discovery

| Journey | Current friction | Change |
|---|---|---|
| Browse reports | Sorting is useful, but a visitor may know only a question or region. | Add search within reports, subject and region filters, plus three curated starting paths. Preserve filters and scroll on return. Show a one-sentence finding on each card. |
| Find a dossier | Dossiers leads to /people while the admin calls a report a dossier. | Use Reports consistently for investigations. Put People, Institutions, Places and Relationships under Explore. Give each type a distinct result label. |
| Search | A matching name alone gives little reason to open a result. | Show the matching passage, type, related report and access level. Provide alternate spellings and a route to suggest a missing topic. |
| Explore relationships | Anonymous visitors to /explore redirect to Join. Registered nonmembers go to Upgrade. | Offer a small interactive example with a text list alternative. Let visitors inspect one sourced link before asking for membership. Preserve the selected node through sign-in. |
| Vote | Top-level prominence overstates how often a new reader can use it. Free users can browse the queue. | Move it under Community or account navigation. Show the last winning question, its progress and the resulting report. |
| Return | There are several competing actions across signup, membership, feedback and sharing. | End each report with one related question and a follow-this-investigation option. Send a useful update when evidence changes. |

### The report should be the best page on the site

Preserve Overview and Deep Dive. The flood overview already gives readers specific findings and competing cases. Make the first minute rewarding even for someone arriving from a phone video.

1. Lead with the question, a two-sentence answer and the strongest limitation. State why the question matters.
2. Show three findings. Under each, offer “See the source” and “What could explain this?” Open the relevant passage in place, with edition, date, locator and translation context. Preserve the reading position.
3. Compare the arguments against the same evidence. End with “What would change this assessment?” Include the strongest disconfirming observation.
4. Explain the score beside the number. Provide the comparison set, independence assumptions and links to the method. Suppress inapplicable scores. Avoid interpreting convergence as confidence in a historical event.
5. In Deep Dive, remove repetition when Quick Brief falls back to the same executive summary shown again later. Keep a compact section navigator, audio transcript, shareable finding links and a return path to the same finding in Overview.
6. Sign the report with a reviewer, publication and revision dates, AI contribution, corrections link and change history. Distinguish sourced evidence, inference and illustration. Let a reader flag a specific sentence.

**Membership.** Join advertises $8 monthly or $80 annually, free reports and three source previews. Upgrade mentions deep reports as a paid benefit. The report route gates the full bibliography and graph. I found a save-for-later promise on Join without a corresponding reader control in the reviewed app. Audit every benefit using anonymous, free and paid accounts. Use one entitlement table to drive marketing and controls. Remove unfulfilled promises. Keep enough evidence public to verify central claims. Sell time-saving tools such as complete collections, saved paths, exports and alerts once shipped. Show the exact benefit and return destination at each gate.

**Accessibility and quality checks.** Use 16–18px reading text and 13–14px meaningful metadata as starting points. Check both themes for contrast, visible focus, clear active states, keyboard-operable popovers, Escape and focus return. Test graph content without color, dragging or hover. Reserve image dimensions and load heavy interactive modules on demand. Measure real layout shifts, loading and interaction latency before claiming a performance improvement.

## 3 · Admin overhaul

**The main problem is losing context.** The system knows the session, report, pending decision and distribution piece, yet often asks the operator to find them again. A typical editor has to remember which tool owns the next action. The right unit of work is an investigation and its current revision. Global queues should open the same editor at the exact issue.

### Capability and usability inventory

| Area | Valuable capabilities already present | What gets in the way and what to do |
|---|---|---|
| Command Center | Sessions, approvals, health, citation issues, replies, approved posts and backlog | Some cards link to broad destinations. Failed requests can become empty lists or zero counts with a fresh timestamp. Show unavailable, last successful sync and retry per section. Rank actual decisions by consequence and age. |
| Discovery / Thread | Scans, enrichment, relationship suggestions, review, leads and launch | A user must interpret scan tiers and providers. Lead with the proposed relationship, evidence, novelty and affected reports. Keep scan controls under diagnostics. |
| Studio | Research launch, board, phase detail, approval preview, queue and manual processing | A phase is useful for monitoring but insufficient for deciding. Give each stalled run an explanation, elapsed time, latest successful step, cost so far and a safe recovery action. Keep manual tick controls away from routine approvals. |
| Report list and Workshop | Research, overview, media, entities, publish, editorial, audio, social and settings, with step indications | Nine tabs mix creation, review, release and promotion. Editorial is locked until live in the step model. An existing hero marks media done and any social piece marks social done. Separate asset existence, review, release and delivery. |
| Editorial and Content Health | Review flags, suggested fixes, coverage reporting, audits, run status and citation dismissal | Split work by urgency. A broken central citation belongs in the report editor. A missing optional field belongs in maintenance. Show original, proposal, supporting passage and rendered result side by side. Record dismissal reasons. |
| Knowledge Hub | People and institution records, stale or draft filters, AI enrichment, diffs, review and wishlist | Keep the diff pattern. Add duplicate detection, source provenance and a count of affected reports before applying global changes. Show when an edit only changes this report. Provide an explicit path for location maintenance. |
| Media Library and Workshop media | Curated and discovered links, approval, URL checks, hero generation, upload, crop and placement | “Media” means both external references and owned artwork. Separate Sources from Production assets. Quarantine dead links for recheck before deletion. Track rights, credit, expiry, crops and usage. |
| Distribution Desk | Generate, queue, validation, design selection, calendar, replies, performance and promotions | View one campaign across platforms. Show the actual final caption, image order, account, local time, provider and delivery receipt. Pin failed or partial sends. Consolidate duplicate promo access. |
| Inbox and feedback | Reader submissions, triage, notes and moderation | Open the referenced report and passage beside the message. Convert a credible correction into a tracked issue. Keep moderation actions distinct from editorial decisions. |
| Analytics and membership | Signups, subscription counts, ratings, votes, feedback, article data and promo codes | Counts describe activity. Connect a campaign to reading, return visits and membership. Add redemption and retention cohorts before using discounts to drive growth. |
| Agents and services | Agent definitions, traits, local model status and provider health | Route technical warnings to Operations. Show editors the affected task, viable fallback and cost implication. Keep provider details available on demand. |

### Four defects to fix before restyling

1. **Navigation loses the destination.** In src/app/admin/studio/page.tsx around lines 112–148, Content Health, Editorial, Replies, Performance and others point to /admin. AdminSidebar renders ordinary anchors. The admin root initializes to Command Center. Distribution also initializes its local view to social. Create one shared navigation definition and give every view a URL. Test every link from every screen, including reload and Back.
2. **Unknown can look like zero.** In admin/_components/CommandCenterView.tsx around lines 201–237, failed calls can resolve to null and become empty results. Keep successful data visible with an age badge. Never show “all clear” when a dependency failed.
3. **Review and readiness disagree.** Workshop computeSteps around lines 202–234 places editorial after publishing. The publication API already has quality and self-reference checks. Preserve those. Add editorial review to the draft path and keep post-release audits separate. Tie approvals to the exact source and copy revision. Changing a central claim must invalidate dependent approvals.
4. **The approved creative can differ from delivery.** Direct X publishing and scheduled posting can continue without an image after upload failure. Direct publishing checks already-published and partial threads but lacks an explicit approved-only check in the reviewed handler. Enforce eligible states on the server, preserve partial-thread recovery, and hold an image-dependent post until the image succeeds or an editor approves a separate text-only version. Reconcile provider receipts before retrying.

### Proposed navigation

| Destination | Default work |
|---|---|
| Today | Decisions, blocked work, due releases, then background activity |
| Investigations | Leads, backlog, active research, drafts, published reports and revisions |
| Library | Sources, people, institutions, places, relationships and production assets |
| Campaigns | Creative review, calendar, delivery failures, replies and results |
| Audience | Feedback, corrections, votes, membership, promotions and retention |
| Operations | Scheduled jobs, provider status, costs, agent configuration and audit history |

Keep global search and recent investigations available everywhere. Let the same underlying task appear in Today and its investigation. Completing it in either place updates both. Use one canonical destination for each task.

**Example Today screen** · Illustrative data

| Priority | Investigation | Decision | Action |
|---|---|---|---|
| Public correction | Flood accounts | A cited passage no longer resolves | Inspect passage |
| Due today | Giants | Selected image failed to upload | Retry image |
| Waiting on you | Enoch | Research scope expanded beyond estimate | Compare scope |
| Ready | Rome | Copy and citations reviewed | Preview release |

**Example investigation screen**

> Flood accounts / Revision 7 / Draft · Saved 10:42
>
> **One finding needs a source decision**     Review finding
>
> Evidence → Story → Review → Release     |     Campaigns · History
>
> Left pane — findings and status  
> Main pane — selected paragraph and proposed edit  
> Right pane — original passage, source details and reviewer notes  
> Footer — Save draft · Request changes · Approve finding and open next

On smaller screens, replace the fixed 13rem sidebar with a drawer and show one pane at a time. Keep a sticky title and decision action. Use a list by default for high-volume work, with the board as an optional view. Make status readable in words. Use 14–16px controls and reserve compact type for secondary references. The current layout forces light mode and Inter. Keep Inter if it improves scanning, allow a preference and check all status colors in both themes.

### Interaction rules that make daily work easier

* A return link restores the originating filter, sort, selected row and scroll. A copied link opens the same report, revision and finding. Opening a provider log never discards an edit.
* Display draft save state, conflict warnings and version history. Background polling must never overwrite unsaved fields. Preview desktop and phone layouts as anonymous, free or paid readers.
* Separate research execution, editorial readiness, public visibility and channel delivery. A report can be live while its next revision is in review and its Instagram post has failed.
* Show blocking issues first, warnings second and optional improvements collapsed. A blocker includes the reason, the affected passage and one action. Put expensive regeneration behind a scope and cost preview. Preserve accepted work when retrying.
* Bulk actions should start with reversible work such as assignment and tagging. Preview counts and exclusions. Keep individual signoff for disputed claims, rights exceptions and publication.
* Store who approved what, when and against which revision. Provide a clear rollback path for site content. For external posts, distinguish a requested deletion from a confirmed removal.

### Acceptance tests for the overhaul

Observe the operator doing these tasks on the current system first. Record time, wrong turns, repeated searches, lost edits and whether the operator can explain what happened. Repeat on the prototype with the same tasks.

| Task | Proposed pass condition |
|---|---|
| Open a flagged citation from Today | One selection opens the exact passage and evidence. Back restores the queue. |
| Refresh midway through review | Same tab, finding and saved draft return. A failed fetch is distinguishable from an empty queue. |
| Release a revised report | The operator can explain every blocker, preview the change and identify the live revision. |
| Recover a failed illustrated thread | No duplicate posts, missing required media or repeated completed steps. |
| Schedule an approved campaign | One review screen shows the final output and time for every channel. Every send has an independently visible outcome. |

Initial targets are zero lost edits, zero accidental sends and a 50% reduction in median time from opening a task to making the decision. These are design goals pending a baseline.

## 4 · Static social production

The existing generator creates X threads and standalone posts, Instagram carousels and quote cards, and Facebook summaries, prompts, spotlights and links. There is an art director, design variants, QA and repair, Satori/Sharp rendering, scheduling, X delivery, Buffer handling for Instagram and Facebook, reply workflows and metrics. The generator can use historical engagement. A Stories canvas and references to reels_script in an art prompt do not establish finished video production.

**Change the first editorial decision.** Before generating a batch, ask which single observation a reader will want to show someone else. Require a supporting citation, a plausible alternative explanation and a destination finding. Generate three concepts as small previews. Approve one before rendering all sizes. Spend on new artwork only when it clarifies the idea.

| Recurring series | Visual treatment | Reader payoff |
|---|---|---|
| Same Detail, Different Story | Two verified passages with matching phrases highlighted in sequence | See a similarity and the precise point where it breaks |
| Follow the Source | A document crop, date and chain of attribution | Discover how a widely repeated claim acquired authority |
| What Would Change Our Minds? | One object or map, a question and a missing piece of evidence | Learn what would settle a disputed point |
| The Connection | Two named nodes and one documented relationship | Understand a link without deciphering the full graph |

### Art direction and quality control

* Keep Newsreader, Plex, warm paper, charcoal, restrained gold and teal. The brand source uses #C8956C and #6AADAD while social templates use #C9A66B and #2A5C5E. Decide which differences are intentional and share a versioned palette. Package licensed fonts locally for consistent renders.
* Start with a legible artifact, map, diagram or comparison. Use a single focal point, a short headline and a quiet series mark. Avoid ornamental pseudo-documents, unreadable inscriptions and artificial scenes presented as historical records. Generate supporting atmosphere separately from accurate type, dates and geography.
* Compose each format deliberately. Use 1080×1350 for a portrait feed experiment, 1080×1080 for square cards, 1080×1920 for vertical covers and 1200×675 or 1200×628 for landscape variants. The art director forces debate_split to landscape. Build a stacked portrait comparison with the same evidence before expanding that series.
* Add a contact sheet with phone-scale preview, crop controls, caption, alternative text, credits and destination. Check clipping, contrast, missing glyphs, repeated slides, platform overlays and reading order. Re-render just the rejected slide. Inspect the actual exported file and provider preview.
* A quote requires a verified edition, exact wording and locator. Label paraphrases. Store creator, origin URL, rights evidence, permitted uses, modifications, expiry and attribution per asset. Hold unresolved rights for review. Mark reconstructions on screen where they appear.

### Pilot campaign · The Flood That Wasn't One

Working concept based on the public flood report. Verify both editions and passages before production. The following is original draft copy, with no purported historical quotations.

| Slide | Copy | Image |
|---|---|---|
| 1 | Why send a bird after a flood? | One bird above a narrow waterline |
| 2 | Two stories give a survivor the same problem. Where is dry land? | Two labeled columns for Gilgamesh and Genesis |
| 3 | Look at the sequence. Which bird goes first? | Verified text excerpts with a single highlight each |
| 4 | Now compare what returns. | Animate the reading order through a simple sequence diagram across slides 3 and 4 |
| 5 | A shared detail raises a second question. Were the accounts independent? | Two possible transmission diagrams clearly labeled as hypotheses |
| 6 | Compare the passages and judge the connection. | Report title and clear route to the comparison |

For X, lead with the question, show the comparison in the next post, then the caveat and a tagged finding link. For Instagram, deliver the comparison inside the carousel and give a precise profile-link destination. For Facebook, include a short explanation and ask which detail would best distinguish borrowing from coincidence. Follow up with the most useful reader objection after checking it.

## 5 · Video and YouTube

### Start with an editor-led pilot

The documentary v2 direction is sound on scene-level review, rights, cost control and human assistance. Build the smallest useful production capability first. Let the application own sources, script revisions, scene intent, approvals and exports. Let a human editor control rhythm, performance, sound and final color in an editing application such as Resolve or Premiere. Wait to invest in a virtual host or custom timeline until there is evidence that either solves a recurring production problem.

**Series promise** — In each episode, take one striking parallel, show the original evidence and test the strongest competing explanation. A consistent human narrator and a recognizable comparison sequence can carry the identity. The audience should know why to subscribe before the closing request.

### A 40-second vertical cut

| Time | Narration draft | Picture and sound |
|---|---|---|
| 0–3s | “How do you find land when all you can see is water?” | Open on a bird leaving the frame. One wingbeat. No logo sequence. |
| 3–9s | “In two ancient flood stories, the survivor sends out birds.” | Cut to two labeled sources. Introduce the narrator over quiet room tone. |
| 9–19s | “Watch the order. Which bird leaves first? Which comes back?” | Reveal the checked sequence for each account, one event at a time. Hold long enough to compare. |
| 19–29s | “The resemblance is striking. But how many independent witnesses do we have?” | Freeze the overlapping detail. Replace the split screen with a diagram of possible transmission. |
| 29–36s | “A story can travel, too. The match alone can't tell us how far the water reached.” | Return to the sources. Leave a short beat without music. |
| 36–40s | “Compare the two passages in the flood report.” | Show the exact report title and destination. |

Render captions with phrase-level timing and check the video muted. Keep essential details clear of app controls. Use a separate clean master, caption file and captioned export. Replace the sequence shot with a narrower comparison if it cannot be read comfortably on a phone. A second cut can open directly on the two bird sequences. Compare retention before changing the rest of the edit.

### A YouTube episode with an actual argument

**Working title** — “Why Do Two Ancient Flood Stories Send Out Birds?”  
**Thumbnail** — A single bird silhouette between two distinct, verified source images. Test “Same story?” against an image-only version. Avoid a fabricated archaeological object or a worldwide disaster image that overstates the conclusion.

| Time | Editorial job | Treatment |
|---|---|---|
| 0:00–0:25 | Deliver the title promise | Show the shared test and one difference immediately. |
| 0:25–1:30 | Orient the viewer | Introduce the texts, dates and what the surviving records can tell us. Distinguish manuscript dates from composition estimates. |
| 1:30–3:15 | Let viewers check the parallel | Read short verified passages. Build a side-by-side sequence with edition labels. |
| 3:15–5:00 | Test the strongest explanation for a connection | Examine plausible transmission routes. Show uncertainty directly on the map. |
| 5:00–6:45 | Test the alternative | Ask what different people facing the same practical problem might invent independently. Show where the analogy fails. |
| 6:45–8:00 | State the result | Separate evidence of literary similarity from evidence about the physical scale of a flood. Say what remains unknown. |
| 8:00–8:30 | Earn the next viewing | Preview a specific follow-up about coastal memory, link the source notes and feature the next episode. |

Treat timing as an edit hypothesis. Cut any section that repeats a point. The film should stand on its own even if nobody clicks through.

### Production workflow to add to admin

1. **Brief.** Select an approved report revision, target viewer, central question, strongest objection, intended action and budget ceiling. Choose a title and thumbnail hypothesis before scripting.
2. **Claim sheet.** Link each factual line to finding IDs, passages and confidence notes. A human reviewer checks translations, historical dates and disputed inferences. Flag dependent scenes when the report changes.
3. **Shot list.** Store scene ID, time estimate, narration, visual purpose, source locator, asset ID, rights status, reconstruction label, sound cue, crop notes, cost and reviewer. An editor can replace a shot without regenerating the film.
4. **Rough cut.** Record scratch narration and assemble cheap stills or sketches. Review the story without music. Spend on archive licensing, original footage, animation or generated shots after timing works.
5. **Finish.** Record a clean, consistent voice in a quiet space. Check name pronunciation. Use restrained music and effects, match perceived loudness between scenes and listen on headphones and phone speakers. Use real diagrams and geography for explanatory motion. Keep AI illustrations subordinate and labeled.
6. **Review and export.** Require evidence, rights, editorial and technical signoff. Export a 16:9 master, deliberately reframed 9:16 cuts, thumbnails, subtitles, transcript, chapters, source list, credits and disclosure copy. Check final files, links and platform preview before a human releases the pilot.
7. **Learn.** Collect actual production hours, direct cost, rejected shots and reasons, retention drops and subscriber outcomes. Automate repeated tasks such as caption timing, diagram builds, contact sheets and export checks in that order if the time logs justify it.

The first engineering deliverable should be an exportable scene list with linked assets, script, citations and rights manifest. Add a review player with time-coded comments next. Defer automatic publishing until revisions and receipts can be reconciled reliably.

## 6 · Priorities and measurement

| Sequence | Deliverable | Evidence of success |
|---|---|---|
| First week | Correct counts, verify indexing intent, fix narrow overflow and misdirected admin links, distinguish stale data and hold failed required media | Published facts match the report. Navigation tests pass. Simulated provider failures remain visible. |
| Weeks 2–3 | One shared admin navigation, Today queue and report review prototype. Simplify the first public screen and expose source links. | Observe an operator completing the five tasks above and new readers explaining a finding and its limitation. |
| Weeks 4–6 | Revision-aware approval, preview, campaign review and the flood pilot | Complete one investigation through release without repeated lookup. Deliver one carousel, two vertical edits and one manually finished episode. |
| Weeks 7–12 | Repeat on two different topics. Add the highest-value production automation and a membership preview. | Compare cost per finished minute, reader return, subscriber conversion and correction rate across topics. |

These are sequencing estimates, not delivery commitments. If capacity is tight, prioritize reliable facts and safe publication, then the single investigation workflow. Produce the pilot manually in parallel with design work.

### A scorecard for decisions

* **Reader value** — Track report opens, finding expansions, source opens, comparison views and second reports. Define a returning engaged reader as someone who interacts with evidence and returns to a report on a different day within 28 days. Pair this with comprehension interviews so clicks do not become a proxy for trust.
* **Membership** — Measure gate views, sample interactions, signup, upgrade, return to intended content and 30-day retention. Segment by origin and report. A high signup rate with low return to the original report suggests a broken handoff.
* **Operations** — Record time waiting for review separately from processing time, tasks reopened, duplicate sends, unresolved public corrections, cost per approved report and manual interventions per release.
* **Static and short video** — Compare saves and shares per thousand impressions, early retention, completions, follows per thousand views and engaged site visits per tagged link. Compare like formats on the same platform.
* **YouTube** — Review impressions and click-through together with the first 30 seconds, average duration, retention at each evidence reveal, end-screen continuation, subscribers per thousand views and returning viewers. A strong click-through with an immediate drop calls for checking the opening against the packaging.
* **Attribution** — Extend existing UTM tagging with stable campaign, piece and creative variant IDs. Keep public tags free of personal data. Report unattributed conversions separately. Use a fixed observation window and change one creative variable at a time. Small samples are directional.

### First research sessions

Ask five people unfamiliar with the site to find a report, explain the score, verify a claim, find the strongest objection and tell you what payment unlocks. Include phone users and a skeptical reader. Observe the actual admin operator processing a blocked run, correcting a citation and recovering a failed post. Record where they leave the screen, copy an ID, reopen a tab or ask what a label means. Those moments should determine the next redesign sprint.

## Inspection guide

Paths below are relative to unraveled/src unless otherwise noted.

* Public — app/page.tsx, app/layout.tsx, app/reports/page.tsx, app/reports/TopicsGrid.tsx, components/Header.tsx, components/HeroVideo.tsx, app/topics/[slug]/page.tsx, app/explore/page.tsx, app/join/page.tsx, app/upgrade/page.tsx and app/vote/page.tsx.
* Admin — app/admin/page.tsx, layout.tsx, _components/AdminShell.tsx, _components/AdminSidebar.tsx, _components/CommandCenterView.tsx, studio/page.tsx, dossiers/[topic]/page.tsx, knowledge/page.tsx, health/page.tsx, distribution/page.tsx, ThreadTab.tsx, EditorialTab.tsx and AnalyticsTab.tsx under app/admin.
* Release — app/api/admin/publish/route.ts, app/api/admin/social/{generate,schedule,publish}/route.ts, app/api/cron/social-post/route.ts, lib/social/{art-director-agent,renderer,buffer-queue}.ts, lib/social/templates.tsx and unraveled/vercel.json.
* Strategy — docs/UNRAVELED-Business-Model-v10.md, docs/UNRAVELED-Distribution-Strategy-v10.md, docs/UNRAVELED-Documentary-Production-Layer-v2.md and docs/UnraveledTruth-Brand-Guidelines-v1.source.html.
* Public references — [home](https://www.unraveledtruth.com/), [reports](https://www.unraveledtruth.com/reports) and [flood investigation](https://www.unraveledtruth.com/topics/the-great-flood-cross-civilizational-evidence). Live content can change independently of the checkout.
