/**
 * Social content generation — the shared core (v4).
 *
 * Reads a topic's synthesized_output and produces a focused week of X / IG / FB
 * content. Both the admin route and the Muse connector call this exact path.
 *
 * v4 structure (from Muse's Enoch acceptance test):
 *   - A pull-weighted FACTS pass first: facts are tagged by audience pull
 *     (beings, events, places, numbers, date-collisions outrank transmission /
 *     reception history) and one is chosen as the DOOR fact. Day 0 must open on
 *     the door, not on canon history. An optional lead_fact hint lets the caller
 *     (Muse) say which angle to lead with.
 *   - Generation then runs PER PLATFORM IN PARALLEL (X / IG / FB), each call
 *     smaller and faster than the old monolith, so the pack reliably hits 14-16
 *     pieces across days 0-6 without flirting with the 300s function cap.
 *   - Deterministic enforcement: the headline is the carousel cover / static
 *     on-screen text and the first line of FB/IG copy; myth-framing hashtags are
 *     stripped; carousels capped at 7 slides; new formats (reel, data_viz,
 *     person/institution card) carry video_beats / data_points / entities.
 *   - The job result reports a short pack instead of silently returning one.
 *
 * Returns a structured outcome; callers map it to their own HTTP response.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SOCIAL_MODEL, responseText } from '@/lib/social/claude';
import type { SynthesizedOutput } from '@/lib/research/types';
import { engagementScore, type Engagement } from '@/lib/social/published-posts';
import { dedupePieces, repetitionReport, type Fact, type RepetitionReport } from '@/lib/social/repetition';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface GenerateOptions {
  /** Muse's angle hint: the fact/angle to lead Day 0 with. The generator keeps
   *  full control of copy; this only biases door-fact selection. */
  leadFact?: string;
}

export type GenerateOutcome =
  | {
      ok: true;
      topic: string;
      pieces_generated: number;
      by_platform: { x: number; instagram: number; facebook: number };
      piece_ids: string[];
      facts: number;
      door_fact: string | null;
      /** A platform leg failed even after one retry; the pack is incomplete and
       *  the caller should rerun. The good pieces are still inserted as drafts. */
      partial: boolean;
      notes: string[];
      repetition_report: RepetitionReport;
    }
  | { ok: false; status: number; error: string; raw?: string };

const SYSTEM_BASE = `You are the content strategist for UnraveledTruth, a research publication that examines cross-cultural convergence patterns in mythology, archaeology, and ancient history with genuine scholarly rigor.

Brand voice rules for ALL content:
- Never: "mind-blowing", "shocking", "what they don't want you to know", "ancient wisdom", "let's dive in", "buckle up", "thread time", "you won't believe".
- Never treat the advocate position as the right answer; the brand's power is holding the tension.
- Always specific names, dates, places, texts over vague generalities; keep uncertainty where the research shows it; treat every tradition with respect and analytical distance.
- NEVER use "myth" to mean "false", and never use myth-framing hashtags (no #Mythology, #Myth, #Myths, #Legend, #Folklore). They invite the wrong shelf.
- PUNCTUATION: NO en dashes or em dashes anywhere. Hyphens sparingly.
- NO MACHINERY LANGUAGE in public copy EVER: no score, no number-out-of-100, no "agents", "pipeline", "swarm", "convergence score", no internal process. Write the finding, never the machinery.

AUDIENCE: fans of unexplained history, 45+, who read, save, and comment. They arrive for the strange beings, events, places, and forbidden knowledge. The scholarship is the differentiator; the strange thing is the DOOR. Lead with the door, build trust with the history in the middle of the week.

HEADLINE KIT per piece: a scroll-stopper "headline" (<= 12 words, TRUE, specific, no hype, defensible from the article), a "supporting_line", a "share_trigger" (the tension that makes someone share), and a "click_promise" (what the reader gains, honest).

MAGAZINE WRITER voice (IG captions, FB posts): senior-editor register (Aeon, Nautilus, The Atlantic), varied rhythm, direct about what's known and not.
SOCIAL WRITER voice (X): same substance, higher compression, each post independently interesting, 0-2 hashtags.

Return ONLY valid JSON, no markdown fences, no commentary.`;

/** Our own best-performing recent posts, so the writer learns hook/format style. */
async function pastPerformanceBlock(supabase: SupabaseClient): Promise<string> {
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const { data: posts } = await supabase
    .from('social_published_posts')
    .select('platform, content_piece_id, metrics')
    .gte('published_at', since)
    .not('metrics', 'eq', '{}');
  const scored = (posts ?? [])
    .map((p) => ({ ...p, score: engagementScore((p.metrics ?? {}) as Partial<Engagement>) }))
    .filter((p) => p.score > 0);
  if (scored.length < 5) return '';

  const top = scored.sort((a, b) => b.score - a.score).slice(0, 6);
  const { data: pieces } = await supabase
    .from('social_content_pieces')
    .select('id, content_type, text_content')
    .in('id', top.map((p) => p.content_piece_id));
  const byId = new Map((pieces ?? []).map((p) => [p.id, p]));
  const lines = top
    .map((p) => {
      const piece = byId.get(p.content_piece_id);
      if (!piece?.text_content) return null;
      const m = p.metrics as Partial<Engagement>;
      const text = piece.text_content.replace(/https?:\/\/\S+/g, '').trim().slice(0, 200);
      return `- [${p.platform} · ${piece.content_type}] ${m.likes ?? 0}L ${m.reposts ?? 0}R ${m.bookmarks ?? 0}S — "${text}"`;
    })
    .filter(Boolean);
  if (lines.length === 0) return '';
  return `\n\nOUR BEST-PERFORMING RECENT POSTS (learn hook/format only; never copy wording or carry claims):\n${lines.join('\n')}`;
}

// ── Facts pass ────────────────────────────────────────────────────────────────

interface PullFact extends Fact {
  pull?: string;
  rank?: number;
}

function articleContext(output: SynthesizedOutput): string {
  const surprises = (output.jaw_drop_layers ?? []).slice(0, 6);
  const voices = Object.entries(output.how_cultures_describe ?? {}).slice(0, 6);
  const openQs = (output.open_questions ?? []).slice(0, 6);
  return `ARTICLE: ${output.title}
Subtitle: ${output.subtitle ?? ''}
Traditions: ${(output.traditions_analyzed ?? []).join(', ')}

EXECUTIVE SUMMARY:
${(output.executive_summary ?? '').slice(0, 900)}

TOP FINDINGS:
${surprises.map((s, i) => `[${i + 1}] ${s.title}: ${(s.content ?? '').slice(0, 300)}\nPullquote: "${s.evidence_hook ?? ''}"`).join('\n\n')}

ADVOCATE CASE: ${(output.advocate_case ?? '').slice(0, 600)}
SKEPTIC CASE: ${(output.skeptic_case ?? '').slice(0, 600)}

TRADITION VOICES:
${voices.map(([t, d]) => `${t}: ${(d ?? '').slice(0, 200)}`).join('\n')}

OPEN QUESTIONS:
${openQs.map((q, i) => `${i + 1}. ${q}`).join('\n')}`;
}

async function extractFacts(
  output: SynthesizedOutput,
  leadFact?: string,
): Promise<{ facts: PullFact[]; doorFactId: string }> {
  const leadLine = leadFact
    ? `\nThe caller wants the pack to LEAD with this angle: "${leadFact}". Choose the door fact that best matches it (or the closest high-pull fact).`
    : '';
  const prompt = `${articleContext(output)}

Extract 8 to 10 KEY FACTS. For each, classify its audience pull:
- high pull: "being" (a named figure/creature), "event", "place", "number", "date_collision"
- low pull: "transmission" (how a text moved/was copied), "reception" (who accepted/rejected it)
Pick the single DOOR fact: the highest-pull, most arresting TRUE fact a newcomer would stop for. Prefer beings/events/places/numbers over reception history.${leadLine}

Return JSON: { "facts": [ { "id": "f1", "text": "one canonical sentence", "pull": "being|event|place|number|date_collision|transmission|reception", "rank": 1 } ], "door_fact_id": "fN" }`;

  const message = await anthropic.messages.stream({
    model: SOCIAL_MODEL,
    max_tokens: 6000,
    output_config: { effort: 'low' },
    system: [{ type: 'text', text: SYSTEM_BASE, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: prompt }],
  }).finalMessage();
  const parsed = safeJson(responseText(message)) as { facts?: PullFact[]; door_fact_id?: string } | null;
  const facts = Array.isArray(parsed?.facts) ? parsed!.facts : [];
  const doorFactId = parsed?.door_fact_id && facts.some((f) => f.id === parsed.door_fact_id)
    ? parsed.door_fact_id
    : (facts[0]?.id ?? 'f1');
  return { facts, doorFactId };
}

// ── Per-platform generation (run in parallel) ──────────────────────────────────

interface PlatformCtx {
  output: SynthesizedOutput;
  url: string;
  close: string;
  xBodyBudget: number;
  factsJson: string;
  doorFactId: string;
  /** Facts assigned to each platform so the per-leg legs don't all spend the same
   *  facts (the parallel legs can't see each other's usage). Door fact is shared
   *  for Day 0 only. */
  factAllocation: Record<'x' | 'instagram' | 'facebook', string[]>;
  numericFactIds: string[]; // facts tagged number / date_collision — data_viz is required when non-empty
  pastPerformance: string;
}

const COMMON_FIELDS = `Every piece object MUST include: "content_type", "voice_profile", "day_offset", "sort_order", "text_content", "fact_ids" (ids used), "hook_fact_id" (the one fact the opening line is built on; unique per piece), "hashtags" (platform-appropriate; NEVER myth tags), "alt_text" (one plain sentence describing the intended image, no claims), "headline" (SENTENCE CASE, not Title Case), "supporting_line", "share_trigger", "click_promise", and "entities" (named people/institutions it mentions, as {name, role, significance}; [] if none).
NESTING: put multi-part on-screen content in a "supplementary" object on the piece, NEVER crammed into text_content — carousels: "supplementary":{"slides":[{header, body, alt}]}; threads: "supplementary":{"posts":[...]}; quote cards: "supplementary":{"caption":"..."}.`;

function buildPlatformPrompt(platform: 'x' | 'instagram' | 'facebook', ctx: PlatformCtx): string {
  const leg = ctx.factAllocation[platform] ?? [];
  const head = `${articleContext(ctx.output)}

KEY FACTS (full list for reference):
${ctx.factsJson}
DOOR FACT id: ${ctx.doorFactId} — Day 0 pieces MUST open on the door fact (the ONE shared fact across platforms).
YOUR FACTS for every NON-Day-0 piece on this platform: ${leg.length ? leg.join(', ') : '(none reserved; use any non-door fact sparingly)'}. Build your non-launch pieces from THESE fact ids only; do not lean on facts reserved to other platforms, and use each at most twice.
ARTICLE URL: ${ctx.url}

${COMMON_FIELDS}
Headlines: SENTENCE CASE always (capitalize only the first word and proper nouns; never Title Case). The headline is the cover slide 1 header and the literal first line of the caption/post. ${ctx.pastPerformance}`;

  if (platform === 'x') {
    return `${head}

Produce X/Twitter pieces as JSON { "pieces": [ ... ] } with EXACTLY these 4, each body (plus "\\n\\n${ctx.url}" where noted) <= 280 chars:
1. content_type "launch_thread", day_offset 0, sort_order 0, voice "social_writer". Opens on the DOOR fact. supplementary.posts = 8-10 posts, each <= 260 chars; the second-to-last holds Advocate in one line and Skeptic in one line; the FINAL post is exactly: ${ctx.close}
2. content_type "standalone_surprise", day_offset 1, sort_order 1, voice "social_writer". One documented surprise; text_content ends with "\\n\\n${ctx.url}".
3. content_type "debate_post", day_offset 3, sort_order 3, voice "social_writer". Advocate line / Skeptic line / open question; ends with "\\n\\n${ctx.url}".
4. content_type "open_question", day_offset 6, sort_order 6, voice "social_writer". One genuine unresolved question with real tension (this closes the week); ends with "\\n\\n${ctx.url}".
Return ONLY the JSON.`;
  }

  if (platform === 'instagram') {
    return `${head}

Produce Instagram pieces as JSON { "pieces": [ ... ] }. Carousels MUST include "supplementary":{"slides":[...]} with 7 slides MAX; each slide is {header, body (<=30 words), alt}; slide 1 header = the headline (sentence case), slide 1 is the hook fact, the last slide is the open question. The caption is "text_content": it OPENS with the headline as its literal first line, is 150-300 words, ends with 3-5 hashtags then "Link in bio.". Produce EXACTLY these (omit data_viz only if there are no numeric facts):
1. "primary_findings_carousel", day 0, sort 0, "magazine_writer". Opens on the DOOR fact.
2. "reel_script", day 1, sort 1, "social_writer". A 30-60s vertical reel. Include "video_beats": 6-10 beats, each { "on_screen_text": "<=140 chars, verbatim from your copy", "voiceover": "optional mood line, no new claims" }; beat 1 is the hook. text_content = the caption (100-200 words + 3-5 hashtags + "Link in bio.").
3. "tradition_voices_carousel", day 2, sort 2, "magazine_writer". Make each tradition's connection to the topic explicit.
4. "advocate_skeptic_carousel", day 3, sort 3, "magazine_writer". Present both at full strength, no winner.
5. "data_viz", day 4, sort 4, "magazine_writer" — ${ctx.numericFactIds.length ? `REQUIRED: numeric/date facts exist (${ctx.numericFactIds.join(', ')}); you MUST produce this piece.` : 'ONLY if numeric/date facts exist.'} Include "data_points": [{ "label", "value", "unit", "date", "source_note" }] (numbers Muse may print, nothing else). text_content = caption explaining what the chart shows and what it does NOT prove.
6. "quote_card", day 5, sort 5, "magazine_writer". text_content = the pullquote (<=30 words, the on-screen words; make it the headline). "supplementary":{"caption": "<FULL caption, 80-150 words, opening with the headline, ending with 3-5 hashtags and \\"Link in bio.\\">"}. The caption is REQUIRED and must be full length, not just the headline.
Return ONLY the JSON.`;
  }

  return `${head}

Produce Facebook pieces as JSON { "pieces": [ ... ] }. No hashtags on Facebook (hashtags: []). Every post (text_content) OPENS with the headline as its literal first line. Produce EXACTLY these (omit the card only if no named person/institution exists):
1. "summary_post", day 0, sort 0, "magazine_writer". 300-450 words, opens on the DOOR fact, article URL at the end (${ctx.url}), final line an open question.
2. "discussion_prompt", day 2, sort 1, "magazine_writer". 150-250 words, one tension, one direct question to readers.
3. "person_card" (or "institution_card" if the key figure is an institution), day 4, sort 2, "magazine_writer". Feature ONE named person/institution; "entities" MUST contain it with a one-line significance. text_content = an 80-150 word caption. (This renders as a typographic card; do not imply a photo of a real person.)
4. "discussion_prompt", day 5, sort 3, "magazine_writer". A second, different tension and question.
Return ONLY the JSON.`;
}

interface RawPiece {
  content_type: string;
  voice_profile?: string;
  day_offset?: number;
  sort_order?: number;
  text_content: string;
  supplementary?: Record<string, unknown>;
  fact_ids?: string[];
  hook_fact_id?: string;
  hashtags?: string[];
  alt_text?: string;
  headline?: string;
  supporting_line?: string;
  share_trigger?: string;
  click_promise?: string;
  entities?: { name?: string; role?: string; significance?: string }[];
  data_points?: Record<string, unknown>[];
  video_beats?: { on_screen_text?: string; voiceover?: string }[];
  // Defensive: the model sometimes puts these at top level instead of under
  // supplementary; normalize lifts them in either case.
  slides?: { header?: string; body?: string; alt?: string }[];
  posts?: string[];
  caption?: string;
}

/** Instagram is the heaviest leg (3 carousels + reel + data_viz + quote) and must
 *  not truncate — that was the v4 Enoch failure. Budgets leave room for thinking. */
function platformMaxTokens(platform: 'x' | 'instagram' | 'facebook'): number {
  return platform === 'instagram' ? 32000 : platform === 'x' ? 16000 : 14000;
}

async function runPlatform(
  platform: 'x' | 'instagram' | 'facebook',
  ctx: PlatformCtx,
  bump = 0,
): Promise<{ pieces: RawPiece[]; error?: string }> {
  try {
    // Must stream: a large max_tokens trips the SDK's non-streaming 10-minute
    // guard (that was the v5 Instagram failure, a deterministic rejection).
    const message = await anthropic.messages.stream({
      model: SOCIAL_MODEL,
      max_tokens: platformMaxTokens(platform) + bump,
      output_config: { effort: 'medium' },
      system: [{ type: 'text', text: SYSTEM_BASE, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: buildPlatformPrompt(platform, ctx) }],
    }).finalMessage();
    const parsed = safeJson(responseText(message)) as { pieces?: RawPiece[] } | null;
    const pieces = Array.isArray(parsed?.pieces) ? parsed!.pieces : [];
    // Capture WHY a leg came back empty (truncation shows as stop_reason=max_tokens)
    // so the job result is self-tracing instead of a silent zero.
    if (pieces.length === 0) return { pieces: [], error: `no parseable pieces (stop_reason=${message.stop_reason})` };
    return { pieces };
  } catch (err) {
    return { pieces: [], error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Sentence-case headlines (house voice; never Title Case) ────────────────────

const SENTENCE_START_COMMON = new Set([
  'the', 'a', 'an', 'and', 'but', 'or', 'nor', 'for', 'in', 'on', 'at', 'by', 'to', 'of', 'as',
  'if', 'so', 'is', 'are', 'was', 'were', 'it', 'this', 'that', 'these', 'those', 'when', 'where',
  'how', 'why', 'what', 'who', 'they', 'we', 'our', 'you', 'your', 'his', 'her', 'its', 'not', 'no',
  'from', 'with', 'into', 'over', 'about', 'two', 'one', 'every', 'count', 'set', 'both', 'around',
  'yet', 'still', 'here', 'there', 'some', 'most', 'many', 'few', 'their',
]);

/** Proper nouns drawn from the article's PROSE (sentence-case), so headline
 *  sentence-casing keeps real names capitalized (Enoch, Azazel, Mount Hermon). */
function collectProperNouns(output: SynthesizedOutput): Set<string> {
  const text = [
    output.title, output.subtitle, output.executive_summary, output.advocate_case, output.skeptic_case,
    ...(output.jaw_drop_layers ?? []).flatMap((l) => [l.title, l.content, l.evidence_hook]),
    ...(output.traditions_analyzed ?? []),
    ...Object.values(output.how_cultures_describe ?? {}),
    ...(output.open_questions ?? []),
  ].filter(Boolean).join(' ');
  const set = new Set<string>();
  for (const m of text.matchAll(/\b([A-Z][a-zA-Z'’]+)\b/g)) {
    const lower = m[1].toLowerCase();
    if (!SENTENCE_START_COMMON.has(lower)) set.add(lower);
  }
  return set;
}

/** Convert a Title Case headline to sentence case, preserving proper nouns and
 *  acronyms and re-capitalizing after sentence breaks. No-op if already sentence
 *  case. */
export function toSentenceCase(headline: string, proper: Set<string>): string {
  if (!headline) return headline;
  // Runs on every headline (not just obvious Title Case) so stray mid-sentence
  // caps like "who Taught humans" get fixed; proper nouns and acronyms are kept.
  let atSentenceStart = true;
  return headline.split(/(\s+)/).map((tok) => {
    if (!/\S/.test(tok)) return tok; // whitespace: does not change sentence state
    const bare = tok.replace(/[^a-zA-Z0-9'’]/g, '');
    const endsSentence = /[.!?]["'’)]*$/.test(tok);
    const start = atSentenceStart;
    atSentenceStart = endsSentence;
    if (!/[a-zA-Z]/.test(tok)) return tok; // number / punctuation-only token
    if (bare === 'I') return tok;                           // standalone pronoun
    const isAcronym = /^[A-Z0-9]{2,}$/.test(bare);
    const isProper = proper.has(bare.toLowerCase());
    if (isAcronym || isProper) return tok;
    if (start) return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
    return tok.toLowerCase();
  }).join('');
}

// ── Deterministic normalization + enforcement ──────────────────────────────────

interface DbPiece {
  topic: string;
  platform: string;
  content_type: string;
  voice_profile: string;
  text_content: string;
  supplementary: Record<string, unknown> | null;
  day_offset: number;
  sort_order: number;
  status: string;
  fact_ids?: string[];
  hook_fact_id?: string;
  entities?: { name?: string }[];
}

const MAX_SLIDES = 7;

export function formatFor(contentType: string): string {
  switch (contentType) {
    case 'launch_thread': return 'thread';
    case 'quote_card': return 'static';
    case 'reel_script': return 'video';
    case 'data_viz': return 'data_viz';
    case 'person_card': return 'person_card';
    case 'institution_card': return 'institution_card';
    case 'primary_findings_carousel':
    case 'tradition_voices_carousel':
    case 'advocate_skeptic_carousel': return 'carousel';
    default: return 'text_post';
  }
}

/** How Muse should treat the visual. type_only = do NOT generate a photo. */
export function visualTreatmentFor(platform: string, contentType: string): string {
  if (contentType === 'debate_post') return 'split_advocate_skeptic';
  if (contentType === 'data_viz') return 'chart';
  // A person/institution card must NEVER fabricate a real face or building.
  if (contentType === 'person_card' || contentType === 'institution_card') return 'type_only';
  if (contentType.endsWith('carousel') || contentType === 'launch_thread' || contentType === 'reel_script') return 'photo';
  return 'type_only';
}

/** Where the link goes, so Muse never guesses and never edits approved copy. */
export function linkRuleFor(platform: string, contentType: string): string {
  if (platform === 'instagram') return 'link_in_bio';
  if (platform === 'facebook') {
    return contentType === 'summary_post' || contentType === 'link_share' ? 'article_url' : 'none';
  }
  return 'article_url';
}

/** Strip myth-framing tags, dedupe, cap at 5. Facebook gets none. */
export function cleanHashtags(platform: string, tags: string[] | undefined): string[] {
  if (platform === 'facebook') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags ?? []) {
    const t = String(raw).trim();
    if (!t) continue;
    if (/myth|legend|folklore/i.test(t)) continue; // never put us on the "false" shelf
    const key = t.replace(/^#/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t.startsWith('#') ? t : `#${t}`);
    if (out.length >= 5) break;
  }
  return out;
}

/** Ensure a block of copy opens with the headline as its literal first line. If
 *  it already opens with the same words (possibly in Title Case), rewrite that
 *  leading run to the exact (sentence-cased) headline; otherwise prepend it. */
export function ensureHeadlineFirst(copy: string, headline: string): string {
  const h = headline.trim();
  if (!h) return copy;
  const c = copy.trim();
  if (c.toLowerCase().startsWith(h.toLowerCase())) {
    // Same words, same length (case-only difference) — normalize their casing.
    return h + c.slice(h.length);
  }
  return `${h}\n\n${c}`;
}

function enforceXLimit(text: string, limit = 280): string {
  if (text.length <= limit) return text;
  const urlMatch = text.match(/\n\nhttps?:\/\/\S+$/);
  if (urlMatch) {
    const urlPart = urlMatch[0];
    const body = text.slice(0, text.length - urlPart.length);
    return body.slice(0, limit - urlPart.length).replace(/\s+\S*$/, '') + urlPart;
  }
  return text.slice(0, limit).replace(/\s+\S*$/, '');
}

function normalizePlatform(
  topic: string,
  platform: 'x' | 'instagram' | 'facebook',
  raws: RawPiece[],
  proper: Set<string>,
): DbPiece[] {
  const out: DbPiece[] = [];
  for (const raw of raws) {
    if (!raw?.content_type || typeof raw.text_content !== 'string') continue;
    const ct = raw.content_type;
    const headline = toSentenceCase((raw.headline ?? '').trim(), proper);

    // The model sometimes nests under supplementary, sometimes puts slides/posts/
    // caption at the top level. Accept both so carousels never lose their slides.
    let supplementary: Record<string, unknown> = { ...(raw.supplementary ?? {}) };
    if (!supplementary.slides && Array.isArray(raw.slides)) supplementary.slides = raw.slides;
    if (!supplementary.posts && Array.isArray(raw.posts)) supplementary.posts = raw.posts;
    if (typeof supplementary.caption !== 'string' && typeof raw.caption === 'string') supplementary.caption = raw.caption;

    if (platform === 'x' && Array.isArray(supplementary.posts)) {
      supplementary.posts = (supplementary.posts as string[]).map((p) => enforceXLimit(p));
    }
    if (Array.isArray(supplementary.slides)) {
      const slides = (supplementary.slides as { header?: string; body?: string; alt?: string }[]).slice(0, MAX_SLIDES);
      // The cover slide carries the headline verbatim, never a weaker label.
      if (headline && slides[0]) slides[0] = { ...slides[0], header: headline };
      supplementary.slides = slides;
    }
    // Quote card: text_content is the pullquote we set to the headline, so the
    // model's longer body must survive as the caption (don't lose it).
    if (ct === 'quote_card' && typeof supplementary.caption !== 'string' && raw.text_content.trim().split(/\s+/).length > 12) {
      supplementary.caption = raw.text_content;
    }
    if (typeof supplementary.caption === 'string' && headline) {
      supplementary.caption = ensureHeadlineFirst(supplementary.caption as string, headline);
    }
    if (raw.video_beats) supplementary.video_beats = raw.video_beats;

    // On-screen / opening-line enforcement by content type.
    let text = raw.text_content;
    if (ct === 'quote_card' && headline) {
      text = headline; // the static on-screen text IS the headline
    } else if (platform === 'x') {
      text = enforceXLimit(text);
    } else if ((platform === 'instagram' || platform === 'facebook') && headline) {
      // IG captions / FB posts open with the headline as the literal first line.
      text = ensureHeadlineFirst(text, headline);
    }

    supplementary = {
      ...supplementary,
      format: formatFor(ct),
      visual_treatment: visualTreatmentFor(platform, ct),
      link_rule: linkRuleFor(platform, ct),
      hashtags: cleanHashtags(platform, raw.hashtags),
      alt_text: raw.alt_text ?? '',
      fact_ids: raw.fact_ids ?? [],
      hook_fact_id: raw.hook_fact_id ?? '',
      headline_kit: {
        headline,
        supporting_line: raw.supporting_line ?? '',
        share_trigger: raw.share_trigger ?? '',
        click_promise: raw.click_promise ?? '',
      },
      ...(raw.entities ? { entities: raw.entities } : {}),
      ...(raw.data_points ? { data_points: raw.data_points } : {}),
    };

    out.push({
      topic,
      platform,
      content_type: ct,
      voice_profile: raw.voice_profile ?? (platform === 'x' ? 'social_writer' : 'magazine_writer'),
      text_content: text,
      supplementary,
      day_offset: raw.day_offset ?? 0,
      sort_order: raw.sort_order ?? 0,
      status: 'draft',
      fact_ids: raw.fact_ids ?? [],
      hook_fact_id: raw.hook_fact_id ?? '',
      entities: raw.entities,
    });
  }
  return out;
}

function toDbRow(p: DbPiece) {
  return {
    topic: p.topic, platform: p.platform, content_type: p.content_type,
    voice_profile: p.voice_profile, text_content: p.text_content, supplementary: p.supplementary,
    day_offset: p.day_offset, sort_order: p.sort_order, status: p.status,
  };
}

function safeJson(raw: string): unknown {
  try {
    let cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) cleaned = m[0];
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

/** Notes on a short or uneven pack, so the caller sees drift instead of silence. */
function packNotes(kept: DbPiece[]): string[] {
  const notes: string[] = [];
  if (kept.length < 14) notes.push(`Short pack: ${kept.length} pieces (target 14-16).`);
  const days = new Set(kept.map((p) => p.day_offset));
  const empty = [0, 1, 2, 3, 4, 5, 6].filter((d) => !days.has(d));
  if (empty.length) notes.push(`Empty day offsets: ${empty.join(', ')}.`);
  const have = new Set(kept.map((p) => p.content_type));
  if (!have.has('reel_script')) notes.push('No video (reel) piece.');
  if (!have.has('data_viz')) notes.push('No data_viz piece (no numeric facts, or model omitted it).');
  if (!have.has('person_card') && !have.has('institution_card')) notes.push('No person/institution card.');
  return notes;
}

/**
 * Generate (or regenerate) the week of social drafts for a topic. Replaces only
 * DRAFT/REJECTED pieces; approved/scheduled/published are untouched.
 */
export async function generateSocialForTopic(
  supabase: SupabaseClient,
  topic: string,
  opts: GenerateOptions = {},
): Promise<GenerateOutcome> {
  const { data: dossier, error: loadErr } = await supabase
    .from('topic_dossiers')
    .select('synthesized_output, slug')
    .eq('topic', topic)
    .single();

  if (loadErr || !dossier?.synthesized_output) {
    return { ok: false, status: 404, error: 'No synthesized article found for this topic' };
  }

  const output = dossier.synthesized_output as SynthesizedOutput;
  const slug = dossier.slug ?? topic.toLowerCase().replace(/\s+/g, '-');
  const url = `https://www.unraveledtruth.com/topics/${slug}`;
  const close = `The full investigation is at ${url}. We publish both sides.`;

  const pastPerformance = await pastPerformanceBlock(supabase).catch(() => '');

  let facts: PullFact[];
  let doorFactId: string;
  try {
    ({ facts, doorFactId } = await extractFacts(output, opts.leadFact));
  } catch (err) {
    return { ok: false, status: 500, error: `Fact extraction failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (facts.length === 0) return { ok: false, status: 500, error: 'No facts extracted from the article.' };

  const proper = collectProperNouns(output);
  const numericFactIds = facts.filter((f) => f.pull === 'number' || f.pull === 'date_collision').map((f) => f.id);

  // Allocate facts across legs so the parallel calls don't all spend the same
  // ones (each leg is blind to the others). The door fact is shared for Day 0;
  // the rest are dealt out, weighting Instagram (it has the most pieces).
  const factAllocation: Record<'x' | 'instagram' | 'facebook', string[]> = { x: [], instagram: [], facebook: [] };
  const dealOrder: ('x' | 'instagram' | 'facebook')[] = ['instagram', 'x', 'instagram', 'facebook'];
  facts.filter((f) => f.id !== doorFactId).forEach((f, i) => factAllocation[dealOrder[i % dealOrder.length]].push(f.id));

  const ctx: PlatformCtx = {
    output, url, close, xBodyBudget: 280 - url.length - 2,
    factsJson: JSON.stringify(facts), doorFactId, factAllocation, numericFactIds, pastPerformance,
  };

  // Per-platform generation in parallel, then one retry (with a bigger token
  // budget) for any leg that came back empty — truncation was the v4 IG failure.
  const platforms: ('x' | 'instagram' | 'facebook')[] = ['x', 'instagram', 'facebook'];
  let legs = await Promise.all(platforms.map((p) => runPlatform(p, ctx)));
  legs = await Promise.all(legs.map((leg, i) => (leg.pieces.length ? leg : runPlatform(platforms[i], ctx, 16000))));

  const normalized: DbPiece[] = [];
  const legErrors: string[] = [];
  legs.forEach((leg, i) => {
    if (leg.pieces.length) normalized.push(...normalizePlatform(topic, platforms[i], leg.pieces, proper));
    else legErrors.push(`${platforms[i]} leg failed: ${leg.error ?? 'unknown'}`);
  });

  if (normalized.length === 0) {
    return { ok: false, status: 500, error: `Generation produced no pieces (${legErrors.join('; ') || 'all legs empty'}); old drafts were kept.` };
  }

  const partial = legErrors.length > 0;
  const sorted = normalized.sort((a, b) => a.day_offset - b.day_offset || a.sort_order - b.sort_order);
  const { kept, dropped } = dedupePieces(sorted);
  const report = repetitionReport(kept, dropped.length);
  const notes = packNotes(kept);
  for (const e of legErrors) notes.push(e);

  await supabase
    .from('social_content_pieces')
    .delete()
    .eq('topic', topic)
    .in('status', ['draft', 'rejected']);

  const { data: inserted, error: insertErr } = await supabase
    .from('social_content_pieces')
    .insert(kept.map(toDbRow))
    .select('id, platform, content_type, status');

  if (insertErr) return { ok: false, status: 500, error: insertErr.message };

  const rows = inserted ?? [];
  return {
    ok: true,
    topic,
    pieces_generated: rows.length,
    by_platform: {
      x: rows.filter((p) => p.platform === 'x').length,
      instagram: rows.filter((p) => p.platform === 'instagram').length,
      facebook: rows.filter((p) => p.platform === 'facebook').length,
    },
    piece_ids: rows.map((p) => p.id as string),
    facts: facts.length,
    door_fact: facts.find((f) => f.id === doorFactId)?.text ?? null,
    partial,
    notes,
    repetition_report: report,
  };
}
