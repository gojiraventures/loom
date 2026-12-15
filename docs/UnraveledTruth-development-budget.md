# UnraveledTruth development estimate | 15 December 2026

[Editable estimate](UnraveledTruth-development-budget.csv) · Open in a spreadsheet that evaluates formulas. Row 18 is an assumption about dollars covered, not a measured allowance. This is a planning model for a usable staged first release, not a fixed-price bid.

## Calibration

Project-only local Claude records from Nov 30 to Dec 2 yielded 13 JSONL files, 2,433 Opus 5.5 entries and 1,146 unique message IDs. Counting the last usage record per message, the estimated standard API equivalent in USD is (2,676 × 4 + 365,194,813 × 0.20 + 1,415,616 × 5 + 2,236,243 × 8 + 727,963 × 20) / 1,000,000 = $112.58. Terms are fresh input, cache reads, 5-minute writes, 1-hour writes and output. This excludes tool charges and any billing differences. Source — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing).

Summing adjacent message intervals under 5 minutes within each file gives roughly 5.8 active agent-hours, about $19–20/hour. This proxy misses long-running jobs, can include idle time and counts parallel workers separately. During the same period Git shows 28 commits touching 85 source files in aggregate. No claim that the logs cover all work or that every commit is equivalent.

One Codex session snapshot had 4,269,258 input including 4,186,362 cached and 44,109 output over roughly 35 active minutes. Standard short-context equivalent about $4.10 using [GPT-6.3 Astra rates](https://developers.openai.com/api/docs/models/gpt-6.3-astra). This was predominantly review work. Longer contexts, different cache policies and coding could materially change that rate. Do not extrapolate that sample to an entire build.

Base planning rate assumes 70% Claude hours at $20 and 30% Codex at a provisional $23, rounded to $21 combined average. All estimates include implementation, peer review and repairs. The hours per feature are engineering judgments. Scenarios deliberately vary hours, rates and weekly throughput together. They are not statistical bounds. Assume one main implementer and one intermittent reviewer, with an occasional second isolated worker. Waiting for access, stakeholder decisions, research permissions or external approvals extends the schedule.

## Scope boundary

Includes resumable task orchestration, test fixtures, the core admin and public workflows, a reviewed report-to-source journey, one limited watchlist, one sourced campaign with rough-cut export and one reproducible historical experiment. Existing systems are reused. Includes staging validation, no automatic production release. The low/base/high external test amounts are reserves for trial services, not provider quotes.

Exclude production hosting and ongoing provider bills, bulk historical backfills, archive licensing, human production and expert fees, taxes, full documentary editing automation, 45 completed investigations, guaranteed decipherment, audience growth and unlimited revisions. Account subscription fees are separate. Do not add the full API equivalent on top of plan usage already covered. Verify the available balances, access method, billing settings and credit eligibility before execution.

## First spending decision

Run the first two spreadsheet rows as a pilot. Measure spend by model, unique task, failed attempts, active worker time, elapsed time, quota waits and user review time. Verify a restart, exact routes, a failed fetch, revision-based counts and an illustrated post whose upload fails. Hold external sends. Stop for reassessment at 16 combined active hours or $400 incremental usage, whichever comes first. This cap is proposed only. No runner or billing controls were activated.
