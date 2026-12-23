/**
 * Independent cross-family verification of extracted entities (people /
 * institutions), so entity approval can be automated the way edges already are.
 *
 * The entities are EXTRACTED by Claude (sonnet). The verifier must therefore be
 * a DIFFERENT family or it's the proposer rubber-stamping itself — so this runs
 * on Gemini, with Groq and OpenAI as cross-family fallbacks (never Claude). When
 * Gemini is unavailable (e.g. out of credits) it falls straight through.
 *
 * Posture (deliberately the OPPOSITE of the strict edge verifier): CONFIRM unless
 * there is a specific, nameable problem — a real-world misidentification (the
 * wrong Klaus Schmidt), a fabricated/unsupported entity, or a group/role
 * mislabeled as a person. Never flag for style, wording, or vague doubt. If
 * verification itself can't run, the verdict is `hold` (don't auto-publish an
 * unchecked entity) — that is not the same as flagging a discrepancy.
 */
import { queryGemini } from '@/lib/research/llm/gemini';
import { queryGroq } from '@/lib/research/llm/groq';

export type EntityVerdict = 'confirm' | 'fix' | 'reject' | 'hold';

export interface EntityCandidate {
  name: string;
  type: 'person' | 'institution';
  role_in_topic: string;
  relationship_to_topic: string;
  evidence: string[]; // supporting quotes / finding snippets
}

export interface EntityCheck {
  verdict: EntityVerdict;
  corrected_name: string | null; // set when verdict = 'fix'
  reason: string;
  checked_by: string | null;     // provider that produced the verdict
}

const SYSTEM = `You are an independent reviewer of entities (people and institutions) extracted from research. You did NOT extract them. Judge each ONLY against the evidence and the entity's stated role in this topic.

CONFIRM by default. Only flag an entity when you find a SPECIFIC, NAMEABLE problem:
- "reject": the entity is fabricated / not supported by the evidence, OR it is a real-world MISIDENTIFICATION (the name resolves to a different real person or organization than the one the role describes — e.g. an archaeologist's role attached to a same-named economist), OR a group/role/concept is mislabeled as a single named person.
- "fix": the entity is real and relevant but its NAME is wrong or incomplete (give the corrected name).
- "confirm": no real problem. Do NOT reject for style, wording, missing detail, or vague uncertainty.

Return ONLY valid JSON, no prose.`;

function buildPrompt(topic: string, candidates: EntityCandidate[]): string {
  const list = candidates.map((c, i) => {
    const ev = c.evidence.length ? c.evidence.map((q) => `      - "${q.slice(0, 280)}"`).join('\n') : '      (no evidence quotes)';
    return `[${i}] ${c.type.toUpperCase()}: ${c.name}\n    role in topic: ${c.role_in_topic}\n    relationship: ${c.relationship_to_topic}\n    evidence:\n${ev}`;
  }).join('\n\n');

  return `Topic: "${topic}"

For each entity decide using ONLY the evidence and its role in THIS topic:
${list}

Return a JSON array with exactly one object per entity, in order:
[{"i": 0, "verdict": "confirm" | "fix" | "reject", "corrected_name": "<only if fix, else null>", "reason": "one short clause naming the specific problem, or 'ok'"}]`;
}

function parse(text: string, n: number, provider: string): EntityCheck[] {
  const out: EntityCheck[] = Array.from({ length: n }, () => ({ verdict: 'hold' as EntityVerdict, corrected_name: null, reason: 'no verdict returned', checked_by: provider }));
  const cleaned = text.replace(/^```json\n?/, '').replace(/^```\n?/, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end < start) return out;
  let arr: unknown;
  try { arr = JSON.parse(cleaned.slice(start, end + 1)); } catch { return out; }
  if (!Array.isArray(arr)) return out;
  for (const item of arr as Record<string, unknown>[]) {
    const i = typeof item?.i === 'number' ? item.i : -1;
    if (i < 0 || i >= n) continue;
    const verdict = (['confirm', 'fix', 'reject'] as const).includes(item?.verdict as 'confirm')
      ? (item.verdict as EntityVerdict) : 'hold';
    const corrected = verdict === 'fix' && typeof item?.corrected_name === 'string' ? item.corrected_name : null;
    out[i] = { verdict, corrected_name: corrected, reason: typeof item?.reason === 'string' ? item.reason.slice(0, 200) : '', checked_by: provider };
  }
  return out;
}

async function openaiJson(system: string, user: string, maxTokens: number): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY not set');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_VERIFY_MODEL ?? 'gpt-4o',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_object' }, temperature: 0, max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
  const d = await r.json() as { choices?: { message?: { content?: string } }[] };
  return d.choices?.[0]?.message?.content ?? '';
}

/**
 * Cross-family verification chain: Gemini -> Groq -> OpenAI (all non-Claude, so
 * each is an independent second opinion vs the Claude extractor). Returns the
 * first that answers; if all fail, every verdict is 'hold'.
 */
export async function verifyEntities(topic: string, candidates: EntityCandidate[]): Promise<EntityCheck[]> {
  if (candidates.length === 0) return [];
  const user = buildPrompt(topic, candidates);
  const maxTokens = 4096;

  const providers: { name: string; run: () => Promise<string> }[] = [
    { name: 'gemini', run: async () => (await queryGemini({ provider: 'gemini', systemPrompt: SYSTEM, userPrompt: user, jsonMode: true, maxTokens, temperature: 0 })).text },
    { name: 'groq', run: async () => (await queryGroq({ provider: 'groq', systemPrompt: SYSTEM, userPrompt: user, jsonMode: true, maxTokens, temperature: 0 })).text },
    { name: 'openai', run: () => openaiJson(SYSTEM, user, maxTokens) },
  ];

  const errors: string[] = [];
  for (const p of providers) {
    try {
      const text = await p.run();
      if (text && text.trim()) return parse(text, candidates.length, p.name);
      errors.push(`${p.name}: empty`);
    } catch (err) {
      errors.push(`${p.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.warn(`[entity-verifier] all providers failed: ${errors.join('; ')}`);
  return candidates.map(() => ({ verdict: 'hold' as EntityVerdict, corrected_name: null, reason: `verification unavailable (${errors.join('; ')})`, checked_by: null }));
}

// ── Disambiguation guard ──────────────────────────────────────────────────────
// The fix for name-only matching: before an extracted mention is linked to an
// EXISTING record that merely shares its name, confirm they are the same real
// person/institution. This is what stops a Göbekli-Tepe "Klaus Schmidt" being
// attached to the economist's profile. Cross-family (non-Claude), same as above.

export type DisambiguationVerdict = 'same' | 'different' | 'uncertain';

export interface DisambiguationInput {
  name: string;
  existing: { short_bio: string | null; key_positions?: string[] | null };
  candidate: { role_in_topic: string; relationship_to_topic: string; topic: string };
}

const DISAMBIG_SYSTEM = `You decide whether two short descriptions refer to the SAME real-world person or institution, or to DIFFERENT ones that happen to share a name. You did not write either description. Judge only from the facts given: field/occupation, era, nationality, and role.

Rules:
- "same" only when the field/occupation and era are consistent.
- "different" when the field/occupation or era clearly conflict (e.g. one is an economist, the other an archaeologist; one is a 19th-century figure, the other living).
- "uncertain" when there is not enough to tell. When in any doubt, choose "uncertain" — never "same".

Return ONLY JSON: {"verdict":"same"|"different"|"uncertain","reason":"one short clause"}`;

function disambigPrompt(input: DisambiguationInput): string {
  return `Name: "${input.name}"

EXISTING record for this name:
- Bio: ${input.existing.short_bio ?? '(none)'}
- Known for: ${(input.existing.key_positions ?? []).join('; ') || '(none)'}

NEW mention to match against it:
- Appears in the research topic: ${input.candidate.topic}
- Role in that topic: ${input.candidate.role_in_topic}
- Why relevant: ${input.candidate.relationship_to_topic}

Do the EXISTING record and the NEW mention refer to the same real-world entity?`;
}

export function parseDisambiguation(text: string): DisambiguationVerdict {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    const obj = JSON.parse(m ? m[0] : text) as { verdict?: unknown };
    return obj?.verdict === 'same' || obj?.verdict === 'different' ? obj.verdict : 'uncertain';
  } catch {
    return 'uncertain';
  }
}

/**
 * Cross-family (Gemini → Groq → OpenAI) decision on whether an extracted mention
 * is the same real-world entity as an existing same-name record. If verification
 * can't run, returns 'uncertain' — never silently 'same'.
 */
export async function disambiguateMatch(input: DisambiguationInput): Promise<{ verdict: DisambiguationVerdict; checked_by: string | null }> {
  const user = disambigPrompt(input);
  const maxTokens = 300;
  const providers: { name: string; run: () => Promise<string> }[] = [
    { name: 'gemini', run: async () => (await queryGemini({ provider: 'gemini', systemPrompt: DISAMBIG_SYSTEM, userPrompt: user, jsonMode: true, maxTokens, temperature: 0 })).text },
    { name: 'groq', run: async () => (await queryGroq({ provider: 'groq', systemPrompt: DISAMBIG_SYSTEM, userPrompt: user, jsonMode: true, maxTokens, temperature: 0 })).text },
    { name: 'openai', run: () => openaiJson(DISAMBIG_SYSTEM, user, maxTokens) },
  ];
  for (const p of providers) {
    try {
      const text = await p.run();
      if (text && text.trim()) return { verdict: parseDisambiguation(text), checked_by: p.name };
    } catch {
      /* fall through to the next provider */
    }
  }
  return { verdict: 'uncertain', checked_by: null };
}
