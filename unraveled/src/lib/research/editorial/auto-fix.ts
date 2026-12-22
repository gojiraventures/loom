/**
 * Auto-correct an article's confirmed editorial flags on its FINAL content.
 *
 * Runs at publish time (see the publish route): the QA panel's pending flags are
 * re-checked by the independent cross-family triage (Claude) against the exact
 * content about to go live, and only the confirmed, voice-preserving fixes are
 * spliced in. FAIL CLOSED — a flag whose excerpt no longer exists in the final
 * content (e.g. the article was re-synthesized after the review) is left alone,
 * so nothing is ever guessed. This closes the loop so published articles correct
 * themselves instead of carrying pending flags nobody acts on.
 *
 * Mutates `synth` and `editorialReview` in place; keeps the top-level
 * editorial_review.status unchanged (only individual flag statuses move to
 * resolved/dismissed). Best-effort by design — callers treat failure as
 * non-fatal and publish anyway.
 */
import { triageFlags, type TriageFlag } from './flag-triage';
import { applyTriagedFixes, type TriageVerdictRow } from './apply-fixes';

export interface AutoFixResult {
  triaged: number;
  applied: number;
  dismissed: number;
  unmatched: number;
}

function getByPath(obj: any, path: string): unknown {
  let cur = obj;
  for (const p of path.split('.')) { if (cur == null) return undefined; cur = cur[/^\d+$/.test(p) ? Number(p) : p]; }
  return cur;
}
const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

export async function autoFixEditorialFlags(
  topic: string,
  synth: Record<string, unknown>,
  editorialReview: { flags?: any[] } | null,
): Promise<AutoFixResult> {
  const none: AutoFixResult = { triaged: 0, applied: 0, dismissed: 0, unmatched: 0 };
  const pending = (editorialReview?.flags ?? []).filter((f) => (f?.status ?? 'pending') === 'pending');
  if (!synth || pending.length === 0) return none;

  const flags: TriageFlag[] = pending.map((f) => ({
    id: f.id, type: f.type ?? 'factual', section: f.section ?? '',
    excerpt: f.excerpt ?? '', issue: f.issue ?? '', suggested_fix: f.suggested_fix ?? '',
    context: asText(getByPath(synth, f.section ?? '')) || asText(getByPath(synth, (f.section ?? '').split('.')[0])),
  }));
  const byId = new Map(flags.map((f) => [f.id, f]));

  const verdicts: TriageVerdictRow[] = [];
  const CHUNK = 12;
  for (let i = 0; i < flags.length; i += CHUNK) {
    const batch = await triageFlags(topic, flags.slice(i, i + CHUNK));
    for (const v of batch) {
      const f = byId.get(v.id);
      verdicts.push({ id: v.id, section: f?.section ?? '', excerpt: f?.excerpt ?? '', verdict: v.verdict, triaged_fix: v.fix });
    }
  }

  const r = applyTriagedFixes(synth, editorialReview, verdicts);
  return { triaged: verdicts.length, applied: r.applied.length, dismissed: r.dismissed.length, unmatched: r.unmatched.length };
}
