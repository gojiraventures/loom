# UnraveledTruth Admin Console Redesign

**Status:** Build specification  
**Date:** December 17, 2026  
**Scope** — Operator UX. Routes, filters and write contracts below describe the target. See the [brief](UnraveledTruth-Admin-Redesign-Brief-for-Codex.md) and [Dec 15 review](UnraveledTruth-admin-technical-review.md). Start implementation with the [lifecycle](#3-lifecycle-state-machine).

## Product model

A project links a lead to its investigation attempts, evidence, article and distribution work. “Article” is the operator label for today's topic dossier. A package groups its available editions and supporting deliverables. Each edition has a revision history. A person or institution dossier is a separate reusable record. Show only available editions and enabled formats.

The operator can always see the current decision, the reason work is waiting and the next destination.

1. Select a research lead and define the assignment.
2. Monitor processing and inspect evidence.
3. Review article versions and supporting deliverables together.
4. Complete or disposition graph, citation, media, and interactive work.
5. Approve the editorial package.
6. Produce, preview, approve, schedule, and publish distribution assets.
7. See what shipped and what still needs attention.

## 1. Admin sitemap / information architecture

```text
/admin → /admin/command-center
├── command-center                    Command Center
│   └── ?view=needs-action | running | blocked | completed
├── research                          Research
│   ├── leads                         Topic leads
│   └── projects                      Investigations
│       └── [id]                      Investigation
│           └── evidence              Evidence review
├── editorial                         Editorial
│   ├── articles                      Articles
│   │   └── [id]                      Article workspace
│   │       └── review                Package review
│   ├── citations                     Citation issues
│   └── entities                      Entity and relationship review
├── library                           Knowledge & Media
│   ├── people                        People
│   ├── institutions                  Institutions
│   ├── artifacts                     Artifacts (when enabled)
│   ├── relationships                 Relationships
│   └── media                         Media library
├── distribution                      Distribution
│   ├── content                       Social content
│   │   └── [id]                      Post workspace
│   │       └── review                Post review
│   ├── calendar                      Calendar
│   ├── engagement                    Engagement
│   └── performance                   Performance
├── growth                            Growth
│   └── promotions                    Promo codes
└── system                            System Operations
    ├── health                        Service health
    ├── jobs                          Jobs
    ├── agents                        Agents
    ├── analytics                     Analytics
    └── feedback                      Feedback inbox
```

### Naming and migration map

Join indented segments under `/admin`. Group roots open their first child. Use the right column as the single label registry for sidebar, heading, breadcrumb and tile link. Detail views highlight their parent and show the record title below the heading. Retire “Archive Room”. Put scope in a separate subtitle. Command Center defaults to Needs my action.

| Existing entry under `/admin` | Target under `/admin` |
|---|---|
| `command-center`, bare admin | `command-center` |
| `?view=thread`, Studio backlog and research queue | `research/leads` with discovery, accepted and queued filters on one slate |
| `studio`, session or run | `research/projects`, resolve session to project and select attempt |
| `?view=editorial`, `dossiers`, `dossiers/[topic]` | `editorial/articles`, resolve topic to package ID for detail |
| `health` | `editorial/citations` by default, coverage tasks to `editorial/entities`, maintenance to `system/health` |
| `knowledge`, `?view=media` | `library/people` or matching library type, review to `editorial/entities`, media to `library/media` |
| `distribution?view=social` or `generate` | `distribution/content`, open composer for generate |
| Distribution views `calendar`, `replies`, `performance` | `distribution/calendar`, `distribution/engagement`, `distribution/performance` respectively |
| Either promo view | `growth/promotions` |
| `services`, `?view=agents`, `?view=analytics` | `system/health`, `system/agents`, `system/analytics` respectively |
| `?view=inbox`, `feedback` | `system/feedback?kind=submission` and `system/feedback?kind=feedback` with separate source IDs and actions |

Resolve legacy views before root redirects. Preserve valid filters and selection, surface ambiguous lookups in a filtered list. Both entry points use the same record and write path. Replace score controls in Articles with readiness then oldest waiting, in the Studio outline with unresolved findings then source order, and in Analytics with publication date or referrals. Strip obsolete score parameters from bookmarks.

### Shared page and queue contract

Every destination should use the same structural pattern:

- Page title matching the sidebar and breadcrumb.
- One sentence describing the job and what “complete” means.
- Counts with explicit scope, e.g. **Open 3,875 · showing 1–50**.
- Search, filters, sort, pagination, and saved URL state where a list needs them.
- Rows/cards showing subject, parent project, current editorial state, separate processing state, reason for queueing, age, and next action.
- Loading, empty, unavailable, stale, and error states as distinct states. A failed fetch must never render as an empty queue.
- Mutations show pending state and success/failure. Failed saves keep the item visible and explain retry. Do not optimistically remove an item without rollback.
- Destructive or broad actions show the affected records before execution. Record the outcome and allow undo where safe.

## 2. Command Center: action inbox specification

Command Center is an inbox of work and a compact view of what the system is doing. It is not a KPI dashboard. Its four sections are **Needs my action**, **Running**, **Blocked**, and **Recently completed**. Each record appears in one primary section. Badges identify related work.

### Routing and counting

Use one server predicate per tile for the count and list. Scope is all accessible work across owners by default. Carry any selected owner and snapshot token through to the destination. A row key is (record kind, ID). Route closed records to completed history, then open records with a blocking dependency to Blocked, then actionable decisions to Needs my action, then active attempts to Running. Related jobs have their own IDs. Keep ordinary drafts and future schedules in their home lists. Never sum unlike units into a workload total.

`bucket=action` excludes blocked decisions. `status=open` on citations includes all unresolved issues, including unavailable checks. The Citation issues heading links to that full count. The two section links below partition it. Commas mean OR within a field, fields combine with AND. Lists default to 50 rows. Every tile shows its matching total and inline range (up to five rows), every destination its own range. Example **Open 137 · showing 1–5** opens **Open 137 · showing 1–50**. Return total, rows, cursor, filters and as-of time from the same snapshot. Sort decisions by severity then oldest first, jobs by oldest heartbeat, history newest first, with ID as final tie-breaker. On snapshot expiry restart at page one with a refresh notice.

| Tile and section | Definition | Count scope | Exact destination |
|---|---|---|---|
| Needs my action · Topic leads | New or due for reconsideration | Open leads | `/admin/research/leads?bucket=action` |
| Needs my action · Evidence review | Completed run awaiting claim decisions | Open projects | `/admin/research/projects?bucket=action&stage=evidence` |
| Needs my action · Citation issues | Lookup, unavailable source, duplicate, claim review or unclassified legacy issue | Open actionable issues | `/admin/editorial/citations?status=open&bucket=action` |
| Needs my action · Entity and relationship review · Identity | Stubs and potential merges awaiting review or correction | Open proposals | `/admin/editorial/entities?kind=stub,merge&bucket=action` |
| Needs my action · Entity and relationship review · Edges | Typed links awaiting evidence or decision | Open edge proposals | `/admin/editorial/entities?kind=relationship&bucket=action` |
| Needs my action · Articles | Review or revise a package | Open packages, once across editions | `/admin/editorial/articles?status=in_review,changes_needed&bucket=action` |
| Needs my action · Articles · Supporting work | Media rights, relevance or interactive checks awaiting decision | Open deliverables | `/admin/editorial/articles?rows=deliverables&kind=media,interactive&bucket=action` |
| Needs my action · Articles · Release | Approved and ready to publish | Open packages | `/admin/editorial/articles?status=approved&bucket=action` |
| Needs my action · Social content | Review, correct or schedule | Open posts | `/admin/distribution/content?status=in_review,changes_needed,approved&bucket=action` |
| Running · Jobs | Waiting for worker or executing across research, checks, generation and delivery | Active attempts split by stage | `/admin/system/jobs?processing=queued,running&bucket=running` |
| Blocked · Jobs | Latest failed attempt without recovery, missing dependency or overdue heartbeat per service deadline | Open job chains | `/admin/system/jobs?bucket=blocked` |
| Blocked · Citation issues | Check unavailable | Open stalled issues | `/admin/editorial/citations?status=open&bucket=blocked` |
| Blocked · Command Center | Other held records including packages waiting on required reviews and posts with uncertain delivery | Open parent records excluding jobs and citation issues | `/admin/command-center?view=blocked&kind=other` |
| Recently completed · Command Center | Latest closure per closed record, including publication, resolution, signed-off supporting work, successful jobs and reasoned dismissals | Closed records in preceding 168 hours ending at snapshot | `/admin/command-center?view=completed&window=7d` |

Each row shows age, reason, owner, parent and next action. Open a blocked parent directly at its first unmet requirement. Jobs offer logs, affected records and safe retry. History links to the saved result and subsequent work. Reopening removes the record from completed counts and retains its audit trail. Approved work still awaiting release stays actionable. A failed count shows **Unavailable · Retry** independently of other tiles.

### Citation queue contract

The citation queue shows the supplied states exactly: `needs source lookup`, `source unavailable`, `possible duplicate`, `needs claim review`, `resolved`, `ignored-with-reason`, and `check-unavailable`.

Each record shows article/project, claim excerpt, citation as submitted, normalized source link/DOI, resolver findings, source title/author/date when available, issue reason, and previous review actions. Actions are:

- **Find or replace source** → attach a replacement and rerun relevant checks.
- **Retry check** → rerun resolver; permitted for retryable failures.
- **Mark duplicate** → link to canonical citation record.
- **Review claim support** → inspect source context and mark supported/unsupported/unclear.
- **Not an issue** → require reason, retain audit history.
- **Ignore** → require reason and leave visible in completed history.

`resolved` is not the same as “the URL responds”; it should mean the requested resolution checks passed. `check-unavailable` is a blocked state, not a clean result. The brief does not guarantee pipeline emits every UI status yet. Missing pipeline fields to flag at integration: `issue_category`, `normalized_source`, `check_attempts/last_error`, `resolution_status`, and human disposition metadata. The UI should map current data into these concepts only when evidence supports the mapping; otherwise show “Needs triage” rather than inventing a state.

Open includes all states except resolved and ignored-with-reason. Keep replacement and retry work open until checks confirm success. Validate duplicate relinking before closure. Supported claims require a passage. Unsupported or unclear claims return for qualification, replacement or exclusion and recheck. “Not an issue” resolves only after required checks pass. Ignore never waives a required gate. Changed evidence or reversal reopens the issue. Needs triage is a display warning on an unclassified open issue. No additional gate state requested.

## 3. Lifecycle state machine

Editorial state describes the review/publication lifecycle of a deliverable. Processing state describes background work. They are separate fields and may be shown together, for example **In review · QA running**.

### Editorial state machine

```text
Draft ──Submit for review──▶ In review
                               ├──Request changes──▶ Changes needed
                               │                       └──Resubmit──▶ In review
                               └──Approve──────────▶ Approved
                                                         ├──Schedule──▶ Scheduled
                                                         │                 ├──Publish at time──▶ Published
                                                         │                 └──Unschedule──────▶ Approved
                                                         └──Publish now──▶ Published

Published ──Revise──▶ new Draft version (published version remains immutable)
```

Rules:

- A deliverable starts as **Draft**. A generated draft is not approved.
- **In review** means a specific review is underway or awaiting a human decision. Show which check/reviewer is pending.
- **Changes needed** always includes actionable findings; resubmission returns to **In review** and retains prior decisions.
- **Approved** means editorially approved for the next step. It is not yet scheduled or published.
- **Scheduled** applies to distributable assets. Articles may be approved and then published directly.
- **Published** is a completed release. Edits create a new draft version and review cycle; do not mutate the published snapshot invisibly.
- **Cancelled / ignored** are dispositions with a reason, not lifecycle states and not synonyms for approved.

### Processing state (orthogonal)

`Not started → Queued → Running → Succeeded` or `Failed`. A failed job can be retried, returning to `Queued`, with attempts and prior error visible. `Blocked` is an inbox classification with a reason, independent of attempt status. Processing `Succeeded` does not imply editorial `Approved`.

### Transition guards

| Surface | Decision and server guard |
|---|---|
| Studio → Investigations | Launch only from an accepted brief. Completed research opens evidence review. Hand selected findings to a Draft. |
| Dossier Workshop → Article workspace | Submit Draft or resubmit Changes needed. Freeze edition revisions, references and required checklist. |
| Editorial → Package review | Return with owner and notes or approve the exact revision set. Require current passed checks, supported or explicitly qualified claims, no blocking flags and all required deliverables approved or released. Recheck at publish. |
| Content Health → Citation issues / Service health | Recompute readiness after decisions. Maintenance and check success confer no approval. |
| Distribution → Post review / Calendar | Require current preview, media rights and passed QA for approval, live source link and valid account for booking, remote receipts for publication. |

Show disabled actions with reasons and links to failing requirements. Editing frozen content forks Draft and supersedes pending approval. Cancel scheduled delivery successfully before replacing its payload. Suspend affected delivery on invalidated facts or rights and require fresh review. Preserve live snapshots and open correction work. Hold preserves state until released and revalidated. Reject stale writes with a compare-and-reload option.

### Which tools use which states

| Tool / record | Editorial state | Processing state | Domain-specific status kept separate |
|---|---|---|---|
| Research lead | Draft while being shaped; In review when editorially prioritized; Approved when accepted into research slate | Queue/run status for research launch | Lead disposition: selected, deferred-with-reason, duplicate, declined |
| Investigation project/findings | Not a publishable deliverable; its dossier package uses editorial state | Queued, Running, Failed, Succeeded | Evidence review disposition and source confidence are recorded per finding/source; not collapsed into article approval |
| Article package and each version | Draft, In review, Changes needed, Approved, Published | Synthesis/editor/QA jobs | Version number and superseded/current markers |
| Citation issue | None. Show the parent revision alongside issue state | Resolver check: Queued, Running, Failed, Succeeded | Required citation states from §2; `resolved` or `ignored-with-reason` are explicit dispositions |
| Entity dossier | Draft, In review, Changes needed, Approved, Published when publicly visible | Research/enrichment jobs | Entity kind, source/provenance, duplicate/merge decision |
| Relationship edge | Draft proposal, In review, Changes needed, Approved, Published/visible | Extraction/research/check jobs | Evidence status **Documented / Suspected / Disputed** is epistemic, not editorial state; keep it visible after approval |
| Media / interactive deliverable | Draft, In review, Changes needed, Approved, Published if independently released | Search, generation, validation jobs | Rights/provenance, factual tier, asset type, and placement remain separate fields |
| Social / video asset | Draft, In review, Changes needed, Approved, Scheduled, Published | Generation, QA, render, upload/publish jobs | Platform, format, selected reference assets, delivery status |

### State mapping from existing tools

| Current value/action | Target meaning |
|---|---|
| `draft` | Draft |
| `pending_review`, `needs_human`, `pending` when it means an editorial decision | In review (show exact review reason) |
| `rejected` | Changes needed when returned for revision; if permanently declined, use a separate declined disposition with reason |
| `approved` | Approved |
| `scheduled` | Scheduled |
| `published` | Published |
| `queued`, `running`, `failed`, `complete` for jobs | Processing state, never editorial state |
| `reviewed: true` on citations | Insufficient to infer resolved; use the recorded disposition/reason or migrate to an explicit one |
| `dismissed`, `skipped`, `archived` | Disposition/history, never a success state |

## 4. Golden-path screen flows

The flow below treats one article package as the parent record. Each screen preserves its project context and shows downstream deliverables so entity and media work cannot disappear between tools.

### Screen 1 — Topic leads

**Shown** — lead title/topic, why it surfaced, source/trend context, existing related articles/entities, suggested angle, candidate questions, and duplicate/scope warnings. Actions to research entities/relationships are visible but do not create unsupported claims.

**Decision** — Is this worth investigating now, and what precise question/angle should research answer?

**Actions and outcomes** — `Start investigation` queues the first attempt on an accepted brief. Submit brief moves Draft to In review and Accept moves it to Approved; `Edit brief` saves scope/questions; `Defer` requires a reason and date/condition; `Decline` requires reason; `Open related work` navigates without losing lead context.

**Next stage** — `/admin/research/projects/[id]`.

### Screen 2 — Investigation

**Shown** — assignment brief, agent roster actually selected and why, run stages, per-stage status, cost/latency if available, errors/retries, source inputs, coverage limits, extracted candidate entities, and links to findings. Editorial state and processing state are separately labeled.

**Decision** — Is the research complete enough to review, or should a failed/incomplete stage be retried or the brief revised?

**Actions and outcomes** — `Retry failed step` requeues only that idempotent step; `Revise brief` creates a new run/version and preserves prior results; `Review evidence` opens claim/source table; `Stop run` previews affected outputs and records cancellation after acknowledgement.

**Next stage** — `/admin/research/projects/[id]/evidence`. Research completion does not automatically approve article claims.

### Screen 3 — Evidence review

**Shown** — one claim per row, claim type (documented/interpretive/allegation/speculative), source passages and links, source metadata, independence/reliability signals, agent provenance, cross-validation notes, unresolved contradictions, citation resolver outcome, and which checks ran/failed/skipped. Filtering by unresolved issue and source is available.

**Decision** — Which claims are sufficiently supported, require qualification, need another source, or should be excluded?

**Actions and outcomes** — `Accept with evidence`, `Request source`, `Qualify claim`, `Mark disputed`, or `Exclude` record a reason and preserve history. Automated checks may suggest; they do not mark ambiguous support as verified.

**Next stage** — Create article draft opens `/admin/editorial/articles/[id]` with accepted and qualified findings. Source requests open citation work. Disputed claims need explicit treatment or exclusion before approval.

### Screen 4 — Article workspace

**Shown** — article version tabs with a side-by-side diff; claim-linked citations; review flags anchored to text; required deliverables checklist for citations, people/institutions/artifacts, relationships, media, interactive elements, and article metadata. Entity candidates show current dossier status and proposed links. Each deliverable links to its detail queue while keeping the article header/context present.

**Decision** — Is each version accurate, coherent, complete, and ready for editorial approval? Which related deliverables are required before publish?

**Actions and outcomes** — `Edit` saves a new version; `Request changes` returns an in-review revision to Changes needed with anchored findings; `Run checks` records check status and does not imply approval; `Open entity review` and `Open citation issues` preserve article context; `Submit package for review` snapshots versions and deliverable states.

**Next stage** — Open `/admin/editorial/entities?project=[id]` from the checklist. Submitted packages stay In review and blocked pending required work.

### Screen 5 — Entity and relationship review

**Shown** — new entity stubs, duplicate-merge candidates, and relationship proposals as separate queues. Entity card includes name/type, article/project context, candidate dossier, sourced facts, conflicts, and existing links. Relationship card includes endpoints, typed edge, evidence excerpt/source, confidence if supplied, and **Documented / Suspected / Disputed** evidence status. Before/after graph preview shows the effect of accepting or merging.

**Decision** — Is this the right entity? Is the proposed relationship supported, uncertain, disputed, or wrong? Does a dossier need creation/update?

**Actions and outcomes**

| Queue | Decision controls | Completion |
|---|---|---|
| Stub | Compare aliases, conflicts and sourced fields. Link an existing identity or create a dossier draft, submit and approve reviewed fields. | Save canonical ID and revision. Reject false matches with reason. |
| Merge | Choose survivor and field values. Preview aliases, redirected links, evidence and affected articles. Resolve self-links and conflicting edges before confirmation. | Close after confirmed merge or Keep distinct with reason. On conflict reload both IDs and preserve selections for comparison. |
| Relationship | Confirm canonical endpoints, direction and type. Attach a citation or enter source, locator and excerpt. Mark support or contradiction. Choose Documented for direct support, Suspected for indirect evidence with rationale, Disputed for contested evidence with competing accounts visible. | Require evidence and explicit status to approve individually. Preserve status after approval. Request evidence returns Changes needed to an owner. Reject with reason closes the proposal. |

Today use per-entity Research + draft and inspect existing connections. Never infer approval from an existing link. Once automatic proposals arrive, open the proposed diff first and use manual research for gaps.

**Next stage** — Show reviewed/total by kind. Rejection leaves required replacements outstanding. Complete means required items satisfied and optional items decided or deferred with owner, reason and revisit date. Missing input shows Awaiting proposals until a batch is confirmed empty. Return to `/admin/editorial/articles/[id]/review` with refreshed checklist.

### Screen 6 — Package review

**Shown** — selected article editions, diff, evidence/citation status, unresolved and resolved flags, entity/dossier completion, relationship evidence, media selection/provenance/rights, interactive behavior/inputs, accessibility checks, and the set of derivative assets that will need review if claims change.

**Decision** — Approve the package, request specific changes, or hold publication with an explicit reason.

**Actions and outcomes** — `Approve` moves eligible article deliverables to Approved and records version; `Request changes` moves selected items to Changes needed; `Hold` leaves the package In review with blocker reason; `Publish` is enabled only for approved version and required deliverables. Each status transition has a visible consequence.

**Next stage** — Confirm slug and editions. Show live URL and revision after publication. On rejection retain Approved with blocker and recovery link. Create social post opens a linked Draft at `/admin/distribution/content/[id]`.

### Screen 7 — Post workspace

**Shown** — approved article facts/claims, channel/format selector (X, Instagram, Facebook, YouTube/video), generated copy and assets, source claim links, reference media, rights/provenance, aspect ratio/safe area, carousel/storyboard sequence, and explicit asset-load state. Platform preview resembles the target app and uses the exact scheduled payload.

**Decision** — Is this adaptation compelling, accurate out of context, visually faithful, and formatted correctly for its platform?

**Actions and outcomes** — `Generate draft` creates Draft assets; `Replace asset` shows the chosen source and consequences; `Run QA` displays checks that actually ran; `Edit` creates a revision; `Submit for approval` moves to In review. A failed reference/design fetch shows an error and retry, never “no image selected.”

Show “Couldn’t load designs” with Retry on error, “No designs generated” with Generate on empty success and “Choose an image” when candidates exist without a selection. Missing required media blocks submission.

**Next stage** — Open `/admin/distribution/content/[id]/review`.

### Screen 8 — Post review

**Shown** — For an X thread render the exact delivery revision with account, ordered text, link, selected crop and alt text per segment. Show source revision, rights and QA alongside.

**Decision** — Can this exact payload ship?

**Actions and outcomes** — Approve locks the revision. Request changes returns anchored notes to the editor. Publish now starts delivery only from Approved.

**Next stage** — Open `/admin/distribution/calendar?post=[id]` or follow immediate delivery to screen 10.

### Screen 9 — Calendar

**Shown** — Approved selection, account, local date, time, timezone, UTC instant, conflicts and affected posts.

**Decision** — Which posts should run and when?

**Actions and outcomes** — Resolve ambiguous or invalid times before Schedule. Only confirmed rows become Scheduled. Unschedule returns confirmed cancellations to Approved. Show individual failures inline.

**Next stage** — Follow the selected record to delivery when due.

### Screen 10 — Post workspace

**Shown** — Attempt, timestamp, remote IDs and links per segment, delivered revision, article and project.

**Decision** — Did the complete post arrive?

**Actions and outcomes** — All receipts mark Published. Partial or unknown delivery retains prior editorial state with a blocker. Reconcile remote IDs before retrying confirmed missing segments. Require manual verification where reconciliation is unavailable.

**Next stage** — Recently completed links to the receipt. Open `/admin/distribution/performance?post=[id]` for that revision.

## Implementation notes and dependencies

- Claude’s graph pipeline is expected to provide three review inputs: new entity stubs, auto-proposed typed edges with evidence/status, and duplicate-merge candidates. The UI needs stable IDs, source/evidence references, proposal status, and a way to submit review outcomes. Flag any missing fields during integration rather than inventing them in the console.
- Citation data currently has `reviewed` plus resolver fields. The target queue needs explicit issue category and disposition. Until those exist, show conservative triage states and retain the raw resolver result; do not imply claim support from source existence.
- Article versions must be immutable snapshots once submitted/published so reviewers can compare and social/video assets can reference the version used.
- Graph evidence status (Documented/Suspected/Disputed), editorial lifecycle, and job processing state are three separate dimensions. The UI must not collapse them into one badge.
- Remove convergence score from all admin surfaces per decision already made. Replace ordering with status, age, missing deliverables, and explicit readiness blockers.
- Future video pipeline fits the same content package: script/shot list, reference manifest, generated vs archival footage labels, rights, timeline/storyboard, per-clip source, captions, thumbnail, channel versions, QA, approval, scheduling, and delivery status.

### Integration checkpoints

Paths below are relative to `unraveled/src`. These are requirements for rollout.

| Existing code | Required capability |
|---|---|
| `app/admin/page.tsx`, `app/admin/distribution/page.tsx` | Migrate view dispatch before adding root redirects. Hide unsupported format actions. |
| `app/api/admin/health/citations/route.ts` | Replace the 100-row cap with cursor paging. Preserve exact filtered totals. Replace reviewed-only writes with confirmed dispositions. Audit legacy reviewed rows separately before migration. |
| `lib/people.ts`, `app/api/graph/route.ts`, `app/api/admin/dossier/entities/research/route.ts` | Confirm proposal batch completion, stable endpoint and revision IDs, evidence write support, merge impact preview and atomic confirmation with graph owner. Disable unavailable writes. |
| `app/api/admin/publish/route.ts` | Retain QA and scope guards. Bind topic and slug to approved revision IDs and verify readiness at write time. |
| `app/api/admin/social/{pieces,schedule,publish}/route.ts` | Scheduling currently targets approved pieces by topic. Until per-post writes exist, label Schedule topic, preview all affected IDs and times and require batch confirmation. Disable if the server cannot enforce that selection. Apply equivalent scope checks to cancellation. |

Every mutation sends record ID, expected revision, action, reason when required and a retry key. Verify authorization and affected rows. Record actor, time, before/after and result. Keep pending rows visible. On timeout reconcile by key before retry. On confirmed success refresh affected counts, checklist and list. If refresh fails mark stale with timestamp.

## Build sequence

1. Implement shared labels/state presentation and truthful queue/data states; rename Command Center consistently.
2. Establish canonical routes and migrate sidebar links, adding redirects from existing URLs.
3. Build Command Center sections with exact filtered destinations and open/visible counts.
4. Build the article workspace and shared package readiness panel; connect existing dossier and review screens.
5. Add dedicated citation and entity/relationship queues against the supplied contracts.
6. Rework Distribution Content and Calendar around one post/asset record and platform-native previews.
7. Add system operation visibility and retire duplicate/legacy entry points only after their work is reachable in the new IA.

## Acceptance criteria

- Every sidebar item, page title, breadcrumb, and linked destination uses the same name.
- Command Center has Needs my action, Running, Blocked, and Recently completed; each item opens the exact filtered record/queue.
- Every count states its scope and visible page size. Pagination reaches all records.
- A failed list fetch is visibly unavailable; a failed mutation leaves the record visible with an error and retry path.
- Editorial state, processing state, and evidence status are displayed distinctly.
- Users can trace every article version, citation, entity/relationship, media item, interactive, social asset, and video asset back to its parent project and the version of facts it uses.
- Entity and relationship work has a queue and completion state; article readiness shows unfinished required work.
- No article or social/video item becomes Approved merely because generation, QA execution, or job processing succeeded.
- Scheduled/published states reflect actual platform delivery results.
- Convergence score is absent from admin lists, sorting, outlines, and analytics.


### Walkthrough tests

1. Seed 137 open citations including seven unavailable checks. Expect 130 actionable and seven blocked. Full queue pages show 50, 50 and 37 unique records. Fail Ignore on page two. Preserve the row, reason and counts. Retry successfully once and expect 136 open.
2. Load an empty graph batch and then simulate a failed fetch. Only the first can complete an otherwise satisfied checklist. Approve a Suspected edge and verify its label and passage survive a duplicate merge.
3. Submit two editions, change one after review starts and try approving the stale pair. Expect conflict and no publication. Verify the previous live revision remains accessible.
4. Approve two posts for one topic. Verify the calendar discloses both before batch scheduling. Fail segment two of a thread. Expect no Published badge and no resend of segment one.
