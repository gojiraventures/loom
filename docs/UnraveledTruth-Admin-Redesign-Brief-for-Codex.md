# Brief for Codex — Admin Console Redesign

**From:** Mike (product owner)
**Date:** 2026-12-16
**Purpose:** Turn your Dec 15 admin technical review from a *diagnosis* into a *buildable redesign* of the admin operator console.

---

## 0. Division of labor — read this first

There are two tracks running in parallel. **Stay in yours.** This avoids us redesigning the same thing twice or designing around things that are changing.

### Claude is handling (do NOT redo or redesign these):
- **Product strategy + roadmap** (fix-it → go-to-market). See `docs/UnraveledTruth-Product-Roadmap.pdf` and `TODO.md`.
- **Public-facing product changes:** removing the convergence score + adding a "Where this lands" verdict; making citations visible on public pages.
- **The knowledge-graph / relationships data model + pipeline** reimagining — auto-generating evidenced, status-typed edges; entity resolution.
- **Research pipeline / truth-checking integrity** (agent logic, citation gate, QA).
- **Business model / pricing** (deferred on purpose).

### You (Codex) own:
- **The admin operator console** — its information architecture, navigation, naming, interaction patterns, and screen-level UX. The whole "it's complex and overwhelming to run this thing day-to-day" problem.
- Your job now is **the redesign, not another review.** You've already diagnosed it well; produce the thing we can build from.

---

## 1. Your mandate

Take your own Dec 15 review (`docs/UnraveledTruth-admin-technical-review.md`) and deliver a concrete, buildable redesign of the admin. Your review nailed the problem — *"the information architecture has grown around features rather than the jobs an operator needs"* and *"the biggest admin gap is operational closure."* Now solve it.

## 2. Deliverables (produce all four)

1. **New admin sitemap / IA.** A consolidated, consistently-named structure (your review proposed ~7 areas: Command Center, Research, Editorial, Knowledge & Media, Distribution, Growth, System Operations — refine as needed). Kill the "Command Center / Archive Room" name collision. One name per destination across sidebar, page title, breadcrumb, and dashboard link.
2. **Command Center rebuilt as an action inbox.** Not a dashboard. Organize around **Needs my action / Running / Blocked / Recently completed.** For each tile: its definition, a count *with scope* (open vs visible), and the exact filtered destination it links to. (Your review's Finding #2 and the acceptance criteria already sketch this — finish it.)
3. **One lifecycle state vocabulary**, delivered as a small state machine, applied across Studio / Editorial / Dossier Workshop / Content Health / Distribution: **Draft → In review → Changes needed / Approved → Scheduled → Published.** Keep *processing* states (Queued, Running, Failed) separate from *editorial* states. Show states + transitions + which tool uses which.
4. **Golden-path screen flows** for one end-to-end journey: lead → investigate → review evidence → edit/approve dossier → produce social asset → preview/approve/schedule → published. Low-fi wireframe level is fine. Per screen: *what's shown · what decision is being made · what each action does · what the next stage is.*

## 3. Hard constraints — design around these (decisions already made on Claude's track)

- **The convergence score is being REMOVED.** Do not design any admin screen around it, and do not try to "fix" it. Strip score columns/sorts from the dossier list, studio outline, and analytics; replace score-based sorting with something operator-useful (status, queue age, readiness). Assume it's gone.
- **The knowledge graph is being promoted to first-class.** Entity + relationship work is moving from a best-effort, non-blocking side effect to an **owned operator deliverable.** Design the admin so reviewing/approving entities and relationships is a visible job with its own queue and a completion state — not an afterthought buried in a tab. Edges will carry **evidence** and a **Documented / Suspected / Disputed** status that an operator must review.
- **Lifecycle vocabulary is the backbone.** Everything else hangs off deliverable #3. Get it right first.
- **Fold in the P0 trust bugs** from your review: failed fetch must not render as empty data, failed mutation must not silently disappear (the "dismiss looks successful on a failed save" bug), counts must state open-vs-visible. These aren't separate work — bake the fixes into the redesign.

## 4. Seams — coordinate, don't own both sides

- **Entity / relationship operator UX (the graph).** *Claude owns the data model + what the pipeline emits* (new entity stubs needing review, auto-proposed typed edges needing approval, documented/suspected status, duplicate-merge candidates). *You own the operator UX over it* — how someone reviews/approves/merges duplicates, sets documented-vs-suspected, and attaches evidence to an edge. Design assuming the pipeline hands you those three input types. Flag anything you need that isn't listed.
- **Citation issues queue.** Your review already redesigned this well (real issue categories, explicit resolution actions, truthful counts) — keep it. The *states* the UI exposes depend on the citation gate (Claude's track). Design the queue to these states: `needs source lookup · source unavailable · possible duplicate · needs claim review · resolved · ignored-with-reason · check-unavailable`. Flag any state you need that the pipeline doesn't emit yet.

## 5. Out of scope (owned elsewhere — don't touch)

- Public-facing pages (`/topics`, `/people`, `/explore`, home, `/method`, `/about`) — Claude.
- Research pipeline internals / agent logic / scoring — Claude.
- Business model, pricing, paywall tiers — deferred.
- Re-running or re-writing the diagnosis. Produce the redesign.

## 6. Build from + ground-truth notes

**From your own review, lean on:** "What the current hierarchy communicates," "Navigation and naming," Detailed findings 1–5, the **Tool-by-tool capability and improvement map** (richest source for the IA), the Suggested overhaul plan, Prioritization P0–P3, and the CXO/CTO/CIO/CCO lenses.

**Ground-truth you should know (verified by code scan):**
- `supabase/schema.sql` and `src/types/index.ts` are **STALE.** The live entity/graph tables (`people`, `institutions`, `people_relationships`, `people_connections`, `people_institutions`, `institution_relationships`, `people_topics`, `institution_topics`) exist only in application code — they were applied directly to Supabase, not via migrations. **Trust the code** (`src/lib/people.ts`, `src/app/api/graph/route.ts`, `src/app/api/admin/**`), not `schema.sql`.
- Relationship **edges are currently created by a manual, per-entity admin "Research + draft" action** (`src/app/api/admin/dossier/entities/research/route.ts`). Today the operator is effectively authoring the graph by hand, one entity at a time. After Claude's graph work, the operator role shifts from **author → reviewer/approver** of auto-proposed edges. Design for the future reviewer role, but note the transition in your flows.

## 7. Output format

A redesign doc containing: the **sitemap** (as a tree), the **Command Center tile spec** (as a table: tile · definition · count scope · destination), the **lifecycle state machine** (states · transitions · which tools use them), and the **golden-path flow** (one screen per step, each with: shown / decision / actions+outcomes / next stage). Low-fi is fine. **Buildable is the bar** — someone should be able to implement from it without re-interviewing you.
