/**
 * Permanent tests for the publishing gate's code checks.
 * Every "bad" case is real text that reached the live site; every "good" case
 * is text the gate must not block. Rule: when a new bug is found, add its real
 * text here before fixing the page.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { codeChecks, countConflicts, reusedPassages } from './code-checks';
import { sentences, citations } from './text';
import type { ReportRow, CheckId } from './types';

const INTRO = 'In 1953 the CIA began MKUltra, a secret program to test drugs, hypnosis and isolation on people, often without their consent. ' +
  'It ran through universities, hospitals and prisons in the United States and Canada for two decades. Most of its files were destroyed in 1973 on the order of director Richard Helms. ' +
  'What we know comes from about 20,000 financial records found by accident in 1977, from Senate hearings that year, and from the people who were tested. ' +
  'This report follows that paper trail: who ran the work, which institutions took the money, what happened to the subjects, and why the gaps in the record still matter for anyone trying to judge the program today.';

/** A clean report: must pass every code check. */
function clean(): ReportRow {
  return {
    id: '1', topic: 't', slug: 'clean', title: 'Clean report', published: true,
    synthesized_output: {
      title: 'Clean report', subtitle: 'A subtitle.', executive_summary: 'The program was approved in 1953.[1] Its records were destroyed in 1973.[2]',
      report_type: 'historical', convergence_score: 0,
      key_findings: [{ finding: 'The program was approved in 1953.[1]', evidence_types: ['textual'] }] as never,
      traditions_analyzed: [], advocate_case: 'The records show deliberate concealment.[2]', skeptic_case: 'Much of the record was lost, so scale is uncertain.[2]',
      jaw_drop_layers: [
        { level: 1, title: 'The Records Survived by Accident', content: 'Seven boxes of financial records were found in 1977 during a FOIA search.[1] They had not been indexed under the program name.[2]', evidence_hook: 'The financial records survived because they were filed under another name.' },
      ],
      shared_elements_matrix: [], open_questions: ['How many subprojects involved prisoners?'],
      faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {
        'Vedic Hinduism': "The Rig Veda's Soma hymn (8.48) has the worshippers say, 'We have drunk Soma and become immortal,' which Wendy Doniger reads as describing an altered state.[1]",
      },
      sources: [
        { title: 'Project MKUltra hearing', author: 'US Senate', year: 1977, source_type: 'government_record', url: 'https://example.org/a', credibility_tier: 1 },
        { title: 'The Search for the Manchurian Candidate', author: 'John Marks', year: 1979, source_type: 'book', url: 'https://example.org/b', credibility_tier: 2 },
      ],
    },
    quick_brief: null, driving_question: 'What survived?', overview_summary: INTRO, overview_advocate_summary: 'The records show deliberate concealment.', overview_skeptic_summary: 'Much of the record was lost, so the scale is uncertain.',
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null,
    selected_components: [],
  };
}

const checksFor = (r: ReportRow): CheckId[] => codeChecks(r).blockers.map((b) => b.check);
function withCulture(name: string, text: string): ReportRow {
  const r = clean();
  r.synthesized_output.how_cultures_describe = { [name]: text };
  return r;
}
function withLayer(content: string, hook = 'A hook.'): ReportRow {
  const r = clean();
  r.synthesized_output.jaw_drop_layers = [{ level: 1, title: 'A heading', content, evidence_hook: hook }];
  return r;
}

describe('gate code checks: a clean report passes', () => {
  it('has no blockers', () => {
    expect(codeChecks(clean()).blockers).toEqual([]);
  });
});

describe('gate code checks: real bugs that reached the live site', () => {
  it('Druids: a spliced auto-fix sentence ("twenty years. and did not")', () => {
    const r = withCulture('Gaulish-Druidic', 'Caesar says they learned many verses by heart and that some remained in training for twenty years. and did not consider it proper to write down their teachings.[1]');
    expect(checksFor(r)).toContain('cut_off');
  });

  it('Great Flood: a finding that opens mid-sentence ("and coastal areas now submerged; …")', () => {
    expect(checksFor(withLayer('and coastal areas now submerged; Nunn and Reid estimated how much lower the sea was.[1] They documented 21 traditions.[1]'))).toContain('cut_off');
  });

  it('Star People: a narrative cut off after "The"', () => {
    const r = withCulture('Lakota / Sioux', 'The Lakota tradition, as recorded by Ronald Goodman, links the people to the Pleiades, Tayamni.[1] The');
    expect(checksFor(r)).toContain('cut_off');
  });

  it('MKUltra (25 Dec): no short-page case for or against, so the page cut an excerpt that stopped mid-argument', () => {
    const r = clean();
    r.overview_advocate_summary = null;
    expect(codeChecks(r).blockers.find((b) => b.path === '@overview_advocate_summary')?.check).toBe('missing_field');
  });

  it('MKUltra: a 29-word intro', () => {
    const r = clean();
    r.overview_summary = 'What survived the destruction of MKUltra’s records? We follow the financial trail and testimony that exposed how institutions participated. The gaps matter when we try to reconstruct individual experiments.';
    expect(checksFor(r)).toContain('intro_too_short');
  });

  it.each([
    ['London/Rome/DC: "correction 1 does not apply"', 'The Akan kingdom kept written treaties. correction 1 does not apply to this text.[1]'],
    ['Smithsonian: "this correction doesn\'t apply"', "The passage doesn't mention NAGPRA or inventory requirements, so this correction doesn't apply to anything present in the text.[1]"],
    ['Giza: "Note: I did not apply the correction."', 'Gantenbrink found the blocking stone in 1993.[1]\n\nNote: I did not apply the correction. Changing "southern" to "northern" would make the text inaccurate.'],
    ['UAP: "Note: this entry describes Hindu rather than Buddhist traditions."', 'Note: this entry describes Hindu rather than Buddhist traditions. In Hindu texts, vimanas are described as flying palaces.[1]'],
    ['Paperclip\'s Shadow: an AI tool\'s refusal', 'When an AI research tool was tasked with analyzing this topic, it refused the assignment.[1]'],
    ['Rome: "confidence 0.9" in a pull quote', 'The Donation of Constantine was exposed as a forgery by Lorenzo Valla in 1440 (confidence 0.94).[1]'],
    ['Sitchin: an internal finding ID', 'Geneticists identified a ghost population in West African genomes (finding 11faa38d, confidence 0.90).[1]'],
    ['Seat of the Soul: a convergence score', 'A convergence score of 66/100 for this pattern is, if anything, conservative.[1]'],
    ['Tartaria: talk about how the report was made', 'The research assembled here, drawing on over 150 findings, reaches one conclusion.[1]'],
  ])('%s', (_name, text) => {
    expect(checksFor(withLayer(text))).toContain('leaked_notes');
  });

  // Repair instructions the Dec 22 bulk auto-fix (scripts/apply-all-fixes.mts, "triage-apply")
  // pasted into the prose instead of carrying out. Review flags F06, F30, F37. The leaked-notes
  // check caught none of them in the 24 Dec run.
  it.each([
    ['F06 Star People: "Change the year in reference [20]"', 'Wright describes Hopi kachinas,[28] and Change the year in reference [20] to 2003 for the edition titled Zulu Shaman. Neither work independently verifies ancient contact.[3]'],
    ['Star People: "Correct the title in [10] to"', 'Genomic studies show that Correct the title in [10] to "The nature of Neanderthal introgression revealed by 27,566 Icelandic genomes" and the title in [29] to "Genetic history of an archaic hominin group".[10]'],
    ['F30 Seat of the Soul: "Remove the unrelated URL from [19]"', "Genesis 32:30 describes Jacob seeing God 'face to face' [9]; Remove the unrelated URL from [19] and retain the bibliographic reference to Elkin's book.. This is confirmation bias.[2]"],
    ['Seat of the Soul: "In [22], replace"', "DMT produces a recognizable family of experiences, and In [22], replace 'Andrew Newberg (ed.)' with 'Rhawn Joseph (ed.).'. The pineal is not the required explanation.[15]"],
    ['Seat of the Soul: "Keep the sentence. In reference [2], remove the mismatched DOI"', "Keep the sentence. In reference [2], remove the mismatched DOI and identify Articles 31-32 of Les Passions de l'ame as the relevant passage. Descartes had an anatomical reason.[2]"],
    ['Seat of the Soul: "Correct the existing reference [26] to"', "The conspiracy claim is not supported by the evidence, but Correct the existing reference [26] to: 'Chlubek D, Sikora M (2020). Fluoride and Pineal Gland.'[1]"],
    ['Rome: "Delete the sentence and its citation marker."', "Delete the sentence and its citation marker. Ptolemy's Geography was largely unknown in the medieval Latin West.[1]"],
    ['Rome: "Correct the title in reference [13]"', 'The title became a regular papal honorific only in the Renaissance. Correct the title in reference [13] to Early Christian and Byzantine Architecture. These are not metaphors.[1]'],
    ['Rome: "Relabel reference [15]"', 'Relabel reference [15] as the linked article, "Geography (Ptolemy)," and remove the attribution to Claudius Ptolemy and the date 150 from the reference entry.[1]'],
    ['Rome: "Delete the sentence ... Keep the description"', 'Gregory\'s letter documents an instruction to adapt pagan temples [6]. Delete the sentence "The institution was self-conscious about this succession." and the sentence beginning "The papacy did not stumble." Keep the description of Gelasius\'s letter.[1]'],
    ['Rome: "Correct reference [12] to"', 'Forged documents, including the Donation of Constantine, Correct reference [12] to Klaus Zechiel-Eckes (2001), "Ein Blick in Pseudoisidors Werkstatt," Francia 28(1), 37-90. The forgeries were used.[1]'],
    ['Enoch: "Delete the iconography clause and end the sentence after"', 'Its 81-book canon includes 1 Enoch as Henok, Delete the iconography clause and end the sentence after "Henok.". The exclusion was specific.[1]'],
  ])('%s', (_name, text) => {
    expect(checksFor(withLayer(text))).toContain('leaked_notes');
  });

  it('F37 Enoch: a replacement spliced into the middle of a sentence is blocked', () => {
    const r = clean();
    r.synthesized_output.advocate_case = 'The case for the historical significance of 1 Enoch and Four lines of evidence show how widely Enochic writings circulated and how differently their authority was judged. that together demand explanation.[1]';
    expect(checksFor(r)).toContain('cut_off');
  });

  it.each([
    ['Templars: "our ancient narratives" (Hopi)', 'Hopi', 'From the Hopi perspective, our ancient narratives and cultural practices are rooted in this land.[1]'],
    ['Templars: "We, the Templars"', 'Templar', 'We, the Templars, were a monastic-military order, and our Rule shaped everything we did.[1]'],
    ['Sitchin: "our sacred sites"', 'Maya', "The 'Ancient Aliens' franchise frequently appropriates our sacred sites and oral traditions.[1]"],
    ['Smithsonian: "We sustain the living knowledge"', 'Gunditjmara', 'We sustain the living knowledge of our ancestors at Budj Bim.[1]'],
    ['Canon Wars: "For us in Alexandria"', 'Alexandrian Christianity', 'For us in Alexandria, the shaping of the sacred writings was gradual.[1]'],
  ])('%s', (_name, culture, text) => {
    expect(checksFor(withCulture(culture, text))).toContain('first_person');
  });

  it('Nazi anti-gravity: a culture entry with no source (no source, no perspective)', () => {
    const r = withCulture('Yolngu', "The Yolngu people of Arnhem Land possess one of the world's most complex systems of astronomical knowledge.");
    expect(checksFor(r)).toContain('missing_citation');
  });

  it('a finding with no citation', () => {
    expect(checksFor(withLayer('The JIOA altered dossiers to remove SS membership.'))).toContain('missing_citation');
  });

  it('Great Flood: "29 cultural traditions" in the summary when the page shows 12 perspectives', () => {
    const r = clean();
    r.synthesized_output.report_type = 'cross_cultural';
    r.synthesized_output.executive_summary = 'An analysis of flood narratives from 29 cultural traditions.[1]';
    r.synthesized_output.how_cultures_describe = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Culture ${i}`, `Culture ${i} has a flood account recorded by Frazer.[1]`]));
    expect(countConflicts(r)[0]?.reason).toMatch(/29 in Research summary.*12 in "12 cultural perspectives"|12 in "12 cultural perspectives".*29 in Research summary/);
  });

  it('the header tag list is no longer shown, so it is not a count readers see (24 Dec)', () => {
    const r = clean();
    r.synthesized_output.report_type = 'cross_cultural';
    r.synthesized_output.traditions_analyzed = Array.from({ length: 24 }, (_, i) => `Tradition ${i}`);
    expect(countConflicts(r)).toEqual([]);
  });

  it('Tartaria: "over 150 findings" in the intro when the page shows 6', () => {
    const r = clean();
    r.overview_summary = `${INTRO} Over 150 findings across a dozen fields all reach the same conclusion.`;
    r.synthesized_output.jaw_drop_layers = Array.from({ length: 6 }, (_, i) => ({ level: i, title: `H${i}`, content: `Text ${i}.[1]`, evidence_hook: 'Hook.' }));
    expect(checksFor(r)).toContain('count_mismatch');
  });

  it('Canon Wars: cites [11] when there are 2 sources', () => {
    expect(checksFor(withLayer('Athanasius listed 27 books in 367.[11]'))).toContain('bad_citation_number');
  });

  it('Book They Buried Twice: "could not be verified" with no logged search', () => {
    expect(checksFor(withLayer('Its attribution to Enoch could not be verified.[1]'))).toContain('unverified_without_search');
  });

  it('Illusion Engine: the Plato passage repeated in one entry', () => {
    const p = 'A fire behind them casts the shadows of carried objects onto the wall they face, and they take those shadows for reality.[1]';
    expect(checksFor(withCulture('Platonic', `${p} ${p}`))).toContain('duplicate_text');
  });

  it('every report: no score reaches readers (24 Dec: confidence %, convergence count and /100 badges hidden)', () => {
    const page = readFileSync('src/app/topics/[slug]/page.tsx', 'utf8');
    expect(page).not.toMatch(/kf\.confidence/);
    expect(page).toMatch(/const SHOW_SCORES = false;/);
    expect(page).not.toMatch(/What the Pipeline Found/);
    expect(readFileSync('src/components/RelatedResearch.tsx', 'utf8')).not.toMatch(/\{item\.score\}\/100/);
    // 24 Dec, round 3: no rating dots, no tag walls, findings numbered by position, brief first, entities near the bottom.
    expect(page).not.toMatch(/CredibilityDots/);
    expect(page).not.toMatch(/Traditions analyzed in this research|kf\.evidence_types\.map/);
    expect(readFileSync('src/components/RelatedResearch.tsx', 'utf8')).not.toMatch(/item\.traditions\.slice\(0, 4\)\.map/);
    expect(page).toMatch(/String\(i \+ 1\)\.padStart\(2, '0'\)/);
    expect(page).not.toMatch(/layer\.level/);
    const deep = page.indexOf("{viewMode === 'deep' && (");
    expect(page.indexOf('id="quick-brief"')).toBeGreaterThan(deep);
    expect(page.indexOf('id="quick-brief"')).toBeLessThan(page.indexOf('id="the-evidence"'));
    expect(page.indexOf('Entities In This Report')).toBeGreaterThan(page.indexOf('id="sources"'));
    expect(page).toMatch(/shown = applyHides\(/);
    expect(page).toMatch(/re-checking every source in this report/);
    expect(readFileSync('src/components/topic/SignupCTA.tsx', 'utf8')).not.toMatch(/credibility rating/);
    // Round 4 (24 Dec): no account pitch, one primary button to the full research; culture entries are paraphrases.
    const cta = readFileSync('src/components/topic/SignupCTA.tsx', 'utf8');
    expect(cta).not.toMatch(/free with an account|Create Free Account|\/signup/);
    expect(cta).toMatch(/Read the full research/i);
    for (const f of ['src/components/topic/TraditionSamples.tsx', 'src/app/topics/[slug]/page.tsx']) expect(readFileSync(f, 'utf8')).not.toMatch(/In Their Own Words/i);
    // 25 Dec (Mike): "Paraphrased from the sources" claims the entry was checked against its source.
    // No entry records that yet, so the label is not shown anywhere.
    for (const f of ['src/components/topic/TraditionSamples.tsx', 'src/app/topics/[slug]/page.tsx']) expect(readFileSync(f, 'utf8')).not.toMatch(/Paraphrased from the sources/i);
    // The brief is shown once; empty pull quotes and thin comparison grids are not rendered; map captions make no claims.
    expect(page).toMatch(/\{quickBrief && \(\s*<section id="research-summary"|showResearchSummary/);
    expect(page).toMatch(/MIN_GRID_TRADITIONS/);
    expect(page).not.toMatch(/Aboriginal Australia, the American Southwest, sub-Saharan Africa, and the Andes/);
    expect(page).toMatch(/<Prose /);
    // The stored confidence stays in the data (hidden, not deleted), so it is not a blocker.
    const r = clean();
    r.synthesized_output.key_findings = [{ finding: 'x.[1]', confidence: 0.97, evidence_types: ['textual'] }];
    expect(checksFor(r)).not.toContain('score_shown');
  });

  it('an online source with no link', () => {
    const r = clean();
    r.synthesized_output.sources[0].url = null;
    expect(checksFor(r)).toContain('missing_link');
  });

  it('a book with no link is a note, not a blocker', () => {
    const r = clean();
    r.synthesized_output.sources[1].url = null;
    const res = codeChecks(r);
    expect(res.blockers).toEqual([]);
    expect(res.notes.map((n) => n.check)).toContain('missing_link');
  });

  it('a health report with no recorded review', () => {
    const r = clean();
    r.synthesized_output.health_sensitive = true;
    expect(checksFor(r)).toContain('health_unreviewed');
    r.editorial_review = { health_review: { reviewer: 'Dr. A. Reviewer', reviewed_at: '2026-12-20' } };
    expect(checksFor(r)).not.toContain('health_unreviewed');
  });

  it('flags a passage copied word for word from another report', () => {
    const shared = 'Geologist Patrick Nunn and linguist Nicholas Reid documented at least twenty one Aboriginal traditions that describe coastlines drowned by sea level rise after the last ice age.[1]';
    const a = withLayer(shared);
    const b = { ...withLayer(shared), slug: 'other', title: 'Other report' };
    b.synthesized_output.how_cultures_describe = {};
    expect(reusedPassages(a, [a, b]).map((x) => x.check)).toEqual(['reused_text']);
  });
});

describe('gate code checks: text that must NOT be blocked', () => {
  it.each([
    ['a real quotation in the first person', 'Vedic Hinduism', "The Rig Veda's Soma hymn has the worshippers say, 'We have drunk Soma and become immortal.'[1]"],
    ['generic "our understanding"', 'Archaeology', 'Göbekli Tepe changed our understanding of how early monuments were built.[1]'],
    ['"US" meaning the United States', 'military history', 'Rocket prototypes were brought to the US after 1945.[1]'],
    ['an ellipsis inside a quoted phrase', 'Hebrew', "Malachi 4:2 has 'šemeš ṣedāqāh... u-marpēʾ bi-knāfeyhā', the sun of righteousness with healing.[1]"],
    ['abbreviations and initials', 'History', 'The U.S. Army hired Dr. Strughold in 1947, and John F. Kennedy later visited the facility c. 1963.[1]'],
  ])('%s', (_name, culture, text) => {
    expect(codeChecks(withCulture(culture, text)).blockers).toEqual([]);
  });

  it.each([
    ['Tartaria: correction sheets told subscribers to "cut out and replace"', 'The editors mailed correction sheets instructing subscribers to cut out and replace the Beria entry with an article on the Bering Sea.[1]'],
    ['Seat of the Soul: spirits "replace the initiate\'s internal organs"', "In one Arrernte account, the Iruntarinia replace the initiate's internal organs and implant sacred stones.[1]"],
    ['Ainu: spirits "remove their fur coats"', 'They remove their fur coats and return home to the world of the gods.[1]'],
    ['Sitchin: "would replace empirical falsification"', "Schism dynamics among interpreters would replace empirical falsification as the movement's regulatory mechanism.[1]"],
  ])('ordinary prose with repair verbs: %s', (_name, text) => {
    expect(codeChecks(withLayer(text)).blockers).toEqual([]);
  });

  it('"language model" as the subject of a report', () => {
    expect(codeChecks(withLayer('By 2023, large language model output made up a measurable share of new web text.[1]')).blockers).toEqual([]);
  });

  it('CIA agents are not "research agents"', () => {
    expect(codeChecks(withLayer('CIA agents dosed unwitting subjects in San Francisco safe houses.[1]')).blockers).toEqual([]);
  });
});

describe('gate text helpers', () => {
  it('splits sentences and keeps citations with them', () => {
    expect(sentences('The U.S. Army hired him.[1][2] He stayed. Dr. Smith agreed.')).toEqual(['The U.S. Army hired him.[1][2]', 'He stayed.', 'Dr. Smith agreed.']);
  });
  it('ends a sentence after a year (bug: "1956.[1] Gottlieb" was one sentence, hiding an uncited claim)', () => {
    expect(sentences('It ran in 1956.[1] Gottlieb destroyed the files in January 1973. That is the story.')).toEqual(['It ran in 1956.[1]', 'Gottlieb destroyed the files in January 1973.', 'That is the story.']);
  });
  it('F09 Vatican: "Br." and "Fr." do not end a sentence (the checker was given half a claim)', () => {
    const t = "Fr. Funes's 2008 statement in L'Osservatore Romano [3] and the 2014 book coauthored by Br. Guy Consolmagno and Fr. Paul Mueller [4] are primary sources, not leaks. What they represent is open discussion.";
    expect(sentences(t)).toEqual([
      "Fr. Funes's 2008 statement in L'Osservatore Romano [3] and the 2014 book coauthored by Br. Guy Consolmagno and Fr. Paul Mueller [4] are primary sources, not leaks.",
      'What they represent is open discussion.',
    ]);
  });
  it('other titles do not end a sentence', () => {
    expect(sentences('Sen. Church led it. Gov. Brown, Rep. Ryan, Msgr. Ruiz, Capt. Ruppelt, Lt. Col. Corso and Sr. Lucia testified. Done.')).toHaveLength(3);
  });
  it('reads citation forms', () => {
    expect(citations('a [1] b [2, 3] c [4-6] d [7][8]')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('quotations are not the report speaking as "we" (25 Dec)', () => {
  it("skips a single-quoted quotation with an apostrophe inside (Illusion Engine, Musk)", () => {
    const r = clean();
    r.synthesized_output.how_cultures_describe = { 'Simulation Hypothesis (Contemporary)': "At the 2016 Code Conference, Musk argued that games could be played on billions of devices, so 'it would seem to follow that the odds that we're in base reality is one in billions.' Critics disagree.[1]" };
    expect(checksFor(r)).not.toContain('first_person');
  });
});
