/**
 * Pure application of triaged editorial fixes to a dossier's synthesized_output.
 *
 * Shared by the single-article and batch appliers so the splice logic — which
 * edits live published content — lives in exactly one place. Mutates the passed
 * `synth` and `editorialReview` in place and reports what happened. FAIL CLOSED:
 * a flag whose excerpt can't be matched exactly (even whitespace-tolerantly) is
 * left untouched and reported, never guessed.
 */
import { stripTypographicDashes } from '@/lib/text-sanitize';
import { REPAIR_INSTRUCTION } from '@/lib/gate/text';

export interface TriageVerdictRow {
  id: string;
  section: string;
  verdict: 'apply' | 'revise' | 'reject';
  excerpt: string;
  triaged_fix: string | null;
}

export interface ApplyResult {
  applied: string[];
  dismissed: string[];
  unmatched: string[];
  changes: number;
}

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

export function applyTriagedFixes(
  synth: Record<string, unknown>,
  editorialReview: { flags?: any[] } | null,
  verdicts: TriageVerdictRow[],
): ApplyResult {
  const applied = new Set<string>(), dismissed = new Set<string>(), unmatched: string[] = [];
  let changes = 0;

  for (const v of verdicts) {
    if (v.verdict === 'reject') { dismissed.add(v.id); continue; }
    if (!v.triaged_fix) { unmatched.push(`${v.id} (no fix)`); continue; }
    // An instruction ("Correct reference [12] to…") is not replacement text; splicing it in
    // is how editor notes reached four live reports on Dec 22. Never paste it.
    if (REPAIR_INSTRUCTION.test(v.triaged_fix)) { unmatched.push(`${v.id} (fix is an instruction, not replacement text)`); continue; }
    const pk = parentAndKey(synth, v.section);
    const cur = pk ? pk.parent?.[pk.key] : undefined;
    if (typeof cur !== 'string') { unmatched.push(`${v.id} (${v.section}: field missing/not text)`); continue; }
    const res = spliceFix(cur, v.excerpt, v.triaged_fix);
    if (!res.ok) { unmatched.push(`${v.id} (${v.section}: excerpt not found)`); continue; }
    pk!.parent[pk!.key] = stripTypographicDashes(res.text);
    applied.add(v.id); changes++;
  }

  const now = new Date().toISOString();
  for (const f of editorialReview?.flags ?? []) {
    if (applied.has(f.id)) { f.status = 'resolved'; f.resolved_at = now; f.resolved_by = 'triage-apply'; }
    else if (dismissed.has(f.id)) { f.status = 'dismissed'; f.resolved_at = now; f.resolved_by = 'triage-reject'; }
  }

  return { applied: [...applied], dismissed: [...dismissed], unmatched, changes };
}
