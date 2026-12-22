/**
 * Triage pending editorial flags for every PUBLISHED article, worst-first, and
 * write one <slug>.json of verdicts per article (same shape the single-article
 * triage dumps). Reads + Claude calls only — writes NOTHING to the DB.
 *
 *   npx tsx --env-file=.env.local scripts/triage-all-articles.mts <outdir>
 *
 * Then apply with scripts/apply-all-fixes.mts <outdir> --apply.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServerSupabaseClient } from '../src/lib/supabase';
import { triageFlags, type TriageFlag } from '../src/lib/research/editorial/flag-triage';

const outdir = process.argv[2];
// --unpublished: target complete-but-unpublished articles (fix before release)
// instead of published ones.
const UNPUB = process.argv.includes('--unpublished');
if (!outdir || outdir.startsWith('--')) { console.error('usage: triage-all-articles.mts <outdir> [--unpublished]'); process.exit(1); }
mkdirSync(outdir, { recursive: true });
const sb = createServerSupabaseClient();

function getByPath(obj: any, path: string): unknown {
  let cur = obj;
  for (const p of path.split('.')) { if (cur == null) return undefined; cur = cur[/^\d+$/.test(p) ? Number(p) : p]; }
  return cur;
}
const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

async function main() {
  let q = sb.from('topic_dossiers').select('slug, topic, synthesized_output, editorial_review');
  q = UNPUB ? q.eq('published', false).not('synthesized_output', 'is', null) : q.eq('published', true);
  const { data: dossiers, error } = await q;
  if (error) throw new Error(error.message);

  // Worst-first: most pending factual flags.
  const work = (dossiers ?? []).map((d: any) => {
    const flags = ((d.editorial_review?.flags ?? []) as any[]).filter((f) => (f.status ?? 'pending') === 'pending');
    const factual = flags.filter((f) => f.type === 'factual').length;
    return { d, flags, factual };
  }).filter((w) => w.flags.length > 0).sort((a, b) => b.factual - a.factual);

  console.log(`${work.length} articles with pending flags (of ${(dossiers ?? []).length} published)\n`);

  const totals = { apply: 0, revise: 0, reject: 0, flags: 0 };
  for (const { d, flags } of work) {
    const synth = d.synthesized_output as Record<string, unknown>;
    const tf: TriageFlag[] = flags.map((f: any) => ({
      id: f.id, type: f.type ?? 'factual', section: f.section ?? '',
      excerpt: f.excerpt ?? '', issue: f.issue ?? '', suggested_fix: f.suggested_fix ?? '',
      context: asText(getByPath(synth, f.section ?? '')) || asText(getByPath(synth, (f.section ?? '').split('.')[0])),
    }));

    const CHUNK = 12;
    const verdicts = [];
    for (let i = 0; i < tf.length; i += CHUNK) verdicts.push(...await triageFlags(d.topic, tf.slice(i, i + CHUNK)));

    const byId = new Map(tf.map((f) => [f.id, f]));
    const merged = verdicts.map((v) => {
      const f = byId.get(v.id)!;
      return { id: v.id, section: f.section, type: f.type, verdict: v.verdict,
        excerpt: f.excerpt, issue: f.issue, panel_fix: f.suggested_fix, triaged_fix: v.fix, reason: v.reason };
    });
    const counts = { apply: 0, revise: 0, reject: 0 };
    for (const v of verdicts) counts[v.verdict]++;
    totals.apply += counts.apply; totals.revise += counts.revise; totals.reject += counts.reject; totals.flags += merged.length;

    writeFileSync(`${outdir}/${d.slug}.json`, JSON.stringify({ slug: d.slug, topic: d.topic, counts, flags: merged }));
    console.log(`${d.slug.slice(0, 50).padEnd(50)}  ${merged.length} flags → ${counts.apply}A ${counts.revise}R ${counts.reject}✗`);
  }

  console.log(`\n=== TOTAL ===`);
  console.log(`${work.length} articles · ${totals.flags} flags · ${totals.apply + totals.revise} would be applied (${totals.apply} apply + ${totals.revise} revise) · ${totals.reject} rejected`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
