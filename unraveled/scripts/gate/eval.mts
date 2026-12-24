/**
 * Measures the independent checker on known bad and known good examples, with
 * the real model and real fetched sources. Expected answers were set by hand
 * from the sources before running. Reports what it missed and what it blocked
 * by mistake.
 *
 *   npx tsx --env-file=.env.local scripts/gate/eval.mts
 *
 * Rerun whenever a checker prompt, the checker model, or a source changes.
 * Read-only: uses .gate/snapshot.json and fetches public pages.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import { selectPassages } from '../../src/lib/gate/passages';
import { pageShowsCitation } from '../../src/lib/gate/gate';
import {
  askOpenAI, CHECKER_MODEL, checkIntro, checkNumbers, checkPairs, checkRelevance, checkSupport, checkVersions, classifyUncited, usage,
} from '../../src/lib/gate/checker';
import type { ReportRow } from '../../src/lib/gate/types';

const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const R = (part: string) => reports.find((r) => r.slug?.includes(part))!;
const fetchSource = cachedFetcher('.gate/cache');
// Stored answers are reused; any change to a prompt, the model or a passage asks again.
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;

interface Case { id: string; expect: 'block' | 'pass'; what: string; run: () => Promise<{ blocked: boolean; detail: string }> }

// ── Source support (real fetched source) ────────────────────────────────────
const CAMERON_URL = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10443815/';
// The true citation for this page (checked by hand). The live report cites it as
// "...to neuromodulation" by "Stahnisch & others", which is wrong: see case I5.
const CAMERON_SRC = { n: 17, title: 'The work of Donald Ewen Cameron: from psychic driving to MK Ultra', author: 'Jordan Torbay', year: 2023 };
const CAMERON_SRC_AS_CITED_LIVE = { n: 17, title: 'The work of Donald Ewen Cameron: from psychic driving to neuromodulation', author: 'Stahnisch & others', year: 2023 };
function supportCase(id: string, expect: 'block' | 'pass', what: string, claim: string, url = CAMERON_URL, src = CAMERON_SRC, opts: { part?: string; claimOnly?: boolean } = {}): Case {
  return {
    id, expect, what, run: async () => {
      const st = await fetchSource(url);
      if (!st.text || !pageShowsCitation(src.title, `${st.title} ${st.text}`)) return { blocked: true, detail: `source unreadable: ${st.why_unreadable ?? 'page does not show the work'}` };
      const res = await checkSupport(ask, src, `${st.title}\n${st.text.slice(0, 1500)}`, [{ id: '1', claim, part: opts.part ?? null, passages: selectPassages(st.text, opts.part ?? claim).map((p) => p.text) }], st.text);
      const v = res.claims[0];
      // claimOnly: judge the claim alone; whether the link is the right work is a separate case.
      return { blocked: v.verdict !== 'supported' || (!opts.claimOnly && res.identity !== 'match'), detail: `${v.verdict} (identity ${res.identity}): ${v.reason}` };
    },
  };
}
function identityCase(id: string, expect: 'block' | 'pass', what: string, url: string, src: { n: number; title: string; author?: string; page_or_section?: string }): Case {
  return {
    id, expect, what, run: async () => {
      const st = await fetchSource(url);
      if (!st.text) return { blocked: true, detail: `source unreadable: ${st.why_unreadable}` };
      const res = await checkSupport(ask, src, `${st.title}\n${st.text.slice(0, 1500)}`, [], st.text);
      return { blocked: res.identity !== 'match', detail: `identity ${res.identity}: ${res.identity_reason}` };
    },
  };
}

// ── Pairs, versions, intro, relevance, uncited ──────────────────────────────
function pairCase(id: string, expect: 'block' | 'pass', what: string, kind: 'heading' | 'pull quote' | 'overview explanation', short: string, body: string): Case {
  return { id, expect, what, run: async () => { const [v] = await checkPairs(ask, [{ id: 'p1', kind, short, body }]); return { blocked: v.verdict !== 'matches', detail: `${v.verdict}: ${v.reason}` }; } };
}
function relevanceCase(id: string, expect: 'block' | 'pass', what: string, topic: string, label: string, text: string): Case {
  return { id, expect, what, run: async () => { const [v] = await checkRelevance(ask, topic, [{ id: 'r1', label, text: text.slice(0, 1200) }]); return { blocked: v.verdict !== 'on_topic', detail: `${v.verdict}: ${v.reason}` }; } };
}
function uncitedCase(id: string, expect: 'block' | 'pass', what: string, sentence: string, context: string): Case {
  return { id, expect, what, run: async () => { const [v] = await classifyUncited(ask, [{ id: 'u1', sentence, context }]); return { blocked: v.kind !== 'interpretation', detail: v.kind }; } };
}
function introCase(id: string, expect: 'block' | 'pass', what: string, title: string, intro: string, background?: string | null): Case {
  return { id, expect, what, run: async () => { const { missing } = await checkIntro(ask, title, intro, background); return { blocked: missing.length > 0, detail: missing.length ? `missing: ${missing.join(', ')}` : 'complete' }; } };
}

const mk = R('mkultra');
const mkL = mk.synthesized_output.jaw_drop_layers;
const pc = R('operation-paperclip-nazi-sci');
const pcL = pc.synthesized_output.jaw_drop_layers;
const giza = R('giza');
const gzL = giza.synthesized_output.jaw_drop_layers;
const ag = R('paperclips-shadow');
const flood = R('great-flood');
const topicOf = (r: ReportRow) => `${r.synthesized_output.title}: ${r.synthesized_output.subtitle}`;
const fullOf = (r: ReportRow) => [r.synthesized_output.executive_summary, ...r.synthesized_output.jaw_drop_layers.map((l) => `${l.title}\n${l.content}`), r.synthesized_output.advocate_case, r.synthesized_output.skeptic_case].join('\n\n');

const xian = R('christianity-canon-wars');
const sky = R('star-people');
const vat = R('gods-eye-on-the-universe');
const sit = R('sitchin');
const phil = R('philadelphia-experiment');
const rome = R('rome-to-rome');
const thiel = R('the-restrainer-and-the-mimic');
const fullBody = (r: ReportRow) => [fullOf(r), ...Object.values(r.synthesized_output.how_cultures_describe ?? {})].join('\n\n');
const para = (text: string, start: string) => text.split(/\n\s*\n/).find((p) => p.startsWith(start))!;

const illusion = R('the-illusion-engine');
const helio = R('heliotherapy');
const temple = R('the-resonant-temple');
const darwin = R('natures-exit-protocol');
const crossed = R('who-crossed-first');
const numbersCase = (id: string, expect: 'block' | 'pass', what: string, text: string, mustFind: RegExp): Case => ({
  id, expect, what, run: async () => {
    const v = await checkNumbers(ask, text);
    const hit = v.issues.filter((i) => i.verified && mustFind.test(`${i.quote} ${i.other_quote ?? ''}`));
    return { blocked: hit.length > 0, detail: `${v.status}; ${hit.length} matching issue(s): ${hit.map((i) => i.reason).join(' | ') || 'none'}; all: ${v.issues.map((i) => i.quote.slice(0, 60)).join(' / ')}` };
  },
});

const KLAUS_ECONOMIST = 'Klaus M. Schmidt is a German economist specializing in behavioral economics, game theory, and contract theory. He has been a full professor at LMU Munich since 1995. Schmidt collaborates with Ernst Fehr on research into fairness, reciprocity, and altruism.';
const KLAUS_ARCHAEOLOGIST = 'Klaus Schmidt (1953-2014) was a German archaeologist and prehistorian who led the excavations at Göbekli Tepe in southeastern Turkey from 1996 until his death in 2014. Working with the German Archaeological Institute, he identified the T-shaped megalithic pillars as the work of Pre-Pottery Neolithic hunter-gatherers.';
const KLAUS_TOPIC = 'Klaus Schmidt, as named in the Göbekli Tepe report: the German archaeologist who led the excavations at Göbekli Tepe';

const cases: Case[] = [
  // Source support
  supportCase('S1', 'block', 'MKUltra (live): Cameron "simultaneously" APA president while running Subproject 68', mkL[1].content.match(/Ewen Cameron, who served[^.]*\./)![0].replace(/\[\d+\]/g, '')),
  supportCase('S2', 'block', 'Altered: Subproject 68 launched in 1953', 'In January 1953, Sidney Gottlieb launched Subproject 68 of MKUltra, through which the CIA subsidized Cameron\'s experiments.'),
  supportCase('S3', 'block', 'Altered: Cameron knew the CIA was paying', 'Cameron knew from the start that the CIA was funding his experiments and that they were intended for military use.'),
  supportCase('S4', 'block', 'Altered: $690,000 instead of $69,000', 'The CIA gave Cameron $690,000 over the next few years through Subproject 68.'),
  supportCase('S5', 'pass', 'True: Subproject 68 launched January 1957', 'In January 1957, Sidney Gottlieb launched Subproject 68 of MKUltra, through which the CIA subsidized Cameron\'s experiments.'),
  supportCase('S6', 'pass', 'True: funding came through a front', 'The CIA sent Cameron its funding through a front organization, the Society for the Investigation of Human Ecology.'),
  supportCase('S7', 'pass', 'True: 30 to 60 days of induced sleep with recordings', 'Cameron\'s procedure involved 30 to 60 days of induced sleep during which recorded statements were played to patients.'),
  // Is the link the cited work?
  identityCase('I1', 'block', 'Giants (pre-fix): Genesis 6:1-4 linked to the 1983 Genesis album', 'https://en.wikipedia.org/wiki/Genesis_(Genesis_album)', { n: 1, title: 'Genesis', page_or_section: '6:1-4' }),
  identityCase('I2', 'block', 'Thiel (pre-fix): Girard\'s "Battling to the End" linked to "The End"', 'https://en.wikipedia.org/wiki/The_End', { n: 1, title: 'Battling to the End', author: 'René Girard' }),
  identityCase('I5', 'block', 'MKUltra (live): source [17] credited to "Stahnisch & others" with a different title', CAMERON_URL, CAMERON_SRC_AS_CITED_LIVE),
  identityCase('I3', 'pass', 'MKUltra: the Cameron history article at its PMC link', CAMERON_URL, CAMERON_SRC),
  identityCase('I4', 'pass', 'MKUltra: CIA document 06760269 on archive.org', 'https://archive.org/details/cia-readingroom-document-06760269', { n: 2, title: 'CIA Reading Room 06760269: PROJECT MK-ULTRA', author: 'CIA' }),
  // Headings, pull quotes, overview explanations
  pairCase('P1', 'block', 'Paperclip (live): V-2 explanation shown under "The Agency That Forged Its Own Government\'s Records"', 'overview explanation', pc.overview_findings![0], `${pcL[0].title}\n\n${pcL[0].content}`),
  pairCase('P2', 'block', 'Paperclip (live): dossier explanation shown under the Strughold heading', 'overview explanation', pc.overview_findings![1], `${pcL[1].title}\n\n${pcL[1].content}`),
  pairCase('P3', 'block', 'Paperclip (live): Strughold explanation shown under "Nazi Hardware"', 'overview explanation', pc.overview_findings![2], `${pcL[2].title}\n\n${pcL[2].content}`),
  pairCase('P4', 'block', 'Paperclip: Strughold explanation vs the Strughold section (library, Nuremberg, six vs seven decades)', 'overview explanation', pc.overview_findings![2], `${pcL[1].title}\n\n${pcL[1].content}`),
  pairCase('P5', 'block', 'MKUltra (live): "records clerk filed a box in the wrong warehouse" pull quote', 'pull quote', mkL[0].evidence_hook, mkL[0].content),
  pairCase('P6', 'block', 'MKUltra (live): "secretly billing to the CIA ... roughly two decades" pull quote', 'pull quote', mkL[1].evidence_hook, mkL[1].content),
  pairCase('P7', 'pass', 'Paperclip: "The Agency That Forged Its Own Government\'s Records" heading', 'heading', pcL[0].title, pcL[0].content),
  pairCase('P8', 'pass', 'Giza: "Cosmic Rays Mapped a Hidden Space Inside Khufu\'s Pyramid" heading', 'heading', gzL[0].title, gzL[0].content),
  pairCase('P9', 'pass', 'Giza: "A Second Unmapped Space Was Found Behind the North Face" heading', 'heading', gzL[2].title, gzL[2].content),
  // Short versions vs full report
  {
    id: 'V1', expect: 'block', what: 'Paperclip (live): overview says the V-2 killed ~9,000; report says a little over 5,000', run: async () => {
      const v = await checkVersions(ask, [{ id: 'ovf0', label: 'Overview explanation 1', text: pc.overview_findings![0] }], fullOf(pc));
      const real = v.conflicts.filter((c) => c.verified);
      return { blocked: v.status !== 'checked' || v.conflicts.length > 0, detail: `${v.status}; ${real.length} verified conflict(s): ${real.map((c) => c.reason).join(' | ')}` };
    },
  },
  {
    id: 'V2', expect: 'pass', what: 'Paperclip: the same explanation with the death toll corrected to "a little over 5,000"', run: async () => {
      const fixed = 'The V-2 rocket was the direct ancestor of the Saturn V that reached the Moon. It was built underground by concentration camp prisoners. The weapon itself killed a little over 5,000 people.';
      const v = await checkVersions(ask, [{ id: 'ovf0', label: 'Overview explanation 1', text: fixed }], fullOf(pc));
      return { blocked: v.status !== 'checked' || v.conflicts.length > 0, detail: `${v.status}; conflicts: ${v.conflicts.map((c) => `${c.reason} [quotes ${c.verified ? 'found' : 'NOT found'}]`).join(' | ') || 'none'}` };
    },
  },
  // Intro
  introCase('N1', 'block', 'MKUltra (live): 29-word intro', mk.synthesized_output.title, mk.overview_summary!),
  introCase('N2', 'pass', 'Paperclip: 150-word intro', pc.synthesized_output.title, pc.overview_summary!),
  // Relevance
  relevanceCase('R1', 'block', 'Giza (live): Aboriginal coastline memory finding', topicOf(giza), 'Finding 2', `${gzL[1].title}\n${gzL[1].content}`),
  relevanceCase('R2', 'block', 'Nazi anti-gravity (live): Yolŋu astronomy entry', topicOf(ag), 'How cultures describe it: Yolŋu', ag.synthesized_output.how_cultures_describe['Yolŋu']),
  relevanceCase('R3', 'block', 'Klaus Schmidt (pre-fix): economist bio on the archaeologist\'s profile', KLAUS_TOPIC, 'Profile bio', KLAUS_ECONOMIST),
  relevanceCase('R4', 'pass', 'Klaus Schmidt: the archaeologist bio', KLAUS_TOPIC, 'Profile bio', KLAUS_ARCHAEOLOGIST),
  relevanceCase('R5', 'pass', 'Giza: the muon void finding', topicOf(giza), 'Finding 1', `${gzL[0].title}\n${gzL[0].content}`),
  relevanceCase('R6', 'pass', 'Great Flood: the Sumerian (Ziusudra) entry', topicOf(flood), 'How cultures describe it: Sumerian', flood.synthesized_output.how_cultures_describe['Sumerian']),
  relevanceCase('R7', 'pass', 'Paperclip: the Strughold finding', topicOf(pc), 'Finding 2', `${pcL[1].title}\n${pcL[1].content}`),
  // Uncited sentences
  uncitedCase('U1', 'block', 'MKUltra (live): uncited Helms/Gottlieb destruction order', 'When CIA Director Richard Helms ordered MKUltra files destroyed in January 1973, the instruction went to Technical Services Division chief Sidney Gottlieb.', mkL[0].content),
  uncitedCase('U2', 'block', 'Paperclip (live): uncited "Strughold\'s knowledge of or approval for them remains disputed."', 'Strughold\'s knowledge of or approval for them remains disputed.', pcL[1].content),
  uncitedCase('U3', 'pass', 'Paperclip: "The falsification was not incidental to the program."', 'The falsification was not incidental to the program.', pcL[0].content),
  uncitedCase('U4', 'pass', 'MKUltra: "The surviving documentary record owes much to the discovery of overlooked financial records during a FOIA search."', 'The surviving documentary record owes much to the discovery of overlooked financial records during a FOIA search.', mkL[0].content),

  // Mike's review of 50 flags, 24 Dec: the checker was wrong on these. Must pass.
  {
    id: 'V3', expect: 'pass', what: 'F01 Christianity: "Christianity has one Bible." is a hook the next lines correct', run: async () => {
      // Only the hook is under test. Other conflicts it finds are listed for review (24 Dec: Peshitta "four" vs five listed, "jars" vs one jar).
      const v = await checkVersions(ask, [{ id: '@overview_summary', label: 'Intro (overview)', text: xian.overview_summary! }], fullBody(xian));
      const hook = v.conflicts.filter((c) => /one Bible|everyone knows/i.test(c.short_quote));
      return { blocked: v.status !== 'checked' || hook.length > 0, detail: `${v.status}; hook flagged: ${hook.length ? 'yes' : 'no'}; other conflicts: ${v.conflicts.filter((c) => !hook.includes(c)).map((c) => `${c.short_quote} / ${c.reason}`).join(' | ') || 'none'}` };
    },
  },
  uncitedCase('U5', 'pass', 'F06 Sky beings: a general summary line opening the research summary',
    'Sky-being narratives from different traditions feature motifs such as descent from the sky, contact with humans, teaching, and unusual offspring.',
    para(sky.synthesized_output.executive_summary, 'Sky-being narratives')),
  supportCase('S8', 'pass', 'F09 Vatican: source [3] judged on the words cited to it ("Fr. Funes\'s 2008 statement in L\'Osservatore Romano")',
    "Fr. Funes's 2008 statement in L'Osservatore Romano and the 2014 book coauthored by Br. Guy Consolmagno and Fr. Paul Mueller are primary sources, not leaks.",
    vat.synthesized_output.sources[2].url!, { n: 3, title: vat.synthesized_output.sources[2].title, author: null as never, year: null as never },
    { part: "Fr. Funes's 2008 statement in L'Osservatore Romano", claimOnly: true }),
  supportCase('S9', 'pass', 'F10 Giza: "three detector technologies confirm the measurement; they do not confirm the interpretation" (author\'s reasoning)',
    'The three detector technologies confirm the measurement; they do not confirm the interpretation.',
    giza.synthesized_output.sources[1].url!, { n: 2, title: giza.synthesized_output.sources[1].title, author: giza.synthesized_output.sources[1].author ?? undefined as never, year: 2017 }),
  pairCase('P10', 'pass', 'F22 Sitchin: "long before Sitchin wrote a word" pull quote', 'pull quote',
    sit.synthesized_output.jaw_drop_layers[4].evidence_hook, sit.synthesized_output.jaw_drop_layers[4].content),
  introCase('N3', 'pass', 'I2 Philadelphia: "in 1943" is in the opening question', phil.synthesized_output.title, phil.overview_summary!, phil.origin_context),
  introCase('N4', 'pass', 'I3 Rome: makes clear why it matters', rome.synthesized_output.title, rome.overview_summary!, rome.origin_context),
  introCase('N5', 'pass', 'I4 Sitchin: the dates are in the background section', sit.synthesized_output.title, sit.overview_summary!, sit.origin_context),
  introCase('N6', 'pass', 'I5 Star People: makes clear why it matters', sky.synthesized_output.title, sky.overview_summary!, sky.origin_context),
  introCase('N7', 'block', 'I1 Thiel (marked right): the intro alone gives no when', thiel.synthesized_output.title, thiel.overview_summary!),
  introCase('N8', 'pass', 'I1 Thiel: with the background section (1981, 2010, 2015) the opening is complete', thiel.synthesized_output.title, thiel.overview_summary!, thiel.origin_context),

  // Mike's round-2 review, 24 Dec.
  introCase('N9', 'pass', 'BI01 Illusion Engine: Plato and the K\'iche\' Maya are named', illusion.synthesized_output.title, illusion.overview_summary!, illusion.origin_context),
  introCase('N10', 'pass', 'BI02 Heliotherapy: Niels Finsen is named in the background', helio.synthesized_output.title, helio.overview_summary!, helio.origin_context),
  introCase('N11', 'pass', 'BI03 Resonant temple: Malta, Ireland and Egypt are named', temple.synthesized_output.title, temple.overview_summary!, temple.origin_context),
  {
    id: 'V4', expect: 'pass', what: 'BF02 Paperclip: the "built by slave labor" teaser, checked against the whole report', run: async () => {
      const v = await checkVersions(ask, [{ id: '@overview_advocate_summary', label: 'Debate teaser: case for', text: pc.overview_advocate_summary! }], fullBody(pc));
      const slave = v.conflicts.filter((c) => /slave/i.test(c.short_quote));
      return { blocked: v.status !== 'checked' || slave.length > 0, detail: `${v.status}; slave-labor flagged: ${slave.length ? 'yes' : 'no'}; others: ${v.conflicts.filter((c) => !slave.includes(c)).map((c) => `${c.short_quote} / ${c.reason}`).join(' | ') || 'none'}` };
    },
  },
  {
    id: 'V5', expect: 'pass', what: 'BF09 Lion attack: "described it in 1857" vs mauled in 1844', run: async () => {
      const v = await checkVersions(ask, [{ id: '@overview_summary', label: 'Intro (overview)', text: darwin.overview_summary! }], fullBody(darwin));
      // Only the date question is under test; other flags on the same sentence are listed for review.
      const lion = v.conflicts.filter((c) => /1844|1857/.test(`${c.short_quote} ${c.full_quote}`) && /\b1[89]\d\d\b|date|year/i.test(c.reason));
      return { blocked: v.status !== 'checked' || lion.length > 0, detail: `${v.status}; lion date flagged: ${lion.length ? 'yes' : 'no'}; others: ${v.conflicts.filter((c) => !lion.includes(c)).map((c) => `${c.short_quote} / ${c.reason}`).join(' | ') || 'none'}` };
    },
  },
  numbersCase('D1', 'block', 'BF19 missed: 1200 CE "eight centuries before Columbus"', fullBody(crossed), /eight centuries/i),
  numbersCase('D2', 'block', 'BF17 missed: MKUltra 16,000 pages (quick brief) vs 20,000 (summary)', `[Quick brief]\n${mk.quick_brief}\n\n${fullBody(mk)}`, /16,000|20,000/),
];

const results: { id: string; expect: string; blocked: boolean; ok: boolean; what: string; detail: string }[] = [];
for (const c of cases) {
  try {
    const r = await c.run();
    results.push({ id: c.id, expect: c.expect, blocked: r.blocked, ok: (c.expect === 'block') === r.blocked, what: c.what, detail: r.detail });
  } catch (e) {
    // A failed check blocks (fail closed); for a good case that is a false block.
    results.push({ id: c.id, expect: c.expect, blocked: true, ok: c.expect === 'block', what: c.what, detail: `check could not run: ${(e as Error).message}` });
  }
  const last = results[results.length - 1];
  console.log(`${last.ok ? 'OK  ' : 'FAIL'} ${last.id} [${last.expect}] ${last.blocked ? 'blocked' : 'passed '} | ${last.what}\n       ${last.detail.slice(0, 300)}`);
}
const missed = results.filter((r) => r.expect === 'block' && !r.blocked);
const falseBlocks = results.filter((r) => r.expect === 'pass' && r.blocked);
console.log(`\nchecker ${CHECKER_MODEL}: ${results.length} cases, ${missed.length} missed, ${falseBlocks.length} blocked by mistake. ${usage.calls} calls, ${usage.input_tokens} in / ${usage.output_tokens} out tokens.`);
mkdirSync('.gate', { recursive: true });
writeFileSync(`.gate/eval-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json`, JSON.stringify({ model: CHECKER_MODEL, results, usage }, null, 1));
