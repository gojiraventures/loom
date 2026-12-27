/**
 * Report-only re-check of every published report as readers see it now (Mike, 26–27 Dec). READ ONLY:
 * reads each report's live version (report, plan, cards) with live_version, runs the full gate on the
 * shown page (short and full versions; removed claims also on every card and the audio script), and
 * checks every card and the audio script against the full report for contradictions. The checker
 * runs twice, both times fresh (no stored answers), and the results are combined: a problem found in
 * either run counts, and each problem records which runs found it. Nothing is written to the
 * database; results go to .gate/recheck/.
 *
 *   npx tsx --env-file=.env.local scripts/gate/recheck-live.mts [slug-substring ...]
 */
import { spend } from '../../src/lib/gate/budget';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { askOpenAI, CHECKER_MODEL, usage } from '../../src/lib/gate/checker';
import { gateVersion, type Version } from '../../src/lib/gate/release';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateIssue } from '../../src/lib/gate/types';

const only = process.argv.slice(2);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
console.error(`database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host} (read only); checker ${CHECKER_MODEL}, fresh, twice`);
const { data: ds, error } = await db.from('topic_dossiers').select('id, slug, title').eq('published', true).order('slug');
if (error || !ds) throw new Error(`could not list reports: ${error?.message}`);
const { data: removedRows, error: re } = await db.from('removed_claims').select('*').order('id');
if (re) throw new Error(`could not read removed_claims: ${re.message}`);
const removed = (removedRows ?? []).map((r) => ({ claim: r.claim as string, tier: (r.tier ?? 'false') as 'false' | 'unsupported' }));
const fetchSource = cachedFetcher('.gate/cache');

const key = (i: GateIssue) => `${i.check}|${i.path}|${(i.excerpt ?? i.reason).slice(0, 160)}`;
const results = [];
const t0 = Date.now();
for (const d of ds) {
  if (only.length && !only.some((s) => d.slug.includes(s))) continue;
  const { data: live, error: le } = await db.rpc('live_version', { dossier: d.id });
  if (le || !live) { console.error(`${d.slug}: live_version failed: ${le?.message}`); results.push({ slug: d.slug, title: d.title, error: le?.message ?? 'no live version' }); continue; }
  const v: Version = { report: live.report, plan: live.plan, cards: live.cards ?? [] };
  const merged = new Map<string, GateIssue & { runs: number[] }>();
  const unread: unknown[] = [];
  for (const run of [1, 2]) {
    const g = await gateVersion(v, { ask: askOpenAI, removed, fetchSource, concurrency: 6 });
    for (const i of g.issues) {
      const k = key(i);
      const m = merged.get(k);
      if (m) { if (!m.runs.includes(run)) m.runs.push(run); } else merged.set(k, { ...i, runs: [run] });
    }
    if (run === 1) unread.push(...g.unread);
  }
  const issues = [...merged.values()];
  results.push({ slug: d.slug, title: d.title, issues, unread });
  console.error(`${d.slug}: ${issues.length} problem(s) (${issues.filter((i) => i.runs.length === 1).length} found in one run only) [${usage.calls} calls, ${Math.round(usage.input_tokens / 1e3)}k in / ${Math.round(usage.output_tokens / 1e3)}k out, ${Math.round((Date.now() - t0) / 1000)}s]`);
}
const cost = usage.input_tokens / 1e6 * 1 + usage.output_tokens / 1e6 * 5;
console.error(`done: ${results.length} reports, ${usage.calls} checker calls, ${usage.input_tokens} in / ${usage.output_tokens} out tokens, about $${cost.toFixed(2)}`);
mkdirSync('.gate/recheck', { recursive: true });
const file = `.gate/recheck/${new Date().toISOString().replace(/[:.]/g, '')}.json`;
writeFileSync(file, JSON.stringify({ checker: CHECKER_MODEL, ran_at: new Date().toISOString(), usage, cost_usd: cost, results }, null, 1));
console.error(`-> ${file}`);

console.log(spend.summary());
