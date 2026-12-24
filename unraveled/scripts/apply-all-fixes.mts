/**
 * Apply all triaged editorial fixes produced by triage-all-articles.mts.
 *
 *   npx tsx --env-file=.env.local scripts/apply-all-fixes.mts <triagedir>          (dry run)
 *   npx tsx --env-file=.env.local scripts/apply-all-fixes.mts <triagedir> --apply  (writes)
 *
 * For each <slug>.json it loads the dossier, splices the apply/revise fixes into
 * synthesized_output (fail-closed), marks flags resolved/dismissed, and writes
 * back. Does not call the model — applies the exact triaged verdicts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createServerSupabaseClient } from '../src/lib/supabase';
import { applyTriagedFixes } from '../src/lib/research/editorial/apply-fixes';

const dir = process.argv[2];
const APPLY = process.argv.includes('--apply');
if (!dir || dir.startsWith('--')) { console.error('usage: apply-all-fixes.mts <triagedir> [--apply]'); process.exit(1); }
// DISABLED_SINCE_2026_12_24: this splice pasted editor instructions ("Correct reference [12] to…")
// into four live reports on Dec 22. Repairs go through the publishing gate. Dry runs still work.
if (process.argv.includes('--apply')) {
  console.error('Refused: --apply is disabled. Automated fixes pasted editor instructions into live reports on Dec 22; repairs now go through the publishing gate.');
  process.exit(1);
}
const sb = createServerSupabaseClient();

async function main() {
  console.log(APPLY ? '=== APPLY: writing fixes to all articles ===' : '=== DRY RUN: no writes ===');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  const totals = { applied: 0, dismissed: 0, unmatched: 0, articles: 0, errors: 0 };

  for (const file of files) {
    const triage = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
    const slug = triage.slug;
    const { data: d, error } = await sb.from('topic_dossiers')
      .select('id, synthesized_output, editorial_review').eq('slug', slug).single();
    if (error || !d) { console.log(`! ${slug}: load failed (${error?.message})`); totals.errors++; continue; }

    const synth = d.synthesized_output as Record<string, unknown>;
    const er = d.editorial_review as any;
    const r = applyTriagedFixes(synth, er, triage.flags ?? []);
    totals.applied += r.applied.length; totals.dismissed += r.dismissed.length;
    totals.unmatched += r.unmatched.length; totals.articles++;

    const note = r.unmatched.length ? `  (${r.unmatched.length} unmatched)` : '';
    console.log(`${slug.slice(0, 50).padEnd(50)}  ${r.applied.length} applied, ${r.dismissed.length} dismissed${note}`);

    if (APPLY && r.changes > 0) {
      const { error: upErr } = await sb.from('topic_dossiers')
        .update({ synthesized_output: synth, editorial_review: er }).eq('id', d.id);
      if (upErr) { console.log(`  ! write failed: ${upErr.message}`); totals.errors++; }
    } else if (APPLY && r.changes === 0 && r.dismissed.length > 0) {
      // Still persist dismissed-flag status changes even when no prose changed.
      const { error: upErr } = await sb.from('topic_dossiers').update({ editorial_review: er }).eq('id', d.id);
      if (upErr) { console.log(`  ! write failed: ${upErr.message}`); totals.errors++; }
    }
  }

  console.log(`\n=== TOTAL ===`);
  console.log(`${totals.articles} articles · ${totals.applied} fixes applied · ${totals.dismissed} dismissed · ${totals.unmatched} unmatched · ${totals.errors} errors`);
  if (!APPLY) console.log('Re-run with --apply to write.');
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
