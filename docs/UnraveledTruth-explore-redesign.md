# Explore | From a report to a documented connection

15 December 2026 · Product proposal · Priority raised by the owner during planning

**Make relationships part of every investigation. Make the reader experience simpler as the research gets deeper.** The first screen should answer “Why does this person matter here?” The most revealing result may be that apparently independent reports rely on the same person, institution or source.

## What exists

[Explore](https://www.unraveledtruth.com/explore) is member-gated. This is a source-based review incorporating the owner's usability feedback. No signed-in walkthrough or live data quality audit has been completed.

* [Entity extraction](../unraveled/src/lib/research/entity-extractor.ts) asks for relevant people and institutions after synthesis. This can miss people named only in footnotes, source credits, archival custody or an earlier draft.
* [Thread scan](../unraveled/src/app/api/admin/thread/scan/route.ts) identifies shared institutions, overlapping dates and mentions. [Deeper processing](../unraveled/src/app/api/admin/thread/tier2/route.ts) develops suggestions and research leads. Verify actual coverage and scheduling against deployed data.
* [Graph API](../unraveled/src/app/api/graph/route.ts) queries person-to-person, affiliation and institution-to-institution links. The selected edge fields include descriptions and dates but omit passage-level citation locators. Audit underlying records before creating new tables.
* [GraphExplorer](../unraveled/src/components/graph/GraphExplorer.tsx) already includes web and timeline views, search, type, relationship and membership filters, year sliders, clickable legends, Shift-click selection and profile panels. The viewer must learn graph controls before understanding the story. Keep these capabilities available under an explicit advanced view.

## A simpler reader journey

**Entry from a report.** Show “Who shaped this investigation?” with three to five editorially important people or institutions, each with a role, a one-sentence reason for inclusion and a source link. “See all 12” opens that report's list. Counts here and below are illustrative. Preserve the reader's place on return.

**Entry from Explore.** Offer a single search field for a person, institution or report, followed by a few editorially verified paths. Example prompts include “Who worked on both reports?” and “Where did these two accounts originate?” Start with a worked example for visitors who do not know any names. Consider making one path public before the membership gate. Keep existing access rules until that decision is made.

### Desktop sketch

Fictional records demonstrate the interaction. No historical association is asserted.

```text
Explore                         [ Find a person, institution or report  ]
From Report A  /  Editor A                                  Back to report

Editor A                                              View full profile
Edited the first published edition used in this investigation.

Connections (4)            Other reports (2)             Timeline

EDITOR A                 Selected connection
    │                    Editor A edited the 1912 edition for Archive B.
    ├─ edited for ─ Archive B
    │                    Source   Edition title page, 1912, page iii
    ├─ wrote to ─ Scholar C       [Read passage]   [Open original]
    │
    └─ cited ──── Survey D       What this establishes
                          The edition names the editor and publisher.
[Show 1 more]             It leaves the funding arrangement unknown.

                          [Explore Archive B]     [Compare reports]

Show as list                                        Advanced network
```

On a wide screen, use a quiet diagram of one subject and a few labeled neighbors beside the evidence panel. If a source record cannot be a diagram node yet, display it as a citation in the panel. No drifting layout, crossing lines, hover-only explanations or unexplained size encoding. Use plain verbs and dates. Selecting an edge reveals its evidence. Only an explicit “Explore this person” action changes focus. Keep a breadcrumb, Back, Reset and a shareable URL.

### Phone sketch

```text
‹ Report A                       Search
Editor A
Edited the edition used in Report A.
Full profile

Connections     Reports     Timeline

Edited for Archive B · 1912          ⌄
  Title page, page iii
  Read passage       Explore Archive B

Wrote to Scholar C · 1914            ›
Cited Survey D · 1915                ›
Show one more

View diagram
```

Start with readable cards on phones. Expand evidence inline. Keep the diagram optional. Do not require dragging, pinch gestures, keyboard modifiers or a color legend. Use readable controls, visible focus and short labels. Preserve the open row on return. Provide explicit states for no documented links, no filter matches, unavailable data and restricted access.

### How two investigations connect

Select two reports, then show shared people, shared institutions and shared underlying sources separately. Start with one strongest documented path and a sentence explaining why it matters. Expand additional paths on request. Label every hop with its own evidence. Preserve direction and dates. Where no supported path exists, say so. A path between two people never establishes that they met.

**Example.** Two reports cite different books. Both books reproduce the same translated letter. A reader should see the two citations converge on one document, read the letter and understand why the reports do not supply two independent witnesses. This is valuable even if there is no personal relationship between the authors.

## Research workflow behind the simple view

1. **Identify participants early.** Extract candidates at source intake, during research and after synthesis. Include authors, editors, translators, collectors, witnesses, funders, custodians and decision-makers when relevant. Save exact mentions and report roles. Distinguish a person described in a source from its author.
2. **Resolve identity before linking.** Compare aliases, dates, places, roles and stable catalog IDs. Track institution name changes, branches and successors. Hold uncertain matches separately. Support reversible merges and splits with affected-report previews.
3. **Build substantive profiles.** For central figures require a sourced chronology, relevant works, institutional roles with dates, documented interactions, competing accounts, gaps and relevance to each investigation. Give institutions a mandate, leadership changes, collections, documented funding and decisions. Prioritize relevance over biography length. Avoid incidental sensitive characteristics and unsourced allegations.
4. **Store relationships as claims.** Each link needs subject, verb, object, direction, dates and precision, source edition and locator, supporting passage, conflicting evidence, report IDs, reviewer, revision and status. Track source families to avoid counting copied material twice. Keep historical fact, disputed interpretation and research lead distinct.
5. **Generate leads privately.** Compare reports for uncommon intermediaries, repeated source chains, shared appointments with actual overlap, correspondence, document transfers and changes in affiliation around a decision. Present the strongest ordinary explanation alongside each lead. Ask which document could settle it.
6. **Check coincidence.** A large institution or prolific author will naturally create many paths. Compare observed overlap with matched people from the same period, profession, region and similarly sized institutions. Preserve activity levels and plausible dates when shuffling links. Account for the number of comparisons. Sparse data and uneven coverage can make rarity unknowable. Ranking helps allocate research time. It cannot establish coordination, motive or wrongdoing.
7. **Review and publish.** Today opens a queue with the passages, identities, dates, alternative explanation and affected articles side by side. Decisions include verify a narrow statement, dispute, request research, split identities and reject with reason. Keep unreviewed candidates out of public API responses. Require additional editorial review for consequential claims about living people. Corrections propagate to profiles, graphs, reports and dependent media.
8. **Make coverage visible.** Every report gets an explicit review of important names, roles, unresolved identities and missing sources. Allow a reasoned “no material relationships found.” Never incentivize link volume. Rescan related reports when new primary evidence arrives.

## Pilot and acceptance tests

Choose two existing reports after reading them in full. Prefer a plausible shared source trail. If none exists, use a clearly fictional fixture to test the interaction and report the null result honestly. A future Voynich use case could trace an item's custody, editions and interpreters with gaps marked explicitly.

| Test | Proposed pass condition |
|---|---|
| First-time reader | Four of five unfamiliar readers can explain a person's role and open evidence for one relationship within a minute without coaching. |
| Cross-report reasoning | Readers can tell a common source from independent corroboration and a shared employer from documented contact. |
| Narrow layout | At 320 and 390px the list works without horizontal page scroll. Keyboard and screen-reader users can complete the same tasks. |
| Navigation | Deep link, refresh, Back and return to report retain focus and context. No modifier keys required. |
| Data integrity | Same-name people, disjoint appointments, copied sources and ambiguous dates never create automatic public personal ties. |
| Editor | Reviewer can inspect both sources, reject a lead and see why it stays rejected on the next scan. |
| Coverage | Report the proportion of central roles reviewed and public links with source locators. Sample rejected leads for missed discoveries. |

**First slice.** One report, one deep profile, one documented connection, one source passage and a working return path. Deliver that on desktop and phone before expanding the network algorithms. Test it with real readers before removing the current advanced interface.
