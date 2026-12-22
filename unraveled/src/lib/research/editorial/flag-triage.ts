/**
 * Independent triage of editorial-review flags before any are applied.
 *
 * The flags were raised by a web-grounded, multi-family QA panel (Perplexity
 * Sonar for facts + Gemini for contradictions) and each carries a suggested_fix,
 * but none were ever acted on — they sit `pending` on live articles. Applying
 * ~670 factual fixes blindly would risk over-hedging accurate prose or splicing
 * in a bad "correction," so this adds a second opinion from a DIFFERENT family
 * (Claude, which was not on the flagging panel) that decides, per flag:
 *
 *   - "apply":  the flagged text is genuinely wrong/unsupported AND the
 *               suggested_fix corrects it with a minimal, voice-preserving edit.
 *   - "revise": the problem is real but the suggested_fix is wrong/too aggressive;
 *               a better minimal fix is returned instead.
 *   - "reject": false positive — the original is defensible, or the "fix" would
 *               introduce an error or neuter accurate reporting.
 *
 * Only `apply`/`revise` verdicts get written to the article. This is the same
 * "trustworthy filter, not manual slog" pattern used for the knowledge-graph
 * edges. It never invents facts or sources (CLAUDE.md).
 */

import { queryClaude } from '@/lib/research/llm/claude';

export interface TriageFlag {
  id: string;
  type: string;
  section: string;
  excerpt: string;
  issue: string;
  suggested_fix: string;
  /** Current full text of the flagged field, for context. */
  context: string;
}

export interface TriageVerdict {
  id: string;
  verdict: 'apply' | 'revise' | 'reject';
  /** Final fix text to splice in (for apply = the suggested_fix; for revise = a
   *  better one). Null for reject. */
  fix: string | null;
  reason: string;
}

const SYSTEM = `You are a senior fact-checking editor giving an INDEPENDENT second opinion on flags raised by a separate web-grounded QA panel. You did not raise these flags. For each one, judge strictly whether acting on it improves accuracy without harming accurate, well-sourced reporting.

Decide per flag:
- "apply": the flagged text is genuinely inaccurate or unsupported, AND the suggested_fix corrects it with a minimal, voice-preserving edit. Return the suggested_fix as the fix.
- "revise": the flag identifies a real problem but the suggested_fix is wrong, too aggressive, changes the meaning, or over-hedges. Return a BETTER minimal fix.
- "reject": the flag is a false positive — the original text is defensible as written, or the proposed fix would introduce an error or neuter accurate reporting.

Rules: Prefer the smallest possible change. Never invent facts, figures, or sources. Never add an em dash or en dash. A fix must be a drop-in replacement for the problematic excerpt's claim, in the article's voice. When the original is clearly fine, reject. Return ONLY valid JSON, no prose.`;

function buildPrompt(topic: string, flags: TriageFlag[]): string {
  const list = flags
    .map((f, i) => {
      const ctx = f.context.length > 1200 ? f.context.slice(0, 1200) + '…' : f.context;
      return `[${i}] id=${f.id}  type=${f.type}  section=${f.section}
  FIELD TEXT: "${ctx}"
  FLAGGED EXCERPT: "${f.excerpt}"
  PANEL'S ISSUE: ${f.issue}
  PANEL'S SUGGESTED FIX: ${f.suggested_fix}`;
    })
    .join('\n\n');

  return `Article topic: "${topic}"

Review each flag independently. Return a JSON array with exactly one object per flag, in order:
[{"i": 0, "id": "<id>", "verdict": "apply" | "revise" | "reject", "fix": "<replacement text, or null for reject>", "reason": "<one short clause>"}]

Flags:
${list}`;
}

function parseVerdicts(text: string, flags: TriageFlag[]): TriageVerdict[] {
  const out: TriageVerdict[] = flags.map((f) => ({
    id: f.id,
    verdict: 'reject' as const,
    fix: null,
    reason: 'no verdict returned',
  }));
  let cleaned = text.replace(/^```json\n?/, '').replace(/^```\n?/, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end < start) return out;
  let arr: unknown;
  try {
    arr = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return out;
  }
  if (!Array.isArray(arr)) return out;
  for (const item of arr) {
    const i = typeof item?.i === 'number' ? item.i : -1;
    if (i < 0 || i >= flags.length) continue;
    const verdict = ['apply', 'revise', 'reject'].includes(item?.verdict) ? item.verdict : 'reject';
    const fix =
      (verdict === 'apply' || verdict === 'revise') && typeof item?.fix === 'string' && item.fix.trim()
        ? item.fix.trim()
        : null;
    out[i] = {
      id: flags[i].id,
      // A verdict that promises a fix but gives none collapses to reject.
      verdict: verdict !== 'reject' && !fix ? 'reject' : verdict,
      fix,
      reason: typeof item?.reason === 'string' ? item.reason.slice(0, 240) : '',
    };
  }
  return out;
}

/** Triage a batch of flags for one article. Verdicts align by flag id. */
export async function triageFlags(topic: string, flags: TriageFlag[]): Promise<TriageVerdict[]> {
  if (flags.length === 0) return [];
  const res = await queryClaude({
    provider: 'claude',
    systemPrompt: SYSTEM,
    userPrompt: buildPrompt(topic, flags),
    maxTokens: 8192,
    temperature: 0,
  });
  return parseVerdicts(res.text ?? '', flags);
}
