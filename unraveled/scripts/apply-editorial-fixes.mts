/**
 * Apply triaged editorial fixes to a dossier's synthesized_output.
 *
 *   npx tsx --env-file=.env.local scripts/apply-editorial-fixes.mts <slug> <triage.json>          (dry run)
 *   npx tsx --env-file=.env.local scripts/apply-editorial-fixes.mts <slug> <triage.json> --apply  (writes)
 *
 * Reads the EXACT triage verdicts that were reviewed (the --json output of
 * triage-editorial-flags.mts), so what gets written is what was approved — it
 * does not re-run the model. For each `apply`/`revise` flag it splices the
 * triaged_fix in place of the flagged excerpt at that flag's section path, then
 * marks the flag resolved. FAIL CLOSED: if the excerpt can't be matched exactly
 * (even whitespace-tolerantly), the flag is left untouched and reported, never
 * guessed. `reject` flags are marked dismissed; unmatched stay pending. Every
 * change is an excerpt->fix swap, individually reversible from this log.
 */
import { readFileSync } from 'node:fs';
import { createServerSupabaseClient } from '../src/lib/supabase';
import { stripTypographicDashes } from '../src/lib/text-sanitize';

const slug = process.argv[2];
const triagePath = process.argv[3];
const APPLY = process.argv.includes('--apply');
if (!slug || !triagePath) { console.error('usage: apply-editorial-fixes.mts <slug> <triage.json> [--apply]'); process.exit(1); }
// DISABLED_SINCE_2026_12_24: this splice pasted editor instructions ("Correct reference [12] to…")
// into four live reports on Dec 22. Repairs go through the publishing gate. Dry runs still work.
if (process.argv.includes('--apply')) {
  console.error('Refused: --apply is disabled. Automated fixes pasted editor instructions into live reports on Dec 22; repairs now go through the publishing gate.');
  process.exit(1);
}
const sb = createServerSupabaseClient();

function parentAndKey(obj: any, path: string): { parent: any; key: string | number } | null {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
    if (cur == null) return null;
    cur = cur[k];
  }
  const last = parts[parts.length - 1];
  return { parent: cur, key: /^\d+$/.test(last) ? Number(last) : last };
}

function spliceFix(text: string, excerpt: string, fix: string): { ok: boolean; text: string } {
  if (text.includes(excerpt)) return { ok: true, text: text.replace(excerpt, fix) };
  const pat = excerpt.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  try {
    const re = new RegExp(pat);
    if (re.test(text)) return { ok: true, text: text.replace(re, fix) };
  } catch { /* fall through */ }
  return { ok: false, text };
}

async function main() {
  console.log(APPLY ? '=== APPLY: writing fixes ===' : '=== DRY RUN: no writes ===');
  const { data: d, error } = await sb.from('topic_dossiers')
    .select('id, synthesized_output, editorial_review').eq('slug', slug).single();
  if (error || !d) throw new Error(`load ${slug}: ${error?.message ?? 'not found'}`);

  const synth = d.synthesized_output as Record<string, unknown>;
  const er = d.editorial_review as any;
  const triage = JSON.parse(readFileSync(triagePath, 'utf8'));
  const verdicts: any[] = triage.flags ?? [];

  const applied = new Set<string>(), dismissed = new Set<string>(), unmatched: string[] = [];
  let changes = 0;

  for (const v of verdicts) {
    if (v.verdict === 'reject') { dismissed.add(v.id); continue; }
    if (!v.triaged_fix) { unmatched.push(`${v.id} (no fix)`); continue; }
    const pk = parentAndKey(synth, v.section);
    const cur = pk ? (pk.parent?.[pk.key]) : undefined;
    if (typeof cur !== 'string') { unmatched.push(`${v.id} (${v.section}: field missing/not text)`); continue; }
    const res = spliceFix(cur, v.excerpt, v.triaged_fix);
    if (!res.ok) { unmatched.push(`${v.id} (${v.section}: excerpt not found)`); continue; }
    pk!.parent[pk!.key] = stripTypographicDashes(res.text);
    applied.add(v.id); changes++;
  }

  // Mark flags in editorial_review.
  const now = new Date().toISOString();
  for (const f of (er?.flags ?? [])) {
    if (applied.has(f.id)) { f.status = 'resolved'; f.resolved_at = now; f.resolved_by = 'triage-apply'; }
    else if (dismissed.has(f.id)) { f.status = 'dismissed'; f.resolved_at = now; f.resolved_by = 'triage-reject'; }
  }

  console.log(`\nflags in triage:   ${verdicts.length}`);
  console.log(`applied (spliced): ${applied.size}`);
  console.log(`dismissed (reject):${dismissed.size}`);
  console.log(`unmatched (left pending): ${unmatched.length}`);
  for (const u of unmatched) console.log(`   ! ${u}`);

  if (!APPLY) { console.log('\nRe-run with --apply to write.'); return; }
  const { error: upErr } = await sb.from('topic_dossiers')
    .update({ synthesized_output: synth, editorial_review: er }).eq('id', d.id);
  if (upErr) throw new Error(`update: ${upErr.message}`);
  console.log(`\n✓ wrote ${changes} fixes to "${slug}"`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
