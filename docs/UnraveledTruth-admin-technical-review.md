# Unraveled Truth Admin: Technical and UX Review

**Review date:** December 15, 2026  
**Scope:** `/admin` navigation, command center, research/content review, citation health, distribution desk, and admin interaction patterns. This is a source review of the current code; it is not a logged-in production usability test.

## Executive assessment

The admin has substantial capability, but its information architecture has grown around features rather than the jobs an operator needs to complete. The result is that several screens expose pipeline data without giving the operator a clear next action, and the same kind of work is named or represented differently in different places.

The user’s examples are real design failures, not a training problem:

1. **“Command Center” and “Archive Room” name the same destination.** The sidebar and route call it Command Center; the page’s large title calls it Archive Room. A user cannot tell whether these are two tools or two names for one tool.
2. **“3,875 citations pending” does not mean 3,875 actionable citations are shown.** The API returns an exact total but only the newest 100 records. The dashboard links to general Content Health, and that page’s citation queue has a Dismiss action as its practical default. The record is marked reviewed, but no citation is fixed.
3. **Distribution validation can report “no image selected” without distinguishing “none selected” from “image lookup failed.”** The queue card then shows a narrow cropped strip of one image instead of a platform-shaped preview.

These patterns reduce confidence in the admin. An operator cannot tell what a count means, whether a page has loaded all its work, what a control will do, or whether the system has actually resolved the problem.

## What the current hierarchy communicates

The shared sidebar groups tools into Command, Research, Content, Knowledge, Distribution, and System. The underlying products include:

| Group | Current destinations | Operator job implied |
|---|---|---|
| Command | Command Center | See operational state and work needing attention |
| Research | Studio, Discovery, Media Library | Launch and monitor investigations; find research inputs |
| Content | Dossier Workshop, Content Health, Editorial | Turn research into publishable dossiers and review quality |
| Knowledge | Knowledge Hub | Manage people, institutions, and accumulated facts |
| Distribution | Distribution Desk, Replies, Performance, Promo Codes | Prepare, approve, schedule, and learn from social publishing |
| System | Agents, Inbox, Analytics, Service Health | Operate infrastructure and inspect system behavior |

The grouping is understandable at a high level, but the boundary between “research complete,” “content ready,” “approved,” and “published” is not visible as one lifecycle. Some features are standalone routes; others are tabs embedded in `/admin?view=...`; Distribution Desk also contains several jobs. A user must learn the implementation’s page layout rather than follow a stable workflow.

### Navigation and naming

- Rename the Command Center page title to **Command Center**. Remove “Archive Room” or use it only as a clearly subordinate editorial brand, never as a second product name.
- Use one vocabulary for each lifecycle state across Research Queue, Studio, Editorial, Dossier Workshop, Content Health, and Distribution: **Draft → In review → Changes needed / Approved → Scheduled → Published**. Keep processing states (Queued, Running, Failed) separate from editorial states.
- Sidebar labels should describe outcomes: “Research” and “Content” are broad, while “Discovery,” “Dossier Workshop,” and “Content Health” vary between metaphor and task. Prefer task labels such as “Research queue,” “Dossier review,” and “Citation issues.”
- Make the page title, sidebar item, breadcrumb, and dashboard link label match exactly.
- The narrow fixed-width sidebar and separate scrolling content pane are functional desktop choices, but need a deliberate small-screen pattern (collapsible navigation and no nested competing scroll regions).

## Detailed findings

### 1. Citation backlog is a count without an actionable queue

**Verified behavior:** `dashboard.ts` reads `/api/admin/health/citations` and uses its `total` as the dashboard KPI. The route queries `citation_review_queue`, counts all rows where `reviewed = false`, and limits returned rows to 100. The UI prints the loaded queue length. Thus the dashboard can say 3,875 while the queue section says 100. The difference is a page-size cap, not a discrepancy in the underlying count, but the interface does not explain that.

The Command Center KPI links to `/admin/health`, a broad content health and maintenance page rather than directly to a dedicated citation work queue. The citation cards show technical metadata (agent, flag, raw citation, source issue, claim) but the principal action is **Dismiss**. The API implements this as `reviewed: true`, with an optional reviewer note and timestamp. It does not resolve or validate the source. There is a “Review” link for some `needs_human` records, but it routes to a generic admin session view rather than a citation-specific decision screen. The dismiss handler also removes the row from the client list after the request without checking the response, so a failed save can look successful until refresh.

**Why this feels broken:** “Pending” sounds like work waiting to be completed; “Dismiss” sounds like hiding it. There is no clear distinction between a broken URL, missing metadata, duplicate, source not found, unsupported claim, and a legitimate citation that needs a human judgment. The system transfers the full burden to the operator and provides no bulk triage, filters, paging, assignment, status history, or resolution summary.

**Recommended citation workflow:**

1. Rename the queue **Citation issues** and split the total into mutually exclusive issue categories with definitions: `Needs source lookup`, `Source unavailable`, `Possible duplicate`, `Needs claim review`, `Resolved`, and `Ignored with reason`.
2. Make the count clickable to `/admin/health/citations` (a dedicated route). Preserve filters and show “Showing 1–100 of 3,875,” a next/previous or cursor pager, sort, search, and a queue-age indicator.
3. Each record should show the article/session, the claim, the cited text, the source URL/DOI, what automated checks found, and a direct source-open action. Put the claimed fact and evidence next to each other.
4. Replace the one-button decision with explicit actions: **Find/replace source**, **Retry lookup**, **Mark duplicate**, **Claim supported**, **Claim unsupported**, **Not a citation issue**, and **Ignore with reason**. “Mark reviewed” should not be a resolution state.
5. Add low-risk auto-resolution: normalize URLs/DOIs, retry transient fetch failures with backoff, resolve canonical redirects, detect exact duplicate citations, and mark clearly valid source metadata as resolved only when a deterministic check passes. Keep claim-to-source support judgments and ambiguous matches for human review.
6. Record actor, prior state, action, note, and timestamps. Allow undo for accidental dismissals and report resolved versus merely closed counts.
7. Add batch actions only for safe categories (e.g. exact duplicates, retryable network failures) with a preview of affected rows and an audit record.

The immediate product fix is to make count, queue size, and actions truthful and navigable. Automated resolution can follow as separate, observable workers; do not label “reviewed” as “resolved.”

### 2. Command Center is a dashboard, not a work resolver

The dashboard combines research activity, publication and entity counts, citation/reply counts, editorial flags, and queue summaries. It provides useful operational visibility, but a KPI is only valuable if its click takes the user to the exact filtered work represented by that KPI. At present citations route to general health; the page also relies on summary labels such as “in review queue” without clarifying total vs visible rows or the nature of the next action.

Make every alert tile carry three things: a clear definition, a count with scope, and a direct route to a queue filtered to those records. Example: **Citation issues · 3,875 open · 100 shown per page → Open citation queue**. If the count source failed, show “Unavailable” rather than a plausible stale or zero value. Keep “last refreshed” tied to successful data sources, not only a complete aggregate refresh.

### 3. Distribution Desk lacks a trustworthy preview and image state

The distribution card derives Instagram’s “no image selected” warning from whether a loaded design has `selected === true`. Design lookup errors are converted into an empty variants list, so a failed request is indistinguishable from a genuinely empty image set. The card’s collapsed preview uses a 28% height strip with `object-fit: cover`; this hides most of the asset and is not a faithful Instagram, Facebook, or YouTube presentation. Expanded view displays a selected image, but not a social-app composition. Carousel slides and platform-specific text/media combinations are not represented as a final post preview.

**Recommended behavior:**

- Model media state explicitly: `loading`, `loaded with no variants`, `loaded with variants but none selected`, `selected`, and `load failed`. Show the matching status and a Retry action; never turn fetch failure into “none selected.”
- Use a platform switcher and actual preview frames: Instagram feed portrait/square and carousel sequence; Facebook link/image post; X single post/thread; YouTube thumbnail plus title/description and Shorts vertical frame as appropriate.
- Preview the exact selected asset and copy that will publish, including crop/safe areas, order of carousel slides, caption, link, alt text, and character counts. Make the preview match the target aspect ratio and show the full image without destructive cropping by default.
- Put **Select image** / **Replace image** near the preview. Show the selected state visibly in the asset picker and explain whether the selection is saved. Do not require users to infer the selection from a warning chip.
- Show per-platform readiness with actionable reasons and a path to fix each one. “Ready to schedule” should only appear after required media and copy validations pass.
- For destructive generation/replacement actions, explain what existing drafts will be replaced and offer a reviewable confirmation.

### 4. Editorial and research approvals do not read as one workflow

The codebase has a Studio for research sessions/jobs, a Research Queue, Editorial tab, Dossier Workshop, Content Health, and a distribution approval queue. These are legitimate stages, but their handoffs are not presented as a single lifecycle. Editorial flags and citation items may route to generic session pages; status names such as `pending_review`, `needs_human`, `reviewed`, `approved`, `rejected`, and `dismissed` describe different concepts but look like neighboring states.

Define a shared lifecycle and a work-item record that points to its source (session, dossier, citation, social piece), current owner, blocking reason, and next action. Give each stage a single “inbox” view with tabs/filters, not competing queues with inconsistent terminology. A user opening a record should see: **What needs a decision? Why is it here? What evidence is available? What happens if I choose each action? What is the next stage?**

For dossiers, show a readiness checklist with blocking vs advisory items, and make “approve/publish” available only after blockers are resolved. When a review sends work back, preserve the specific findings and assign the return destination. On approval, show the next destination (distribution, scheduling, or complete) instead of silently moving it.

### 5. Technical interaction patterns need a common contract

- Standardize loading, empty, error, and stale-data states. Empty data must not stand in for a failed request.
- Mutation buttons need pending/success/failure feedback. Do not remove an item optimistically unless rollback occurs on failure.
- Confirm irreversible actions with an explanation of impact; offer undo for reversible queue decisions.
- Expose pagination and total counts consistently. Avoid silently loading an arbitrary first 100 records.
- Use semantic buttons/links, keyboard focus, accessible names for icon controls, and status text that is not conveyed by color alone.
- Ensure query-string navigation and browser back/forward preserve selected queue and filters. Deep links should open the target item, not a generic tab.
- Consolidate duplicated queue and health implementations where they represent the same data. A shared component should not imply identical business behavior where the actions differ.

## Suggested overhaul plan

### Phase 1 — Trust and clarity (highest priority)

1. Rename Archive Room to Command Center.
2. Add a dedicated citation queue route, fix the KPI destination, state the 100-row page limit, and add pagination.
3. Replace “Dismiss” with explicit disposition/resolution actions and handle request failures visibly.
4. Distinguish citation totals by actionable category; show “open” vs “visible on this page.”
5. Distinguish image lookup failure from no image selected in Distribution Desk.

### Phase 2 — Make the operating model coherent

1. Map the real journey: research proposal → queued/running → research complete → editorial review → dossier approved/published → social asset production → approval/scheduling → published/performance.
2. Set one shared status vocabulary and ownership model.
3. Rebuild Command Center around “Needs my action,” “Running,” “Blocked,” and “Recently completed,” with each item linking directly to its resolution.
4. Consolidate duplicated/overlapping health and review queues.

### Phase 3 — Make production previews and automation useful

1. Build target-platform social previews and transparent media selection.
2. Add safe automation for deterministic citation repair and retry cases, with dry-run previews and audit logs.
3. Add bulk actions, assignments, saved filters, and queue aging only after item semantics are reliable.
4. Instrument time-to-resolution, re-open rate, false auto-resolution rate, queue age, and operator abandonments.

## Acceptance criteria for the first fixes

- Clicking the Command Center citations KPI opens a citation-specific queue.
- The page says both how many are open and how many are currently displayed; paging can reach all open records.
- Every citation action has a defined outcome; “reviewed” cannot be mistaken for “fixed.” Failed writes remain visible and report the failure.
- The citation card gives enough source and claim context to decide what to do without navigating to a generic session list.
- A design API failure displays “Couldn’t load designs” with retry; a successful empty result displays “No designs generated”; an unselected result displays “Choose an image.”
- The social preview shows the selected asset and content in a recognizable target-platform format before approval or scheduling.
- Sidebar label, page title, dashboard labels, and breadcrumb use one name for each destination.

## Overall judgment

The project has the raw ingredients for a useful operations console: separate research, editorial, knowledge, distribution, and system capabilities, plus meaningful pipeline data. Its biggest admin gap is **operational closure**: counts and statuses surface work, but users often cannot understand the scope, navigate directly to it, or resolve it safely from the screen. Fixing the citation queue and distribution preview will address the exact trust failures the user encountered; unifying the workflow and action semantics will make the whole admin feel coherent rather than like a collection of separate tools.

## Source locations reviewed

- `unraveled/src/app/admin/_components/navigation.ts`
- `unraveled/src/app/admin/_components/CommandCenterView.tsx`
- `unraveled/src/app/admin/_components/dashboard.ts`
- `unraveled/src/app/api/admin/health/citations/route.ts`
- `unraveled/src/app/admin/health/page.tsx`
- `unraveled/src/app/admin/ContentHealthTab.tsx`
- `unraveled/src/app/admin/distribution/page.tsx`
- `unraveled/src/app/admin/page.tsx`
- `unraveled/src/app/admin/studio/page.tsx`
- `unraveled/src/app/admin/dossiers/[topic]/page.tsx`

## Whole-admin assessment by executive role

These are expert lenses for improving the existing product. The question is what someone with each role’s expertise would notice in these tools and recommend changing in the user experience, workflows, capabilities, and reliability. This is not a proposal for an org chart, new management structure, or executive governance program.

### CXO lens: focus the tools on valuable outcomes

**Expert contribution:** A CXO looks across the operation and asks whether effort is focused on valuable work, whether that work is producing outcomes, and where the operation is stuck.

**What the current tools show:** Command Center reports research activity, published dossiers, citations, replies, editorial flags, and queues. Analytics shows user, content, research-demand, and feedback summaries. Distribution has scheduling and social performance views.

**What that expertise suggests improving:** Distinguish activity from outcomes and let users trace results back to the articles, production effort, and distribution choices that produced them. Add clear drill-downs for readership, return visits, subscriptions, social referrals, production time/cost, and quality signals such as corrections or unresolved evidence issues. Show bottlenecks and aging work alongside output volume. Make tradeoffs visible when a timely topic has weak sourcing, so “more output” is not mistaken for “better output.”

### CTO lens: make the tools observable, dependable, and safe to operate

**Expert contribution:** A CTO brings systems thinking: can an operator understand what the system is doing, identify the failing step, recover safely, and tell whether a change improved reliability?

**What the current tools show:** Studio exposes sessions, jobs, retries, and approval gates. Service Health and Content Health show selected runtime and maintenance status. Navigation mixes standalone routes and query-string views; Distribution Desk contains multiple operational jobs, and related social and health implementations overlap.

**What that expertise suggests improving:** Give each workflow an inspectable run history: inputs, selected agents/models, evidence or asset references, steps completed, failed checks, retries, costs where available, and final output version. Make partial coverage and dependency failures explicit rather than showing only a final status. Let users retry a failed step safely and understand what will be repeated. Reconcile overlapping screens so there is one obvious place for each task. Standardize loading, stale, failed, and saved states. Back those interface changes with durable job state and consistent API contracts so the UI can report the system accurately.

### CIO lens: make information, controls, and operational status legible

**Expert contribution:** A CIO focuses on whether the information and services people rely on are managed coherently, whether controls are understandable, and whether operational problems can be detected and handled.

**What the current tools show:** Admin pages are gated through `src/proxy.ts`; some API handlers also call `requireAdmin()`. The proxy supports an `x-admin-secret` path for scripts. Service Health and Health show selected operational and data-quality information. Admin access currently uses a hard-coded email allowlist.

**What that expertise suggests improving:** Make access behavior consistent and understandable in the product and its operational controls. Surface script-run activity and credential failures in Service Health. Make consequential changes traceable in the UI: what changed on a dossier, citation, media asset, publication, or scheduled post, and when. Show only account information needed for the task. Clarify whether health numbers are current, stale, unavailable, or maintenance recommendations.

**Technical validation prompted by this lens:** Trace routes through user and script access paths; verify the scope and handling of the script secret, what changes are logged, and which account fields are returned. A route without a local `requireAdmin()` call is not by itself proof of exposure because the proxy currently protects `/api/admin/*` too.

### CCO lens: make quality review and production complete

**Expert contribution:** A CCO brings editorial judgment across the complete content package: whether the investigation is worth publishing, the evidence supports the claims, the article reads well, related entities are represented carefully, and derivative formats preserve accuracy.

**What the current tools show:** Research sessions, synthesized dossiers, editorial flags, citations, media, social content, and publish controls are available across Studio, Dossier Workshop, Editorial, Content Health, Knowledge, Media, and Distribution.

**What that expertise suggests improving:** Let editors review the whole article package together: both article versions and their differences, claim-level citations, unresolved evidence, counterarguments, extracted people/institutions/artifacts, dossier status, media provenance, interactive elements, and social/video adaptations. Keep evidence, interpretation, allegation, and speculation distinct. Show the exact text and evidence behind automated flags, with clear accept, reject, or correct actions. When a reviewed claim changes, identify the article versions, media captions, interactives, and social/video assets that may need re-review. Make entity and dossier completion visible as part of article readiness rather than a non-blocking afterthought.

## Tool-by-tool capability and improvement map

| Tool | Current capability visible in code | Primary UX / operating weakness | Direction |
|---|---|---|---|
| Command Center | Cross-system dashboard, sessions, KPIs, editorial flags, queues | Conflicting page name; several counts do not lead to an exact action queue; largely a status report | Rename consistently and make it a prioritized action inbox plus operational pulse |
| Research Studio | Launch work, backlog/queue, sessions/jobs, approvals, retries, pipeline controls | Rich but dense; queue, backlog, session, and job are distinct objects whose relationship is not obvious | Show one investigation workspace with clear stages, timeline, blockers, cost, provenance, and next step |
| Discovery / THREAD Pulse | Topic scans, lead/suggestion queues, enrichment for people/institutions | Internal acronym and agent steps obscure the user outcome; multiple subqueues and enrich actions | Present as “Topic discovery”; explain why each lead is relevant, evidence, confidence, and disposition |
| Research Queue / Backlog | Add, prioritize, launch, archive/delete candidate work | Two queue concepts can feel duplicative; status/ownership and what launches where are not transparent | Reconcile into one editorial slate with distinct proposed/approved/queued/running states |
| Dossier Workshop / Dossiers | Edit article dossier, questions/entities, QA, publish state | Readiness and approval handoff split across detail/workshop/list/health; terminology differs | Provide one review checklist, revision history, blockers, and explicit publish decision |
| Editorial Review | Run editorial checks and apply fixes | Findings can feel like generic flags; fixes need impact and provenance context | Group flags by severity and decision, show exact excerpt and suggested change, require approval for claim changes |
| Content Health | Entity coverage and maintenance actions; citation issue queue | Combines system maintenance and editorial correctness; citation actions do not resolve issue | Split operational maintenance from editorial/citation review; make safe automation inspectable |
| Knowledge Hub | People/institution profiles, research/enrichment, image upload, entity links | Dense forms and enrichment tools can obscure what is verified vs generated and article impact | Show canonical profile, connected dossiers, sourced fields, provenance and conflict resolution |
| Media Library | Browse/select/generate/crop/manage topic images | Media management is separated from placement and social design selection; provenance/rights/usage are not the main organizing units | Organize by asset provenance, rights, subject, article placements, crop variants, and approval state |
| Distribution Desk | Social copy generation, QA/fix, images, schedule, publish, calendar, replies/performance and promo views | Too many distinct jobs in one desk; preview and asset-selection state are unclear; related legacy SocialTab exists | Split into Content, Calendar, Engagement, Performance, and Promotions, keeping one shared post record and exact previews |
| Replies / Engage | Triage replies, draft/respond, skip/dismiss | Status actions may be easy to confuse with resolution; AI response needs operator context and tone guardrails | Show conversation context, policy, draft provenance, escalation, response result, and undo where possible |
| Performance / Intelligence Loop | Social analytics, metrics, recycle content, sentiment | Metrics do not clearly connect back to editorial decisions and site conversion | Tie content variant to reach, meaningful engagement, referrals, signups, and reuse decision |
| Promo Codes | Create and manage promotional codes | Business-critical billing operations are embedded among distribution features | Move to a small Growth/Billing area with expiration, use limits, revenue/conversion context, and audit history |
| Agents / System | Agent views, analytics, service health, Ollama status, jobs and maintenance | System tools coexist with editorial operator tools; health vs capability boundaries not clear | Keep in System Operations; show service ownership, runbooks, recent incidents and impact on workflows |
| Analytics | User, content, demand, feedback data | Descriptive data without decision definitions and linked cohorts | Add trusted metric glossary, time filters, conversion/funnel cohorts, and links to representative records |
| Feedback / Inbox | Feedback and moderation actions | Separate feedback and inbox concepts may fragment user signals; status semantics need consistency | Unified feedback inbox with category, user context, owner, response, disposition and moderation audit |

## Prioritization: optimize in the right order

### P0 — Safety and operator trust

- Verify every admin API’s auth path, including script-secret use. Make `requireAdmin()` a route-level invariant and test both normal and script callers.
- Fix user-visible false states: failed fetch must not look like empty data, failed mutation must not disappear, and “reviewed” must not mean “resolved.”
- Standardize queue counts, page sizes, timestamps, refresh state, and direct links to filtered records.

### P1 — Navigation and work closure

- Publish a single admin map: Command Center, Research, Editorial, Knowledge & Media, Distribution, Growth, System Operations.
- Build shared action inbox primitives with clear owner, age, reason, severity, next step, and resolution.
- Reconcile duplicate or overlapping routes/components and choose one canonical implementation for each job.
- Unify lifecycle language and breadcrumbs; make browser back, direct links, and filters preserve context.

### P2 — Content quality and production fidelity

- Create the evidence-first dossier review workspace and provenance model.
- Make design/media states explicit and platform-native social previews accurate.
- Add accessibility and responsive interaction patterns to the shared shell and long data-heavy views.
- Connect approved editorial claims to social adaptations so generated assets remain faithful and traceable.

### P3 — Scalable automation and optimization

- Automate deterministic maintenance and retries before interpretive decisions; include dry runs, sampling, rollback, and audit logs.
- Measure queue resolution time, automated success/false-positive rate, review re-open rate, publish failure rate, asset rejection rate, production cost, and conversion impact.
- Add bulk operations and saved views only where observed queue tasks justify them.

## How to run the optimization effort

1. Treat this review as the audit baseline. Walk through the tools using realistic end-to-end production examples and note where the workflow breaks or loses context.
2. For each tool, record task, user, input, output, state transitions, API/data source, permissions, external dependency, failure behavior, and completion definition.
3. Fix P0 trust and access issues first. Do not redesign every screen before confirming the canonical flows and state model.
4. Prototype one golden path end to end: choose a research lead → investigate → review evidence → edit/approve dossier → produce a social asset → preview/approve/schedule → measure outcome.
5. Ship the shared queue/state/preview patterns, then migrate one tool at a time, removing duplicate paths only after the replacement is live and verified.
6. Verify with signed-in staging walkthroughs on desktop and mobile, keyboard navigation, failure injection, browser Back/deep links, and real representative records. Track task completion time and errors before/after.

This source review identifies high-priority architecture and UX questions, but cannot confirm production authorization behavior, real operator task times, data quality, or responsive behavior from code alone. Those are explicit validation steps for the optimization program, not reasons to postpone the clear fixes above.

## Existing automation and truth-checking: implementation review

This section was added after tracing the current agents and automation code. It distinguishes **what is implemented** from what names, descriptions, or comments say should happen. It is a static source review, not a live provider/API run.

### Existing research agents and how they are used

The registry describes roughly 70 agents across research specialists, convergence, advocacy/skepticism, governance, and output roles. That breadth is a real asset, but the registry is not the same thing as the active roster for a run.

- Normal research launch selects a subset from `RESEARCH_AGENTS`. Topic selection uses RACI keyword overlap against topic/questions/context, then caps the initial wave at up to 20 agents (15 responsible and 5 accountable). `selectAgents` may supply a selected set; otherwise the RACI subset is used.
- After initial findings, the `agent_evaluation` job chooses up to five additional agents using whole-word overlap between findings and each agent’s expertise text. This is deterministic keyword scoring, not a semantic model evaluation despite the job name/commentary. It can miss a relevant specialist when the evidence uses different vocabulary and can select one for superficial word overlap.
- Governance agents are registered separately. `fact-checker` is in `GOVERNANCE_AGENTS`, not `RESEARCH_AGENTS`; the ordinary RACI assignment and expansion pool both iterate `RESEARCH_AGENTS`. Therefore this specialist’s elaborate mandate is not automatically exercised by the normal research launch path. It may still be retrievable by ID, but the inspected path does not schedule it. **(Verified 2026-12-15:** `GOVERNANCE_AGENTS` is spread only into `ALL_AGENTS`/`AGENT_REGISTRY` for ID lookup, never into a selection path. **OPEN — needs a decision, not a silent fix:** wiring governance agents in means choosing a pipeline stage and accepting the added model cost; it changes pipeline behavior, so it is left for an explicit call. Note the separate Perplexity QA fact-check *does* run — this gap is about the governance `fact-checker` agent persona specifically.)
- Cross-validation uses consulted research agents (or accountable agents as fallback), excludes same-lineage reviewers, and sends at most 20 findings to each reviewer. A run fails if no validation is stored, which is a useful fail-closed behavior. However, selected reviewers can still be irrelevant to a specific claim, and the per-reviewer 20-finding cap means coverage is partial on larger investigations.
- Convergence, timeline, and geographic analysis read at most 40 findings; the advocate/skeptic debate sees at most 50. These are sensible token/cost bounds, but the system should show the sampling/coverage and not imply exhaustive review of every finding.
- The advocate and skeptic generate complementary arguments from shared findings; they do not constitute independent evidence verification. Their output is useful for surfacing counterarguments, but agreement between them is not proof.

### Existing checks by pipeline stage

| Stage | Existing mechanism | What it actually establishes | Key limitation |
|---|---|---|---|
| Topic launch | Duplicate/scope vetting and agent selection | Avoids some duplicate/out-of-scope starts and picks a topic-relevant subset | Selection is partly keyword-based; explicit admin override can skip vetting |
| Agent findings | Structured schema parse/salvage and citation gate | Validates output shape; checks whether selected source metadata is resolvable | Schema validity and URL existence do not establish claim truth or source support |
| Citation gate | DOI lookup via Crossref; URL reachability/paywall heuristic; Crossref/Open Library title search; canonical-text registry | Can catch some missing, malformed, or inaccessible references | Exact source-to-claim support is not checked here; title similarity thresholds and URL reachability can yield false confidence |
| Cross-validation | Different model lineage reviews selected findings | Adds an independent model critique and structured validation records | It is not necessarily a source-grounded fact check; capped findings and reviewer assignment limit coverage |
| Convergence | Pattern, timeline, and geography analyses | Surfaces candidate parallels and gaps | Similarities/independence need strong controls; model-generated scores are not statistical evidence by themselves |
| Debate | Advocate and skeptic arguments | Makes opposing interpretations visible | Both reason from the same selected findings; debate symmetry can create false equivalence |
| Synthesis | Thirteen generated sections assembled with source list and inline citation markers | Produces a structured draft with traceable bibliography numbering | Citation numbering/annotation is not proof every sentence is supported by the cited source |
| Editor pass | Claude voice rewrite, short brief, visual strategy, entity extraction | Produces reader-facing prose and downstream suggestions | Voice rewrite can alter claims or emphasis; entity extraction is best-effort/non-fatal and does not guarantee dossier completion |
| Dossier QA | Deterministic checks, Perplexity web fact-check requests, Gemini contradiction check, Claude field fixes; up to six rounds | Catches formatting/structure problems, some factual/support issues, internal contradictions; blocks publish unless status is `passed` | Model checks are probabilistic; there is a validator routing mismatch and a final-round shortcut described below |
| Publish | API requires `editorial_review.status === 'passed'` and blocks process self-reference | Provides a meaningful publication gate | A passed automated status can still inherit earlier coverage/routing problems; other editorial/rights decisions need their own explicit gates |
| Social copy | Platform hard checks plus Gemini social QA against article fact sheet (optional image input) | Can catch length, factual divergence, and visual/copy issues | It is a separate QA result and does not automatically prove the social asset uses the right factual visual; UI must show which checks ran and which did not |
| Images | Candidate visual curator has accuracy fields for tier, depicted culture/period, real-object check, match/partial/mismatch/unknown; generation can retry after visual review | Better than prompt-only image generation for candidate filtering | An LLM vision verdict is not identity/provenance verification; generation loop returns the last failed image after max attempts unless callers block it |
| External media | URL validation for YouTube/Spotify/other links, with a dry-run option | Detects dead links | Link survival is not editorial relevance, rights clearance, accurate description, or suitability |

### Findings that materially affect confidence

#### 1. The finding-level citation gate fails open on an exception

In `agents/executor.ts`, an exception from `gateFindingCitations()` is caught and replaced with `{ pass: true, mustBlock: false }`. The finding then continues into research rather than being held for citation review. This means a provider outage, timeout, resolver bug, or malformed source check can silently bypass that gate. Later dossier QA can still catch some source-support problems, and final publication requires QA status `passed`, but the early citation gate itself is not fail-closed as its documentation implies. The fallback should be represented as **check unavailable** and held or clearly escalated—not converted into a pass.

The enqueue helper also logs and swallows database write failures. If the citation gate does block a finding but cannot persist the issue row, the operator may not receive a resolvable queue item. A durable failure signal or retryable job is needed for reliable closure.

**Status — FIXED (2026-12-15, commit `44386c1`).** The gate is now fail-closed. A new `check_unavailable` value was added to `ResolutionStatus`; on a gate exception the finding's tier-1/2 sources are enqueued for human review with that status (error text preserved) and the finding is **held**, not passed. A finding with no tier-1/2 sources was never gate-able, so it still passes — avoiding false blocks. The per-finding decision was extracted into an injectable `gateFinding()` helper, and `agents/executor.gate.test.ts` locks in the fail-closed invariant so a regression turns the suite red. **Still open:** the swallowed enqueue-write failure (second paragraph) is unchanged. The held finding does not publish either way, but a failed insert can still leave the operator without a queue row; a durable/retryable write remains a separate task.

#### 2. The two final “independent” fact-checker entries both call the Perplexity adapter

`FACT_CHECKERS` contains `perplexity/sonar` and `openai/gpt-6.2-sol`, described as different model families. However, `factCheckChunk()` always calls `queryPerplexityLLM()` for both entries. The Perplexity adapter then sends the supplied model name to the Perplexity API. Therefore the second entry is not actually routed through an OpenAI adapter in this code. It may be rejected by the provider or may behave unexpectedly; because checker failures are fail-closed, a failure marks QA inconclusive. Confirm production job logs/provider responses before deciding whether existing dossiers have been blocked by this. The fix is to route each checker through its declared provider and verify the returned provider/model lineage before counting it as independent.

**Status — FIXED (2026-12-15, commit `44386c1`).** Confirmed worse than "inconclusive": the router (`llm/router.ts`) has no `openai` provider, so the `openai/gpt-6.2-sol` entry failed on **every** run, and because fact-check failures are fail-closed, each run pushed a phantom `@checks` "article is not verified" flag that nothing could clear (the `missing` kind is skipped by the fixer) — quietly blocking QA passes rather than just logging a miss. `FACT_CHECKERS` is now `['perplexity/sonar']`: one web-grounded checker that actually runs, which still satisfies CLAUDE.md lineage separation (prose is Claude/Gemini; fact-check is Perplexity). An inline comment records why the second entry was a trap and the rule that any model listed here must be routable by `factCheckChunk`. **Deferred by decision:** a genuinely independent second-family fact-checker is still desirable, but needs a real adapter (e.g. an OpenAI web-search client), which adds an API key and per-run cost — left for the owner to authorize rather than built speculatively.

#### 3. The final QA round can pass after deletion without rerunning model checks

After up to six rounds, QA may remove content flagged by models. If deterministic hard checks then pass, the code marks the dossier passed without rerunning fact-check and contradiction checks on the resulting version. Removing text often reduces risk, but the resulting article has not received the same full validation that an ordinary pass requires. Also, a false-positive model flag can cause valid nuance to be removed. A final removal path should run the complete checker suite on the exact saved output before it may pass; otherwise it should end in human review.

**Status — FIXED (2026-12-15).** `runQaRound` now re-runs the full checker suite (`modelIssues` = fact-check + contradiction, plus deterministic) on the exact post-removal version. It only marks `passed` when that complete re-check is clean; if a checker can't run, or any blocker remains, it saves as `pending_review` (human review) instead of passing. So a last-resort deletion can no longer publish on a deterministic-only check.

#### 4. Automated editing and live publication need version-aware safety

QA fixes mutate `synthesized_output` in the dossier and the final failed QA path can unpublish an already-live article. The code preserves the best version across rounds, which is a good safeguard against progressively worse edits, and the publishing endpoint blocks non-passed drafts. Still, a model-authored rewrite or automatic unpublish is a consequential editorial action. It needs a version diff, clear owner notification, recoverable snapshot, explanation, and an explicit policy for live corrections versus drafts.

**Status — OPEN (feature, needs a product decision).** Not a silent bug fix: version diffs, snapshots, owner notification, and a live-vs-draft correction policy are new capability with UX, so left for a deliberate build rather than changed in place.

#### 5. Entity discovery is not equivalent to entity/dossier completion

The editor pass calls `extractAndQueueEntities`, but labels it best-effort and catches errors as non-fatal. Its failure does not block the pipeline, and the normal publishing check does not require extracted people/institutions/artifacts to be reviewed or linked. This directly explains how entity work can be forgotten: extraction is a side effect after editing, not an owned deliverable with a visible completion contract. The assessment should track extraction success, candidate review, dossier creation, sourcing, article links, and unresolved entity backlog per article.

**Status — OPEN (feature, needs a product decision).** Defining an entity "completion contract" means deciding what blocks publish and how the backlog is surfaced — new workflow, not a one-line fix. Flagged for a deliberate build.

#### 6. Visual automation verifies plausibility/alignment, not provenance

The visual curator has useful mismatch fields, while the ComfyUI retry loop asks Gemini to judge generated output against an intent. Neither can prove an image depicts the named historical artifact or that a generated visual accurately reproduces a real reference. The generation loop explicitly returns its last failed attempt at the limit. Any caller must treat `history` and failed final validation as blocking or illustration-only; it must not silently publish the last attempt as documentary evidence.

**Status — PARTIALLY FIXED (2026-12-15).** The silent-pass-through is closed: `ValidatedResult` now carries an explicit `approved` flag set on every return path, and the one caller (`api/admin/social/design`) no longer composites an unapproved image — when the loop exhausts its attempts without a validated image it falls back to the solid-color card and records the reason. `comfyui.validation.test.ts` locks in that a returned failed image reports `approved:false`. **Still true (by nature, not a bug):** an LLM-vision "approved" verdict is plausibility/alignment, not identity/provenance verification — it should not be treated as proof an image depicts the named real artifact.

### Assessment stance on “truth checking”

The current system has meaningful safeguards and should not be treated as if it has none: source resolution, lineage-aware cross-validation, a yield gate, adversarial debate, deterministic checks, web-search fact checking, contradiction checks, social QA, image curation, and a publish gate all exist. The risk is that their guarantees are broader in descriptions than in execution. Specifically, source resolvability, model disagreement, a QA pass, or an image match score each answers a limited question; none alone proves a story true.

The assessment should therefore score each existing check on **coverage, independence, evidence quality, fail behavior, reproducibility, and operator visibility**. Only after documenting those properties should we propose changes. The first validation work should inspect real job histories and provider logs for the routing mismatch, citation-gate exception behavior, QA final-removal path, and entity extraction failures, then compare stored results with published dossiers. That will establish actual impact without assuming every theoretical edge case has occurred.

**Update (2026-12-15):** two of those four items are now fixed in code (see Findings #1 and #2, commit `44386c1`): the citation gate is fail-closed and the phantom fact-checker is removed. The remaining two — the **QA final-removal path** (#3) and **entity-extraction completion** (#5) — are still open and are the highest-value code items left in this section. The log-inspection work still applies to the two fixed items retroactively: check production job histories to see how many already-published dossiers passed QA while the phantom checker was failing, since those passed with one fewer real check than intended.

#### Additional source locations reviewed for this section

- `unraveled/src/lib/research/launch.ts`
- `unraveled/src/lib/research/raci.ts`
- `unraveled/src/lib/research/jobs/handlers/agent-evaluation.ts`
- `unraveled/src/lib/research/agents/cross-validator.ts`
- `unraveled/src/lib/research/agents/definitions/index.ts`
- `unraveled/src/lib/research/agents/definitions/fact-checker.ts`
- `unraveled/src/lib/research/agents/executor.ts`
- `unraveled/src/lib/research/integrity/citation-gate.ts`
- `unraveled/src/lib/research/qa/dossier-qa.ts`
- `unraveled/src/lib/research/jobs/handlers/quality-check.ts`
- `unraveled/src/app/api/admin/publish/route.ts`
- `unraveled/src/app/api/admin/social/qa/route.ts`
- `unraveled/src/lib/social/qa-agent.ts`
- `unraveled/src/lib/external/comfyui.ts`
- `unraveled/src/lib/external/gemini-image-eval.ts`
- `unraveled/src/lib/research/entity-extractor.ts`
