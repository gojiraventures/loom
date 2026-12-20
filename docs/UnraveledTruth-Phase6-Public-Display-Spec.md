# Phase 6 — Public Display Gating & Labeling

**Status:** spec (not started). Needs explicit go before deploy — this is the
first graph work that changes what the public sees.

**Depends on:** migration 009 provenance columns (done), cross-family verifier
(done), backfill + verification (done), entity dedup (in progress).

## 1. Goal

Put the verified knowledge-graph edges in front of readers, honestly, per the
two locked decisions from the workspace spec §9:

- **Decision #2:** suspected / disputed ties *may* be shown publicly, but always
  **labeled** ("reported / unconfirmed") and **sourced**.
- **Hard stop:** anything not independently verified — i.e. `review_state <>
  'approved'` — **never** reaches the public site. (The 3 currently-queued
  living-person edges are the live example.)

So Phase 6 is two things: a **gate** (only approved edges go public) and a
**label** (approved-but-suspected edges are visibly marked and sourced).

## 2. Current state & the gaps (grounded in code)

The public graph has **three** consumers, and **none** of them currently gate or
label by provenance:

| Layer | File | Gap |
|---|---|---|
| Graph API | `src/app/api/graph/route.ts` | Reads `people_connections`, `institution_connections`, and `people_institutions` with **no `review_state` filter** → queued/unconfirmed edges leak to the public graph. Exposes no `epistemic_status`. |
| Person profile | `src/lib/people.ts:155` `getPersonConnections` → `people_connections` view, `select('*')` | No filter, no status. Rendered at `src/app/people/[slug]/page.tsx:453`. |
| Institution profile | `src/lib/institutions.ts` (`getInstitutionConnections` / `getPersonInstitutions`) | Same. Rendered at `src/app/institutions/[slug]/page.tsx`. |

And the **views themselves don't carry the provenance columns**:

- `people_connections` selects `id, source/target, relationship_type,
  description, strength, bidirectional, start_year, end_year` — **no
  `review_state`, `epistemic_status`, `confidence`, `evidence`.**
- `institution_connections` likewise (has `covert/declassified`, not ours).
- `people_cards.relationship_count` / `institution_cards.relationship_count` are
  computed from the **unfiltered** view/base tables, so public counts currently
  include unapproved edges.

The base tables (`people_relationships`, `institution_relationships`,
`people_institutions`) **do** have `review_state`, `epistemic_status`,
`confidence`, `evidence` (migration 009). The work is plumbing them through.

## 3. Design

Gate at the **data layer** (so every consumer — current and future — is
protected by default), label at the **UI layer**.

### 6a — The gate (safety; no visible labels yet)

**One migration** (`010_public_graph_provenance.sql`) rewrites the two views to
(a) filter to approved and (b) expose provenance:

```sql
-- people_connections: add WHERE + provenance columns to BOTH halves of the UNION
...
  r.relationship_type, r.description, r.strength, r.bidirectional,
  r.start_year, r.end_year,
  r.epistemic_status, r.confidence, r.evidence        -- NEW
FROM people_relationships r JOIN ... 
WHERE r.review_state = 'approved'                      -- NEW (both UNION arms)
```

Same for `institution_connections`. Legacy hand-authored edges already carry
`review_state='approved'` (009 default), so this filter keeps them and drops
only pipeline `proposed`/`rejected`.

For `people_institutions` (queried directly, not via a view): add
`review_state`, `epistemic_status`, `confidence`, `evidence` to the three
`.select(...)` lists and append `.eq('review_state','approved')` in:
- `src/app/api/graph/route.ts` (the `piEdges` query)
- `src/lib/people.ts` `getPersonInstitutions`
- `src/lib/institutions.ts` institution-side people query

Because `people_cards.relationship_count` counts through `people_connections`,
filtering the view **auto-corrects the public counts** — no extra work.

**Result of 6a:** the 3 queued edges disappear from the public graph and
profiles; nothing else changes visually. This is a pure tightening — low risk,
shippable on its own.

### 6b — The label (visible)

Pass `epistemic_status` + a source through to the UI and render a badge.

**Label model:**

| `epistemic_status` | Badge | Styling | Source shown |
|---|---|---|---|
| `documented` | *(none)* | normal edge | — (tooltip can still show it) |
| `suspected` | `REPORTED · UNCONFIRMED` | dashed line / amber accent | first `evidence[].source_url` as a link |
| `disputed` | `DISPUTED · SOURCES CONFLICT` | dashed / red accent | source link |

**Source:** use the first `evidence` element with a non-null `source_url`
(domain as link text, e.g. "nature.com"). The verifier required evidence for any
approved edge, so an approved suspected edge always has at least one. If somehow
absent, show `source on file` (no fabricated link — per CLAUDE.md).

**Confidence:** do **not** render the raw 0–1 number (CLAUDE.md "CONFIDENCE
NUMBERS" — avoid implying measured precision). If we want a strength cue, show
countable corroboration — "2 sources" — derived from `distinct evidence_urls`.

**Render sites:**
1. `src/components/graph/GraphExplorer.tsx` — style edges by `epistemic_status`
   (dashed for suspected/disputed); edge detail panel shows badge + source.
2. `src/app/people/[slug]/page.tsx` ~L453 relationship list — badge + source per
   row. New small component `src/components/graph/EdgeProvenanceBadge.tsx`.
3. `src/app/institutions/[slug]/page.tsx` — same badge component.

A single shared `EdgeProvenanceBadge` keeps the three sites consistent and reads
`epistemic_status` + `evidence` off the row (now exposed by 6a).

## 4. Safety invariants (must hold / test)

1. No edge with `review_state <> 'approved'` appears in `/api/graph`, any person
   profile, or any institution profile. (Unit/integration: seed a `proposed`
   edge, assert absent from each.)
2. Every publicly shown `suspected`/`disputed` edge renders the badge **and** a
   source. (Component test with a suspected row.)
3. `documented` edges render with no badge.
4. Public `relationship_count` on cards matches the count of approved edges only.
5. Legacy hand-authored edges (proposed_by null, review_state approved,
   epistemic_status documented) show exactly as today — unlabeled.

## 5. Rollout

- Ship **6a first** (gate). Verify the 3 queued edges are gone from public, graph
  still renders, counts drop appropriately. Low risk.
- Then **6b** (labels). Visual QA on a known suspected edge (e.g. a Vallée tie
  once approved) and a documented one.
- Both deploy to production the same way the review workspace did (branch →
  merge to `main` → deploy), which also resolves the outstanding branch-hygiene
  note.

## 6. Out of scope (follow-ups)

- Public display-name polish for merged entities (some survivors carry a
  parenthetical, e.g. "Central Intelligence Agency (CIA)").
- Evidence/quote expansion UI (showing the actual supporting quote on click) —
  nice-to-have; the source link covers decision #2's "sourced" requirement.
- Splitting malformed compound entities ("William Becker and Bethe Hagens").

## 7. Estimate

- 6a: ~1 view migration + 3 query edits + filter. Small, mechanical.
- 6b: 1 shared badge component + 3 render-site edits + edge styling. Small-medium.

No pipeline changes; no research re-run; no new model calls.
