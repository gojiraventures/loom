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

// gpt-6.1-terra chosen by Mike on 24 Dec 2026 for cost (about $4 a full run vs $31 on gpt-6.3-astra).
// Rerun scripts/gate/eval.mts whenever this changes.
export const CHECKER_MODEL = process.env.GATE_CHECKER_MODEL ?? 'gpt-6.1-terra';
/** Families that write report prose. The checker may be none of them. */
export const WRITER_MODELS = ['claude-opus-5-5', 'gemini-2.5-pro'];
for (const w of WRITER_MODELS) assertDifferentLineage(w, CHECKER_MODEL);

export type AskModel = (system: string, user: string) => Promise<string>;

export interface Usage { calls: number; input_tokens: number; output_tokens: number }
export const usage: Usage = { calls: 0, input_tokens: 0, output_tokens: 0 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The request body for one checker question (live and batch send the same thing). */
export function checkerRequest(system: string, user: string): Record<string, unknown> {
  return { model: CHECKER_MODEL, instructions: system, input: `${user}\n\nReply in JSON.`, text: { format: { type: 'json_object' } }, max_output_tokens: 16000 };
}

export interface ResponsesReply { status?: string; output?: { type: string; content?: { text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number }; incomplete_details?: { reason?: string } }

/** The reply text, counting its tokens; throws on a cut-off or empty reply. */
export function replyText(d: ResponsesReply): string {
  usage.calls++; usage.input_tokens += d.usage?.input_tokens ?? 0; usage.output_tokens += d.usage?.output_tokens ?? 0;
  if (d.status === 'incomplete') throw new Error(`checker reply was cut off (${d.incomplete_details?.reason ?? 'unknown'})`);
  const text = d.output?.filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('') ?? '';
  if (!text.trim()) throw new Error('checker returned an empty reply');
  return text;
}

/** No credits or quota: waiting will not help. */
export const OUT_OF_CREDITS = /credit_balance_exhausted|insufficient_quota|billing_hard_limit/;
export const OUT_OF_CREDITS_MESSAGE = 'the checker\'s OpenAI account is out of credits; nothing was checked';

/** The real model call. Retries rate limits and server errors, then throws. */
export const askOpenAI: AskModel = async (system, user) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(checkerRequest(system, user)),
      signal: AbortSignal.timeout(240_000),
    }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }) as Response);
    if (res.ok) return replyText(await res.json() as ResponsesReply);
    const body = (await res.text()).replace(/\s+/g, ' ');
    if (OUT_OF_CREDITS.test(body)) throw new Error(OUT_OF_CREDITS_MESSAGE);
    const retriable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retriable || attempt >= 5) throw new Error(`checker call failed (HTTP ${res.status}): ${body.slice(0, 160)}`);
    await sleep(4000 * 2 ** attempt);
  }
};

function parse<T>(raw: string): T {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('checker reply was not JSON');
  return JSON.parse(m[0]) as T;
}

/** Asks and parses; an empty or unreadable reply is asked once more before it counts as a failure. */
async function askJSON<T>(ask: AskModel, system: string, user: string): Promise<T> {
  // Only an unreadable reply is asked again; a failed call already retried inside `ask`.
  const raw = await ask(system, user);
  try { return parse<T>(raw); } catch { return parse<T>(await ask(system, user)); }
}

/**
 * Runs a per-item check; items the checker skipped are asked again, once, on
 * their own, before they count as "the checker did not answer".
 */
async function answerAll<I extends { id: string }, A>(items: I[], call: (subset: I[]) => Promise<Map<string, A>>): Promise<Map<string, A>> {
  const got = await call(items);
  const missing = items.filter((i) => !got.has(i.id));
  if (missing.length) for (const [k, v] of await call(missing).catch(() => new Map<string, A>())) got.set(k, v);
  return got;
}
const byId = <A extends { id?: unknown }>(xs: A[] | undefined) => new Map((xs ?? []).filter((x) => x.id != null).map((x) => [String(x.id), x] as const));

const COMMON = `You are an independent fact checker for a research publication. You did not write this text.
Judge truth and clarity only. Never judge style, tone, word choice or voice. Interpretation, argument and rhetorical framing are allowed when they are not presented as established fact.
If you cannot tell, answer "unsure". Never guess. Reply in JSON only.`;

// ── 1. Does the source support the claim? Is the link the cited work? ──────

export interface ClaimInput {
  id: string; claim: string; passages: string[];
  /** When the sentence cites several sources mid-sentence: the words this source's marker is attached to. */
  part?: string | null;
}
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
2. For each claim: does the page text state it? "supported" only if the passages state every factual part of the claim (names, dates, numbers, who did what, causation). Quote the exact words that support it, copied character for character from the passages. If the support is in more than one place, give each piece as a separate quote; never join pieces into one. "not_supported" if the passages do not state it, state something different, or support only part of it. "unsure" if the passages are not enough to tell.
When a claim shows PART CITED TO THIS SOURCE, the sentence cites other sources for its other parts: judge only that part, using the sentence to understand it.
A claim may mix facts with the author's own reasoning: what the evidence does or does not show, what remains unknown, how to weigh it. The source must state the factual parts. The reasoning needs no source unless it slips in a new fact.
Return {"identity":"match|mismatch|unsure","identity_reason":"...","claims":[{"id":"...","verdict":"supported|not_supported|unsure","quotes":["exact words", "..."],"reason":"one short sentence"}]}`;

export async function checkSupport(ask: AskModel, src: SourceMeta, opening: string, claims: ClaimInput[], fullText: string): Promise<SupportResult> {
  const userFor = (claims: ClaimInput[]) => `CITED SOURCE [${src.n}]: ${src.title}${src.author ? ` by ${src.author}` : ''}${src.year ? ` (${src.year})` : ''}${src.page_or_section ? `, ${src.page_or_section}` : ''}

OPENING OF THE PAGE AT THE LINK:
"""${opening.slice(0, 1500)}"""

CLAIMS:
${claims.map((c) => `--- claim ${c.id}: ${c.claim}${c.part ? `\nPART CITED TO THIS SOURCE: ${c.part}` : ''}\nPASSAGES:\n${c.passages.length ? c.passages.map((p, i) => `(${i + 1}) """${p}"""`).join('\n') : '(no related passage found on the page)'}`).join('\n\n')}`;
  const user = userFor(claims);
  type Reply = { identity?: string; identity_reason?: string; claims?: { id?: string; verdict?: string; quote?: string; quotes?: string[]; reason?: string }[] };
  let first: Reply | null = null;
  const answers = await answerAll(claims, async (subset) => {
    const r = await askJSON<Reply>(ask, SUPPORT_SYSTEM, subset === claims ? user : userFor(subset));
    first ??= r;
    return byId(r.claims);
  });
  const r: Reply = first ?? {};
  const identity = r.identity === 'match' || r.identity === 'mismatch' ? r.identity : 'unsure';
  return {
    identity,
    identity_reason: r.identity_reason ?? '',
    claims: claims.map((c) => {
      const got = answers.get(c.id);
      if (!got) return { id: c.id, verdict: 'unsure' as const, reason: 'the checker did not answer for this claim, twice' };
      if (got.verdict === 'supported') {
        // Code confirms every quote is really in the source (bug F09: two passages joined into one quote).
        const quotes = [...(Array.isArray(got.quotes) ? got.quotes : []), ...(got.quote ? [got.quote] : [])].filter((q) => typeof q === 'string' && q.trim());
        if (!quotes.length || !quotes.every((q) => quoteFound(q, fullText))) return { id: c.id, verdict: 'unsure' as const, reason: 'the checker said supported but its quote is not in the source' };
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
Do not fail a short piece for something that follows plainly from the text or from common knowledge (for example, that ancient tablets are older than a modern author).
Return {"items":[{"id":"...","verdict":"matches|mismatch|overstated|unsure","reason":"one short sentence naming the exact words at fault"}]}`;

export async function checkPairs(ask: AskModel, pairs: PairInput[]): Promise<{ id: string; verdict: PairVerdict; reason: string }[]> {
  const got = await answerAll(pairs, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(ask, PAIRS_SYSTEM, subset.map((p) => `=== item ${p.id} (${p.kind})\nSHORT: ${p.short}\nTEXT: ${p.body}`).join('\n\n'))).items));
  return pairs.map((p) => {
    const a = got.get(p.id);
    const v = a?.verdict;
    return { id: p.id, verdict: v === 'matches' || v === 'mismatch' || v === 'overstated' ? v : 'unsure', reason: a?.reason ?? 'the checker did not answer for this item, twice' };
  });
}

// ── 3. Short versions vs the full report ─────────────────────────────────────

export interface VersionPiece { id: string; label: string; text: string }
export interface Conflict { id: string; short_quote: string; full_quote: string; reason: string; verified: boolean }

const VERSIONS_SYSTEM = `${COMMON}
You get the short versions of a report that readers see first (intro, overview explanations, quick brief, summary lists) and the full report. Find every place where a short version states a fact that the full report contradicts: a different number, date, name, place, or a claim the full report says is unproven or false.
Wording differences and omissions are fine. Only real contradictions count.
Read each short version as a whole. A short version may open with a hook: a popular belief, a common assumption or a provocative line that its own next sentences go on to correct or qualify ("Christianity has one Bible. Everyone knows what is in it. But for the first 250 years, nobody agreed."). A hook that the same short version corrects is not a contradiction. It counts only if the short version leaves the reader believing it.
For each, copy the exact words from the short version and the exact contradicting words from the full report.
Set "status" to "checked" if you compared everything, or "unsure" if you could not.
Return {"status":"checked|unsure","conflicts":[{"id":"<short piece id>","short_quote":"...","full_quote":"...","reason":"one short sentence"}]}`;

export async function checkVersions(ask: AskModel, pieces: VersionPiece[], full: string): Promise<{ status: 'checked' | 'unsure'; conflicts: Conflict[] }> {
  const user = `SHORT VERSIONS:\n${pieces.map((p) => `--- ${p.id} (${p.label}):\n${p.text}`).join('\n\n')}\n\nFULL REPORT:\n"""${full}"""`;
  type Reply = { status?: string; conflicts?: { id?: string; short_quote?: string; full_quote?: string; reason?: string }[] };
  let r = await askJSON<Reply>(ask, VERSIONS_SYSTEM, user);
  if (r.status !== 'checked') r = await askJSON<Reply>(ask, VERSIONS_SYSTEM, user); // unsure: ask once more
  const conflicts = (r.conflicts ?? []).map((c) => {
    const piece = pieces.find((p) => p.id === String(c.id));
    const verified = !!piece && quoteFound(c.short_quote ?? '', piece.text) && quoteFound(c.full_quote ?? '', full);
    return { id: String(c.id ?? ''), short_quote: c.short_quote ?? '', full_quote: c.full_quote ?? '', reason: c.reason ?? '', verified };
  });
  return { status: r.status === 'checked' ? 'checked' : 'unsure', conflicts };
}

// ── 4. Does the opening orient a new reader? ────────────────────────────────

const INTRO_SYSTEM = `${COMMON}
A new reader sees the title, the intro and the background section under it: the opening of the page. Judge the whole opening.
Fail an item only if a reader genuinely cannot work it out from the opening:
- what: what the subject is.
- who: the main people, groups or institutions involved.
- when: roughly when. A year, decade, century or era is enough, and a date inside a question still tells the reader when.
- why: why it matters. Stakes, a controversy or an open question the opening sets up is enough; it need not say "this matters".
- where: only if place matters to the subject. Set "needed" to false when the subject is not tied to a place.
For each item that is ok, quote the words that show it, copied from the opening.
Return {"what":{"ok":true|false,"quote":"..."},"who":{...},"when":{...},"why":{...},"where":{"needed":true|false,"ok":true|false,"quote":"..."}}`;

const INTRO_KEYS = ['what', 'who', 'when', 'where', 'why'] as const;

export async function checkIntro(ask: AskModel, title: string, intro: string, background?: string | null): Promise<{ missing: string[] }> {
  type Reply = Record<string, { ok?: boolean; quote?: string; needed?: boolean }>;
  const user = `TITLE: ${title}\n\nINTRO:\n${intro}${background?.trim() ? `\n\nBACKGROUND:\n${background}` : ''}`;
  let r = await askJSON<Reply>(ask, INTRO_SYSTEM, user);
  if (INTRO_KEYS.some((k) => !r[k])) r = await askJSON<Reply>(ask, INTRO_SYSTEM, user); // skipped an item: ask once more
  const text = `${title}\n${intro}\n${background ?? ''}`;
  const shown = (k: string) => r[k]?.ok === true && !!r[k]?.quote && quoteFound(r[k].quote!, text, 3);
  const missing = INTRO_KEYS.filter((k) => (k === 'where' && r.where?.needed === false ? false : !shown(k)));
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
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(ask, RELEVANCE_SYSTEM, `TOPIC: ${topic}\n\n${subset.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n')}`)).items));
  return items.map((i) => {
    const a = got.get(i.id);
    const v = a?.verdict;
    return { id: i.id, verdict: v === 'on_topic' || v === 'off_topic' ? v : 'unsure', reason: a?.reason ?? 'the checker did not answer for this item, twice' };
  });
}

// ── 6. Uncited sentences: fact or interpretation? ───────────────────────────

const UNCITED_SYSTEM = `${COMMON}
Each sentence below appears in a report without a citation. Only claims that matter need a citation, not every sentence. Classify it:
- "needs_citation": a specific claim a reader would rely on and could check: a particular name, date, number, place, event or quotation, what a named person or organisation did or said, what a document contains, or a scientific result. Any claim about what a living person did or said. Only if no nearby citation already covers it.
- "fine": a general summary or topic sentence that previews what cited sentences then show; framing, transitions or questions; the author's own reasoning, judgment or reading; widely known background; or a restatement of something cited nearby.
- "unsure".
Return {"items":[{"id":"...","kind":"needs_citation|fine|unsure"}]}`;

export async function classifyUncited(ask: AskModel, items: { id: string; sentence: string; context: string }[]): Promise<{ id: string; kind: 'fact' | 'interpretation' | 'unsure' }[]> {
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; kind?: string }[] }>(ask, UNCITED_SYSTEM, subset.map((i) => `=== ${i.id}\nSENTENCE: ${i.sentence}\nCONTEXT: ${i.context}`).join('\n\n'))).items));
  return items.map((i) => {
    const k = got.get(i.id)?.kind;
    return { id: i.id, kind: k === 'needs_citation' ? 'fact' : k === 'fine' ? 'interpretation' : 'unsure' };
  });
}
