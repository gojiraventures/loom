/**
 * Publishing gate, part 2: the independent checker.
 *
 * Independence rules (Mike, Step 2):
 *  - Never the writer. Reports are written by Claude (and some sections by
 *    Gemini); the checker is a different family (OpenAI), enforced below.
 *  - It reads the actual source passage, fetched by code. Never the writer's
 *    summary of a source (the `annotation` field) or the writer's reasoning.
 *  - If it is unsure, it fails. Every "supported" verdict must quote words
 *    that code then finds in the source; an unverifiable quote is a fail.
 *  - It checks truth and clarity, not style. Voice is not its business.
 */
import { assertDifferentLineage } from '@/lib/research/llm/lineage';
import { quoteFound } from './passages';

export const CHECKER_MODEL = process.env.GATE_CHECKER_MODEL ?? 'gpt-6.3-astra';
/** Families that write report prose. The checker may be none of them. */
export const WRITER_MODELS = ['claude-opus-5-5', 'gemini-2.5-pro'];
for (const w of WRITER_MODELS) assertDifferentLineage(w, CHECKER_MODEL);

export type AskModel = (system: string, user: string) => Promise<string>;

export interface Usage { calls: number; input_tokens: number; output_tokens: number }
export const usage: Usage = { calls: 0, input_tokens: 0, output_tokens: 0 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The real model call. Retries rate limits and server errors, then throws. */
export const askOpenAI: AskModel = async (system, user) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: CHECKER_MODEL, instructions: system, input: `${user}\n\nReply in JSON.`, text: { format: { type: 'json_object' } }, max_output_tokens: 16000 }),
      signal: AbortSignal.timeout(240_000),
    }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }) as Response);
    if (res.ok) {
      const d = await res.json() as { status?: string; output?: { type: string; content?: { text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number }; incomplete_details?: { reason?: string } };
      usage.calls++; usage.input_tokens += d.usage?.input_tokens ?? 0; usage.output_tokens += d.usage?.output_tokens ?? 0;
      if (d.status === 'incomplete') throw new Error(`checker reply was cut off (${d.incomplete_details?.reason ?? 'unknown'})`);
      const text = d.output?.filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('') ?? '';
      if (!text.trim()) throw new Error('checker returned an empty reply');
      return text;
    }
    const retriable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retriable || attempt >= 5) throw new Error(`checker call failed (HTTP ${res.status}): ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`);
    await sleep(4000 * 2 ** attempt);
  }
};

function parse<T>(raw: string): T {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('checker reply was not JSON');
  return JSON.parse(m[0]) as T;
}

const COMMON = `You are an independent fact checker for a research publication. You did not write this text.
Judge truth and clarity only. Never judge style, tone, word choice or voice. Interpretation, argument and rhetorical framing are allowed when they are not presented as established fact.
If you cannot tell, answer "unsure". Never guess. Reply in JSON only.`;

// ── 1. Does the source support the claim? Is the link the cited work? ──────

export interface ClaimInput { id: string; claim: string; passages: string[] }
export interface SourceMeta { n: number; title: string; author?: string | null; year?: number | null; page_or_section?: string | null }
export type SupportVerdict = 'supported' | 'not_supported' | 'unsure';
export interface SupportResult {
  identity: 'match' | 'mismatch' | 'unsure';
  identity_reason: string;
  claims: { id: string; verdict: SupportVerdict; reason: string }[];
}

const SUPPORT_SYSTEM = `${COMMON}
You get one cited source: its bibliographic details, the opening of the page found at its link, and for each claim the passages of that page most related to the claim. All page text was fetched from the link; nobody summarised it.
1. identity: is the page the cited work, or does it host or describe that exact work? "match", "mismatch" (a different work or subject, e.g. a music album when the citation is a Bible chapter), or "unsure".
2. For each claim: does the page text state it? "supported" only if the passages state every factual part of the claim (names, dates, numbers, who did what, causation). Quote the exact words that support it, copied character for character from the passages. "not_supported" if the passages do not state it, state something different, or support only part of it. "unsure" if the passages are not enough to tell.
Return {"identity":"match|mismatch|unsure","identity_reason":"...","claims":[{"id":"...","verdict":"supported|not_supported|unsure","quote":"...","reason":"one short sentence"}]}`;

export async function checkSupport(ask: AskModel, src: SourceMeta, opening: string, claims: ClaimInput[], fullText: string): Promise<SupportResult> {
  const user = `CITED SOURCE [${src.n}]: ${src.title}${src.author ? ` by ${src.author}` : ''}${src.year ? ` (${src.year})` : ''}${src.page_or_section ? `, ${src.page_or_section}` : ''}

OPENING OF THE PAGE AT THE LINK:
"""${opening.slice(0, 1500)}"""

CLAIMS:
${claims.map((c) => `--- claim ${c.id}: ${c.claim}\nPASSAGES:\n${c.passages.length ? c.passages.map((p, i) => `(${i + 1}) """${p}"""`).join('\n') : '(no related passage found on the page)'}`).join('\n\n')}`;
  const r = parse<{ identity?: string; identity_reason?: string; claims?: { id?: string; verdict?: string; quote?: string; reason?: string }[] }>(await ask(SUPPORT_SYSTEM, user));
  const identity = r.identity === 'match' || r.identity === 'mismatch' ? r.identity : 'unsure';
  return {
    identity,
    identity_reason: r.identity_reason ?? '',
    claims: claims.map((c) => {
      const got = r.claims?.find((x) => String(x.id) === c.id);
      if (!got) return { id: c.id, verdict: 'unsure' as const, reason: 'the checker did not answer for this claim' };
      if (got.verdict === 'supported') {
        // Code confirms the quote is really in the source.
        if (!got.quote || !quoteFound(got.quote, fullText)) return { id: c.id, verdict: 'unsure' as const, reason: 'the checker said supported but its quote is not in the source' };
        return { id: c.id, verdict: 'supported' as const, reason: got.reason ?? '' };
      }
      return { id: c.id, verdict: got.verdict === 'not_supported' ? 'not_supported' as const : 'unsure' as const, reason: got.reason ?? '' };
    }),
  };
}

// ── 2. Headings, pull quotes and overview explanations vs their text ───────

export interface PairInput { id: string; kind: 'heading' | 'pull quote' | 'overview explanation' | 'debate teaser'; short: string; body: string }
export type PairVerdict = 'matches' | 'mismatch' | 'overstated' | 'unsure';

const PAIRS_SYSTEM = `${COMMON}
Each item is a short piece shown to readers (a heading, a pull quote, an overview explanation or a debate teaser) and the text it sits on. Judge only against that text, not your own knowledge.
- "matches": everything the short piece states is stated by the text, at the same strength.
- "mismatch": the short piece is about something the text does not discuss, or states a fact (number, date, name, event) the text does not contain or contradicts.
- "overstated": same subject, but it claims more than the text does (certainty, scale, intent, timing, "secretly", "proved", "the only", superlatives the text does not support).
- "unsure": cannot tell.
A heading may be punchy; it fails only if a reader would come away believing something the text does not say.
Return {"items":[{"id":"...","verdict":"matches|mismatch|overstated|unsure","reason":"one short sentence naming the exact words at fault"}]}`;

export async function checkPairs(ask: AskModel, pairs: PairInput[]): Promise<{ id: string; verdict: PairVerdict; reason: string }[]> {
  const user = pairs.map((p) => `=== item ${p.id} (${p.kind})\nSHORT: ${p.short}\nTEXT: ${p.body}`).join('\n\n');
  const r = parse<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(await ask(PAIRS_SYSTEM, user));
  return pairs.map((p) => {
    const got = r.items?.find((x) => String(x.id) === p.id);
    const v = got?.verdict;
    return { id: p.id, verdict: v === 'matches' || v === 'mismatch' || v === 'overstated' ? v : 'unsure', reason: got?.reason ?? 'the checker did not answer for this item' };
  });
}

// ── 3. Short versions vs the full report ─────────────────────────────────────

export interface VersionPiece { id: string; label: string; text: string }
export interface Conflict { id: string; short_quote: string; full_quote: string; reason: string; verified: boolean }

const VERSIONS_SYSTEM = `${COMMON}
You get the short versions of a report that readers see first (intro, overview explanations, quick brief, summary lists) and the full report. Find every place where a short version states a fact that the full report contradicts: a different number, date, name, place, or a claim the full report says is unproven or false.
Wording differences and omissions are fine. Only real contradictions count.
For each, copy the exact words from the short version and the exact contradicting words from the full report.
Set "status" to "checked" if you compared everything, or "unsure" if you could not.
Return {"status":"checked|unsure","conflicts":[{"id":"<short piece id>","short_quote":"...","full_quote":"...","reason":"one short sentence"}]}`;

export async function checkVersions(ask: AskModel, pieces: VersionPiece[], full: string): Promise<{ status: 'checked' | 'unsure'; conflicts: Conflict[] }> {
  const user = `SHORT VERSIONS:\n${pieces.map((p) => `--- ${p.id} (${p.label}):\n${p.text}`).join('\n\n')}\n\nFULL REPORT:\n"""${full}"""`;
  const r = parse<{ status?: string; conflicts?: { id?: string; short_quote?: string; full_quote?: string; reason?: string }[] }>(await ask(VERSIONS_SYSTEM, user));
  const conflicts = (r.conflicts ?? []).map((c) => {
    const piece = pieces.find((p) => p.id === String(c.id));
    const verified = !!piece && quoteFound(c.short_quote ?? '', piece.text) && quoteFound(c.full_quote ?? '', full);
    return { id: String(c.id ?? ''), short_quote: c.short_quote ?? '', full_quote: c.full_quote ?? '', reason: c.reason ?? '', verified };
  });
  return { status: r.status === 'checked' ? 'checked' : 'unsure', conflicts };
}

// ── 4. Does the intro orient a new reader? ──────────────────────────────────

const INTRO_SYSTEM = `${COMMON}
A new reader sees only this title and intro. From these alone, can they tell:
what the subject is, who is involved, when it happened, where, and why it matters?
For each, answer true only if the title or intro states it; quote the words. A question or a teaser that withholds the answer does not count.
Return {"what":{"ok":true|false,"quote":"..."},"who":{...},"when":{...},"where":{...},"why":{...}}`;

export async function checkIntro(ask: AskModel, title: string, intro: string): Promise<{ missing: string[] }> {
  const r = parse<Record<string, { ok?: boolean; quote?: string }>>(await ask(INTRO_SYSTEM, `TITLE: ${title}\n\nINTRO:\n${intro}`));
  const text = `${title}\n${intro}`;
  const missing = ['what', 'who', 'when', 'where', 'why'].filter((k) => !(r[k]?.ok === true && r[k]?.quote && quoteFound(r[k].quote!, text)));
  return { missing };
}

// ── 5. Is each section about this topic? ────────────────────────────────────

export interface RelevanceItem { id: string; label: string; text: string }

const RELEVANCE_SYSTEM = `${COMMON}
A report has a topic. For each section, decide whether it is about that topic.
- "on_topic": it discusses the topic itself, or something the text explicitly ties to the topic.
- "off_topic": it is about something else (another subject, another region or people) and the text does not say what connects it to the topic. A culture or tradition counts as on topic only if the text names what connects it to this topic, not just a loose theme in common.
- "unsure": cannot tell.
Return {"items":[{"id":"...","verdict":"on_topic|off_topic|unsure","reason":"one short sentence"}]}`;

export async function checkRelevance(ask: AskModel, topic: string, items: RelevanceItem[]): Promise<{ id: string; verdict: 'on_topic' | 'off_topic' | 'unsure'; reason: string }[]> {
  const user = `TOPIC: ${topic}\n\n${items.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n')}`;
  const r = parse<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(await ask(RELEVANCE_SYSTEM, user));
  return items.map((i) => {
    const got = r.items?.find((x) => String(x.id) === i.id);
    const v = got?.verdict;
    return { id: i.id, verdict: v === 'on_topic' || v === 'off_topic' ? v : 'unsure', reason: got?.reason ?? 'the checker did not answer for this item' };
  });
}

// ── 6. Uncited sentences: fact or interpretation? ───────────────────────────

const UNCITED_SYSTEM = `${COMMON}
Each sentence below appears in a report without a citation. Classify it:
- "fact": it asserts something checkable about the world: a name, date, number, place, event, what a person or organisation did or said, what a document contains, or a scientific result. Any claim about what a living person did or said is a fact.
- "interpretation": the author's reading, argument, framing, question or transition, which a reader can see is the author's view; or a restatement of something already cited nearby.
- "unsure".
Return {"items":[{"id":"...","kind":"fact|interpretation|unsure"}]}`;

export async function classifyUncited(ask: AskModel, items: { id: string; sentence: string; context: string }[]): Promise<{ id: string; kind: 'fact' | 'interpretation' | 'unsure' }[]> {
  const user = items.map((i) => `=== ${i.id}\nSENTENCE: ${i.sentence}\nCONTEXT: ${i.context}`).join('\n\n');
  const r = parse<{ items?: { id?: string; kind?: string }[] }>(await ask(UNCITED_SYSTEM, user));
  return items.map((i) => {
    const k = r.items?.find((x) => String(x.id) === i.id)?.kind;
    return { id: i.id, kind: k === 'fact' || k === 'interpretation' ? k : 'unsure' };
  });
}
