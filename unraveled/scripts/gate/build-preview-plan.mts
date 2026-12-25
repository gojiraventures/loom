/**
 * Builds the removal + repair preview for MKUltra, Tartaria and Great Flood
 * (24 Dec, round 3). Read-only: writes .gate/hides-preview.json.
 *
 * Culture entries (Mike's rule): filler and not-a-culture are hidden; a core
 * entry is hidden only if no source could be read and verified for it.
 * Repairs come only from verified work: .gate/verify-flood-2.json (every
 * sentence supported) and .gate/links-verified.json (link is the cited work).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { codeChecks } from '../../src/lib/gate/code-checks';
import { applyEdits, applyHides, planHides, textAt, visibleWords, type Edit, type Hide } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
import { danglingReferences, removedBy, sweepRemoved, type Place, type Removal } from '../../src/lib/gate/sweep';
import { orphanQuestions, sourceDetailConflicts } from '../../src/lib/gate/consistency';
import { FLOOD_NARRATIVES } from '../../src/lib/viz/topics/flood';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { results: GateResult[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const core = JSON.parse(readFileSync('.gate/core.json', 'utf8')) as Record<string, { entries: { name: string; path: string; kind: string; reason: string }[] }>;
const verifiedFlood = JSON.parse(readFileSync('.gate/verify-flood-2.json', 'utf8')) as { name: string; sentences: number; supported: number; keep: { sentence: string; supported_by: (number | string)[] }[] }[];
const round4 = JSON.parse(readFileSync('.gate/round4-edits.json', 'utf8')) as Record<string, Edit[]>;
const links = (JSON.parse(readFileSync('.gate/links-verified.json', 'utf8')) as { slug: string; n: number; title: string; author?: string; year?: number; url: string; ok: boolean }[]).filter((l) => l.ok);

const FLOOD = 'the-great-flood-cross-civilizational-evidence';
const TART = 'tartaria-the-empire-that-never-was-and-the-real-history-that-made-the-myth-possible';
const extras = JSON.parse(readFileSync('.gate/extras.json', 'utf8')) as { entities: Record<string, { slug: string; name: string; context: string | null; bio: string | null }[]>; dossiers: { slug: string; audio_url: string | null; audio_script: string | null; summary: string | null; topic: string }[]; pieces: { id: string; topic: string; platform: string; status: string; text_content: string }[] };

// People & Institutions cards whose text repeats a removed claim (hidden, not deleted).
const HIDE_ENTITIES: Record<string, string[]> = {
  [TART]: ['patrick-nunn', 'journal-of-quaternary-science', 'sigismund-von-herberstein', 'william-of-rubruck', 'denis-diderot', 'great-soviet-encyclopedia', 'jean-le-rond-dalembert', 'russian-imperial-administration'],
  // Hidden traditions leave the cards too; Tiwi and Yidinji cards claim more than the report can source.
  // The Patrick Nunn card gives the wrong journal (Journal of Quaternary Science) and overstates the study (25 Dec).
  [FLOOD]: ['klamath-people', 'hopi-people', 'anishinaabe-people', 'tiwi-people', 'yidinji-people', 'patrick-nunn'],
};

// Grid rows and analysed-tradition names (page keywords and tags) that repeat a removed
// or contradicted claim, by stored index.
const MANUAL_HIDES: Record<string, Hide[]> = {
  [TART]: [
    { kind: 'field', path: 'shared_elements_matrix.0', why: 'removed_claim', reason: "Grid row says 'Tartary' was a geographic label, not a political empire; the maps name the Great Khan's empire." },
    { kind: 'field', path: 'shared_elements_matrix.1', why: 'removed_claim', reason: 'Grid row repeats the removed political-fragmentation claim.' },
    { kind: 'field', path: 'shared_elements_matrix.2', why: 'removed_claim', reason: 'Grid row belongs to the removed Aboriginal finding.' },
    { kind: 'field', path: 'traditions_analyzed.0', why: 'removed_claim', reason: 'Tag belongs to the removed Aboriginal finding.' },
    { kind: 'field', path: 'traditions_analyzed.60', why: 'removed_claim', reason: "Tag repeats 'indigenous oral tradition', removed from the disciplines." },
    { kind: 'field', path: 'traditions_analyzed.92', why: 'removed_claim', reason: 'Tag belongs to the removed Aboriginal finding.' },
  ],
  [FLOOD]: [
    { kind: 'field', path: 'shared_elements_matrix.11', why: 'removed_claim', reason: 'Grid row repeats the removed shared seven-day wait claim.' },
    // The whole grid stays hidden until every cell is checked against a source and it no longer
    // says the elements appear "independently" (Mike, 25 Dec).
    ...Array.from({ length: 11 }, (_, i): Hide => ({ kind: 'field', path: `shared_elements_matrix.${i}`, why: 'missing_citation', reason: 'Grid cells not yet checked against a source.' })),
  ],
};

// Claims removed this round, searched for everywhere a reader or listener could still meet them (Mike, 24 Dec).
const CLAIM_PATTERNS: Record<string, RegExp[]> = {
  'mkultra-institutional-psychiatry-documentary-record': [/16,000 pages/i, /20,000 pages/i, /simultaneously (conducting|leading)/i, /secretly billing/i, /sitting president/i, /clerical error/i, /synthesi[sz]es MKUltra/i, /misfiled/i, /Helms and Gottlieb testified/i, /reshaped American psychiatry/i, /World Psychiatric Association/i, /records clerk/i, /wrong warehouse/i, /1977 FOIA request/i, /clearest surviving (textual )?(bridge|link)/i, /which (explicitly )?drew (on|from) (some knowledge developed through )?MKUltra/i, /answers, at least partially/i, /unusual evidentiary weight/i, /constitutes a fourth/i, /these four strands/i, /at least 80 institutions|80-plus institutions|80 or more institutions/i, /indigenous knowledge/i, /Helms testified that the program was over/i, /institutional review bodies/i, /researcher-level claims/i],
  'tartaria-the-empire-that-never-was-and-the-real-history-that-made-the-myth-possible': [/Aborigin/i, /rival zones/i, /mutually hostile/i, /150 findings/i, /indigenous oral (history|tradition)/i, /only (known|documented) (example|case)/i, /Tartaria (Magna|Parva)/i, /political fragmentation/i, /\b0\.(11|97)\b/, /eight independent disciplines/i, /Timurid Renaissance: Royal/i, /Budj Bim/i, /geographic label, not a political/i, /tracks precisely/i, /politically fragmented/i, /tribal warfare/i, /zero record/i],
  'the-great-flood-cross-civilizational-evidence': [/match modern seafloor maps/i, /Klamath of Oregon accurately/i, /corroborate[ds]? (these accounts|by bathymetric)|Bathymetric data corroborate/i, /startling precision/i, /centuries of (Christian )?missionary/i, /verified against (modern )?bathymetric/i, /Aboriginal Australians prove/i, /found everywhere else/i, /surprising accuracy/i, /Nobody independently invents/i, /mostly skip floods/i, /no flood stories at all/i, /seven-day (wait|waiting)/i, /largely (absent|lacks)/i, /lacks flood myths/i, /\d+\+? structural parallels/i, /90\/100|convergence score/i, /\b29 (cultural |flood )?traditions/i, /track so neatly/i, /remember real events/i, /clearly borrowed from each other/i, /Journal of Quaternary Science/i, /Atrahasis or Gilgamesh/i, /nine (structural elements|specific plot points|plot parallels)/i, /in the same order/i, /specific (narrative )?sequence/i, /documented case of textual transmission/i, /thirteen years/i, /In the Shanhaijing|in the Shiji, Shun|The Shiji says/i, /is the source of the Genesis flood story/i],
};
const MK = 'mkultra-institutional-psychiatry-documentary-record';
// Grid rows whose every cell has been checked against a source. A grid row shown on a planned
// report that is not listed here fails the build (Mike, 25 Dec).
const GRID_VERIFIED: Record<string, number[]> = {};

// Why each hidden core entry could not be sourced (from the verification runs).
const CORE_NOT_VERIFIED: Record<string, string> = {
  'Hopi': 'Core, but no source on the page covers the Hopi telling.',
  'Sumerian': 'Core, but the only Sumerian source on the page (the King List, a catalog link) has no readable text about Ziusudra.',
  'Greek (Deucalion)': 'Core, but no source on the page covers Apollodorus or Ovid.',
  'Vedic (Manu)': 'Core, but the public copy of Eggeling\'s translation refused access (HTTP 403) and the archive.org copies do not contain the passage in readable text.',
  'Chinese (Gun-Yu)': 'Core, but the public Shiji translation (ctext.org) serves a bot check; nothing could be read.',
  'Narrangga (Aboriginal Australian)': 'Core, but only the abstract of Nunn & Reid is public, so the entry can\'t be confirmed.',
  'Anishinaabe': 'Speaks as a people ("we call this land"). Kept hidden until rewritten in the third person with sources (Mike, 24 Dec).',
  'Klamath': 'Speaks as a people ("the lake we call"). Kept hidden until rewritten in the third person with sources (Mike, 24 Dec).',
  'European Cartographic': 'Core, but its claims are about what maps show; the checker reads text, so this needs your sign-off against the map images.',
  'Mongol historical tradition': 'Core, but the open copy of the Secret History (Western Washington University) refused access (HTTP 401).',
  'Islamic Geographic Tradition': 'Core, but no clean public copy of Ibn Battuta\'s Rihla was found; the full set on archive.org appears to be an unauthorized upload.',
};

const withMarkers = (name: string, n: number) => verifiedFlood.find((v) => v.name === name)!.keep.map((k) => `${k.sentence}[${n}]`).join(' ');
const EDITS: Record<string, Edit[]> = {
  [FLOOD]: [
    { kind: 'culture', from: 'Babylonian (Atrahasis/Gilgamesh)', to: 'Babylonian (Gilgamesh)', text: withMarkers('Babylonian (Atrahasis/Gilgamesh)', 1), first: true },
    { kind: 'culture', from: 'Israelite (Genesis)', text: withMarkers('Israelite (Genesis)', 2) },
    { kind: 'culture', from: 'Quiché Maya (Popol Vuh)', text: withMarkers('Quiché Maya (Popol Vuh)', 19) },
    { kind: 'source', index: 1, set: { title: 'The Book of Genesis (King James Version)' } },
    { kind: 'add_source', source: { title: 'Popol Vuh: Sacred Book of the Quiché Maya People', author: 'Allen J. Christenson (translator)', year: 2007, source_type: 'sacred_text', url: 'https://www.mesoweb.com/publications/Christenson/PopolVuh.pdf', credibility_tier: 2 } as never },
  ],
  [MK]: [
    { kind: 'source', index: 16, set: { title: 'The work of Donald Ewen Cameron: from psychic driving to MK Ultra', author: 'Jordan Torbay' } },
  ],
  [TART]: [
    { kind: 'source', index: 1, set: { title: 'The Journey of William of Rubruck to the Eastern Parts of the World, 1253-55', author: 'William of Rubruck (tr. W. W. Rockhill, 1900)', year: 1255 } },
  ],
};
// Verified real links replace hidden or Wikipedia links.
for (const l of links) {
  if (l.n === 19) continue; // added above
  EDITS[l.slug] = [...(EDITS[l.slug] ?? []), { kind: 'source', index: l.n - 1, set: { url: l.url } }];
}

const out: Record<string, unknown> = {};
for (const slug of [MK, TART, FLOOD]) {
  const r = reports.find((x) => x.slug === slug)!;
  const g = run.results.find((x) => x.slug === slug)!;
  const edits = EDITS[slug] ?? [];
  // Cultures restored by a verified rewrite, whether built in here or in the edits file (25 Dec: the file's were missed).
  const restored = new Set([...edits, ...(round4[slug] ?? [])].filter((e) => e.kind === 'culture').map((e) => (e as { from: string }).from));
  const relinked = new Set(edits.filter((e) => e.kind === 'source' && 'url' in (e as { set: object }).set).map((e) => (e as { index: number }).index));
  // The CIA collection link is the real collection page; the "wrong work" flag came from a page our reader could not load.
  const notWrong = slug === MK ? new Set([8]) : new Set<number>();
  const fresh = { ...g, blockers: [...g.blockers, ...codeChecks(r).blockers.filter((b) => b.check === 'cut_off' && b.reason.startsWith('The text starts mid-sentence'))] };
  const kinds = new Map(core[slug].entries.map((e) => [e.name, e]));
  const planned = planHides(r, fresh)
    .filter((h) => !(h.path.startsWith('how_cultures_describe.') && restored.has(h.path.slice(22))))
    .filter((h) => !(h.kind === 'link' && (relinked.has(Number(h.path.split('.')[1])) || notWrong.has(Number(h.path.split('.')[1])))));
  // Sentence and link hides become exact edits applied first, so later structural edits
  // (a hidden finding, a removed source) can't shift what they point at.
  const early: Edit[] = [
    ...planned.filter((h) => h.kind === 'sentence').map((h): Edit => ({ kind: 'text', path: h.path, from: h.text!, to: '' })),
    ...planned.filter((h) => h.kind === 'link').map((h): Edit => ({ kind: 'source', index: Number(h.path.split('.')[1]), set: { url: null } })),
  ];
  const hides: (Hide & { decision?: string })[] = planned.filter((h) => h.kind === 'field')
    .map((h) => {
      if (!h.path.startsWith('how_cultures_describe.')) return h;
      const name = h.path.slice(22);
      const k = kinds.get(name);
      const decision = CORE_NOT_VERIFIED[name] ?? (k?.kind === 'filler' ? `Filler: ${k.reason}` : k?.kind === 'not_a_culture' ? `Not a culture: ${k.reason}` : k?.kind === 'core' ? 'Core: source not yet verified.' : `Unclassified: ${k?.reason ?? ''}`);
      return { ...h, decision };
    })
    .concat(MANUAL_HIDES[slug] ?? []);
  const removedAsHides = planned.filter((h) => h.kind !== 'field');
  edits.unshift(...early);
  // A round-4 removal of a sentence the leaked-note rule already removed is the same edit: skip it.
  const done = new Set(early.filter((e) => e.kind === 'text').map((e) => `${(e as { path: string }).path}|${(e as { from: string }).from}`));
  edits.push(...(round4[slug] ?? []).filter((e) => !(e.kind === 'text' && e.to === '' && done.has(`${e.path}|${e.from}`))));
  const edited = applyEdits(r, edits);

  // ── Permanent check: removed claims are gone from every place a reader or listener meets them ──
  const shownRow = applyHides(edited, hides);
  const x = extras.dossiers.find((d) => d.slug === slug);
  const hideAudio = true; // text changed: audio hidden until re-recorded (Mike, 24 Dec)
  const removals: Removal[] = [
    ...edits.filter((e) => e.kind === 'text').flatMap((e) => removedBy((e as { from: string }).from, (e as { to: string }).to).map((removed) => ({ removed }))),
    { removed: '', patterns: CLAIM_PATTERNS[slug] ?? [] },
  ];
  const mapPlaces: Place[] = slug === FLOOD ? FLOOD_NARRATIVES.filter((n) => n.verified).map((n) => ({ where: `Map/timeline: ${n.title}`, text: `${n.title}. ${n.desc}` })) : [];
  const pagePlaces: Place[] = [
    ...readerFields(shownRow).map((f) => ({ where: f.where, text: f.text })),
    ...mapPlaces,
    ...(x?.summary ? [{ where: 'Share description', text: x.summary }] : []),
    ...(shownRow.synthesized_output.shared_elements_matrix ?? []).map((m) => ({ where: 'Shared-elements grid row', text: m.element })),
    { where: 'Keywords and tags', text: (shownRow.synthesized_output.traditions_analyzed ?? []).join('. ') },
    ...(extras.entities[slug] ?? []).filter((e) => !HIDE_ENTITIES[slug]?.includes(e.slug)).map((e) => ({ where: `Card: ${e.name} (${e.slug})`, text: `${e.context ?? ''} ${e.bio ?? ''}` })),
    ...(!hideAudio && x?.audio_script ? [{ where: 'Audio script', text: x.audio_script }] : []),
  ];
  const pageHits = sweepRemoved(pagePlaces, removals);
  // Permanent checks (25 Dec): one citation, one set of details, in the text and on the cards; no open question about hidden material.
  const fieldsShown = readerFields(shownRow);
  const cardPlaces = (extras.entities[slug] ?? []).filter((e) => !HIDE_ENTITIES[slug]?.includes(e.slug)).map((e) => ({ where: `Card: ${e.name}`, subject: e.name, text: `${e.context ?? ''} ${e.bio ?? ''}` }));
  const questions = fieldsShown.filter((f) => /^open_questions\./.test(f.path)).map((f) => ({ where: f.where, path: f.path, text: f.text }));
  const consistency = [
    ...sourceDetailConflicts(shownRow.synthesized_output.sources ?? [], [...fieldsShown.map((f) => ({ where: f.where, text: f.text })), ...cardPlaces]),
    ...orphanQuestions(r, shownRow, fieldsShown.filter((f) => !/^open_questions\./.test(f.path)).map((f) => f.text).join(' '), questions),
  ];
  for (const c of consistency) pageHits.push({ where: c.where, match: c.reason } as (typeof pageHits)[number]);
  // Permanent check (25 Dec): no shared-elements grid row is shown until its cells are checked.
  if (slug === FLOOD) (shownRow.synthesized_output.shared_elements_matrix ?? []).forEach((m) => {
    const i = (r.synthesized_output.shared_elements_matrix ?? []).findIndex((x) => x.element === m.element);
    if (!GRID_VERIFIED[slug]?.includes(i)) pageHits.push({ where: `Shared-elements grid row ${i}`, match: `shown but not checked against a source: ${m.element}` });
  });
  // Permanent check (25 Dec): a removed sentence takes the sentence that points back at it.
  {
    let step = r;
    for (const e of edits) {
      const next = applyEdits(step, [e], { keepEmpty: true });
      if (e.kind === 'text' && !e.to.trim() && !e.note) {
        // Deletions only: a rewrite stays in place, and the next sentence now points at the new wording.
        const gone = removedBy(e.from, e.to).join(' ');
        const before = textAt(step, e.path) ?? '';
        const after = textAt(edited, e.path) ?? '';
        for (const d of gone ? danglingReferences(before, gone, after) : []) pageHits.push({ where: `${e.path} (left pointing at removed text)`, match: d });
      }
      step = next;
    }
  }
  // Social copy: unposted pieces that repeat a removed claim go back to draft; posted ones are listed.
  const pieces = extras.pieces.filter((pc) => pc.topic === x?.topic);
  const pieceHits = pieces.map((pc) => ({ pc, hits: sweepRemoved([{ where: `${pc.platform} ${pc.status}`, text: pc.text_content }], removals) })).filter((h) => h.hits.length);
  // Rule (24 Dec): social copy written from the old text goes back to draft until it is rewritten
  // from the corrected report, like the audio. Posted copy can't be hidden; it is listed for Mike.
  const hiddenNames = hides.filter((h) => h.path.startsWith('how_cultures_describe.')).map((h) => h.path.slice(22).replace(/\s*\(.*\)\s*$/, ''));
  const socialRemovals: Removal[] = [...removals, { removed: '', patterns: [
    ...hiddenNames.filter((n) => n.length > 3).map((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')),
    /Sub-Saharan (gap|absence)|largely does not|notably rare|verified against modern bathymetric/i,
  ] }];
  const socialHits = pieces.map((pc) => ({ pc, hits: sweepRemoved([{ where: pc.platform, text: pc.text_content }], socialRemovals) }));
  const holdSocial = pieces.filter((pc) => pc.status !== 'published').map((pc) => ({ id: pc.id, platform: pc.platform, status: pc.status, hits: socialHits.find((h) => h.pc === pc)!.hits.map((x) => x.match) }));
  const postedWithRemoved = socialHits.filter((h) => h.pc.status === 'published' && h.hits.length).map((h) => ({ id: h.pc.id, platform: h.pc.platform, hits: h.hits.map((x) => x.match), text: h.pc.text_content }));
  void pieceHits;
  if (pageHits.length) {
    console.error(`\n${slug}: removed claims still shown:`);
    for (const h of pageHits) console.error(`  ${h.where}: ${h.match.slice(0, 160)}`);
  }
  const before = visibleWords(r);
  const after = visibleWords(applyHides(edited, hides));
  out[slug] = {
    title: r.synthesized_output.title, words_before: before, words_after: after, left_pct: Math.round((after / before) * 100),
    hides, edits, removed: removedAsHides,
    hide_entities: HIDE_ENTITIES[slug] ?? [],
    hide_audio: hideAudio && !!x?.audio_url,
    sweep: { page_hits: pageHits, hold_social: holdSocial, posted_with_removed: postedWithRemoved },
    restored: [...restored].map((name) => ({ name, sentences: verifiedFlood.find((v) => v.name === name)?.sentences })),
    core: core[slug].entries.filter((e) => e.kind === 'core').map((e) => e.name),
  };
  console.error(`${slug.slice(0, 20)}: ${before} -> ${after} words (${Math.round((after / before) * 100)}%), ${hides.length} hides, ${edits.length} repairs`);
}
writeFileSync('.gate/hides-preview.json', JSON.stringify(out, null, 1));
const failing = Object.entries(out).filter(([, v]) => (v as { sweep: { page_hits: unknown[] } }).sweep.page_hits.length);
if (failing.length) { console.error(`\nSWEEP FAILED: removed claims still shown on ${failing.map(([k]) => k).join(', ')}`); process.exit(1); }
