/**
 * Draws a random, seeded sample of gate flags for a human to mark right or
 * wrong ("check the checker"). For each flag: the flag, the full text it sits
 * in, and the source passages the checker was given. Read-only: uses the run
 * file, .gate/snapshot.json and the source cache.
 *
 *   npx tsx scripts/gate/sample.mts .gate/runs/<run>.json > .gate/sample.json
 */
import { readFileSync } from 'node:fs';
import { readerFields, type Field } from '../../src/lib/gate/fields';
import { selectPassages } from '../../src/lib/gate/passages';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import { citations, normalize, sentences } from '../../src/lib/gate/text';
import { CHECKS, type CheckId, type GateIssue, type GateResult, type ReportRow } from '../../src/lib/gate/types';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { results: GateResult[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const fetchSource = cachedFetcher('.gate/cache', 24 * 365);

// Seeded PRNG so the sample is reproducible.
let seed = 20261224;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const shuffle = <T,>(xs: T[]) => xs.map((x) => [rand(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

const QUOTA: Partial<Record<CheckId, number>> = {
  uncited_fact: 6, unsupported_claim: 6, versions_disagree: 5, heading_mismatch: 4, overstated: 4,
  off_topic: 4, wrong_source: 4, missing_citation: 3, cut_off: 2, first_person: 2, leaked_notes: 2,
  count_mismatch: 2, check_could_not_run: 2, missing_link: 1, unverified_without_search: 1, dead_link: 1, duplicate_text: 1,
};

interface Flag { slug: string; report: string; issue: GateIssue }
const all: Flag[] = run.results.flatMap((r) => r.blockers.map((issue) => ({ slug: r.slug, report: r.title, issue })));
const forced = all.find((f) => f.issue.check === 'versions_disagree' && /Christianity has one Bible/.test(f.issue.reason));

const picked: Flag[] = forced ? [forced] : [];
for (const [check, n] of Object.entries(QUOTA) as [CheckId, number][]) {
  const pool = shuffle(all.filter((f) => f.issue.check === check && f !== forced));
  const want = n - picked.filter((p) => p.issue.check === check).length;
  // Spread across reports: first pass takes one per report.
  const seen = new Set(picked.map((p) => p.slug));
  const take = [...pool.filter((f) => !seen.has(f.slug)), ...pool.filter((f) => seen.has(f.slug))].slice(0, want);
  picked.push(...take);
}

// Five unclear intros, outside the 11 reports whose intros were cut to ~30 words.
const shortIntro = new Set(run.results.filter((r) => r.blockers.some((b) => b.check === 'intro_too_short')).map((r) => r.slug));
const intros = shuffle(all.filter((f) => f.issue.check === 'unclear_intro' && !shortIntro.has(f.slug))).slice(0, 5);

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
    out.sources = (await Promise.all(ns.map((n) => sourceView(r, n, stripMarkers(sentence))))).filter(Boolean);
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
  }
  return out;
}

const items = [];
for (const [i, f] of picked.entries()) items.push({ id: `F${String(i + 1).padStart(2, '0')}`, ...(await detail(f)) });
const introItems = [];
for (const [i, f] of intros.entries()) introItems.push({ id: `I${i + 1}`, ...(await detail(f)) });
console.log(JSON.stringify({ run: process.argv[2], flags: items, intros: introItems }, null, 1));
