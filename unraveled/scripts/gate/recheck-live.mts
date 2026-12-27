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
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { askOpenAI, CHECKER_MODEL, checkVersions, usage } from '../../src/lib/gate/checker';
import { readerFields } from '../../src/lib/gate/fields';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { parsePlan } from '../../src/lib/gate/reader-plan';
import { gateVersion, type Version } from '../../src/lib/gate/release';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateIssue } from '../../src/lib/gate/types';

const only = process.argv.slice(2);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
console.error(`database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host} (read only); checker ${CHECKER_MODEL}, fresh, twice`);
const { data: ds, error } = await db.from('topic_dossiers').select('id, slug, title').eq('published', true).order('slug');
if (error || !ds) throw new Error(`could not list reports: ${error?.message}`);
const { data: removedRows, error: re } = await db.from('removed_claims').select('claim').order('id');
if (re) throw new Error(`could not read removed_claims: ${re.message}`);
const removed = (removedRows ?? []).map((r) => r.claim as string);
const fetchSource = cachedFetcher('.gate/cache');

/** Cards and the audio script against the full report: anything that contradicts it. */
async function extrasAgainstReport(v: Version): Promise<GateIssue[]> {
  const plan = parsePlan(v.plan);
  const shown = applyHides(applyEdits(v.report, plan.edits), plan.hides);
  const full = readerFields(shown).filter((f) => f.role === 'body' && !f.path.startsWith('@')).map((f) => `[${f.where}]\n${f.text}`).join('\n\n');
  const pieces = v.cards.filter((c) => !plan.hideEntities.includes(c.slug) && (c.context?.trim() || c.bio?.trim()))
    .map((c) => ({ id: `card:${c.kind}:${c.slug}`, label: `Card: ${c.name}`, text: (c.context?.trim() || c.bio?.trim())! }));
  if (!plan.hideAudio && v.report.audio_script?.trim()) pieces.push({ id: 'audio_script', label: 'Audio script', text: v.report.audio_script });
  if (!pieces.length) return [];
  const out: GateIssue[] = [];
  for (let i = 0; i < pieces.length; i += 8) {
    const batch = pieces.slice(i, i + 8);
    try {
      const r = await checkVersions(askOpenAI, batch, full);
      if (r.status !== 'checked') for (const p of batch) out.push({ check: 'check_could_not_run', path: p.id, where: p.label, reason: 'not checked: the checker could not finish comparing this with the full report' });
      for (const c of r.conflicts) {
        const p = batch.find((x) => x.id === c.id);
        out.push({ check: 'versions_disagree', path: c.id, where: p?.label ?? c.id, reason: `${c.reason} Short version: "${c.short_quote}". Full report: "${c.full_quote}".` });
      }
    } catch (e) {
      for (const p of batch) out.push({ check: 'check_could_not_run', path: p.id, where: p.label, reason: `not checked: ${(e as Error).message}` });
    }
  }
  return out;
}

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
    const extra = await extrasAgainstReport(v);
    for (const i of [...g.issues, ...extra]) {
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
