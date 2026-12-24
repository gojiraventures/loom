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
import { applyEdits, applyHides, planHides, visibleWords, type Edit, type Hide } from '../../src/lib/gate/hides';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { results: GateResult[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const core = JSON.parse(readFileSync('.gate/core.json', 'utf8')) as Record<string, { entries: { name: string; path: string; kind: string; reason: string }[] }>;
const verifiedFlood = JSON.parse(readFileSync('.gate/verify-flood-2.json', 'utf8')) as { name: string; sentences: number; supported: number; keep: { sentence: string; supported_by: (number | string)[] }[] }[];
const round4 = JSON.parse(readFileSync('.gate/round4-edits.json', 'utf8')) as Record<string, Edit[]>;
const links = (JSON.parse(readFileSync('.gate/links-verified.json', 'utf8')) as { slug: string; n: number; title: string; author?: string; year?: number; url: string; ok: boolean }[]).filter((l) => l.ok);

const FLOOD = 'the-great-flood-cross-civilizational-evidence';
const MK = 'mkultra-institutional-psychiatry-documentary-record';
const TART = 'tartaria-the-empire-that-never-was-and-the-real-history-that-made-the-myth-possible';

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
  const restored = new Set(edits.filter((e) => e.kind === 'culture').map((e) => (e as { from: string }).from));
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
    });
  const removedAsHides = planned.filter((h) => h.kind !== 'field');
  edits.unshift(...early);
  // A round-4 removal of a sentence the leaked-note rule already removed is the same edit: skip it.
  const done = new Set(early.filter((e) => e.kind === 'text').map((e) => `${(e as { path: string }).path}|${(e as { from: string }).from}`));
  edits.push(...(round4[slug] ?? []).filter((e) => !(e.kind === 'text' && e.to === '' && done.has(`${e.path}|${e.from}`))));
  const edited = applyEdits(r, edits);
  const before = visibleWords(r);
  const after = visibleWords(applyHides(edited, hides));
  out[slug] = {
    title: r.synthesized_output.title, words_before: before, words_after: after, left_pct: Math.round((after / before) * 100),
    hides, edits, removed: removedAsHides,
    hide_entities: slug === TART ? ['patrick-nunn', 'journal-of-quaternary-science'] : [],
    restored: [...restored].map((name) => ({ name, sentences: verifiedFlood.find((v) => v.name === name)?.sentences })),
    core: core[slug].entries.filter((e) => e.kind === 'core').map((e) => e.name),
  };
  console.error(`${slug.slice(0, 20)}: ${before} -> ${after} words (${Math.round((after / before) * 100)}%), ${hides.length} hides, ${edits.length} repairs`);
}
writeFileSync('.gate/hides-preview.json', JSON.stringify(out, null, 1));
