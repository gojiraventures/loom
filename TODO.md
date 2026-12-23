# UnraveledTruth — Product TODO & Deep-Dive Working List

> Working doc. Capturing the big things before we prioritize or build specs.
> **Rule for this doc: list and think, don't build.** Specs come after we rank.
>
> Source: synthesis of 6 LLM reviews (ChatGPT, Claude, Muse, Grok, Perplexity, Gemini) + our decisions.
> Last updated: 2026-12-16

**Status legend:** ✅ DECIDED · 🔍 NEEDS DEEP-DIVE · 💡 PROPOSED (not yet discussed) · 🧊 PARKED

---

## Strategic frame — where this is going

**End goal (Mike, 2026-12-16):** audience, traffic, awareness, demand. Business model is *not* nailed down yet and is downstream of that — get the offering and the reach right first, monetize second.

**The core thesis, from all the input combined:** the public reviews fear UT *looks* less rigorous than it is; Codex fears it *is* less rigorous than it claims. The growth reviews say the asset could be *infrastructure others build on*. So the bet is three words: **make the rigor real, make it visible, make it spread.**

**THE BAR (Mike, 2026-12-16): every LLM that audits UT should be blown away.** This is a design test, not vanity. An LLM is the most unforgiving reviewer there is — immune to aesthetics, it checks sources, independence, and logic. All six reviews were *impressed but hedged* ("couldn't verify," "agents aren't truly independent," "I'd have to audit page by page") because we gave them nothing to audit. Clear that bar and you've cleared every human skeptic too.

**The unifying design principle this implies — the Auditable Evidence Trail.** Expose the intellectual audit trail on every investigation: which sources were independently discovered, which claims were challenged and *rejected*, where agents disagreed, what contradicts the hypothesis, what would change the finding. Human-readable AND machine-readable. This single principle is the spine of A (kill the fake score), C (visible citations → full trail), B (structured graph), and M (the trail must be *real*). ChatGPT called it "genuinely innovative in consumer publishing" — nobody in the space does it.

**Why the bar is also the growth engine:** in the AI-search era, *an LLM blown away = an LLM that cites you.* Clearing the bar IS distribution (ties credibility + growth into one move; see O and the structured/RAG-ready angle).

**North star:** *Never sacrifice curiosity for credibility. Never sacrifice credibility for curiosity.*

**Five axes everything falls under:**
1. **Credibility — visible** (A score · C citations · F bylines · G corrections · K QA bugs · D variety) — look as rigorous as you are.
2. **Credibility — real** (M pipeline integrity · N auth) — be as rigorous as you claim.
3. **The asset / moat** (B knowledge graph + relationships) — the compounding thing nobody can copy fast.
4. **Growth / distribution** (O) — the engine for the actual goal: audience + demand.
5. **Operator capability** (L admin) — can we actually run and scale this.

Business model (P) sits across all five and gets decided *after* A/B/C shape up.

> **Evaluation rule for this whole doc:** every item is a *claim to weigh*, not a mandate — whether it came from ChatGPT, Codex, or a subagent. Tags say how much we actually trust it. We rank on merit, not on who said it.

---

## A. Kill the convergence score — ✅ DECIDED

**Problem:** The 0–100 score promises precision it can't deliver. Measures *agreement*, not truth; every article has to walk it back. All 6 reviewers flagged it as the #1 point of confusion. Our own pipeline already hides it in 3 places (social agents suppress it, QA strips it from prose, editor-pass deletes "score of X/100").

**Decision:** Remove the *number* entirely. Keep the convergence *layer* (pattern agents, ConvergenceMap, `traditions_analyzed`, advocate/skeptic debate) — that's the substance.

**Replacement:** A plain-language **"Where this lands"** verdict sentence per article. Not a gauge. Lets some pieces end decisively (also fixes the formula problem, item D).

**Teardown already mapped (~60 files), 3 phases:**
- Phase 1 — stop *showing* it (UI: article page, cards, home hero, people/institution pages, OG images, /method, /about). ~20 files, mechanical. Drop in "Where this lands."
- Phase 2 — stop *generating* it (deterministic scorer + agent prompts that "own the score"). Keep analysis agents running.
- Phase 3 — schema cleanup (`best_convergence_score` column + JSONB fields). Optional/last; dead data hurts nobody.

**Open questions:**
- Exact copy/format of the "Where this lands" line — one sentence? a labeled callout? who/what generates it?
- Do we keep the ConvergenceMap viz as-is, or does it need a non-score framing too?

---

## B. Reimagine the knowledge graph / dossiers / relationships — 🔍 NEEDS DEEP-DIVE

**Problem:** It's the biggest long-term asset (3 reviewers said bigger than the articles) but it's currently an afterthought in the pipeline — generated as a byproduct, not a first-class persistent thing. Mike: "needs to be solid and deep."

**Target properties (the "solid and deep" definition):**
1. **Persistent canonical entities** — one node per real thing, reused + enriched across every article. *Entity resolution is the hard problem.*
2. **Typed, evidenced edges** — type + direction + claim + sources. Not generic "related to."
3. **Documented vs. Suspected vs. Disputed** — first-class status field on every edge. Defamation safeguard AND the brand (adversarial, "reader evaluates").
4. **Dossiers = views on the graph**, not hand-authored docs. Self-update when a new article touches a node.

**Big fork to decide:** Graph-first (build graph → write article from it) vs. Article-first with write-back (article proposes graph mutations → merged into canonical graph).

### Current state — GROUND TRUTH (from code scan; verify against live DB before acting)

**The data model is already first-class — do NOT rebuild it.** Canonical `people`/`institutions` tables deduped by slug, typed relationship vocabularies, article junctions (`people_topics`/`institution_topics`) with per-topic roles + `relevance_score`, a real public surface (`/explore`, `/people`). The foundation is good. The problem is *generation*, not storage.

**What's actually broken — evaluated and ranked (not "a review said so"):**
1. **🔴 Relationship edges are hand-built, one entity at a time.** The pipeline creates **zero** person↔person / institution↔institution edges. Every connection comes from a manual admin "Research + draft" click outside the automated flow (`dossier/entities/research/route.ts`). The "relationship graph" everyone calls the crown jewel is manually assembled. *This is the real bottleneck for "solid and deep."*
2. **🔴 Edges have no evidence and no clean documented-vs-suspected status.** Only free-text `description` + proxy signals (`strength`, `covert`, `declassified`, `membership_status`). No `sources` column/join. This is the defamation safeguard + B property 2/3, and it's a genuine schema gap.
3. **🟡 Entity resolution is fuzzy `ilike` name matching** → acknowledged duplicate risk. The "hard problem" is real and currently weakly handled.
4. **🟡 Node extraction is non-blocking** (the Codex #5 point). Real, but *lowest* priority — and Codex's fix (block publish on it) is likely wrong; it would gate articles on a flaky LLM step. Better: keep non-blocking, track as a **backlog/completion contract** surfaced per article.

**⚠️ Operational flag:** `supabase/schema.sql` + `src/types/index.ts` are **stale**. Live graph tables (`people_relationships`, `people_connections`, `people_institutions`, `institution_relationships`, etc.) were applied directly to Supabase and exist only in code, not migrations. Schema drift to reconcile before any schema work.

**How the reviews net out (evaluated):** Codex #5 was directionally right (non-blocking) but mis-emphasized — it missed that edges aren't auto-generated at all, and that the model is otherwise solid. The public LLMs were right that the graph is the asset; they couldn't see it's hand-built. B's priority is genuine, but the *work* is "auto-generate evidenced, status-typed edges in-pipeline + harden entity resolution," NOT "rebuild the data model" or "block publish on extraction."

---

## C. Proof-of-work on free pages (citations) — 🔍 NEEDS DEEP-DIVE

**Problem:** Reviewers said "citations are missing." Reality: citations exist, the full source stack is intentionally paywalled (that's the paid value prop — keep it). The *real* gap: the free page can read as confident assertion with nothing visibly attached, so skeptics/journalists bounce before they'd ever convert.

**Principle:** *Lock the vault, put the receipts in the window.* Gate the full stack; show that it exists.

**Proposed moves:**
- Inline citation markers `[1][2]` next to claims (clicking past the 3rd hits paywall).
- Visible source count — "14 sources · 3 shown free."
- Maybe one primary document surfaced free as a teaser.

**Why it's linked to A:** Once the score is gone, the free page loses its silent "this is rigorous" signal. Inline markers carry that weight instead.

**Open question:** Does the free article page currently show inline markers / source counts, or just prose? *(Need to confirm before scoping.)*

---

## D. Break the article formula / editorial variety — 💡 PROPOSED

**Problem:** Every article follows: familiar mystery → debunk fringe take → reveal a *better* mystery → academia dropped the ball → open question. Readers will detect the machinery (Grok, ChatGPT).

**Direction:** Let pieces land differently — some **decisive**, some genuinely **inconclusive**, some uncover **documented wrongdoing**, some just **celebrate human ingenuity** with no mystery. The "Where this lands" sentence (item A) is the mechanism.

**Open questions:** Is the formula enforced in prompts/section templates? Can we define 3–4 "article shapes" the pipeline can choose between?

---

## E. "Documented conspiracies" vertical — 💡 PROPOSED

**Problem:** Topic selection leans conspiracy-adjacent, which primes the Advocate side (Claude, Grok, Perplexity). Need to prove we're not credulous.

**Direction:** A vertical anchored in events with real paper trails — MKUltra, Operation Northwoods, COINTELPRO. Demonstrates the method on documented fact, not just contested claims.

---

## F. Named human editor + accountability — 💡 PROPOSED

**Problem:** No author, editor, or credentials anywhere. In an AI-content flood this matters more monthly (every reviewer touched it).

**Direction:** Name a human editor accountable for publication. Possibly bylines / "reviewed by."

---

## G. Corrections ledger — 💡 PROPOSED

**Problem:** No visible record of what changed and why (ChatGPT).

**Direction:** Public ledger — what changed in each investigation, why, what new evidence prompted it. Make changing our mind a feature. Nobody in the space does this.

---

## H. Positioning: "Own the receipts" — 💡 PROPOSED

**Problem / opportunity:** Why Files owns the *story*; we could own the *evidence library* (Grok, ChatGPT). Searchable, citable research layer creators pull from. CC BY license already points here.

**Direction:** A positioning/brand decision that influences homepage, /about, creators page. North star line: *"Never sacrifice curiosity for credibility. Never sacrifice credibility for curiosity."*

---

## I. Relevance > volume — 💡 PROPOSED

**Problem:** Padding (106 traditions for a 20th-c. naval legend) reads as noise, not rigor (ChatGPT, Grok). "65 agents" marketed as a number doesn't prove accuracy (all reviewers).

**Direction:** Prune irrelevant traditions/sources per topic. De-emphasize agent *count* in marketing; emphasize *process*. Possibly a relevance gate in the pipeline.

---

## J. AI imagery labeling — 💡 PROPOSED (touches current work)

**Problem:** AI illustrations can be mistaken for documentary evidence (ChatGPT). **Relevant to the active `feat/image-curator-v2` branch.**

**Direction:** Clear labels distinguishing AI-generated/conceptual art from authentic archival material. Prefer real archival where it exists.

---

## K. QA / assembly bug fixes — 💡 PROPOSED

**Problem:** Grok caught live assembly errors — a Nibiru heading opening with the flood story, a Genesis heading opening with scribal consistency, FAQ questions repeated without answers. Quietly tells careful readers the "human review" isn't happening.

**Direction:** Audit live pages for mismatched section/heading content and FAQ dupes; harden the assembly/QA step. Cheap fix, disproportionate trust damage.

---

## L. Admin operational closure — 🔍 CANDIDATE (Codex review — UNVERIFIED, needs our eval)

**Different axis:** this is about the *operator console* you work from, not the public product. Separate track; may or may not be "next steps" scope.

**Codex's claims (not yet independently verified by us):**
- "Command Center" (sidebar/route) and "Archive Room" (page title) name the same destination — confusing.
- KPIs show counts that don't link to an actionable filtered queue ("3,875 citations pending" → only 100 shown, links to generic health page).
- Citation queue's main action is "Dismiss" (= `reviewed:true`), which hides work without resolving it; dismiss removes the row client-side without checking the response (failed save looks successful).
- Distribution Desk can't distinguish "no image selected" from "image lookup failed"; cropped-strip preview isn't platform-faithful.
- No unified lifecycle vocabulary across Studio/Editorial/Dossier/Health/Distribution.

**Our stance:** plausible and checkable, but *evaluate before accepting*. The naming + "dismiss looks successful on failed save" ones are cheap to verify and fix if true. The full IA overhaul is a big, separate bet. **Open: is admin UX in scope for this round, or are we focused on the public product (A/B/C)?**

## M. Pipeline integrity / "truth-checking" honesty — 🔍 PARTLY DONE / needs eval

**Different axis:** whether the rigor is real under the hood. Matters because it's what we're asking people to pay for (links to C).

**Already fixed (confirmed in git log, commit `44386c1` etc.) — verify, don't redo:**
- Citation gate was failing *open* on exceptions → now fail-closed.
- Two "independent" fact-checkers both hit Perplexity; the OpenAI one failed every run and pushed an unclearable "not verified" flag → removed.
- QA final round could pass after deleting flagged content without re-running checks → now re-runs full suite.
- Image loop could return a failed image silently → now flagged `approved:false`, caller falls back.

**Still open (Codex's framing — needs our decision, NOT auto-adopt):**
- Governance `fact-checker` agent persona isn't wired into normal runs (separate Perplexity QA *does* run). Wiring it = pipeline-stage choice + model cost. Evaluate whether it's worth it.
- Version-aware safety for auto-edits/unpublish (diffs, snapshots, live-vs-draft policy) — real but a feature build.
- Entity-extraction "completion contract" — **this is item B #4, don't double-track.**
- Swallowed enqueue-write failure in the citation gate — small durability gap.

**Our stance:** the fixed ones validate the review's credibility. The open ones are genuine but each needs a cost/benefit call — don't adopt because Codex listed them. Retro log-check worth doing: how many already-published dossiers passed QA while the phantom fact-checker was silently failing?

## N. Admin API auth verification — 🔍 CANDIDATE (security, quick)

Codex P0: verify every `/api/admin/*` route's auth path incl. the `x-admin-secret` script path; make `requireAdmin()` a route-level invariant. Codex itself notes the proxy currently protects `/api/admin/*`, so a missing per-route check isn't proof of exposure. **Given our history with RLS/RPC exposures, worth a focused verification pass — but confirm real exposure before alarm.** Admin access is a hard-coded email allowlist.

---

## O. Growth / distribution / audience — 💡 PROPOSED (the engine for the actual goal)

**Why it's here:** the stated end goal is audience, traffic, awareness, demand. The rest of the list makes UT *good*; this makes it *found*. Reviewers gave real signal; we haven't captured it.

**Threads to evaluate (none vetted yet):**
1. **Creator flywheel (CC BY 4.0).** Sharpest growth move per 3 reviewers. YouTubers/podcasters/writers reuse UT research with frictionless attribution → backlinks + on-screen mentions → organic acquisition. `/creators` page already exists. Levers: make research maximally reusable (clean entity maps, timelines, counter-arguments, copy-paste citation snippets) + *actively seed* it to creators in the niche.
2. **"Own the receipts" positioning.** Why Files owns the *story*; UT owns the *evidence library* creators pull from. Become infrastructure, not just another content site. Shapes homepage / about / creators copy.
3. **LLM-citeability / AI-search discoverability.** Direct consequence of THE BAR. Structured entity schemas + exposed evidence trail → AI assistants cite UT. Structured data markup, clean machine-readable research. The graph (B) doubles as the SEO/AI-discovery asset.
4. **Social format.** Active social pipeline already exists (art-director, qa-agent, distribution desk). Grok's note: "real person makes the claim → UT takes you into the world → shows the surviving record," not narrator-over-cards. Format/quality question, not a build-from-zero.
5. **Verticals as traffic.** "Documented conspiracies" (E) = high-search, high-credibility topics that also prove we're not credulous. Topic selection as a traffic + trust lever.
6. **The graph as retention.** ChatGPT: "articles attract, podcasts build, the graph *retains*." Interlinking + discovery paths keep people on-site. Another reason B is central.

**Open:** which channel is the wedge — creators, AI-search, social, or SEO? Can't chase all four at once.

## P. Business model — 🧊 OPEN WORKSTREAM (decide after A/B/C)

**Status:** explicitly not nailed down (Mike). Downstream of the offering + reach. Capturing constraints now, deciding later.

**What we know:** current ~$8/mo or $80/yr; free = all reports + 3 sources; paid = dossiers, graph, full source stacks, voting. Reviewers' recurring warning: **under CC BY, content can't be the moat** — the moat is tools/graph/workflow (downloadable research packets, API access, member-commissioned dossiers, deep graph exploration). Conversion depends on B + C being genuinely worth paying for.

**Tension to resolve:** gating sources (C) vs. the free page needing visible proof-of-work vs. the CC-BY creator flywheel (O) that *wants* everything reusable. These three pull against each other — the model has to reconcile them. **Decide after A/B/C land.**

---

## Prioritization — 🧊 TBD (do this together next)

Not ranked yet. When we rank, score each on:
- **Impact** (trust / conversion / moat)
- **Effort**
- **Dependencies** (e.g., C is linked to A; B is the biggest and most architectural)
- **Reversibility / risk**

Candidate "big rocks" that likely need full specs: **B (knowledge graph)**, **A (score removal + "where this lands")**, **C (free-page proof-of-work)**.

## Full specs — 🧊 TBD
One spec per big rock, after ranking. Each: problem, goals/non-goals, current state, proposed design, schema/pipeline/UI changes, phasing, risks.
