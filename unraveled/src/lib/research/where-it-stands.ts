/**
 * "Where it stands" (Phase 4) — a neutral summary AFTER the Advocate/Skeptic debate.
 * It is deliberately NOT an adjudicator: it never declares a winner, never says which
 * side is right, never rates confidence. It only lays out what both sides accept,
 * what is genuinely disputed, what is still open, and what evidence would settle it,
 * so the reader still decides. (This is the compromise over ChatGPT's "add a judge":
 * a standings board, not a verdict.)
 */

export interface WhereItStands {
  agreed: string[];
  disputed: string[];
  unresolved: string[];
  would_settle: string[];
}

const SYSTEM = `You write a neutral "Where it stands" board after a documented debate. You are NOT a judge: NEVER declare a winner, NEVER say which side is right, NEVER rate confidence or likelihood. From the Advocate's case and the Skeptic's case, extract four short lists of SPECIFIC points:
- agreed: concrete facts BOTH sides accept
- disputed: specific points genuinely contested between them
- unresolved: what is still missing or unknown
- would_settle: concrete evidence, tests, or documents that would actually resolve the open questions
Each item is one plain, specific sentence — no hedging, no adjectives of judgement, no verdict. 2-6 items per list; use [] for a list with nothing real to say. Return ONLY JSON: {"agreed":[],"disputed":[],"unresolved":[],"would_settle":[]}`;

function asStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6) : [];
}

/** Parse + shape the model JSON; exported for tests. Returns null if nothing usable. */
export function parseWhereItStands(text: string): WhereItStands | null {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    const o = JSON.parse(m ? m[0] : text) as Record<string, unknown>;
    const out: WhereItStands = {
      agreed: asStrings(o.agreed), disputed: asStrings(o.disputed),
      unresolved: asStrings(o.unresolved), would_settle: asStrings(o.would_settle),
    };
    const total = out.agreed.length + out.disputed.length + out.unresolved.length + out.would_settle.length;
    return total > 0 ? out : null;
  } catch {
    return null;
  }
}

/**
 * Generate the neutral standings from the two cases. Non-Claude by default so it
 * does not adjudicate cases the Claude synthesizer wrote; strict no-winner prompt.
 * Returns null when there is nothing to summarize or the model is unavailable.
 */
export async function generateWhereItStands(topic: string, advocateCase: string, skepticCase: string): Promise<WhereItStands | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || (!advocateCase?.trim() && !skepticCase?.trim())) return null;
  try {
    const user = `Topic: ${topic}\n\nADVOCATE CASE:\n${(advocateCase ?? '').slice(0, 6000)}\n\nSKEPTIC CASE:\n${(skepticCase ?? '').slice(0, 6000)}`;
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.WHERE_IT_STANDS_MODEL ?? 'gpt-4o',
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
        response_format: { type: 'json_object' }, temperature: 0.2, max_tokens: 900,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return null;
    const d = await res.json() as { choices?: { message?: { content?: string } }[] };
    return parseWhereItStands(d.choices?.[0]?.message?.content ?? '');
  } catch {
    return null;
  }
}
