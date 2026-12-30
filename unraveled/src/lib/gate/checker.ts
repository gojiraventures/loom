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
import { spend } from './budget';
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

export interface ResponsesReply { status?: string; output?: { type: string; content?: { text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number; output_tokens_details?: { reasoning_tokens?: number } }; incomplete_details?: { reason?: string } }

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
    // Hard limits, $3 a run and $15 a day (Mike, 27 Dec): refused before the call is made.
    const held = spend.reserve(system.length + user.length);
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(checkerRequest(system, user)),
      signal: AbortSignal.timeout(240_000),
    }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }) as Response);
    if (res.ok) { const d = await res.json() as ResponsesReply; spend.settle(held, d.usage); return replyText(d); }
    spend.settle(held);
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
 * Runs a per-item check. An item the checker skipped is asked again on its own, up to two more times
 * (Mike, 27 Dec); a failed call counts as no answer. One still unanswered is "not checked" (NOT_CHECKED):
 * it blocks, and is never reported as false.
 */
export const RETRIES_ALONE = 2;
export const NOT_CHECKED = `not checked: the checker gave no answer for this item when asked with the others and ${RETRIES_ALONE} more times on its own`;
async function answerAll<I extends { id: string }, A>(items: I[], call: (subset: I[]) => Promise<Map<string, A>>): Promise<Map<string, A>> {
  const got = await call(items);
  await Promise.all(items.filter((i) => !got.has(i.id)).map(async (item) => {
    for (let t = 0; t < RETRIES_ALONE && !got.has(item.id); t++) {
      const a = (await call([item]).catch(() => new Map<string, A>())).get(item.id);
      if (a !== undefined) got.set(item.id, a);
    }
  }));
  return got;
}
/**
 * Answers keyed by the item they are about. The checker sometimes names an item by the label shown
 * beside its id ("Intro" for "@overview_summary") or with the "item " prefix; such an answer is
 * matched to the one item with that label rather than dropped (found 26 Dec: contradictions lost).
 */
type Named = { id: string; label?: string; name?: string };
const byId = <A extends { id?: unknown }>(xs: A[] | undefined, items?: Named[]) => {
  const out = new Map<string, A>();
  for (const x of xs ?? []) {
    if (x.id == null) continue;
    let k = String(x.id).trim();
    if (items && !items.some((i) => i.id === k)) {
      const bare = k.replace(/^item\s+/i, '');
      const hit = items.filter((i) => i.id === bare || i.label === k || i.name === k || i.label === bare);
      if (hit.length === 1) k = hit[0].id;
    }
    out.set(k, x);
  }
  return out;
};

const COMMON = `You are an independent fact checker for a research publication. You did not write this text.
Judge truth and clarity only. Never judge style, tone, word choice or voice. Interpretation, argument and rhetorical framing are allowed when they are not presented as established fact.
If you cannot tell, answer "unsure". Never guess. Reply in JSON only.`;

// ── 1. Does the source support the claim? Is the link the cited work? ──────

export interface ClaimInput {
  id: string; claim: string; passages: string[];
  /** When the sentence cites several sources mid-sentence: the words this source's marker is attached to. */
  part?: string | null;
}
export interface SourceMeta { n: number; title: string; author?: string | null; year?: number | null; page_or_section?: string | null; abstract_only?: boolean }
export type SupportVerdict = 'supported' | 'contradicted' | 'not_supported' | 'unsure';
export interface SupportResult {
  identity: 'match' | 'mismatch' | 'unsure';
  identity_reason: string;
  /** For a supported claim, the quotes code found in the source. */
  claims: { id: string; verdict: SupportVerdict; reason: string; quotes?: string[] }[];
}

export const SUPPORT_SYSTEM = `${COMMON}
You get one cited source: its bibliographic details, the opening of the page found at its link, and for each claim the passages of that page most related to the claim. All page text was fetched from the link; nobody summarised it.
1. identity: is the page the cited work, or does it host or describe that exact work? "match", "mismatch" (a different work or subject, e.g. a music album when the citation is a Bible chapter), or "unsure".
2. For each claim: does the page text state it?
- "supported" only if the passages state every factual part of the claim (names, dates, numbers, who did what, causation). A fair paraphrase counts as stated, but never one that adds certainty, a cause, a number, a date or a name the passages do not state. Quote the exact words that support it, copied character for character from the passages. If the support is in more than one place, give each piece as a separate quote; never join pieces into one.
- "contradicted" if the passages state something different. Quote the exact conflicting words from the passages.
- "not_supported" if the passages do not cover the claim, or cover only part of it.
- "unsure" if the passages are not enough to tell.
Every verdict other than "supported" must either quote the conflicting words ("contradicted") or say the source does not cover the claim ("not_supported").
When a claim shows PART CITED TO THIS SOURCE, the sentence cites other sources for its other parts: judge only that part, using the sentence to understand it.
A claim may mix facts with the author's own reasoning: what the evidence does or does not show, what remains unknown, how to weigh it. The source must state the factual parts. The reasoning needs no source unless it slips in a new fact.
Return {"identity":"match|mismatch|unsure","identity_reason":"...","claims":[{"id":"...","verdict":"supported|contradicted|not_supported|unsure","quotes":["exact words", "..."],"reason":"one short sentence"}]}`;

export const IDENTITY_SYSTEM = `${COMMON}
You get one cited work's bibliographic details and passages from the page at its link: the OPENING of the page, and passages FOUND BY CODE where the page names the author, the year or the title. Is the page the cited work, or does it host that exact work (a copy, scan or transcription of it, or its abstract or publisher page)? "match", "mismatch" (a different work or subject), or "unsure".
A page that only cites, lists or reviews the work is not the work. If the passages show only that, answer mismatch or unsure.
Return {"identity":"match|mismatch|unsure","identity_reason":"one short sentence"}`;

/** The identity question asked again with better evidence (R94 3a): where the author, year and title appear. */
export async function checkIdentity(ask: AskModel, src: SourceMeta, opening: string, found: string[]): Promise<{ identity: SupportResult['identity']; identity_reason: string }> {
  const r = await askJSON<{ identity?: string; identity_reason?: string }>(ask, IDENTITY_SYSTEM, `CITED SOURCE [${src.n}]: ${src.title}${src.author ? ` by ${src.author}` : ''}${src.year ? ` (${src.year})` : ''}${src.page_or_section ? `, ${src.page_or_section}` : ''}

OPENING OF THE PAGE AT THE LINK:
"""${opening}"""

FOUND BY CODE (places where the page names the author, the year or the title; they may be a citation or a review, not the work):
${found.length ? found.map((p, i) => `(${i + 1}) """${p}"""`).join('\n') : '(none found)'}`);
  return { identity: r.identity === 'match' || r.identity === 'mismatch' ? r.identity : 'unsure', identity_reason: r.identity_reason ?? '' };
}

/** Added to a question that puts several sources together (R87 3): no conclusion none of them states. */
export const JOINT_NOTE = 'SEVERAL SOURCES, JUDGED TOGETHER. Each passage is labelled with its source. Every factual part of the claim must be stated by at least one of these sources, and any link, cause or conclusion that joins the parts must itself be stated in a source. Never count two sources as supporting a conclusion that neither of them states. Quote at least one passage from each source you rely on.\n\n';

export async function checkSupport(ask: AskModel, src: SourceMeta, opening: string, claims: ClaimInput[], fullText: string, joint = false): Promise<SupportResult> {
  const userFor = (claims: ClaimInput[]) => `${joint ? JOINT_NOTE : ''}${src.abstract_only ? 'ONLY THE ABSTRACT OF THIS WORK IS READABLE. If the abstract does not state a claim, answer "unsure", not "not_supported": the full text may state it.\n\n' : ''}CITED SOURCE [${src.n}]: ${src.title}${src.author ? ` by ${src.author}` : ''}${src.year ? ` (${src.year})` : ''}${src.page_or_section ? `, ${src.page_or_section}` : ''}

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
      if (!got) return { id: c.id, verdict: 'unsure' as const, reason: NOT_CHECKED };
      if (got.verdict === 'supported') {
        // Code confirms every quote is really in the source (bug F09: two passages joined into one quote).
        const quotes = [...(Array.isArray(got.quotes) ? got.quotes : []), ...(got.quote ? [got.quote] : [])].filter((q) => typeof q === 'string' && q.trim());
        // A piece under 12 characters ("Reid said.") can't be confirmed alone: it is ignored when it is in the source
        // and at least one longer quote is found (R108 2). Only short quotes, or any quote not in the source, fails.
        const counted = quotes.filter((q) => quoteFound(q, fullText));
        const shortInSource = (q: string) => !quoteFound(q, q) && quoteFound(q, fullText, 1);
        if (!counted.length || !quotes.every((q) => counted.includes(q) || shortInSource(q))) return { id: c.id, verdict: 'unsure' as const, reason: 'the checker said supported but its quote is not in the source' };
        return { id: c.id, verdict: 'supported' as const, reason: got.reason ?? '', quotes };
      }
      // Only the abstract was readable: absence there is "can't confirm", never "does not support" (bug BF19).
      if (src.abstract_only && got.verdict !== 'supported') return { id: c.id, verdict: 'unsure' as const, reason: 'only the abstract is readable, so we can\'t confirm this (not the same as unsupported)' };
      // "Contradicted" stands only with the conflicting words really in the source; otherwise it is "does not cover" (still a block, never a pass).
      if (got.verdict === 'contradicted') {
        const quotes = [...(Array.isArray(got.quotes) ? got.quotes : []), ...(got.quote ? [got.quote] : [])].filter((q) => typeof q === 'string' && q.trim());
        return quotes.some((q) => quoteFound(q, fullText))
          ? { id: c.id, verdict: 'contradicted' as const, reason: got.reason ?? '' }
          : { id: c.id, verdict: 'not_supported' as const, reason: `${got.reason ?? ''} (the conflicting words were not found in the source, so this counts as not covered)`.trim() };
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
A debate teaser summarises a whole side of the debate, and its facts are checked against the whole report separately. For a debate teaser, judge only whether it is about the same subject as its text: "matches" or "mismatch". Never call a teaser "overstated", or a mismatch because a fact is missing from this text.
An overview explanation sits under one finding and must explain that finding: judge it against its text like any other item.
Do not fail a short piece for something that follows plainly from the text or from common knowledge (for example, that ancient tablets are older than a modern author).
Leaving something out is not a mismatch, and equivalent forms match ("400 BCE" and "the fifth century BCE"). A short piece fails if it adds certainty, a cause, a number, a date or a name its text does not state.
Return {"items":[{"id":"...","verdict":"matches|mismatch|overstated|unsure","reason":"one short sentence naming the exact words at fault"}]}`;

export async function checkPairs(ask: AskModel, pairs: PairInput[]): Promise<{ id: string; verdict: PairVerdict; reason: string }[]> {
  const got = await answerAll(pairs, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(ask, PAIRS_SYSTEM, subset.map((p) => `=== item ${p.id} (${p.kind})\nSHORT: ${p.short}\nTEXT: ${p.body}`).join('\n\n'))).items, subset));
  return pairs.map((p) => {
    const a = got.get(p.id);
    const v = a?.verdict;
    return { id: p.id, verdict: v === 'matches' || v === 'mismatch' || v === 'overstated' ? v : 'unsure', reason: a?.reason ?? NOT_CHECKED };
  });
}

// ── 3. Short versions vs the full report ─────────────────────────────────────

export interface VersionPiece { id: string; label: string; text: string }
export interface Conflict { id: string; short_quote: string; full_quote: string; reason: string; verified: boolean }

const VERSIONS_SYSTEM = `${COMMON}
You get the short versions of a report that readers see first (intro, overview explanations, quick brief, summary lists) and the full report. Find every place where a short version states a fact that the full report contradicts: a different number, date, name, place, or a claim the full report says is unproven or false.
Wording differences and omissions are fine. Only real contradictions count.
A date can belong to different events: when something was described, written or published is not when it happened. "In 1857 he described being mauled" does not contradict "he was mauled in 1844".
Read each short version as a whole. A short version may open with a hook: a popular belief, a common assumption or a provocative line that its own next sentences go on to correct or qualify ("Christianity has one Bible. Everyone knows what is in it. But for the first 250 years, nobody agreed."). A hook that the same short version corrects is not a contradiction. It counts only if the short version leaves the reader believing it.
For each, copy the exact words from the short version and the exact contradicting words from the full report.
Set "status" to "checked" if you compared everything, or "unsure" if you could not.
Return {"status":"checked|unsure","conflicts":[{"id":"<short piece id>","short_quote":"...","full_quote":"...","reason":"one short sentence"}]}`;

// ── Cards and the audio script against the report (Mike, 27 Dec) ──────────
export interface ExtraItem { id: string; label: string; text: string }
export type ExtraVerdict = 'supported' | 'unsupported' | 'contradicts' | 'unsure';
const EXTRAS_SYSTEM = `${COMMON}
You get passages readers see beside a report (cards about people, places, institutions and works, and parts of the audio script) and the full report. For each passage, decide whether it states anything as fact that the report does not say, or that the report contradicts.
- "supported": everything it states as fact is stated by the report at the same strength, or is uncontroversial background that does not bear on the report's claims (a person's profession or lifetime, where a place is).
- "unsupported": it states a fact (a number, date, name, finding, discovery, confirmation or cause) that the report does not contain, or claims more certainty, scale, precision or intent than the report does. A claim the report presents as disputed, possible or proposed may not be stated as established.
- "contradicts": the report says something different.
- "unsure": cannot tell.
For "unsupported" or "contradicts", copy the exact words at fault from the passage.
Return {"items":[{"id":"...","verdict":"supported|unsupported|contradicts|unsure","quote":"exact words from the passage","reason":"one short sentence"}]}`;

export async function checkExtrasAgainstReport(ask: AskModel, items: ExtraItem[], full: string): Promise<{ id: string; verdict: ExtraVerdict; quote: string; reason: string }[]> {
  type A = { id?: string; verdict?: string; quote?: string; reason?: string };
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: A[] }>(ask, EXTRAS_SYSTEM, `PASSAGES:\n${subset.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n')}\n\nFULL REPORT:\n"""${full}"""`)).items, subset));
  return items.map((i) => {
    const a = got.get(i.id);
    if (!a) return { id: i.id, verdict: 'unsure' as const, quote: '', reason: NOT_CHECKED };
    const v = a.verdict === 'supported' || a.verdict === 'unsupported' || a.verdict === 'contradicts' ? a.verdict : 'unsure';
    return { id: i.id, verdict: v, quote: typeof a.quote === 'string' ? a.quote : '', reason: a.reason ?? '' };
  });
}

export async function checkVersions(ask: AskModel, pieces: VersionPiece[], full: string): Promise<{ status: 'checked' | 'unsure'; conflicts: Conflict[] }> {
  const user = `SHORT VERSIONS:\n${pieces.map((p) => `--- ${p.id} (${p.label}):\n${p.text}`).join('\n\n')}\n\nFULL REPORT:\n"""${full}"""`;
  type Reply = { status?: string; conflicts?: { id?: string; short_quote?: string; full_quote?: string; reason?: string }[] };
  let r = await askJSON<Reply>(ask, VERSIONS_SYSTEM, user);
  if (r.status !== 'checked') r = await askJSON<Reply>(ask, VERSIONS_SYSTEM, user); // unsure: ask once more
  const conflicts = (r.conflicts ?? []).map((c) => {
    // The checker may name the piece by its label; failing that, the piece that holds its quote.
    const named = String(c.id ?? '').trim();
    const piece = pieces.find((p) => p.id === named) ?? (pieces.filter((p) => p.label === named).length === 1 ? pieces.find((p) => p.label === named) : undefined)
      ?? (pieces.filter((p) => quoteFound(c.short_quote ?? '', p.text)).length === 1 ? pieces.find((p) => quoteFound(c.short_quote ?? '', p.text)) : undefined);
    const verified = !!piece && quoteFound(c.short_quote ?? '', piece.text) && quoteFound(c.full_quote ?? '', full);
    return { id: piece?.id ?? named, short_quote: c.short_quote ?? '', full_quote: c.full_quote ?? '', reason: c.reason ?? '', verified };
  });
  return { status: r.status === 'checked' ? 'checked' : 'unsure', conflicts };
}

// ── 4. Does the opening orient a new reader? ────────────────────────────────

const INTRO_SYSTEM = `${COMMON}
A new reader sees the title, the intro and the background section under it: the opening of the page. Judge the whole opening.
First list what the opening gives the reader, each item copied exactly from the opening:
- who: every named person, people, group or institution ("Plato", "the K'iche' Maya", "a Danish physician named Niels Finsen").
- when: every date, year, century, era or period ("in 1903", "the late 1800s", "medieval", "the 21st century").
- where: every named place, region or country ("Malta, Ireland, and Egypt").
Then judge:
- what: can a reader tell what the subject is? Quote the words.
- why: can a reader tell why it matters? Stakes, a controversy or an open question the opening sets up is enough. Quote the words.
- where_needed: does place matter to this subject? false when the subject is not tied to a place.
Return {"who":["..."],"when":["..."],"where":["..."],"where_needed":true|false,"what":{"ok":true|false,"quote":"..."},"why":{"ok":true|false,"quote":"..."}}`;

/** A year, decade, century or BCE/CE date in the opening is "when", whatever the checker says. */
const DATE_WORDS = /\b(?:1\d{3}|20\d{2})s?\b|\b\d{1,2}(?:st|nd|rd|th)[- ]century\b|\b\d+\s*(?:BCE|BC|CE|AD)\b|\b(?:BCE|AD)\s*\d+/i;

export interface IntroFound { who: string[]; when: string[]; where: string[] }

/**
 * The checker must list the who, when and where it found, copied from the
 * opening, before it can fail an intro (bugs BI01-BI03: Plato, Finsen and Malta
 * were named but missed). Code keeps only items really in the opening.
 */
export async function checkIntro(ask: AskModel, title: string, intro: string, background?: string | null): Promise<{ missing: string[]; found: IntroFound }> {
  type Item = { ok?: boolean; quote?: string };
  type Reply = { who?: unknown; when?: unknown; where?: unknown; where_needed?: boolean; what?: Item; why?: Item };
  const user = `TITLE: ${title}\n\nINTRO:\n${intro}${background?.trim() ? `\n\nBACKGROUND:\n${background}` : ''}`;
  const listed = (r: Reply) => Array.isArray(r.who) && Array.isArray(r.when) && Array.isArray(r.where) && !!r.what && !!r.why;
  let r = await askJSON<Reply>(ask, INTRO_SYSTEM, user);
  if (!listed(r)) r = await askJSON<Reply>(ask, INTRO_SYSTEM, user);
  if (!listed(r)) throw new Error('the checker did not list the who, when and where it found, so it cannot fail the intro');
  const text = `${title}\n${intro}\n${background ?? ''}`;
  const real = (xs: unknown) => (xs as unknown[]).filter((q): q is string => typeof q === 'string' && q.trim().length > 1 && quoteFound(q, text, 2));
  const found: IntroFound = { who: real(r.who), when: real(r.when), where: real(r.where) };
  if (!found.when.length) { const m = text.match(DATE_WORDS); if (m) found.when.push(m[0]); }
  const judged = (k: 'what' | 'why') => r[k]?.ok === true && !!r[k]?.quote && quoteFound(r[k]!.quote!, text, 3);
  const missing = [
    ...(judged('what') ? [] : ['what']), ...(found.who.length ? [] : ['who']), ...(found.when.length ? [] : ['when']),
    ...(r.where_needed === false || found.where.length ? [] : ['where']), ...(judged('why') ? [] : ['why']),
  ];
  return { missing, found };
}

// ── 4b. Dates and numbers across the whole report ──────────────────────────

const NUMBERS_SYSTEM = `${COMMON}
Check the dates and numbers in this report: the whole report, including the short versions readers see first.
Find:
1. Arithmetic or date errors: an interval, age, duration, total or "X before/after Y" that is wrong given dates the report gives or well-known dates ("1200 CE, eight centuries before Columbus" is wrong: Columbus sailed in 1492, about three centuries later).
2. The same quantity or date given differently in two places (16,000 pages in one place, 20,000 in another), when both refer to the same thing.
A date can belong to different events: when something was described, written or published is not when it happened. Different things may have different numbers. Approximate figures that agree ("about 1,000" and "1,034") are fine.
Two accounts the report attributes to different sources ("one researcher cites X; the official summary says Y") are reported evidence, not a disagreement. A situation that changed over time (Papal States until 1870, Italy after) is not a disagreement.
Copy the exact words for each issue; for a disagreement, also copy the other place's exact words.
Set "status" to "checked" if you went through the whole report, or "unsure".
Return {"status":"checked|unsure","issues":[{"quote":"...","other_quote":"...","reason":"one short sentence"}]}`;

export interface NumberIssue { quote: string; other_quote: string | null; reason: string; verified: boolean }

export async function checkNumbers(ask: AskModel, report: string): Promise<{ status: 'checked' | 'unsure'; issues: NumberIssue[] }> {
  type Reply = { status?: string; issues?: { quote?: string; other_quote?: string; reason?: string }[] };
  let r = await askJSON<Reply>(ask, NUMBERS_SYSTEM, report);
  if (r.status !== 'checked') r = await askJSON<Reply>(ask, NUMBERS_SYSTEM, report);
  const issues = (r.issues ?? []).filter((i) => i.quote).map((i) => ({
    quote: i.quote!, other_quote: i.other_quote?.trim() ? i.other_quote : null, reason: i.reason ?? '',
    verified: quoteFound(i.quote!, report) && (!i.other_quote?.trim() || quoteFound(i.other_quote, report)),
  }));
  return { status: r.status === 'checked' ? 'checked' : 'unsure', issues };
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
    byId((await askJSON<{ items?: { id?: string; verdict?: string; reason?: string }[] }>(ask, RELEVANCE_SYSTEM, `TOPIC: ${topic}\n\n${subset.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n')}`)).items, subset));
  return items.map((i) => {
    const a = got.get(i.id);
    const v = a?.verdict;
    return { id: i.id, verdict: v === 'on_topic' || v === 'off_topic' ? v : 'unsure', reason: a?.reason ?? NOT_CHECKED };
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

// ── 7. Culture entries: core to the topic, or filler? ───────────────────────

const CORE_SYSTEM = `${COMMON}
A report has a topic and a list of entries shown to readers under "How cultures describe it". For each entry decide:
- "not_a_culture": it is not a people, religion or cultural tradition: an academic field ("Psychiatric history", "NLP"), a kind of source ("journalistic"), a movement of modern commentators, or a generic label ("Global").
- "core": a real culture or tradition that the topic is about, or that the report's own argument rests on (named in the title or driving question, or one of the main cases the report examines). A reader would notice it missing.
- "filler": a real culture or tradition added as a loose parallel; the report's argument does not depend on it.
Judge relevance to this topic only, not whether the entry is accurate.
Return {"items":[{"id":"...","kind":"core|filler|not_a_culture","reason":"one short sentence"}]}`;

export type CultureKind = 'core' | 'filler' | 'not_a_culture' | 'unsure';
export async function classifyCultures(ask: AskModel, topic: string, items: { id: string; name: string; text: string }[]): Promise<{ id: string; kind: CultureKind; reason: string }[]> {
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; kind?: string; reason?: string }[] }>(ask, CORE_SYSTEM, `TOPIC: ${topic}\n\n${subset.map((i) => `=== ${i.id} (${i.name}):\n${i.text}`).join('\n\n')}`)).items, subset));
  return items.map((i) => {
    const a = got.get(i.id);
    return { id: i.id, kind: a?.kind === 'core' || a?.kind === 'filler' || a?.kind === 'not_a_culture' ? a.kind : 'unsure', reason: a?.reason ?? NOT_CHECKED };
  });
}

// ── 8. Broken grammar: every sentence read (Mike, 25 Dec) ───────────────────

const GRAMMAR_SYSTEM = `${COMMON}
Read every sentence of each text below. Report only sentences that are broken, where a reader cannot tell what is meant:
- a missing subject or verb ("where earlier theologians blamed the Fall, increasingly had to address, a shift…");
- a clause that is cut off or dangles with nothing to attach to ("…of the escape reflex, for days while wasp larvae consume it");
- two pieces of text spliced together, a phrase repeated next to itself, or a sentence that restarts in the middle;
- punctuation that breaks the sentence (".;", ".:", ",,", a full stop in the middle of a clause).
Do not report style, tone, long sentences, word choice, or grammar a careful reader would accept. Citation markers like [3] are normal.
For each broken sentence copy the exact words that are broken (a short exact quote from the text), say what is wrong in one short sentence, and give the smallest fix that only deletes words or fixes punctuation, adding at most two connecting words and never a new fact, name, date or number.
Set "status" to "checked" for an item only when you read all of it.
Return {"items":[{"id":"...","status":"checked|unsure","broken":[{"quote":"...","reason":"...","fix":"..."}]}]}`;

export interface GrammarIssue { id: string; quote: string; reason: string; fix: string; verified: boolean }
export async function checkGrammar(ask: AskModel, items: { id: string; label: string; text: string }[]): Promise<{ id: string; status: 'checked' | 'unsure'; issues: GrammarIssue[] }[]> {
  type A = { id?: string; status?: string; broken?: { quote?: string; reason?: string; fix?: string }[] };
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: A[] }>(ask, GRAMMAR_SYSTEM, subset.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n'))).items, subset));
  return items.map((i) => {
    const a = got.get(i.id);
    const issues = (a?.broken ?? []).filter((b) => b.quote?.trim()).map((b) => ({ id: i.id, quote: b.quote!, reason: b.reason ?? '', fix: b.fix ?? '', verified: quoteFound(b.quote!, i.text) }));
    return { id: i.id, status: a?.status === 'checked' ? 'checked' as const : 'unsure' as const, issues };
  });
}

// ── 9. A removed claim coming back in new words (Mike, 26 Dec) ──────────────

const REMOVED_SYSTEM = `${COMMON}
Some claims were removed from a publication because they were false. Below is that list, then texts that are about to be published.
For each text, say whether it states any removed claim again, in any wording: a paraphrase, a softer or stronger version, the same fact with different numbers rounded, or the claim split across sentences. Mentioning the subject is not enough; it must assert what the removed claim asserted. Saying the claim is false, disputed or unproven is not restating it.
Copy the exact words from the text that restate it and say which removed claim.
Return {"items":[{"id":"...","restates":[{"quote":"...","removed":"<number of the removed claim>"}]}]}`;

export interface RemovedHit { id: string; quote: string; removed: string; verified: boolean }
export async function checkRemovedClaims(ask: AskModel, removed: string[], items: { id: string; label: string; text: string }[]): Promise<RemovedHit[]> {
  if (!removed.length || !items.length) return [];
  const list = removed.map((r, i) => `${i + 1}. ${r}`).join('\n');
  const got = await answerAll(items, async (subset) =>
    byId((await askJSON<{ items?: { id?: string; restates?: { quote?: string; removed?: string }[] }[] }>(ask, REMOVED_SYSTEM,
      `REMOVED CLAIMS:\n${list}\n\nTEXTS:\n${subset.map((i) => `=== ${i.id} (${i.label}):\n${i.text}`).join('\n\n')}`)).items, subset));
  // A text the checker gave no answer for, after asking it alone twice more, was not checked: never a pass.
  const unanswered = items.filter((i) => !got.has(i.id));
  if (unanswered.length) throw new Error(`not checked: the checker gave no answer for ${unanswered.length} text(s), also when asked on their own: ${unanswered.slice(0, 3).map((i) => i.label).join(', ')}`);
  const out: RemovedHit[] = [];
  for (const i of items) for (const h of got.get(i.id)?.restates ?? []) {
    if (!h.quote?.trim()) continue;
    const n = Number(h.removed);
    out.push({ id: i.id, quote: h.quote, removed: removed[n - 1] ?? String(h.removed), verified: quoteFound(h.quote, i.text) });
  }
  return out;
}

// ── What a change does to the rest of the page (Mike, 26 Dec) ───────────────
// Always asked fresh. A change blocks if its new text contradicts anything else readers see
// (headings, pull quotes, quick brief, summaries, cards, audio), or if untouched text still refers to
// something the change removed.

export interface ChangedPiece { id: string; label: string; before: string | null; after: string | null; why?: string }
export interface ChangeConflict { kind: 'contradiction' | 'dangling'; id: string; where: string; changed_quote: string; other_quote: string; reason: string; verified: boolean }

const CHANGE_SYSTEM = `${COMMON}
A page is about to change. You get the CHANGED pieces (what they said BEFORE and what they say AFTER; AFTER "(removed)" means the piece is gone) and the rest of the PAGE exactly as readers will see it after the change, including card text and the audio script.
Find two kinds of problem:
1. "contradiction": a changed piece's AFTER text contradicts anything else on the PAGE: a different fact, number, date or name, or a claim the page elsewhere says is unproven, disputed or false. Wording differences and added caution are not contradictions.
2. "dangling": text elsewhere on the PAGE that still refers to or relies on something the change removed (a claim, name, number or finding in BEFORE that is no longer in AFTER), so it now points at nothing; or that repeats a claim the change withdrew as wrong. A piece marked WHY REMOVED as hidden for being misplaced (not false) withdraws nothing: other text repeating its claims is not "dangling", only text that refers to the removed piece itself is.
For each, copy the exact words from the changed piece (or from BEFORE, for "dangling") and the exact words from the PAGE.
Set "status" to "checked" only if you compared every changed piece with the whole page.
Return {"status":"checked|unsure","problems":[{"kind":"contradiction|dangling","id":"<changed piece id>","changed_quote":"...","other_quote":"...","where":"<page section label>","reason":"one short sentence"}]}`;

export async function checkChangeConflicts(ask: AskModel, changed: ChangedPiece[], page: { label: string; text: string }[]): Promise<{ status: 'checked' | 'unsure'; problems: ChangeConflict[] }> {
  if (!changed.length) return { status: 'checked', problems: [] };
  const pageText = page.map((p) => `[${p.label}]\n${p.text}`).join('\n\n');
  const user = `CHANGED:\n${changed.map((c) => `--- ${c.id} (${c.label})\nBEFORE: ${c.before ?? '(new)'}\nAFTER: ${c.after ?? '(removed)'}${c.why ? `\nWHY REMOVED: ${c.why}` : ''}`).join('\n\n')}\n\nPAGE AFTER THE CHANGE:\n"""${pageText}"""`;
  type Reply = { status?: string; problems?: { kind?: string; id?: string; changed_quote?: string; other_quote?: string; where?: string; reason?: string }[] };
  let r = await askJSON<Reply>(ask, CHANGE_SYSTEM, user);
  if (r.status !== 'checked') r = await askJSON<Reply>(ask, CHANGE_SYSTEM, user);
  const problems = (r.problems ?? []).map((p) => {
    const named = String(p.id ?? '').trim();
    const piece = changed.find((c) => c.id === named) ?? changed.find((c) => c.label === named)
      ?? changed.find((c) => quoteFound(p.changed_quote ?? '', `${c.after ?? ''} ${c.before ?? ''}`));
    const kind = p.kind === 'dangling' ? 'dangling' as const : 'contradiction' as const;
    const changedText = kind === 'dangling' ? piece?.before ?? '' : piece?.after ?? '';
    const verified = !!piece && quoteFound(p.changed_quote ?? '', changedText) && quoteFound(p.other_quote ?? '', pageText);
    return { kind, id: piece?.id ?? named, where: p.where ?? '', changed_quote: p.changed_quote ?? '', other_quote: p.other_quote ?? '', reason: p.reason ?? '', verified };
  });
  return { status: r.status === 'checked' ? 'checked' : 'unsure', problems };
}
