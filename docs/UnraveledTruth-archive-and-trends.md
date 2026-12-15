# The Unreadable Archive and a public trend tracker

15 December 2026 · Proposed editorial program and product design. No live monitor or scheduled work has been activated.

## Trending on UnraveledTruth

Give readers three answers at a glance. What are people suddenly asking? Why now? What can I actually verify? Use the same discovery records for public reading and private commissioning, with separate approval and visibility rules.

**Homepage** — Show three rising questions below the featured investigation and link to /trending. Use plain language, a timeframe and one named catalyst. Preserve room for original investigations that have no current traffic.

**Trending page** — Default to Rising this week. Offer Today, This week and This month, plus a separate Coming up view for broadcasts. Start with a short list. Put charts and source breakdowns behind “Why is this rising?” Use one column on phones. Each question links to the strongest relevant investigation or a reviewed short brief. Show when data was updated and which monitored sources were available. Never label this as a measure of the entire internet.

### Illustrative card · fictional activity, not live data

> **Was Rongorongo carved before European contact?**
>
> Rising this week · 18 distinct discussions, usually 6  
> Why now? A documentary clip brought a 2024 study back into circulation.  
> **Evidence unchanged** · The study dated wood. The carving date remains uncertain.  
> Read the study · See the evidence · Follow this question

Show attention and evidence separately. A spike can happen because a clip was reposted years later. A newly published study might attract little attention. Use “New evidence” only for a verified change to the source record. Put predictions about scheduled shows outside trend rankings.

**Detail view** — Show the timeline of interest, original trigger, derivative clips, primary sources, unresolved question and related people or institutions. “See how this spread” opens a small sourced Explore path from the study to episode to clips. Distinguish a media mention from endorsement or collaboration. “Follow” should require explicit opt-in. Offer separate notifications for new evidence and renewed attention.

## Detection and editorial workflow

The [topic gatherer](../unraveled/src/lib/research/intelligence/gatherer.ts) already gathers discussion around a known topic. It uses Reddit, YouTube, podcast search and Wikipedia, extracts recurring names and questions and stores topic intelligence. The [research queue](../unraveled/src/app/api/cron/research-queue/route.ts) can launch queued sessions. Confirm live credentials, provider permissions, rate limits and failures before estimating cost. Keep candidate trends separate from the active research queue.

1. Watch a curated list of subjects, show IDs, channels and institutions. Read permitted feeds, APIs and licensed metadata. Use [HISTORY](https://www.history.com/schedule) and [Discovery](https://www.discovery.com/shows/tv-schedule) for schedule planning where access permits. Confirm region, air date and reruns. Use [YouTube notifications](https://developers.google.com/youtube/data/guides/push_notifications) for official uploads and title changes. Track [Joe Rogan](https://www.joerogan.com/) and other programs by verified show ID. A title or guest appearance is a lead. Verify the actual discussion before attribution.
2. Keep provider IDs, canonical URLs, timestamps for original release and rediscovery, language, region, source family and collection health. Group aliases, syndicated copies and clips from one episode. Preserve reach separately from the number of independent origins. Filter spam. Do not count our own campaign as independent momentum.
3. Start with a simple comparison. Count distinct qualifying discussions in the last seven days versus the median of the previous four complete weeks per source. Require a minimum count and meaningful absolute lift before displaying a multiplier. Label insufficient history or new topics separately. Do not treat an unavailable feed as zero. For Today, compare like elapsed windows. Calibrate thresholds with replay data before publishing rankings.
4. Separate broad growth from a spike inside one community. A high-volume show can trigger a private alert immediately. Confirm broader interest with a second channel or independent search data before describing a wider trend. Show counts and coverage, never a fabricated truth score.
5. Match to the existing reports, sources, claims and people. Suggest an update when the claim is old, a new brief when the question is new and a full investigation when there is a material evidence gap. Draft an internal summary, primary-source checklist, skeptical question, visual candidates and estimated cost automatically.
6. In Today, show the reason for the alert and options to update, commission, monitor, merge or dismiss. Run deeper automatic research only within an agreed topic allowlist and spend cap. Require review before public release. Hold unverified accusations about living people and avoid repeating defamatory rumors in public headlines. Keep an audit trail of corrections and decisions.
7. Measure which signals produce useful work. Track lead time, duplicate suppression, false alerts, editor minutes, cost per approved brief, report opens, source opens, follows, return readers and subscriptions. Audit which topics the watchlist misses.

### Search and generative discovery

Use stable investigation URLs, clear answers in HTML, transparent authorship, exact citations, dates and meaningful update notes. Link trends to lasting reports. Avoid publishing a separate page per clip, query synonym or daily rank. Verify the existing home and Reports indexing choices before launch. Track Search Console results, tagged campaign visits and attributable AI referrals separately. [Google's guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) emphasizes original useful content and ordinary technical SEO. Search inclusion and AI citation cannot be guaranteed.

### Pilot

Start in private with a small watchlist spanning the Archive, flood traditions and one existing high-interest investigation. Include quiet subjects for comparison. Backfill permitted history or collect a baseline before showing growth. Replay a rerun, a viral repost storm, a title edit, a provider outage, one brand-new topic and a new study with little traffic. Require honest labels in each case. Then test three reviewed homepage cards with readers. Ask them to explain what changed in attention and what changed in evidence.

## The Unreadable Archive · commissioning slate

All 45 suggested subjects appear below. These are editorial fit judgments. Individual histories, rights, available corpora and current solution claims still require source checks before commissioning. Keep the main series centered on objects a reader can inspect. Use companion strands for disputed objects, access histories and folklore.

| Priority | Subjects | What the team should do |
|---|---|---|
| First season · calibration | Copiale Cipher, Book of Soyga | Reproduce a known result before attempting an unknown. Compare a recovered text with a reconstructed table-generation rule. |
| First season · visual | Ripley Scrolls, Herculaneum Scrolls | Compare imagery across copies. For Herculaneum trace one reading from scan to interpretation with specialist review. |
| First season · open cases | Rohonc Codex, Rongorongo | Evaluate a proposed reading against reserved material. Separate dating a substrate from dating an inscription. Include Rapa Nui expertise. |
| Next · manuscripts | Codex Gigas, Emerald Tablet, Book of Abramelin, Red Book of Carl Jung, Codex Seraphinianus | Trace manuscript traditions, legends and modern reinterpretation. Check image permissions early. Use the modern invented world as a comparison case. |
| Specialist corpus projects | Linear A, Indus Valley Script, Proto-Elamite, Byblos Syllabary | Start with dataset quality, sign conventions and expert partners. Define a narrow measurable question for each. |
| Sparse or contested objects | Phaistos Disc, Tărtăria Tablets, Cascajal Block | Investigate provenance and criteria for identifying writing. Avoid promising translation from limited evidence. |
| Methods and claims | Z340 Cipher, Kryptos, Beale Ciphers, Dorabella Cipher, Shugborough Inscription, D'Agapeyeff Cipher | Separate reproducible solutions, documented plaintext, disputed stories and underdetermined puzzles. Verify current status before titling. |
| Internet history | Cicada 3301, Liber Primus | Combine into a documentary timeline of authenticated public material. Avoid identity speculation or pursuing private participants. |
| Material history | Vinland Map, Nebra Sky Disc, Roman Dodecahedrons, Piri Reis Map, Mitchell-Hedges Crystal Skull | Follow physical evidence, documented tests, provenance and changes in expert interpretation. |
| Alternative explanations | Baghdad Battery, Saqqara Bird, Sabu Disc, London Hammer | Test a specific claim against manufacture, context and mundane explanations. A modern demonstration alone cannot establish original purpose. |
| Archives and access | Vatican Apostolic Archive, Library of Alexandria, Nag Hammadi Library, Dead Sea Scrolls, Book of Enoch | Trace access rules, custody, textual variation and publication decisions. Check existing Enoch coverage before commissioning another report. |
| Legends and source trails | Dropa Stones, Hall of Records, Nine Unknown Men, Book of Thoth, Grand Grimoire | Find the earliest traceable account and map later borrowing. Distinguish legendary narratives from surviving texts and objects. |

### The Unraveled Experiment

Pair each suitable story with the question, locked prediction, permitted data, code version, controls, exclusions, results, failed trials and independent review. For known answers use deterministic checks and blinded scoring where possible. Public examples may already be in a model's training data. For open cases, reserve whole folios or witnesses, prevent leakage through duplicate passages and illustrations, and require a replicator who cannot change the rules after seeing the result. Publish negative results. A well-written model explanation is never a successful test by itself.

* [Stockholm University on Copiale](https://www.su.se/english/research/research-catalogue/research-projects/d/decipherment-of-historical-manuscripts/the-copiale-cipher) supplies a known comparison case.
* [Soyga reconstruction](https://soyga.magick.me/derivation/) is a starting point for checking Reeds's work against manuscript witnesses.
* [Király and Tokai on Rohonc](https://www.tandfonline.com/doi/abs/10.1080/01611194.2018.1449147) gives a specific proposal to evaluate.
* [Rongorongo radiocarbon study](https://www.nature.com/articles/s41598-024-53063-7) supports a careful distinction between wood age and inscription age.
* [Vesuvius Challenge data](https://vesuviuschallenge.org/data) offers scans and derived data products to examine.
* [Yale's Vinland Map analysis](https://library.yale.edu/news/beinecke-librarys-vinland-map-determined-be-fake) provides a companion case where material analysis changes the conclusion.

## How did this idea spread? · Investigating deliberate seeding

The owner proposed studying whether a concept was deliberately introduced, repeated to prepare public opinion or promoted to distract from another event. These are separate hypotheses. The source of a message, coordination of its distribution, the purpose of the campaign and its effects on public attention each need independent evidence. Include government agencies, companies, advocacy groups, entertainment marketing and organic communities under the same standard.

**Reader experience.** Add “Trace this idea” to a trend card. Show the earliest example found in the monitored sources, a timeline of appearances, a simple source tree and an evidence note explaining alternative accounts. Distinguish recording, announcement, publication, broadcast, clipping and rediscovery dates. Show data gaps. Avoid a public suspicion score. An earlier occurrence can change the entire interpretation.

| Question | Evidence to collect | Important alternative |
|---|---|---|
| Did a distinctive claim suddenly appear across outlets? | Exact quotes, unusual shared wording or errors, original clips with timestamps, links to earlier versions and translations | Common wire story, embargo, press kit, book tour or shared guest |
| Was the release coordinated? | Verified shared distribution instructions, contracts, campaign records or corroborated accounts | Syndication, common source, recommendation systems or a scheduled anniversary |
| Was a particular organization responsible? | Authenticated records linking it to the specific message, distribution and time period | An outlet cited an agency or a guest previously worked there |
| Was the intent gradual disclosure? | Dated plans showing staged messaging, audience testing or explicit purpose, compared with actual releases | Normal reporting as evidence emerges or publicity before a premiere |
| Did it divert attention? | Define the allegedly displaced story and time window in advance. Compare its coverage and audience share with matched stories and unaffected outlets. | Normal news decay, seasonality, competing events or incomplete measurement |

**Test design.** Freeze the claim definition, source universe, comparison topics and time windows before searching for coincidences. Track distinctive wording separately from broad themes. Collapse derivative coverage to common origins for independence counts, while preserving each appearance for exposure counts. Compare observed clustering with shuffled schedules preserving weekday, outlet activity, release cycles and subject popularity. Correct for multiple comparisons and test on a later period. Capture missing feeds and uncertainty in timestamps. Publication data alone measures coverage. A claim about audience beliefs or desensitization requires independent audience evidence.

**Pilot.** Start with a documented promotional campaign, a scheduled news release with syndication and an independently developing story. Hide the known source labels from the analyst and compare reconstructed trails to the records. Include a resurfaced old clip as a negative control for a new release. Measure false attribution and missed origins before tackling disputed cases.

**Editorial rule.** A timing anomaly is a private research lead. A public timeline can describe documented repetitions and gaps. Attribute orchestration or motive only where direct evidence and independent verification support the specific claim. Seek a response before consequential attribution. Never infer guilt from graph proximity. Preserve contradictory evidence and publish corrections.

**Example finding, fictional.** “We found 23 appearances in four days. Nineteen reused one interview, three cited a press release and one had no identifiable source. We found no documentation connecting the two releases.” That is a useful result even if the original hypothesis remains unresolved.
