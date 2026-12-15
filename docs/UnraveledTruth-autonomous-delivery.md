# Autonomous implementation and validation

15 December 2026 · Proposed design for the next planning session · No runner installed or scheduled

**Yes, a coding agent can work through a bounded backlog across many sessions.** It needs a persistent runner, a durable task record, a testable definition of completion, an isolated environment and operating limits. Extra tokens provide capacity. They cannot tell us whether a historical interpretation is correct, a product is intuitive or a release is authorized.

Read the [planning handoff](UnraveledTruth-planning-handoff.md), [original assessment](UnraveledTruth-product-and-production-review.md) and [Explore proposal](UnraveledTruth-explore-redesign.md) before accepting scope. The owner's later emphasis on relationships moves a usable Explore slice into the first milestone.

## Separate the three kinds of automation

| System | Can run repeatedly | Needs independent judgment |
|---|---|---|
| Software delivery | Select work, edit in isolation, run tests, inspect previews, repair failures, produce reviewable changes and resume | Product tradeoffs, permissions, consequential migrations, release policy and usability observations |
| Research | Collect candidates, reconcile IDs, flag gaps, execute experiments, reproduce statistics and trace citations | Historical identity, disputed claims, false associations, experimental interpretation and expert review |
| Production | Assemble approved assets, render variants, compare frames, validate captions and build source sheets | Rights ambiguity, misleading context, editorial quality and final public release |

Keep the coding runner separate from the website's research jobs and social schedules. Changes to the app must not silently change the rules that approve those same changes.

## How the delivery loop would work

1. **Bootstrap manually once.** Agree on scope, acceptance criteria, a cost and time ceiling, allowed paths and permitted actions. Create an isolated worktree from an agreed snapshot. Inventory local modifications and untracked documents so they are included intentionally and never overwritten. Record the starting revision and tool versions.
2. **Establish a baseline.** From unraveled/ inspect package scripts, AGENTS.md and applicable Next.js guidance. Run npm test, npm run lint, TypeScript checks and npm run build in a disposable environment. Capture pre-existing failures separately. The checkout showed four source test files at inspection. Add browser, integration and fixture coverage before granting broad autonomy.
3. **Choose work.** A durable queue selects a ready task whose dependencies passed. Claim it with an expiring lease. Store task ID, objective, exclusions, acceptance tests, dependencies, risk, budget, attempt count, branch, input revision and expected artifacts.
4. **Implement one small change.** Reproduce the failure or add a failing test. Implement the minimum useful slice. Use synthetic data, mock external providers and local or disposable databases. Disable live posting, mail, payment, production writes and paid generation by default.
5. **Verify from a clean snapshot.** Run focused tests, then relevant regression suites, role checks, build, keyboard checks and desktop/mobile browser journeys. Capture screenshots, logs, test results and the candidate revision. Run migration and rollback checks on disposable data where applicable.
6. **Review independently.** A separate verification step evaluates the diff against fixed criteria. Protect acceptance tests, budgets, permissions and runner policy from changes by the implementing task. Reject suppressed failures, weakened assertions, unreviewed snapshot replacement and unintended scope expansion.
7. **Repair or isolate.** Proposed default is two repair attempts after the first failure. Stop earlier on repeated identical failures, unavailable credentials, exhausted budget or unsafe side effects. Save a short reproduction and move to independent ready work. Block dependent tasks explicitly.
8. **Checkpoint and continue.** Persist the result atomically, including test evidence, remaining risks and next action. On restart reconcile the branch and any external receipts before replaying a step. Integrate only under the agreed policy. Retest the combined revision.
9. **Close honestly.** Finish when required tasks pass on the integrated revision and applicable reviews are recorded. If nothing is runnable, report blocked or awaiting review. A green build alone cannot complete a research or usability milestone.

Suggested states — planned → ready → running → verifying → review → complete. Separate blocked, failed and deferred states. Track deployed independently. A scheduled worker or CI job can restart the loop. A chat response alone does not create a continuing process.

## First two weeks to consider

Capacity assumptions remain open. Treat this as an ordered set of candidates. If time is tight, finish the first connected journey and defer later work.

| Window | Candidate work | Completion evidence |
|---|---|---|
| Days 1–2 | Baseline the checkout, read three reports, observe operator tasks, audit graph coverage, confirm indexing intent and identify source gaps. | Baseline report, named fixture set and written decisions. |
| Days 3–4 | Trial the runner on Studio navigation. Add an intentionally failing route test, implement exact destinations and simulate interruption. | Clean restart, no duplicated work, correct destination after refresh and Back, independent verification. |
| Day 5 | Correct misleading counts and unknown dashboard states. Test failed required media and unauthorized publication states with mocks. | Known fixtures reconcile. Failures cannot appear as zero work or successful sends. |
| Days 6–8 | Build the first relationship journey from a report to a sourced profile, evidence and back. Include a review queue for unsupported relationships. | Phone and desktop journeys, keyboard checks, rejected false matches, source trace and task observations. |
| Days 9–10 | Run a limited media proof using approved source material. Summarize usability results and estimate remaining work. | Correct clip passes, wrong folio fails, no live posting, cost log and prioritized next backlog. |

### Subsequent backlog in dependency order

1. Shared admin URLs, Today queue, report revision history, save/conflict handling, editorial approval, preview and corrections.
2. Public reading improvements, membership consistency, accessible discovery and measured navigation tests.
3. Expand relationship coverage into source intake, identity resolution, institution histories, cross-report comparisons and controlled coincidence testing.
4. Asset registry, rights and provenance, campaign previews, reliable distribution, static pilot and editor-led film with measurable audience outcomes.
5. Voynich dataset and permissions audit, experimental runner, one preregistered test, independent replication and a public research record. A decipherment is never a required completion condition.

## Runner acceptance tests

* Kill the worker midway, restart it and verify that one task produces one change with preserved evidence.
* Force a regression, a flaky provider, an invalid fixture and a budget overrun. Verify distinct reasons and bounded retries.
* Make a change that passes unit tests but breaks mobile navigation. Browser verification must catch it.
* Submit a candidate that changes its own approval rules. Require independent review.
* Simulate a partial external delivery. Reconcile receipts before any retry and verify no duplicate send.
* Test with an ambiguous historical identity and a genuine image of the wrong artifact. Both must stay pending.

## Decisions before activation

Choose where the runner lives, how often it wakes, which snapshot it starts from, allowed network and provider access, maximum spend and hours per run, review cadence and who may merge or deploy. Recommended initial mode is local or isolated CI, one active implementation at a time, no paid calls, no automatic production changes and one consolidated review packet per milestone. Expand autonomy after demonstrated recovery and reliable tests.

**Restart prompt for a future session**

> Read the planning handoff, original review, Explore redesign and autonomous delivery proposal. Reinspect the current checkout and preserve existing work. Identify what changed since the review. Prepare a dependency-ordered implementation backlog with measurable acceptance tests, costs, human decisions and rollback steps. Prioritize trust defects, operator friction and one simple sourced relationship journey. Keep production publishing and paid services disabled during validation.
