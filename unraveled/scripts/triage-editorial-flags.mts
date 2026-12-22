/**
 * Triage pending editorial-review flags with an independent cross-family check
 * (see src/lib/research/editorial/flag-triage.ts), worst-articles-first.
 *
 *   npx tsx --env-file=.env.local scripts/triage-editorial-flags.mts <slug>          (dry run: verdicts only)
 *   npx tsx --env-file=.env.local scripts/triage-editorial-flags.mts <slug> --json   (also dump proposed fixes)
 *
 * Dry run makes Claude calls but writes NOTHING. Applying confirmed fixes is a
 * separate, explicit step.
 */
import { createServerSupabaseClient } from '../src/lib/supabase';
import { triageFlags, type TriageFlag, type TriageVerdict } from '../src/lib/research/editorial/flag-triage';

const slug = process.argv[2];
const DUMP = process.argv.includes('--json');
if (!slug || slug.startsWith('--')) { console.error('usage: triage-editorial-flags.mts <slug> [--json]'); process.exit(1); }
const sb = createServerSupabaseClient();

function getByPath(obj: any, path: string): unknown {
  let cur = obj;
  for (const p of path.split('.')) {
    if (cur == null) return undefined;
    cur = cur[/^\d+$/.test(p) ? Number(p) : p];
  }
  return cur;
}
const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

async function main() {
  const { data, error } = await sb
    .from('topic_dossiers')
    .select('topic, synthesized_output, editorial_review')
    .eq('slug', slug).single();
  if (error || !data) throw new Error(`load ${slug}: ${error?.message ?? 'not found'}`);

  const synth = data.synthesized_output as Record<string, unknown>;
  const flagsRaw = ((data.editorial_review as any)?.flags ?? []) as any[];
  const pending = flagsRaw.filter((f) => (f.status ?? 'pending') === 'pending');

  const flags: TriageFlag[] = pending.map((f) => ({
    id: f.id, type: f.type ?? 'factual', section: f.section ?? '',
    excerpt: f.excerpt ?? '', issue: f.issue ?? '', suggested_fix: f.suggested_fix ?? '',
    context: asText(getByPath(synth, f.section ?? '')) || asText(getByPath(synth, (f.section ?? '').split('.')[0])),
  }));

  console.log(`=== ${slug} ===`);
  console.log(`topic: ${data.topic}`);
  console.log(`pending flags: ${flags.length}\n`);

  const CHUNK = 12;
  const verdicts: TriageVerdict[] = [];
  for (let i = 0; i < flags.length; i += CHUNK) {
    const batch = flags.slice(i, i + CHUNK);
    const v = await triageFlags(data.topic as string, batch);
    verdicts.push(...v);
    console.log(`  triaged ${Math.min(i + CHUNK, flags.length)}/${flags.length}`);
  }

  const by = { apply: 0, revise: 0, reject: 0 };
  for (const v of verdicts) by[v.verdict]++;
  console.log(`\n=== Triage verdicts ===`);
  console.log(`apply:  ${by.apply}   revise: ${by.revise}   reject: ${by.reject}   (of ${verdicts.length})`);

  const byId = new Map(flags.map((f) => [f.id, f]));
  const show = (label: string, vs: typeof verdicts) => {
    if (!vs.length) return;
    console.log(`\n--- ${label} (showing up to 5) ---`);
    for (const v of vs.slice(0, 5)) {
      const f = byId.get(v.id)!;
      console.log(`[${v.id}] ${f.section}`);
      console.log(`   excerpt: "${(f.excerpt || '').slice(0, 110)}"`);
      console.log(`   reason:  ${v.reason}`);
      if (v.fix) console.log(`   fix →    ${v.fix.slice(0, 160)}`);
    }
  };
  show('REJECTED (panel false positives)', verdicts.filter((v) => v.verdict === 'reject'));
  show('REVISED (real issue, better fix)', verdicts.filter((v) => v.verdict === 'revise'));
  show('APPLY (confirmed, fix is good)', verdicts.filter((v) => v.verdict === 'apply'));

  if (DUMP) {
    const merged = verdicts.map((v) => {
      const f = byId.get(v.id)!;
      return { id: v.id, section: f.section, type: f.type, verdict: v.verdict,
        excerpt: f.excerpt, issue: f.issue, panel_fix: f.suggested_fix,
        triaged_fix: v.fix, reason: v.reason };
    });
    console.log('\n===JSON_START===\n' + JSON.stringify({ slug, topic: data.topic, counts: by, flags: merged }) + '\n===JSON_END===');
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
