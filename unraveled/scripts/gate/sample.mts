/**
 * Draws a random, seeded sample of gate flags for a human to mark right or
 * wrong ("check the checker"). For each flag: the flag, the full text it sits
 * in, and the source passages the checker was given. Read-only: uses the run
 * file, .gate/snapshot.json and the source cache.
 *
 *   npx tsx scripts/gate/sample.mts .gate/runs/<run>.json > .gate/sample.json
 *   npx tsx scripts/gate/sample.mts <run> --flags 25 --intros 10 --exclude .gate/sample.json --seed 20261225 > .gate/sample-2.json
 *
 * --exclude: never reuse a flag or intro already shown in an earlier sample.
 */
import { existsSync, readFileSync } from 'node:fs';
import { readerFields, type Field } from '../../src/lib/gate/fields';
import { citedPart } from '../../src/lib/gate/gate';
import { selectPassages } from '../../src/lib/gate/passages';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import { citations, normalize, sentences } from '../../src/lib/gate/text';
import { CHECKS, type CheckId, type GateIssue, type GateResult, type ReportRow } from '../../src/lib/gate/types';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { results: GateResult[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const fetchSource = cachedFetcher('.gate/cache', 24 * 365);

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const NFLAGS = Number(arg('flags') ?? 50);
const NINTROS = Number(arg('intros') ?? 5);
// Earlier samples: same check, report, place and words = the same flag.
const keyOf = (x: { check: string; slug: string; where: string; excerpt?: string | null; reason?: string }) => `${x.check}|${x.slug}|${x.where}|${(x.excerpt ?? x.reason ?? '').slice(0, 60)}`;
const shown = new Set<string>();
const shownIntros = new Set<string>();
for (const f of (arg('exclude') ?? '').split(',').filter(Boolean)) {
  if (!existsSync(f)) continue;
  const prev = JSON.parse(readFileSync(f, 'utf8')) as { flags: { check: string; slug: string; where: string; excerpt?: string | null; reason?: string }[]; intros: { slug: string }[] };
  for (const x of prev.flags) shown.add(keyOf(x));
  for (const x of prev.intros) shownIntros.add(x.slug);
}

// Seeded PRNG so the sample is reproducible.
let seed = Number(arg('seed') ?? 20261224);
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const shuffle = <T,>(xs: T[]) => xs.map((x) => [rand(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

const QUOTA: Partial<Record<CheckId, number>> = {
  uncited_fact: 6, unsupported_claim: 6, versions_disagree: 5, heading_mismatch: 4, overstated: 4,
  off_topic: 4, wrong_source: 4, missing_citation: 3, cut_off: 2, first_person: 2, leaked_notes: 2,
  count_mismatch: 2, check_could_not_run: 2, missing_link: 1, unverified_without_search: 1, dead_link: 1, duplicate_text: 1,
};

interface Flag { slug: string; report: string; issue: GateIssue }
const all: Flag[] = run.results.flatMap((r) => r.blockers.map((issue) => ({ slug: r.slug, report: r.title, issue })))
  .filter((f) => !shown.has(keyOf({ ...f.issue, slug: f.slug })));

let picked: Flag[] = [];
if (NFLAGS === 50 && !shown.size) {
  // First sample (24 Dec): fixed quotas, plus the Christianity flag Mike asked to see.
  const forced = all.find((f) => f.issue.check === 'versions_disagree' && /Christianity has one Bible/.test(f.issue.reason));
  picked = forced ? [forced] : [];
  for (const [check, n] of Object.entries(QUOTA) as [CheckId, number][]) {
    const pool = shuffle(all.filter((f) => f.issue.check === check && f !== forced));
    const want = n - picked.filter((p) => p.issue.check === check).length;
    const seen = new Set(picked.map((p) => p.slug));
    picked.push(...[...pool.filter((f) => !seen.has(f.slug)), ...pool.filter((f) => seen.has(f.slug))].slice(0, want));
  }
} else {
  // Later samples: round-robin across problem types in random order, one report at a time where possible.
  const pools = new Map<CheckId, Flag[]>();
  // --checker-only: flags the independent checker judged (code checks are deterministic and tested).
  const checkerOnly = process.argv.includes('--checker-only');
  for (const f of shuffle(all.filter((f) => f.issue.check !== 'unclear_intro' && (!checkerOnly || CHECKS[f.issue.check].by !== 'code')))) pools.set(f.issue.check, [...(pools.get(f.issue.check) ?? []), f]);
  const order = shuffle([...pools.keys()]);
  while (picked.length < NFLAGS && [...pools.values()].some((p) => p.length)) {
    for (const c of order) {
      if (picked.length >= NFLAGS) break;
      const pool = pools.get(c)!;
      if (!pool.length) continue;
      const used = new Set(picked.map((p) => p.slug));
      const i = Math.max(0, pool.findIndex((f) => !used.has(f.slug)));
      picked.push(pool.splice(i, 1)[0]);
    }
  }
}

// Intros: flagged ones first (outside the 11 cut to ~30 words, and never one shown before);
// if fewer than asked are flagged, passed intros fill the rest so misses can be marked too.
const shortIntro = new Set(run.results.filter((r) => r.blockers.some((b) => b.check === 'intro_too_short')).map((r) => r.slug));
const flaggedIntros = shuffle(all.filter((f) => f.issue.check === 'unclear_intro' && !shortIntro.has(f.slug) && !shownIntros.has(f.slug))).slice(0, NINTROS);
const passedIntros = shuffle(run.results.filter((r) => !shortIntro.has(r.slug) && !shownIntros.has(r.slug) && !r.blockers.some((b) => b.check === 'unclear_intro')))
  .slice(0, NINTROS - flaggedIntros.length)
  .map((r): Flag => ({ slug: r.slug, report: r.title, issue: { check: 'unclear_intro', path: '@overview_summary', where: 'Intro (overview)', reason: 'PASSED: the checker found the opening clear. Mark wrong if a new reader could not tell what, who, roughly when or why (or where, when place matters).' } }));
const intros = [...flaggedIntros, ...passedIntros];

const stripMarkers = (s: string) => s.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').trim();

async function sourceView(r: ReportRow, n: number, claim?: string) {
  const s = r.synthesized_output.sources?.[n - 1];
  if (!s) return null;
  const cite = { n, title: s.title, author: s.author ?? null, year: s.year ?? null, url: s.url ?? null };
  if (!s.url) return { ...cite, read: false, passages: [] as string[], note: 'No link.' };
  const st = await fetchSource(s.url);
  if (!st.text) return { ...cite, read: false, passages: [], note: st.why_unreadable ?? 'Unreadable.' };
  return {
    ...cite, read: true, page_title: st.title,
    passages: claim ? selectPassages(st.text, claim).map((p) => p.text) : [`${st.title ?? ''}\n${st.text.slice(0, 1500)}`],
    note: claim ? 'The passages the checker was given for this claim.' : 'The start of the page the checker was given to confirm the link.',
  };
}

async function detail(f: Flag) {
  const r = reports.find((x) => (x.slug ?? x.topic) === f.slug)!;
  const fields = readerFields(r);
  const field: Field | undefined = fields.find((x) => x.path === f.issue.path);
  const out: Record<string, unknown> = {
    check: f.issue.check, problem: CHECKS[f.issue.check].name, by: CHECKS[f.issue.check].by,
    report: f.report, slug: f.slug, where: f.issue.where, reason: f.issue.reason, excerpt: f.issue.excerpt ?? null,
    text: field?.text ?? null, paired_body: field?.pairedBody ?? null, sources: [] as unknown[],
  };
  const c = f.issue.check;
  if (c === 'unsupported_claim' && field && f.issue.excerpt) {
    const key = normalize(f.issue.excerpt.replace(/…$/, '')).slice(0, 60);
    const sentence = sentences(field.text).find((s) => normalize(s).startsWith(key)) ?? f.issue.excerpt;
    out.claim = stripMarkers(sentence);
    const ns = [...new Set(citations(sentence))];
    out.sources = (await Promise.all(ns.map(async (n) => {
      const part = citedPart(sentence, n);
      const v = await sourceView(r, n, part ?? stripMarkers(sentence));
      return v && { ...v, cited_part: part };
    }))).filter(Boolean);
  } else if (c === 'wrong_source' || c === 'dead_link' || c === 'missing_link') {
    const n = Number(/sources\.(\d+)/.exec(f.issue.path)?.[1] ?? -1) + 1;
    if (n > 0) out.sources = [await sourceView(r, n)].filter(Boolean);
    // Where the report uses this source.
    out.text = fields.filter((x) => citations(x.text).includes(n)).slice(0, 2)
      .map((x) => `[${x.where}] ${sentences(x.text).filter((s) => citations(s).includes(n)).join(' ')}`).join('\n\n') || null;
  } else if (c === 'versions_disagree') {
    const full = /Full report: "(.*?)"\.?$/.exec(f.issue.reason)?.[1]?.replace(/…$/, '') ?? '';
    const key = normalize(full).slice(0, 50);
    const home = fields.find((x) => x.role === 'body' && key && normalize(x.text).includes(key));
    out.full_report_context = home ? { where: home.where, text: home.text } : null;
  } else if (c === 'off_topic') {
    out.topic = `${r.synthesized_output.title}${r.synthesized_output.subtitle ? `: ${r.synthesized_output.subtitle}` : ''}`;
  } else if (c === 'unclear_intro') {
    out.title = r.synthesized_output.title;
    out.text = r.overview_summary ?? field?.text ?? null;
    out.background = r.origin_context ?? null;
  } else if (c === 'uncited_fact' && field && f.issue.excerpt) {
    const key = normalize(f.issue.excerpt.replace(/…$/, '')).slice(0, 50);
    out.text = field.text.split(/\n\s*\n/).find((p) => normalize(p).includes(key)) ?? field.text;
  }
  return out;
}

const P = arg('prefix') ?? '';
const items = [];
for (const [i, f] of picked.entries()) items.push({ id: `${P}F${String(i + 1).padStart(2, '0')}`, ...(await detail(f)) });
const introItems = [];
for (const [i, f] of intros.entries()) introItems.push({ id: `${P}I${String(i + 1).padStart(2, '0')}`, ...(await detail(f)) });
console.log(JSON.stringify({ run: process.argv[2], flags: items, intros: introItems }, null, 1));
