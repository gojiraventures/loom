# UnraveledTruth | Planning handoff

15 December 2026 · Discussion record and proposed next steps · No implementation or publication authorized by this document

**Start here when returning.** Read the [full product, admin and production assessment](UnraveledTruth-product-and-production-review.md) alongside this document. That review contains the feature inventory, code references, UX findings, proposed screens, acceptance tests, static campaign, timed scripts and measures. This handoff adds the discussion about authenticity, original research and autonomous delivery. The [automation design](UnraveledTruth-autonomous-delivery.md) turns the proposals into a candidate work sequence.

## The Unreadable Archive and public trends

See the [45-subject commissioning slate and trend tracker](UnraveledTruth-archive-and-trends.md). Connect rising questions to verified reports, mark renewed attention separately from new evidence and feed editorial opportunities into Today.

## Updated priority — relationships and Explore

The owner identified relationship research as an afterthought and the current visualization as needlessly complicated. Treat this as a core product priority. The [Explore redesign](UnraveledTruth-explore-redesign.md) adds deep profiles, source-backed crossovers, coincidence checks, desktop and phone sketches and reader tests. Start with one report → person → documented connection → source → return journey. Keep the full network optional.

## What we want to accomplish

A reader should be able to follow a compelling question from a short video to the exact evidence, compare explanations and return when the evidence changes. An editor should be able to trace the same path in reverse, from a published frame to the approved claim, passage and original asset. The Voynich proposal extends that path to a reproducible experiment.

The owner's strongest concerns were daily admin frustration, inaccurate or fabricated visuals, wrong reference material entering finished videos and whether the work could keep progressing autonomously. The following recommendations remain open for prioritization.

## What we know and what we owe the next review

The initial review covered the working tree, product documents, public homepage and parts of published material, including the flood report's heading structure. **No complete article was read end to end during that assessment.** Admin findings came from source inspection. There was no signed-in operator study, production analytics review, finished-media audit or research experiment. Earlier ratings were subjective. The largest perceived gap was admin capability (8/10) versus usability (3.5/10). Video readiness was estimated at 3/10. Use observed task results for future comparisons.

The first content task is to read the complete Overview and Deep Dive of [the flood report](https://www.unraveledtruth.com/topics/the-great-flood-cross-civilizational-evidence), [Giants](https://www.unraveledtruth.com/topics/global-giants-nephilim-parallels) and [Rome](https://www.unraveledtruth.com/topics/rome-to-rome-how-the-catholic-church-inherited-an-empire). Record revision, access level, repeated sections, unsupported leaps, strongest counterargument, citation accuracy, score interpretation, media candidates and the exact point a reader gets lost. Check central claims against originals. Mark inaccessible material as unverified. Pick a film subject only after comparing visual coverage.

## Product decisions to revisit

| Area | Direction discussed | First evidence of improvement |
|---|---|---|
| Structure | Keep the research engine. Document the app root, nested Supabase project, jobs, scripts, publication flow and vocabulary. Distinguish report, person profile, source, claim and campaign. | A new contributor can trace one published finding and its media back to source. |
| Public trust | Correct fixed and minimum counts, verify launch intent before changing indexing, fix narrow overflow, stabilize the hero and make the first investigation immediately readable. | Published counts reconcile to a specific revision. Mobile layout and metadata tests pass. |
| Reading | Keep Overview and Deep Dive, explain convergence and independence, expose source passages, distinguish inference and illustration, show corrections. | A reader can explain the result, its strongest limitation and how to check it. |
| Membership | Reconcile Join, Upgrade and access rules. Preview a sourced graph connection, preserve the return destination and verify save, alerts and voting promises. | Anonymous, free and paid journeys match the advertised benefits. |
| Admin | Today, Investigations, Library, Campaigns, Audience and Operations. Use one navigation definition and links to exact tasks. Preserve draft, filters, scroll and history. | A flagged passage opens in one selection and survives reload. Failed requests remain visible. |
| Release | Evidence → Story → Review → Release, with campaigns and revision history alongside. Separate job state, review, public visibility and delivery. | A changed claim invalidates dependent approvals. An incomplete send resumes without duplication. |
| Growth | Use recurring source comparisons, attribution trails, knowledge graph connections, advocate/skeptic debates and evidence that could change a conclusion. | Track saves, shares, viewing retention, engaged visits, return reading and subscriber outcomes alongside cost and corrections. |

## Media authenticity is a production requirement

Two different failures matter. A generated artifact can look convincing while being fictitious. A genuine photograph can depict the wrong object, edition, era or page. Image quality and a model's confidence cannot establish identity.

### Proposed source-to-frame workflow

1. **Start with a claim.** Attach the approved report revision, quoted passage or paraphrase, source edition and locator. Specify what the shot must establish. Record disallowed substitutes, such as a later copy presented as an original.
2. **Retrieve candidates.** Prefer original scans, collection records, archives and documented footage. Collect the owning institution, collection ID, object ID, folio and side, date, persistent URL, credit, usage terms and file checksum. Search results are leads.
3. **Verify identity.** Compare the catalog record, image and script side by side. Flag ambiguous dates, missing metadata, translations, replicas and disputed identifications. Similarity search and OCR can rank candidates. Require subject review for ambiguous evidence. A link to a holding institution alone does not establish reuse permission.
4. **Classify the shot.** Original evidence, contextual footage, explanatory diagram or labeled reconstruction. An original claim requires an approved source. Use a sourced diagram, narration or an explicit gap when imagery is unavailable. Avoid synthetic manuscripts, evidence photographs and generated lettering. Keep reconstruction labels visible throughout.
5. **Lock the approved asset.** Bind the exact file, crop, caption, time range, rights evidence and approval to a scene revision. The editor receives only those files. Replacements, changed narration, revised claims and expired rights reopen affected checks.
6. **Validate the export.** Check the edit manifest against approved IDs, then compare rendered frames at cuts and during each shot with the expected crop. Check timing, captions, attribution, context and meaning. A correct manifest can still produce the wrong image on screen. Review the final cut with sound and muted.
7. **Retain the record.** Make a source sheet and correction path for every release. A correction identifies affected reports, posts, films and already distributed copies.

**Example rejection test.** Approve a particular manuscript folio, then substitute its reverse, a visually similar adjacent leaf, a modern illustration and an unattributed scan in separate fixture runs. All four should block release with a precise reason. Verify the correct approved crop passes. Repeat after changing the script and after exporting a timeline containing the wrong clip. Measure false approvals, false rejections, unresolved shots and editor minutes. Passing a fixture suite cannot prove error-free real-world sourcing.

### First campaign

Use the flood bird comparison as the provisional pilot. Verify editions, sequence and translation before using the draft copy. Produce a six-slide carousel, two differently opened vertical cuts around 40 seconds and an approximately eight-minute YouTube argument. Use genuine text, diagrams and restrained sound. Evaluate the rough cut before paying for finished shots. The full review contains the storyboard.

Keep the current Satori/Sharp renderer, art direction, variants and QA as a starting point. Add phone previews, portrait comparisons, shared brand tokens, per-slide corrections, rights and caption checks. Hold failed required images on direct and scheduled sends. The longer-term formats discussed range from 20–40 second discoveries and 45–90 second comparisons through 3–5 minute explainers, 8–15 minute investigations and occasional 25–45 minute films. These are experiments, not a publishing quota.

Use a human editor for early cuts. Build the scene list, asset export and review player before committing to a custom timeline or virtual host. See the [documentary proposal](UNRAVELED-Documentary-Production-Layer-v2.md), [media sourcing guide](UNRAVELED-Media-Sourcing-Guide-v10.md) and [brand guide](UnraveledTruth-Brand-Guidelines-v1.source.html).

## The Voynich Manuscript as a research pilot

**Research question.** Can reproducible experiments discriminate between competing explanations of the text in Yale's Beinecke MS 408? The [holding library describes the manuscript as undeciphered](https://beinecke.library.yale.edu/beinecke/collections/beinecke-cipher-voynich-manuscript). A verified translation would be an extraordinary outcome. The project can succeed by reproducing a result, ruling out a method or documenting uncertainty. The available evidence may be insufficient for a unique reading.

### Existing strengths and missing capability

The code contains research roles for patterns, statistical skepticism, antiquarian books, linguistic anthropology and geography, plus debate, cross-validation and synthesis. See [Code Skeptic](../unraveled/src/lib/research/agents/definitions/code-skeptic.ts), [Pattern Analyst](../unraveled/src/lib/research/agents/definitions/pattern-analyst.ts) and the [research methodology](UNRAVELED-Research-Methodology-v10.md). A role description does not demonstrate that an experiment ran. Verify actual execution, data access, reproducibility and independent review before relying on those roles.

The proposed Computational Research Lab would persist datasets, hypotheses, executable experiments, environments, outputs, negative results and replication attempts. Potential responsibilities include historical cryptanalysis, computational linguistics, medieval paleography, historical botany, medicine, astronomy, statistics, computer vision, replication and hypothesis management. Assign these as needed. Specialist judgment still matters.

| Independent investigation | First deliverable | Failure to guard against |
|---|---|---|
| Language structure | Compare token position, repeated sequences, entropy and conditional distributions across transcription choices and sections. | Confusing transcription conventions or section differences with grammar. |
| Computational tests | Compare natural, abbreviated, encoded, constructed, mechanically generated and mixed explanations against appropriate controls. | Selecting whichever model looks best after many trials. |
| Botanical imagery | Blindly annotate leaf, root and flower features against historical herbals, with unknown and composite options. | Guessing a plant and using that guess to validate a guessed translation. |
| Calendars and astronomy | Inventory repeated diagram labels and historical parallels independently of proposed readings. | Assuming visual resemblance uniquely identifies the intended calendar. |
| Provenance | Build a dated evidence trail for ownership, materials, scribal practices and historical context. | Treating a possible origin as proof of language. |
| Previous solutions | Reconstruct a published procedure, count discretionary choices and test it on withheld and unrelated material. | Rewarding a method that can produce plausible prose from anything. |

### First bounded experiment

Ask whether a preselected position-dependent token pattern persists across transcription choices and sections beyond matched shuffled controls. Obtain permitted scans and versioned transcriptions, document uncertainties and map every record to a folio. Define the statistic, null model, inclusion criteria, minimum effect, comparison correction and rejection rule before viewing results. Preserve relevant page and line structure in controls. Reserve entire folios or groups to limit leakage. Keep a final evaluation set out of model prompts, tuning and exploratory analysis. Prior model exposure to public pages limits any claim of complete blindness.

Run versioned code in an isolated environment with fixed seeds. Save input hashes, exclusions, exact commands, outputs and uncertainty intervals. Have a second implementation reproduce the result. Report failed runs and sensitivity to alternate transcriptions. A positional effect alone cannot establish meaning, language or decipherment.

For a proposed translation, require fixed decoding rules, withheld-page predictions, grammatical consistency, historical plausibility, negative controls, independent replication and external expert review. Preserve disagreements between teams before synthesis. Agreement from models reading the same sources is correlated evidence.

### Public project and documentary potential

A public viewer could connect each folio to annotations, glyph distributions, alternative readings, experiment records and failed hypotheses. Accept community submissions with explicit predictions. Publish progress even when results are inconclusive. Authentic, correctly attributed scans offer a natural test of the media workflow.

Possible episode order — the unread manuscript, language detection, botanical puzzles, astronomical diagrams, prior solutions, mechanical generation, testing an unknown script and what the experiments actually established. Avoid promising a breakthrough. Later candidates such as Linear A, Rongorongo, the Indus script, the Phaistos Disc and the Rohonc Codex would each need a separate feasibility review.

## Decisions for the next planning session

1. Confirm public launch and indexing intent, membership promises and editorial responsibility.
2. Select the first admin task to observe and baseline. Recommended starting point — a blocked citation through corrected preview.
3. Choose a campaign after the full article and source audit. Decide whether generated reconstruction is allowed at all. Default pilot uses originals and explanatory diagrams.
4. Set a time and spend limit for the Voynich feasibility experiment. Keep it separate from the critical admin fixes.
5. Choose the execution environment, review cadence, budget and release authority using the [autonomous delivery proposal](UnraveledTruth-autonomous-delivery.md).

The earlier 12-week outline is a directional roadmap. The two-week proposal is a narrower starting point for planning and validation. Neither is an approved delivery commitment.

## Recommended next investigation — How many independent accounts do we really have?

Start with the bird test in the flood report. Read the complete report first. Separate three questions. Do the texts share a detail? Did the traditions develop independently? Do the sources independently attest to an event? A yes to the first cannot settle the others.

**Why this matters now.** The [convergence scorer](../unraveled/src/lib/research/scoring/convergence.ts) groups traditions by substring and gives each unmatched normalized label its own cluster. Two unmapped aliases can therefore count separately. A region is also an imperfect proxy for textual transmission. This is a possible source of overcounting. Its effect on published scores has not been measured.

**First two weeks, proposed.** In week one, audit one finding by hand. Trace editions, translations, underlying passages and documented borrowing. Record disputed or unknown dependencies. Compare current, conservative and permissive counts without changing production scores. Test aliases, two books quoting one translation, unrelated traditions recorded by the same collector and genuinely independent sources. A shared translator can influence wording without proving common origin for a story.

In week two, prototype a public “Trace this claim” view with the exact question, evidence for and against, dated sources, dependency paths, open questions and changes since the last review. Add an editor decision for each uncertain link. Reuse that record for an Explore path, a short video source sheet and a trend card. Keep the two-week automation proposal as a separate option. Avoid promising both scopes on one schedule.

**Success test.** Ask five readers to explain what is repeated, what is independently supported and what remains unknown. Aim for four correct explanations without coaching. Test whether readers choose to follow the question and return after a material update. Treat retention as a hypothesis until measured.

**Planning index.** [Assessment and media](UnraveledTruth-product-and-production-review.md) · [Explore](UnraveledTruth-explore-redesign.md) · [Automation](UnraveledTruth-autonomous-delivery.md) · [Archive, Trending and Trace the Narrative](UnraveledTruth-archive-and-trends.md). Voynich, source-to-frame verification and the open decisions are in this handoff. This is a synthesis of the discussion, not a verbatim transcript.

## Deferred infrastructure option — CREE8

Fix core workflows first. Keep the existing ComfyUI PC available for a later local benchmark. Evaluate [CREE8](https://www.cree8.io/) for temporary editing or render capacity during production peaks. Request an itemized quote covering workstation hours, idle or suspended compute, persistent storage, transfer, seats, software licenses and minimums. Confirm custom image persistence, region, GPU availability, automatic shutdown and permission for unattended orchestration under the [service agreement](https://support.cree8.io/en/articles/15609327-service-level-agreement). Compare the same approved scene locally and remotely including transfer time, review, rerenders and idle days. No account or spending is required for the core fixes.
