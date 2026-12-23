/**
 * Semantic editorial-flag applier.
 *
 * The verbatim applier (apply-fixes.ts) fails-closed when a flag's recorded
 * excerpt no longer matches the (regenerated) text — which is why ~95% of pending
 * flags never applied. This applier works by MEANING instead: for each field that
 * has pending flags, it hands a copy-editor model the CURRENT field text plus the
 * flags' issues and suggested fixes, and asks for the smallest edits that resolve
 * them. No excerpt match required.
 *
 * Safety: edits only the flagged field; a copy-editor system prompt forbids new
 * facts/citations; a size guard rejects runaway rewrites; and a flag is marked
 * resolved only when a valid edit is written back. Claude primary, OpenAI fallback
 * (editing is not a lineage-separation concern).
 */
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { stripTypographicDashes } from '@/lib/text-sanitize';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

interface Flag {
  id: string; section?: string; issue?: string; suggested_fix?: string;
  severity?: string; status?: string; resolved_at?: string; resolved_by?: string;
}

export interface SemanticApplyResult {
  topic: string;
  applied: number;   // flags resolved
  sections: number;  // fields edited
  skipped: number;   // flags left pending (no valid edit)
  errors: string[];
}

const EDITOR_SYSTEM = `You are a precise copy editor for a research publication. You are given ONE field of an article and a numbered list of CORRECTIONS to apply to it. Apply ONLY these corrections, making the SMALLEST edits that resolve each one.
Rules:
- Change nothing else: keep every other sentence, fact, citation marker like [3], and the field's overall structure and length.
- Never add new sources, citation markers, facts, names, dates, or claims beyond what a correction explicitly states.
- If a correction says to remove or qualify something, do so cleanly.
- If a correction no longer applies (the issue is already absent), leave that part unchanged.
- Never use em dashes or en dashes. Never mention scores, confidence values, IDs, agents, or the research process.
Return ONLY the corrected field text. No preamble, no quotes, no commentary.`;

export function resolvePath(obj: Record<string, unknown>, path: string): { parent: Record<string, unknown>; key: string | number } | null {
  const parts = path.split('.');
  let cur: unknown = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
    if (cur == null || typeof cur !== 'object') return null;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  if (cur == null || typeof cur !== 'object') return null;
  const last = parts[parts.length - 1];
  return { parent: cur as Record<string, unknown>, key: /^\d+$/.test(last) ? Number(last) : last };
}

function buildUser(fieldText: string, flags: Flag[]): string {
  const corrections = flags.map((f, i) =>
    `${i + 1}. ISSUE: ${f.issue ?? ''}\n   FIX: ${f.suggested_fix ?? ''}`).join('\n');
  return `FIELD (current text):
"""${fieldText}"""

CORRECTIONS:
${corrections}

Return the corrected field text.`;
}

async function openaiEdit(system: string, user: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY not set');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.OPENAI_EDIT_MODEL ?? 'gpt-4o', messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0, max_tokens: 4096 }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!r.ok) throw new Error(`OpenAI edit ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
  const d = await r.json() as { choices?: { message?: { content?: string } }[] };
  return (d.choices?.[0]?.message?.content ?? '').trim();
}

/**
 * Detects editor meta-commentary the model leaks instead of returning only the
 * field. These signals ("the correction", "no change is needed", "in the current
 * text", "corrected text:", "looking at the correction…") do not occur in the
 * OPENING of real article prose (cultural/religious perspectives, findings,
 * jaw-drop layers), so finding one in the first ~280 chars marks a leak. Tested
 * against the real forms seen in production (prefix, suffix-after-blank-line, and
 * triple-quote–wrapped, incl. multi-paragraph commentary).
 */
export const COMMENTARY_RE = /(\bno changes?\s+(is|are|were)\s+(needed|necessary|required)\b|\bthe (requested )?correction\b|\bin the current text\b|\bthe field already (reads|contains|says)\b|\bthe (text|sentence) already (says|reads|begins|contains)\b|\blooking at (the|this|these|my|your)?\s*(correction|corrections|field|text|edit)\b|\bcorrected text\s*:|here'?s?( is)? the (corrected|field|updated|revised)\b|\bi have (left|kept|not changed|made no) )/i;

/**
 * Remove leaked editor commentary from a field. The commentary sits at the start;
 * the real content is either wrapped in a triple-quote block the model echoed, or
 * follows the first blank line, or (single-line) follows a "lead-in:" colon.
 * Returns null if nothing but commentary is left (so it is never written).
 */
export function sanitizeEdit(raw: string | null): string | null {
  if (!raw) return null;
  let t = raw.trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/i, '').trim();
  // Only treat it as a leak when the signal is in the OPENING, so a stray later
  // mention can never truncate real content.
  if (COMMENTARY_RE.test(t.slice(0, 280))) {
    const q = t.match(/"{3}\s*([\s\S]*?)\s*"{3}/); // model echoed the field in triple quotes
    if (q && q[1].trim().length > 20) {
      t = q[1].trim();
    } else {
      const nl = t.indexOf('\n\n');
      if (nl !== -1) {
        t = t.slice(nl + 2).trim(); // real content starts after the commentary paragraph
      } else {
        const m = t.match(/^[^:\n]{0,200}:\s+/); // single-line "lead-in: content"
        if (m) t = t.slice(m[0].length).trim();
      }
    }
  }
  // Strip a wrapping triple-quote block and stray edge quotes.
  t = t.replace(/^\s*"{3}\s*/, '').replace(/\s*"{3}\s*$/, '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!t) return null;
  if (COMMENTARY_RE.test(t.slice(0, 280))) return null; // still commentary after stripping -> reject
  return t;
}

async function editField(fieldText: string, flags: Flag[]): Promise<string | null> {
  const user = buildUser(fieldText, flags);
  // Claude first.
  try {
    const msg = await anthropic.messages.create({
      model: 'claude-sonnet-4-6', max_tokens: 4096, temperature: 0,
      system: EDITOR_SYSTEM, messages: [{ role: 'user', content: user }],
    });
    const text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('').trim();
    const clean = sanitizeEdit(text);
    if (clean) return clean;
  } catch { /* fall through to OpenAI */ }
  try { return sanitizeEdit(await openaiEdit(EDITOR_SYSTEM, user)); } catch { return null; }
}

/** A valid edit is non-empty and within a sane size band of the original (no
 *  runaway rewrite or truncation). */
export function acceptable(orig: string, edited: string | null): edited is string {
  if (!edited || !edited.trim()) return false;
  // Short fields (cultural perspectives, findings) legitimately change length a
  // lot proportionally, so guard them on an ABSOLUTE delta; long prose fields use
  // a ratio band to catch runaway rewrites/truncation.
  if (orig.length < 300) return edited.length >= 10 && edited.length <= orig.length + 240;
  const ratio = edited.length / Math.max(1, orig.length);
  return ratio >= 0.5 && ratio <= 1.8;
}

export async function applyFlagsSemantic(supabase: SupabaseClient, topic: string): Promise<SemanticApplyResult> {
  const out: SemanticApplyResult = { topic, applied: 0, sections: 0, skipped: 0, errors: [] };

  const { data: d, error } = await supabase
    .from('topic_dossiers').select('synthesized_output, editorial_review').eq('topic', topic).single();
  if (error || !d?.synthesized_output) { out.errors.push('dossier not found'); return out; }

  const synth = d.synthesized_output as Record<string, unknown>;
  const review = (d.editorial_review ?? {}) as { flags?: Flag[] };
  const flags = Array.isArray(review.flags) ? review.flags : [];

  // Group pending flags by section.
  const bySection = new Map<string, Flag[]>();
  for (const f of flags) {
    if (f.status !== 'pending' || !f.section || !f.suggested_fix) continue;
    (bySection.get(f.section) ?? bySection.set(f.section, []).get(f.section)!).push(f);
  }
  if (bySection.size === 0) return out;

  // Edit every flagged field of this article in PARALLEL (each targets a
  // different field, so there's no interference), then apply + save once. This
  // keeps an article to a single round-trip instead of N sequential model calls,
  // so a run stays well under the 300s function cap.
  const resolvedIds = new Set<string>();
  const dismissedIds = new Set<string>(); // flags whose field no longer exists
  const edits = await Promise.all([...bySection.entries()].map(async ([section, sectionFlags]) => {
    const pk = resolvePath(synth, section);
    const cur = pk ? pk.parent[pk.key] : undefined;
    // Field is gone (stale section path) — the issue can't exist in text that
    // doesn't exist, so dismiss rather than leave it pending forever.
    if (typeof cur !== 'string') return { section, sectionFlags, ok: false as const, dismiss: true, reason: 'field missing/not text' };
    let edited: string | null;
    try { edited = await editField(cur, sectionFlags); }
    catch (err) { return { section, sectionFlags, ok: false as const, dismiss: false, reason: err instanceof Error ? err.message : String(err) }; }
    if (!acceptable(cur, edited)) return { section, sectionFlags, ok: false as const, dismiss: false, reason: 'edit rejected by size guard' };
    return { section, sectionFlags, ok: true as const, pk: pk!, edited };
  }));

  for (const e of edits) {
    if (e.ok) {
      e.pk.parent[e.pk.key] = stripTypographicDashes(e.edited);
      out.sections++;
      for (const f of e.sectionFlags) resolvedIds.add(f.id);
    } else {
      out.skipped += e.sectionFlags.length;
      out.errors.push(`${e.section}: ${e.reason}`);
      if (e.dismiss) for (const f of e.sectionFlags) dismissedIds.add(f.id);
    }
  }

  if (resolvedIds.size === 0 && dismissedIds.size === 0) return out;

  const now = new Date().toISOString();
  for (const f of flags) {
    if (resolvedIds.has(f.id)) { f.status = 'resolved'; f.resolved_at = now; f.resolved_by = 'semantic-apply'; }
    else if (dismissedIds.has(f.id)) { f.status = 'dismissed'; f.resolved_at = now; f.resolved_by = 'semantic-apply-nofield'; }
  }
  out.applied = resolvedIds.size;

  const { error: saveErr } = await supabase.from('topic_dossiers')
    .update({ synthesized_output: synth, editorial_review: { ...review, flags }, updated_at: now })
    .eq('topic', topic);
  if (saveErr) { out.errors.push(`save failed: ${saveErr.message}`); out.applied = 0; out.sections = 0; }
  return out;
}

/** Recursively strip leaked editor preamble from every string field in a tree. */
function repairNode(node: unknown): number {
  let fixed = 0;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (typeof node[i] === 'string') {
        if (COMMENTARY_RE.test((node[i] as string).slice(0, 280))) {
          const s = sanitizeEdit(node[i] as string);
          if (s && s !== node[i]) { node[i] = s; fixed++; }
        }
      } else fixed += repairNode(node[i]);
    }
  } else if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (typeof obj[k] === 'string') {
        if (COMMENTARY_RE.test((obj[k] as string).slice(0, 280))) {
          const s = sanitizeEdit(obj[k] as string);
          if (s && s !== obj[k]) { obj[k] = s; fixed++; }
        }
      } else fixed += repairNode(obj[k]);
    }
  }
  return fixed;
}

/** Clean any editor-commentary pollution that an earlier applier run wrote into a
 *  topic's synthesized_output. Returns how many fields were repaired. */
export async function repairPollutedFields(supabase: SupabaseClient, topic: string): Promise<{ topic: string; fixed: number }> {
  const { data: d } = await supabase.from('topic_dossiers').select('synthesized_output').eq('topic', topic).single();
  if (!d?.synthesized_output) return { topic, fixed: 0 };
  const synth = d.synthesized_output as Record<string, unknown>;
  const fixed = repairNode(synth);
  if (fixed > 0) {
    await supabase.from('topic_dossiers').update({ synthesized_output: synth, updated_at: new Date().toISOString() }).eq('topic', topic);
  }
  return { topic, fixed };
}
