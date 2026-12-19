# Spec — Article Review Workspace + Knowledge Graph (Claude's deep track)

**Owner:** Claude (deep build)
**Status:** Spec for approval — not yet building
**Date:** 2026-12-19
**Decision locked:** "Workspace + graph together" — build the knowledge-graph data model + pipeline *underneath* an article-centered review workspace, so the workspace has real content and the graph finally gets built as a first-class asset.

---

## 0. The one-sentence bet

Stop treating the knowledge graph as a side-effect you hand-author one entity at a time. Make the pipeline **propose** evidenced, status-typed relationships, and give the operator **one article-centered screen** to approve them alongside QA, citations, and publishing. The workspace is the graph's cockpit.

## 1. Why these two things are actually one thing

Codex's priority list wanted an "article review workspace" with a "people and organizations" panel — but left the knowledge graph off the build list. You can't have the panel without the graph: a review screen for entities/relationships is empty unless the pipeline is emitting entities and relationships *to review*. So the graph (the data + pipeline) and the workspace (the surface) are the same deliverable from two ends. Build them together.

## 2. Division of labor (holds from the Codex brief)

- **Claude owns:** the graph data model, the pipeline that emits proposals, and the **article review workspace** screen itself (because it's the graph's operator surface + evidence-first dossier review).
- **Codex owns:** the admin shell, nav/IA, shared interaction patterns, and the *other* admin screens. The nav/home simplification is already done in the local tree (build passed, not deployed — and the Buffer changes in that checkout must be excluded from any deploy).
- **The seam:** the pipeline hands the workspace three input types (§4). Codex's shell wraps the workspace; Claude builds its insides.

---

## 3. Current state (ground truth, from code — `schema.sql` is stale, don't trust it)

- Entities: canonical `people` / `institutions` tables, deduped by slug. **This is already good — don't rebuild it.**
- Edges: `people_relationships` keyed on `(person_a_id, person_b_id, relationship_type)`; `people_connections`, `people_institutions`, `institution_relationships` similar. Connections carry `start_year, end_year, covert, declassified, membership_status`.
- **The gaps (this is the work):**
  1. Edges carry **no evidence** (no link back to the finding/source that supports them).
  2. Edges carry **no epistemic status** — nothing distinguishes a documented fact from a suspected tie. (Defamation risk: a suspected link rendered as asserted fact is a real liability.)
  3. Edges carry **no confidence** and **no proposed-vs-approved distinction**.
  4. Edges are **hand-authored**: the pipeline only produces `suggested_relationships`; a human creates each edge via the per-entity "Research + draft" action (`api/admin/dossier/entities/research`). Entity extraction itself is **best-effort / non-fatal** (`editor-pass` wraps it in try/catch) — so entities silently don't get created and nobody knows.

---

## 4. Layer A — what the pipeline must emit (the graph)

Promote entity + relationship generation from a silent side-effect to an **owned deliverable that produces proposals** (never auto-published truth). After a research run, the article produces three reviewable queues:

1. **Entity stubs needing review** — new `people`/`institutions` the run surfaced, in `draft` status, with the finding(s) that introduced them.
2. **Proposed typed edges** — each with: `relationship_type`, the two endpoints, **an evidence array** (finding id + source + quoted support), a **status** (`documented` / `suspected` / `disputed`), and a **confidence** score. Proposed, not live.
3. **Duplicate-merge candidates** — pairs the fuzzy name match (`ilike`) thinks might be the same entity, surfaced for a human merge decision instead of silently auto-merging (today's dedup is a dedup *risk*).

### Data-model additions (new, additive — won't break existing rows)
- Edge tables gain: `evidence jsonb[]` (each: finding_id, source_url, quote), `epistemic_status` (`documented|suspected|disputed`), `confidence numeric`, `review_state` (`proposed|approved|rejected`), `proposed_by` (pipeline run id).
- Applied as a real migration (not direct-to-Supabase — stop widening the schema.sql drift).

### The cost nuance (directly answers "don't re-run research")
The graph change only affects **future** runs. To give the workspace content for **already-published** articles *without* a full re-research:
- Run a **one-time entity+edge extraction pass over stored findings** — it re-reads text you already paid for; it does **not** re-run the research agents. Far cheaper than a re-run, batchable, and gated.
- **Recommendation:** do the backfill this way, in batches, with a dry-run count first. Full re-research stays off the table.

---

## 5. Layer B — the Article Review Workspace (the surface)

One article-centered screen. Everything a single article needs to go live, in one place, in one lifecycle. Operator role shifts from **author → reviewer/approver**.

```
┌─ ARTICLE: "<title>"            state: In review ─┐
│  readiness: ●blocking ○advisory  [Approve] [Send back] │
├────────────────────────────────────────────────┤
│ QA FINDINGS        fact-check / contradiction / deterministic
│ CITATION ISSUES    categorized + per-row resolution (reuse tree work)
│ PEOPLE & ORGS  ← the graph surface
│    • entity stubs to confirm / merge (dup candidates)
│    • proposed edges: approve · set documented/suspected/disputed ·
│      attach/adjust evidence · reject
│ PUBLISH STATUS     draft/live, what changes on approve
└────────────────────────────────────────────────┘
```

- **Readiness checklist** gates publish: blocking items (unresolved QA blockers, unreviewed `suspected` edges that would render publicly) must clear; advisory items don't block.
- **Every action states its outcome** and shows failures (no optimistic success on a failed save — the review's P0 trust bug).
- **Approve** shows the next destination (distribution/schedule/complete), doesn't silently move it. **Send back** preserves the specific findings and routes them.

---

## 6. One lifecycle vocabulary (shared with Codex's shell)

Editorial states: **Draft → In review → Changes needed / Approved → Scheduled → Published.**
Processing states (**Queued, Running, Failed**) stay separate from editorial states — never mixed. The workspace reads editorial state; the pipeline owns processing state.

---

## 7. Guardrails (non-negotiable)

- **Defamation safeguard:** `suspected`/`disputed` edges must never render publicly as asserted fact. Public display is gated on `epistemic_status` + `review_state = approved`. This is a publish-blocker, not a nicety.
- **No auto-merge of entities** — fuzzy matches become merge *candidates* for human review.
- **No public publish of unreviewed edges** — proposed edges are invisible to the public product until approved.
- **Edges are claims, not truth** — the whole model is "the pipeline proposes, a human disposes."

---

## 8. Build order

| Phase | What | Re-run cost |
|-------|------|-------------|
| 1 | Edge data model: evidence + epistemic_status + confidence + review_state (migration) | none |
| 2 | Pipeline emits the 3 proposal queues (§4); make entity extraction a tracked deliverable, not silent | future runs only |
| 3 | One-time backfill over ALL published articles' stored findings (dry-run count first) | cheap, no re-research |
| 4 | Auto-approve logic + "Recently auto-approved" audit lane (living-private-individual hard stop) | none |
| 5 | Article Review Workspace screen (QA + citations + People/Orgs + readiness + approve/publish) | none |
| 6 | Public-side gating: documented shown plainly; suspected/disputed shown labeled + sourced; unreviewed hidden | none |

## 9. Decisions (LOCKED 2026-12-19)

1. **Backfill scope — ALL at once.** One batched pass over every published article (dry-run count still runs first so we see volume before firing).
2. **Suspected ties in public — SHOW, labeled + sourced.** Suspected/disputed ties render publicly labeled "reported / unconfirmed" with the source attached — gated on having real evidence + being approved. On-brand: rigor made visible, receipts shown.
3. **Auto-approve — ON now.** High-confidence edges auto-approve immediately; no human pre-gate.

### The two axes (so #2 and #3 don't collide)
- **confidence** = how sure the extractor is that the source actually supports this edge (a reading-certainty score).
- **epistemic_status** = `documented` (established/corroborated) · `suspected` (alleged/reported by a source) · `disputed` (sources conflict).
- You can have a *high-confidence suspected* edge: the extractor is sure Source X *alleges* the tie, but it's still an allegation. Auto-approving + publishing that (per #2 + #3) is fine for a public figure — it's the standard "reported, per [source]" shield — but it's the defamation tail for a living private individual.

### The one guardrail I'm adding (override me if you want)
Honoring all three choices, with exactly one hard stop:
- **A `suspected`/`disputed` edge naming a living private individual never auto-publishes — it queues for a human.** Everything else (documented edges; anything about public figures, institutions, or deceased people) flows straight through auto-approve. This is a small slice, so your speed/low-load intent is almost fully intact — it just removes the one case that's an actual legal liability.
- **Because auto-approve runs on an uncalibrated score across the whole corpus, every auto-approved edge is reversible and audited after the fact:** a "Recently auto-approved" lane surfaces a random sample + every auto-published tie about a living person, so you can spot-check and bulk-revert (approved → rejected un-publishes it) if the score turns out noisy. Post-hoc audit, not a pre-hoc gate — fits "auto-approve now," just keeps a recovery path.
