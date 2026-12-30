/**
 * Publishing gate: shared types and the check registry.
 *
 * Every check names the pipeline step that causes the problem and what changes
 * in that step, so a failure always points at a cause, not only a symptom.
 * `status` says whether that cause is proven (traced from creation to live) or
 * suspected.
 */
import type { SynthesizedOutput } from '@/lib/research/types';

export const REPORT_COLUMNS =
  'id, topic, slug, title, published, updated_at, synthesized_output, quick_brief, driving_question, overview_summary, overview_advocate_summary, overview_skeptic_summary, overview_findings, narrative_bridge, finding_connectors, debate_intro, section_transitions, origin_context, selected_components, editorial_review';

export interface ReportRow {
  id: string;
  topic: string;
  slug: string | null;
  title: string;
  published?: boolean;
  updated_at?: string | null;
  synthesized_output: SynthesizedOutput;
  quick_brief: string | null;
  driving_question: string | null;
  overview_summary: string | null;
  overview_advocate_summary: string | null;
  overview_skeptic_summary: string | null;
  overview_findings: string[] | null;
  narrative_bridge: string | null;
  finding_connectors: string[] | null;
  debate_intro: string | null;
  section_transitions: string[] | null;
  origin_context: string | null;
  selected_components: { id: string; enabled?: boolean; data?: unknown }[] | null;
  editorial_review?: unknown;
  /** Sections added by an approved reader plan (never stored on the report itself). */
  added_sections?: AddedSection[];
  /** Ids of findings a reader plan inserted (the short view then shows four findings, not three). */
  added_finding_ids?: string[];
  /** Source keys a plan defined ([@key] → source number), kept so edits applied one at a time still resolve. */
  source_keys?: Record<string, number>;
}

/** A titled section added by a reader plan, with its text citing the page's source list by number. */
export interface AddedSection {
  id: string;
  title: string;
  text: string;
  /** Where it shows, in both views: just before the debate, just after it, or inside the cultures block (under its one heading, before the cards; its own title is not shown there). */
  place: 'before_debate' | 'after_debate' | 'in_cultures';
}

export type CheckId =
  // code checks
  | 'cut_off' | 'duplicate_text' | 'leaked_notes' | 'score_shown' | 'count_mismatch'
  | 'missing_citation' | 'bad_citation_number' | 'dead_link' | 'missing_link'
  | 'unverified_without_search' | 'intro_too_short' | 'first_person' | 'missing_field'
  | 'health_unreviewed' | 'reused_text' | 'source_mismatch' | 'orphan_question' | 'open_fix_item' | 'garbled_text' | 'copied_entry' | 'unsourced_certainty' | 'citation_position'
  // an approved removal (Mike's decision on record), not a check result
  | 'removed_claim'
  // independent checker
  | 'wrong_source' | 'citation_not_found' | 'citation_mismatch' | 'contradicted_by_source' | 'unsupported_claim' | 'not_found' | 'proof_quote_not_found' | 'proof_quote_unmatched' | 'source_cut' | 'uncited_fact' | 'heading_mismatch'
  | 'overstated' | 'versions_disagree' | 'unclear_intro' | 'off_topic' | 'numbers_wrong'
  | 'change_conflict' | 'dangling_reference' | 'not_in_report'
  // the gate itself
  | 'check_could_not_run';

export interface CheckInfo {
  name: string;
  by: 'code' | 'checker' | 'gate';
  /** The pipeline step that produces this problem. */
  cause: string;
  /** What changes in that step so the problem is not produced again. */
  source_fix: string;
  status: 'proven' | 'suspected' | 'n/a';
  /** Known example, for the report. */
  example?: string;
}

export const CHECKS: Record<CheckId, CheckInfo> = {
  cut_off: {
    name: 'Cut-off or spliced text', by: 'code', status: 'proven',
    cause: 'Auto-fix copy edits that splice a rewritten fragment into a field, and section writers saved after hitting the token limit.',
    source_fix: 'Repairs return the whole field and are rejected unless every sentence is complete; a writer reply that hit the token limit is retried, never saved.',
    example: 'Druids, Gaulish entry: "...for twenty years. and did not consider..." (23 Dec auto-fix).',
  },
  duplicate_text: {
    name: 'Repeated sentence', by: 'code', status: 'suspected',
    cause: 'Field-scoped rewrites that re-add a sentence the field already had.',
    source_fix: 'Repair output is diffed against the input; a repair that repeats an existing sentence is rejected.',
  },
  leaked_notes: {
    name: 'Internal or AI notes in the text', by: 'code', status: 'proven',
    cause: 'The copy-edit step saved the editor model\'s reply verbatim, including its notes ("correction 1 does not apply"), and refusals from research agents were written up as findings.',
    source_fix: 'The repair step only accepts text that passes the leaked-notes check; replies that talk about corrections, instructions or the AI itself are discarded.',
    example: 'London/Rome/DC Akan entry: "correction 1 does not apply"; Paperclip\'s Shadow: "an AI research tool ... refused the assignment".',
  },
  score_shown: {
    name: 'Score shown to readers', by: 'code', status: 'proven',
    cause: 'The report page prints each key finding\'s model-made confidence as a percentage; some prose repeats internal scores.',
    source_fix: 'Remove the percentage from the page template; writers no longer receive scores in their prompts.',
    example: 'Every report: key findings show "97%" etc.; Rome evidence hooks said "confidence 0.9".',
  },
  count_mismatch: {
    name: 'Same thing counted differently', by: 'code', status: 'proven',
    cause: 'Sections are written separately and each states its own count; there is no single count every section reads from.',
    source_fix: 'Counts (traditions, findings, sources) are computed once from the data and passed to every section writer as fixed facts.',
    example: 'Great Flood: 12 traditions in one place, 24 in another.',
  },
  missing_citation: {
    name: 'Section with no source', by: 'code', status: 'suspected',
    cause: 'Section prompts allowed whole paragraphs and culture entries without citation markers; perspectives were generated to fill a quota of cultures.',
    source_fix: 'Section writers must attach a source to each claim; a culture entry is only written when a real source connects that culture to the topic. No source, no perspective.',
  },
  bad_citation_number: {
    name: 'Citation points past the source list', by: 'code', status: 'suspected',
    cause: 'Sources were trimmed after the prose was written, leaving markers that point at nothing.',
    source_fix: 'Source lists are frozen before prose is written; any later trim renumbers or removes markers in the same step.',
  },
  dead_link: {
    name: 'Broken source link', by: 'code', status: 'proven',
    cause: 'Source URLs were guessed from titles instead of taken from a page that was actually fetched.',
    source_fix: 'A source URL is only stored if it was fetched and matched to the cited work at generation time (verify-on-generate).',
  },
  missing_link: {
    name: 'Online source with no link', by: 'code', status: 'suspected',
    cause: 'Bad URLs were nulled in Phase 3 without finding the right one.',
    source_fix: 'Online sources without a verified link are replaced or dropped with their claims, not kept link-less.',
  },
  unverified_without_search: {
    name: '"Could not be verified" with no logged search', by: 'code', status: 'suspected',
    cause: 'Writers turned "our agents found nothing" into a public claim that something could not be verified, without a second, logged search.',
    source_fix: 'The phrase is only allowed when a logged second search (query, date, engines, result) is attached to the report.',
  },
  intro_too_short: {
    name: 'Intro too short to orient a reader', by: 'code', status: 'proven',
    cause: 'A 30-word "proposed overview" was saved straight into overview_summary by a script using the service-role key (Codex, 18 Dec), then bulk-published.',
    source_fix: 'Only the overview generator (120-180 words) may write the intro, and every write goes through the gate.',
    example: 'MKUltra and 10 other reports: 28-36 word intros.',
  },
  first_person: {
    name: 'AI speaking as a people or as itself', by: 'code', status: 'suspected',
    cause: 'Perspective prompts asked the model to write "from the perspective of" a tradition, which it did in the first person.',
    source_fix: 'Perspective prompts require third-person attribution to named sources ("Gunditjmara oral history, as recorded by ..."), never voice.',
    example: 'Templars and Sitchin: "our ancient narratives", "our sacred sites".',
  },
  missing_field: {
    name: 'Missing section', by: 'code', status: 'n/a',
    cause: 'A generation step failed and saved an empty field.',
    source_fix: 'A step that fails saves nothing; the report stays a draft.',
  },
  health_unreviewed: {
    name: 'Health topic without a review record', by: 'code', status: 'n/a',
    cause: 'Health-sensitive reports get a disclaimer but no recorded human review.',
    source_fix: 'Health-sensitive reports need a named reviewer and date before publishing.',
  },
  reused_text: {
    name: 'Passage reused from another report', by: 'code', status: 'suspected',
    cause: 'Research findings are pooled across topics, and section writers pick them up regardless of topic.',
    source_fix: 'Findings are tagged with the topic they were researched for; writers only receive findings for this topic or ones the checker has tied to it.',
    example: 'Aboriginal coastline memory appears in Giza, Tartaria, Great Flood and Star People.',
  },
  source_mismatch: {
    name: 'Same source cited with different details', by: 'code', status: 'proven',
    cause: 'Writers and card generators restate a citation from memory instead of from the source list, so years and journals drift.',
    source_fix: 'Prose and cards take a citation\'s year and journal from the source list entry; a mismatch blocks the report.',
    example: 'Great Flood: Nunn & Reid listed as 2015, Australian Geographer; the Patrick Nunn card says "2016 Journal of Quaternary Science".',
  },
  orphan_question: {
    name: 'Open question about something the page does not cover', by: 'code', status: 'proven',
    cause: 'Open questions are written from the full research before hides and edits, so they can ask about material the page no longer shows.',
    source_fix: 'Open questions are written after hides and edits, and only about topics the page covers.',
    example: 'MKUltra open question 5 asked about indigenous knowledge after every culture entry was hidden.',
  },
  open_fix_item: {
    name: 'Recorded repair not yet made', by: 'code', status: 'proven',
    cause: 'Editor repair instructions were pasted into reports instead of being carried out, so the error they describe stayed on the page.',
    source_fix: 'Every such instruction is saved to the fix list (gate_fix_items); the report cannot pass until each item is marked fixed with a note.',
    example: 'Rome to Rome: "Correct the title in reference [13] to Early Christian and Byzantine Architecture" sat in the research summary; reference [13] was never corrected.',
  },
  garbled_text: {
    name: 'Garbled text', by: 'code', status: 'proven',
    cause: 'Automated fixes replaced a sentence but left the old sentence\'s tail behind, so punctuation doubles (".,", ".;", ",,", "..") or a clause restarts with a capital.',
    source_fix: 'A repair replaces whole sentences, and the result is checked for broken joins before it is saved.',
    example: 'Seat of the Soul: "…likely homologous to the parapineal organ.; it is part of the pineal complex…"',
  },
  copied_entry: {
    name: 'Same entry copied across peoples', by: 'code', status: 'proven',
    cause: 'Culture entries were generated from one template and pasted under several peoples, so readers see the same account attributed to different nations.',
    source_fix: 'Each people gets its own sourced entry; two entries that share three-quarters of their text block the report.',
    example: 'Sasquatch: Ute, Navajo and Lakota Sioux share one entry (87-91% of the text).',
  },
  unsourced_certainty: {
    name: '"Confirmed" or "documented" with no citation', by: 'code', status: 'proven',
    cause: 'Writers add certainty words for emphasis; in a pull quote or an uncited sentence nothing stands behind them.',
    source_fix: 'A sentence that says confirmed, documented, proven or verified carries a citation; a heading or pull quote may say it only if its own text does, with a citation.',
    example: 'Rome: "The Mithraic sanctuary beneath San Clemente is confirmed archaeological fact … confirmed."',
  },
  removed_claim: {
    name: 'Removed by decision', by: 'code', status: 'proven',
    cause: 'A claim Mike removed, or one that repeats it, still appeared in another part of the page.',
    source_fix: 'The removed-claim sweep searches every field, card, grid row, tag, audio script and social post before a plan ships.',
  },

  wrong_source: {
    name: 'Link goes to the wrong work', by: 'checker', status: 'proven',
    cause: 'Guessed URLs that resolve but point at something else.',
    source_fix: 'Verify-on-generate compares the fetched page with the citation and drops the link if they differ.',
    example: 'Genesis 6:1-4 linked to the 1983 Genesis album; Girard\'s "Battling to the End" linked to a page titled "The End".',
  },
  unsupported_claim: {
    name: 'Source does not support the claim', by: 'checker', status: 'suspected',
    cause: 'Writers attach citations to a paragraph rather than to the claim each source makes, and add detail the sources do not contain.',
    source_fix: 'Writers get the source passages, not summaries, and every claim is checked against the passage it cites before saving.',
    example: 'MKUltra: Cameron "simultaneously" APA president while running Subproject 68 (he was president 1952-53; Subproject 68 funding began 1957).',
  },
  uncited_fact: {
    name: 'Factual claim with no citation', by: 'checker', status: 'suspected',
    cause: 'Writers add connecting facts without sources while expanding a section.',
    source_fix: 'Section writers must cite every factual sentence; interpretation is allowed uncited.',
  },
  heading_mismatch: {
    name: 'Heading does not match its text', by: 'checker', status: 'proven',
    cause: 'The overview pairs headings with explanations by position; when a report was re-synthesized, the stored explanations stayed in the old order.',
    source_fix: 'Overview explanations are stored with the finding they explain (by id), and regenerated whenever the findings change.',
    example: 'Paperclip: V-2 explanation from the August version under a December heading.',
  },
  overstated: {
    name: 'Wording stronger than the evidence', by: 'checker', status: 'suspected',
    cause: 'Pull quotes and headings are written to be punchy, separately from the paragraph they summarise.',
    source_fix: 'Pull quotes and headings are written from the paragraph and checked against it; anything the paragraph does not state is cut.',
    example: 'MKUltra: "A sitting president of the APA ... secretly billing to the CIA".',
  },
  versions_disagree: {
    name: 'Short and full versions disagree', by: 'checker', status: 'proven',
    cause: 'Intro, overview findings and quick brief are generated from older versions of the report and not regenerated after changes.',
    source_fix: 'Derived pieces record which version of the report they came from and are regenerated (and re-gated) whenever it changes.',
    example: 'Paperclip overview: "9,000 killed"; current report: "a little over 5,000".',
  },
  unclear_intro: {
    name: 'Intro does not orient a new reader', by: 'checker', status: 'suspected',
    cause: 'Intros written as teasers, assuming the reader already knows the subject.',
    source_fix: 'The overview prompt requires what, who, when, where and why the subject matters, checked by reading only the title and intro.',
  },
  numbers_wrong: {
    name: 'Date or number is wrong or inconsistent', by: 'checker', status: 'suspected',
    cause: 'Figures and date arithmetic are written separately in each section and never reconciled.',
    source_fix: 'Each figure comes from one cited source and is reused verbatim; relative dates ("N centuries before") are computed, not written.',
    example: 'Pre-Columbian contact: 1200 CE "eight centuries before Columbus"; MKUltra: 16,000 vs 20,000 pages.',
  },
  off_topic: {
    name: 'Material not connected to the topic', by: 'checker', status: 'suspected',
    cause: 'Pooled research and culture quotas put material into reports it does not belong to.',
    source_fix: 'Every section and culture entry must have a source that ties it to this topic. Fewer is fine.',
    example: 'Giza: Aboriginal coastline layer; Nazi anti-gravity: Yolngu astronomy perspective.',
  },
  change_conflict: {
    name: 'Change contradicts the rest of the page', by: 'checker', status: 'proven',
    cause: 'A repair to one section left another section (a heading, pull quote, quick brief, summary, card or audio) saying something different.',
    source_fix: 'Every release asks the checker, fresh, whether the changed text contradicts anything else readers see; a contradiction blocks.',
  },
  dangling_reference: {
    name: 'Untouched text still relies on what was removed', by: 'checker', status: 'proven',
    cause: 'A claim was removed or withdrawn in one place while another section still refers to it or repeats it.',
    source_fix: 'Every release asks the checker, fresh, whether untouched text still points at what the change removed; it blocks.',
  },
  citation_not_found: {
    name: 'Cited work not found', by: 'gate', status: 'n/a',
    cause: "A citation's DOI is not registered: the link points to no published work, so the citation may be invented.",
    source_fix: 'Every cited DOI is looked up in the registry on every release and when a report is generated; one that is not registered blocks and is never saved.',
  },
  citation_mismatch: {
    name: 'Citation does not match the work at its link', by: 'gate', status: 'n/a',
    cause: "The link's registered title, authors or year differ from the citation, or the page shows neither the cited title nor an author.",
    source_fix: 'Every citation is compared with the registry record or the page on every release; a mismatch blocks.',
  },
  not_found: {
    name: 'Support not found in the source', by: 'checker', status: 'n/a',
    cause: 'The passages the checker was shown do not cover the claim, and the plan gives no proof quote. The words may be elsewhere in the source, or not there at all.',
    source_fix: 'Give the exact supporting words as a proof quote; code checks they are in the source and the checker is shown them. Still blocks until then.',
  },
  proof_quote_not_found: {
    name: 'Proof quote is not in the source', by: 'code', status: 'n/a',
    cause: 'A plan gave words as proof for a sentence, but those words are not in the fetched source, letter for letter (spacing and line breaks aside).',
    source_fix: 'Copy the words from the source itself; an invented or altered quote always blocks.',
  },
  proof_quote_unmatched: {
    name: 'Proof quote serves no sentence', by: 'code', status: 'n/a',
    cause: 'A plan gave a proof quote that matches no sentence, matches a sentence that does not cite its source, matches several different sentences, or is malformed. Usually a sentence was edited after its proof was written.',
    source_fix: 'Proof quotes are checked against the page every run; an orphaned one blocks, so proof cannot vanish quietly.',
  },
  source_cut: {
    name: 'Source longer than the fetcher keeps', by: 'code', status: 'n/a',
    cause: 'The source is longer than 3,000,000 characters; only the start was read.',
    source_fix: 'A note, not a block: anything past the cut was not checked, and the result says so.',
  },
  contradicted_by_source: {
    name: 'The cited source says otherwise', by: 'checker', status: 'n/a',
    cause: 'A claim states something its cited source contradicts (the conflicting words are quoted from the source).',
    source_fix: 'Every cited part is checked against its own sources; a contradiction blocks and counts as false.',
  },
  not_in_report: {
    name: 'Card or audio says what the report does not', by: 'checker', status: 'n/a',
    cause: 'A card or the audio script states a fact, or more certainty, that the report does not support.',
    source_fix: 'Cards and the audio script are checked against the report on every release; anything the report does not support blocks.',
  },
  citation_position: {
    name: 'Citation placed between sentences', by: 'code', status: 'n/a',
    cause: 'A citation stands after one sentence ends and before the next begins, so it is unclear which sentence it supports.',
    source_fix: 'Put the citation at the end of the sentence it supports.',
  },
  check_could_not_run: {
    name: 'A check could not run', by: 'gate', status: 'n/a',
    cause: 'A source could not be fetched, a model call failed, or a reply could not be read.',
    source_fix: 'None needed at the source: the gate blocks until the check can run.',
  },
};

export interface GateIssue {
  check: CheckId;
  /** Field path in the report data. */
  path: string;
  /** Where a reader sees it, in plain English. */
  where: string;
  /** Why it blocks, in plain English. */
  reason: string;
  excerpt?: string;
}

export interface GateResult {
  slug: string;
  title: string;
  pass: boolean;
  blockers: GateIssue[];
  /** Non-blocking observations (shown in the report, never block). */
  notes: GateIssue[];
  ran_at: string;
  checker_model: string | null;
  /** sha256 of the reader-visible content that was checked. */
  content_hash: string;
  /** Cited sentences whose every cited part a source was confirmed to support (for removed claims of the unsupported tier). */
  supported?: { path: string; sentence: string }[];
  /** With a proof memory (R108 1): the proof keys this run supports (saved only when both runs agree), and what was reused. */
  proofs?: { claims: string[]; identities: string[] };
  reused?: ProofReuse;
}

/** How many remembered proofs a run used, and from which runs (R108 1). */
export interface ProofReuse { claims: number; identities: number; runs: string[] }
