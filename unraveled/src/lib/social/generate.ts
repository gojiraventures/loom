/**
 * Social content generation — the shared core.
 *
 * Reads a topic's synthesized_output, runs Claude with the Magazine + Social
 * voices, and replaces the topic's DRAFT/REJECTED pieces with a fresh week of
 * X / Instagram / Facebook content (approved/scheduled/published pieces are left
 * untouched). Extracted from the admin route so the admin route AND the Muse
 * connector's /generate call the exact same vetted path — neither duplicates it.
 *
 * Structural rules (from Muse's operator feedback on the first pack):
 *   - target 14-16 pieces, not 22 — fewer, more varied, no filler;
 *   - carousels capped at 7 slides;
 *   - NO score / machinery language in public copy (the old `score_reveal`
 *     piece is gone);
 *   - a fact budget + hook-uniqueness brief, enforced after generation by a
 *     deterministic near-duplicate drop + a repetition report;
 *   - every piece carries format, fact_ids, hook_fact_id, hashtags, link_rule,
 *     alt_text and visual_treatment so Muse can render, dedupe and learn.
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

export type GenerateOutcome =
  | {
      ok: true;
      topic: string;
      pieces_generated: number;
      by_platform: { x: number; instagram: number; facebook: number };
      piece_ids: string[];
      facts: number;
      repetition_report: RepetitionReport;
    }
  | { ok: false; status: number; error: string; raw?: string };

const SYSTEM = `You are the content strategist for UnraveledTruth, a research publication that examines cross-cultural convergence patterns in mythology, archaeology, and ancient history with genuine scholarly rigor.

Brand voice rules that apply to ALL content:
- Never: "mind-blowing", "shocking", "what they don't want you to know", "ancient wisdom", "let's dive in", "buckle up", "thread time", "you won't believe"
- Never treat the advocate position as the right answer — the brand's power is holding the tension
- Always: specific names, dates, places, texts over vague generalities
- Always: maintain advocate/skeptic balance; uncertainty where the research shows uncertainty
- Treat every cultural tradition with genuine respect and analytical distance
- PUNCTUATION: NO en dashes (–) or em dashes (—) anywhere. Use hyphens (-) sparingly or rewrite the sentence.
- NO MACHINERY LANGUAGE in public copy, EVER: never mention a score, a number out of 100, "agents", "pipeline", "swarm", "convergence score", or any internal process. These are invisible to the audience and off-brand. Write the finding, never the machinery.

MAGAZINE WRITER voice (Instagram captions, Facebook posts):
- Senior editor register: Aeon, Nautilus, The Atlantic longform
- Intelligent reader assumed, complexity welcomed
- Varied sentence rhythm: short declarative sentences punctuate longer analytical ones
- Direct about what's known and what isn't

SOCIAL WRITER voice (X/Twitter threads, short hooks):
- Same intellectual substance, higher compression
- Leads with the most counterintuitive element
- Comfortable with sentence fragments for emphasis
- Each thread post independently interesting if seen alone
- 1–2 relevant hashtags max, often zero; emoji only when strategic

REPETITION DISCIPLINE (this is a WEEK seen by overlapping followers across channels):
- First extract the article's key facts as a numbered list (facts: f1..fn). Every piece must declare which fact ids it uses and which single fact it OPENS on.
- A fact may appear in at most TWO pieces across the whole pack. The launch set (thread + carousel + summary on day 0) counts.
- No two pieces may open on the same fact or the same sentence structure.
- No named person, place, or institution may be the subject of more than three pieces.
- Do not recycle the same phrasing across platforms. Say it once well.

Return ONLY valid JSON — no markdown fences, no commentary.`;

/**
 * Our own best-performing recent posts, for the writer to learn format and hook
 * style from. Empty until there are enough posts with metrics to mean anything.
 */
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
      const text = piece.text_content.replace(/https?:\/\/\S+/g, '').trim().slice(0, 220);
      return `- [${p.platform} · ${piece.content_type}] ${m.likes ?? 0} likes, ${m.reposts ?? 0} reposts, ${m.replies ?? 0} replies, ${m.bookmarks ?? 0} saves — "${text}"`;
    })
    .filter(Boolean);
  if (lines.length === 0) return '';

  return `

OUR BEST-PERFORMING RECENT POSTS (other articles, ranked by engagement):
${lines.join('\n')}
Use these only to learn what kinds of hooks, formats and angles our audience responds to. Never copy their wording or carry over their claims. Every claim must still come from THIS article, at the confidence the article gives it — engagement never justifies overstating.`;
}

function buildPrompt(output: SynthesizedOutput, url: string, pastPerformance = ''): string {
  const surprises = (output.jaw_drop_layers ?? []).slice(0, 5);
  const voices = Object.entries(output.how_cultures_describe ?? {}).slice(0, 6);
  const openQs = (output.open_questions ?? []).slice(0, 5);
  const advocate = (output.advocate_case ?? '').slice(0, 600);
  const skeptic = (output.skeptic_case ?? '').slice(0, 600);
  const summary = (output.executive_summary ?? '').slice(0, 800);
  const traditions = (output.traditions_analyzed ?? []).join(', ');

  const urlLen = url.length;
  const xBodyBudget = 280 - urlLen - 2;
  const close = `The full investigation is at ${url}. We publish both sides.`;

  return `Generate a focused week of social media content for this UnraveledTruth research article.

ARTICLE:
Title: ${output.title}
Subtitle: ${output.subtitle ?? ''}
Traditions: ${traditions}
URL: ${url} (${urlLen} characters)

EXECUTIVE SUMMARY:
${summary}

TOP FINDINGS (level = importance, 1 = highest):
${surprises.map((s, i) => `[${i + 1}] ${s.title}: ${s.content?.slice(0, 300) ?? ''}\nPullquote: "${s.evidence_hook ?? ''}"`).join('\n\n')}

ADVOCATE CASE (strongest argument FOR convergence):
${advocate}

SKEPTIC CASE (strongest argument AGAINST):
${skeptic}

TRADITION VOICES (how each culture tells it):
${voices.map(([t, d]) => `${t}: ${d?.slice(0, 200) ?? ''}`).join('\n')}

OPEN QUESTIONS:
${openQs.map((q, i) => `${i + 1}. ${q}`).join('\n')}

---

STEP 1 — FACT LIST. Extract 6 to 10 key facts from the material as { "id": "f1", "text": "one canonical sentence" }. Everything below must be built from these facts and must cite the fact ids it uses.

STEP 2 — THE PACK. Target 15 pieces total (never more than 16). Fewer, more varied, no filler. If the article lacks the material for a slot, omit that slot rather than padding it.

Per-piece FIELDS (every piece):
- "fact_ids": array of the fact ids this piece uses (budget: a fact may appear in at most 2 pieces across the whole pack)
- "hook_fact_id": the single fact id the opening line is built on (no two pieces may share this)
- "hashtags": array of 0-5 platform-appropriate hashtags. ALWAYS [] for Facebook. 0-2 for X. 3-5 for Instagram.
- "alt_text": one plain sentence describing the intended image for accessibility (no claims, just what is depicted)
- "headline": the single most arresting TRUE line from this piece's facts, <= 12 words. A scroll-stopper built on specificity and the strange real detail, NOT hype. No banned words, no score/machinery, no clickbait ("you won't believe"). It must be defensible from the article.
- "supporting_line": one line of context that sits under the headline
- "share_trigger": one line naming the tension or revelation that makes a reader want to share it
- "click_promise": one line on what the reader gains by opening the article (honest, specific, no overpromise)

⚠️  X CHARACTER LIMIT: HARD 280 chars. The URL (${urlLen} chars) is appended with \\n\\n. That leaves ${xBodyBudget} chars for body. Count characters. The full text_content (body + \\n\\n + URL) must be ≤ 280.

Return a JSON object with this EXACT structure:

{
  "facts": [ { "id": "f1", "text": "..." } ],
  "x": {
    "launch_thread": {
      "voice_profile": "social_writer", "day_offset": 0, "sort_order": 0,
      "fact_ids": ["..."], "hook_fact_id": "f1", "hashtags": [], "alt_text": "...",
      "text_content": "First post of the thread (max 260 chars, NO URL here)",
      "supplementary": {
        "posts": ["post 1 (≤260 chars)", "...8 to 10 posts total...", "second-to-last post holds Advocate in one line and Skeptic in one line", "FINAL post: ${close}"]
      }
    },
    "surprise_posts": [
      { "voice_profile": "social_writer", "day_offset": 1, "sort_order": 1, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "One documented surprise — body ≤ ${xBodyBudget} chars — then \\n\\n${url}" }
    ],
    "debate_posts": [
      { "voice_profile": "social_writer", "day_offset": 3, "sort_order": 3, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "Advocate line. Skeptic line. Open question. Body ≤ ${xBodyBudget} chars — then \\n\\n${url}" }
    ],
    "open_question_posts": [
      { "voice_profile": "social_writer", "day_offset": 6, "sort_order": 6, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "One genuine unresolved question — body ≤ ${xBodyBudget} chars — then \\n\\n${url}" }
    ]
  },
  "instagram": {
    "primary_findings_carousel": {
      "voice_profile": "magazine_writer", "day_offset": 0, "sort_order": 0, "fact_ids": ["..."], "hook_fact_id": "f1", "hashtags": ["#..."], "alt_text": "...",
      "text_content": "Caption 150-300 words. First line under 125 chars. End with 3-5 hashtags on their own line, then 'Link in bio.'",
      "supplementary": {
        "slides": [
          { "header": "HOOK FACT (max 8 words)", "body": "Slide body (max 30 words)", "alt": "what this slide depicts" }
        ]
      }
    },
    "tradition_voices_carousel": {
      "voice_profile": "magazine_writer", "day_offset": 2, "sort_order": 1, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": ["#..."], "alt_text": "...",
      "text_content": "Caption 150-250 words + hashtags + 'Link in bio.' Make the connection between each tradition and the topic EXPLICIT.",
      "supplementary": { "slides": [ { "header": "TRADITION NAME", "body": "Its perspective, tied to the topic (max 30 words)", "alt": "..." } ] }
    },
    "advocate_skeptic_carousel": {
      "voice_profile": "magazine_writer", "day_offset": 3, "sort_order": 2, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": ["#..."], "alt_text": "...",
      "text_content": "Caption framing the debate without a winner (150-250 words + hashtags + 'Link in bio.')",
      "supplementary": { "slides": [ { "header": "SLIDE TITLE", "body": "Slide body (max 30 words)", "alt": "..." } ] }
    },
    "quote_cards": [
      { "voice_profile": "magazine_writer", "day_offset": 1, "sort_order": 3, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": ["#..."], "alt_text": "...",
        "text_content": "The pullquote itself (max 30 words — this is what appears on the image)",
        "supplementary": { "caption": "Full caption: first line under 125 chars, 80-150 words, 3-5 hashtags, ends with 'Link in bio.'" } }
    ]
  },
  "facebook": {
    "summary_post": {
      "voice_profile": "magazine_writer", "day_offset": 0, "sort_order": 0, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
      "text_content": "300-450 word summary. Article URL at the end: ${url}. No hashtags. Final line is an open question."
    },
    "discussion_prompts": [
      { "voice_profile": "magazine_writer", "day_offset": 2, "sort_order": 1, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "150-250 word discussion prompt. One tension, one direct question to readers. No hashtags." }
    ],
    "tradition_spotlights": [
      { "voice_profile": "magazine_writer", "day_offset": 3, "sort_order": 2, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "200-300 word spotlight on one tradition, respectful framing, named sources. No hashtags." }
    ],
    "link_shares": [
      { "voice_profile": "magazine_writer", "day_offset": 6, "sort_order": 3, "fact_ids": ["..."], "hook_fact_id": "...", "hashtags": [], "alt_text": "...",
        "text_content": "60-100 words on one quiet fact the headline coverage misses. Article URL: ${url}. No hashtags." }
    ]
  }
}

COUNTS (omit a slot only if the article lacks material for it):
- x.surprise_posts: 2 items (day_offsets 1, 4), a DIFFERENT fact each
- x.debate_posts: 1 item (day 3)
- x.open_question_posts: 1 item (day 6)
- instagram.quote_cards: 2 items (day_offsets 1, 5)
- facebook.discussion_prompts: 2 items (day_offsets 2, 5)
- facebook.tradition_spotlights: 1 item (day 2)
- facebook.link_shares: 1 item (day 6)

HARD RULES:
- The launch thread must be 8 to 10 posts. The FINAL post must be exactly: ${close}
- Carousels: 7 slides MAXIMUM. Slide 1 is the hook fact, middle slides are evidence beats, the last slide is the open question.
- advocate_skeptic_carousel must NOT declare a winner; present both with equal weight.
- Tradition voices appear ONLY in the tradition_voices_carousel, with the connection to the topic made explicit. Do NOT emit standalone tradition posts.
- Every X text_content (body + \\n\\n + URL) must be ≤ 280 characters.
- NO score numbers, NO "/100", NO machinery language in any copy.${pastPerformance}
Return ONLY the JSON object.`;
}

interface RawPiece {
  voice_profile: string;
  day_offset: number;
  sort_order: number;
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
}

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
  // carried through dedupe/report; folded back into supplementary before insert
  fact_ids?: string[];
  hook_fact_id?: string;
  entities?: { name?: string }[];
}

// Claude sometimes still exceeds 280. Hard-trim to fit, preserving the URL.
function enforceXLimit(text: string, limit = 280): string {
  if (text.length <= limit) return text;
  const urlMatch = text.match(/\n\nhttps?:\/\/\S+$/);
  if (urlMatch) {
    const urlPart = urlMatch[0];
    const body = text.slice(0, text.length - urlPart.length);
    const maxBody = limit - urlPart.length;
    const trimmed = body.slice(0, maxBody).replace(/\s+\S*$/, '');
    return trimmed + urlPart;
  }
  return text.slice(0, limit).replace(/\s+\S*$/, '');
}

const MAX_SLIDES = 7;

/** Deterministic format for a content type — more reliable than trusting the model. */
export function formatFor(contentType: string): string {
  switch (contentType) {
    case 'launch_thread': return 'thread';
    case 'quote_card': return 'static';
    case 'primary_findings_carousel':
    case 'tradition_voices_carousel':
    case 'advocate_skeptic_carousel': return 'carousel';
    default: return 'text_post';
  }
}

/** How Muse should treat the visual. type_only = do NOT generate a photo. */
export function visualTreatmentFor(platform: string, contentType: string): string {
  if (contentType === 'debate_post') return 'split_advocate_skeptic';
  if (contentType.endsWith('carousel') || contentType === 'launch_thread') return 'photo';
  // Pullquotes and all plain text posts are typographic — never invent a photo.
  return 'type_only';
}

/** Where the link goes, so Muse never guesses and never edits approved copy. */
export function linkRuleFor(platform: string, contentType: string): string {
  if (platform === 'instagram') return 'link_in_bio';
  if (platform === 'facebook') {
    return contentType === 'summary_post' || contentType === 'link_share' ? 'article_url' : 'none';
  }
  return 'article_url'; // x posts embed the URL
}

function normalizePieces(topic: string, generated: Record<string, unknown>): DbPiece[] {
  const pieces: DbPiece[] = [];

  function add(platform: string, content_type: string, raw: RawPiece) {
    let text = raw.text_content;
    if (platform === 'x') text = enforceXLimit(text);

    let supplementary: Record<string, unknown> = { ...(raw.supplementary ?? {}) };
    if (platform === 'x' && Array.isArray(supplementary.posts)) {
      supplementary.posts = (supplementary.posts as string[]).map((p) => enforceXLimit(p));
    }
    // Cap carousels at 7 slides.
    if (Array.isArray(supplementary.slides)) {
      supplementary.slides = (supplementary.slides as unknown[]).slice(0, MAX_SLIDES);
    }

    const hashtags = platform === 'facebook' ? [] : (raw.hashtags ?? []).slice(0, 5);

    supplementary = {
      ...supplementary,
      format: formatFor(content_type),
      visual_treatment: visualTreatmentFor(platform, content_type),
      link_rule: linkRuleFor(platform, content_type),
      hashtags,
      alt_text: raw.alt_text ?? '',
      fact_ids: raw.fact_ids ?? [],
      hook_fact_id: raw.hook_fact_id ?? '',
      // Michel's scroll-stopper kit — awareness / click-through / sharing framing.
      headline_kit: {
        headline: raw.headline ?? '',
        supporting_line: raw.supporting_line ?? '',
        share_trigger: raw.share_trigger ?? '',
        click_promise: raw.click_promise ?? '',
      },
      ...(raw.entities ? { entities: raw.entities } : {}),
      ...(raw.data_points ? { data_points: raw.data_points } : {}),
    };

    pieces.push({
      topic,
      platform,
      content_type,
      voice_profile: raw.voice_profile,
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

  const x = generated.x as Record<string, unknown> | undefined;
  if (x) {
    if (x.launch_thread) add('x', 'launch_thread', x.launch_thread as RawPiece);
    for (const p of (x.surprise_posts as RawPiece[] | undefined) ?? []) add('x', 'standalone_surprise', p);
    for (const p of (x.debate_posts as RawPiece[] | undefined) ?? []) add('x', 'debate_post', p);
    for (const p of (x.open_question_posts as RawPiece[] | undefined) ?? []) add('x', 'open_question', p);
  }

  const ig = generated.instagram as Record<string, unknown> | undefined;
  if (ig) {
    if (ig.primary_findings_carousel) add('instagram', 'primary_findings_carousel', ig.primary_findings_carousel as RawPiece);
    if (ig.tradition_voices_carousel) add('instagram', 'tradition_voices_carousel', ig.tradition_voices_carousel as RawPiece);
    if (ig.advocate_skeptic_carousel) add('instagram', 'advocate_skeptic_carousel', ig.advocate_skeptic_carousel as RawPiece);
    for (const p of (ig.quote_cards as RawPiece[] | undefined) ?? []) add('instagram', 'quote_card', p);
  }

  const fb = generated.facebook as Record<string, unknown> | undefined;
  if (fb) {
    if (fb.summary_post) add('facebook', 'summary_post', fb.summary_post as RawPiece);
    for (const p of (fb.discussion_prompts as RawPiece[] | undefined) ?? []) add('facebook', 'discussion_prompt', p);
    for (const p of (fb.tradition_spotlights as RawPiece[] | undefined) ?? []) add('facebook', 'tradition_spotlight', p);
    for (const p of (fb.link_shares as RawPiece[] | undefined) ?? []) add('facebook', 'link_share', p);
  }

  return pieces;
}

/** Strip the transient dedupe/report fields; only the DB columns get inserted. */
function toDbRow(p: DbPiece) {
  return {
    topic: p.topic,
    platform: p.platform,
    content_type: p.content_type,
    voice_profile: p.voice_profile,
    text_content: p.text_content,
    supplementary: p.supplementary,
    day_offset: p.day_offset,
    sort_order: p.sort_order,
    status: p.status,
  };
}

/**
 * Generate (or regenerate) the week of social drafts for a topic. Replaces only
 * DRAFT/REJECTED pieces; approved/scheduled/published are untouched.
 */
export async function generateSocialForTopic(
  supabase: SupabaseClient,
  topic: string,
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

  const pastPerformance = await pastPerformanceBlock(supabase).catch(() => '');

  // effort 'medium' + a tighter token budget: v2's 'high'/48k pushed dense
  // topics past the 300s function cap, so generation was killed and zero pieces
  // were inserted. 15 pieces + facts fit comfortably under this, well inside the
  // window, and medium effort keeps the copy quality for social-length writing.
  const message = await anthropic.messages.stream({
    model: SOCIAL_MODEL,
    max_tokens: 32000,
    output_config: { effort: 'medium' },
    system: SYSTEM,
    messages: [{ role: 'user', content: buildPrompt(output, url, pastPerformance) }],
  }).finalMessage();

  if (message.stop_reason === 'max_tokens') {
    return { ok: false, status: 500, error: 'Generation hit the token limit before finishing; old drafts were kept.' };
  }
  const raw = responseText(message);
  let generated: Record<string, unknown>;
  try {
    const cleaned = raw.replace(/^```json\n?/, '').replace(/\n?```$/, '').trim();
    generated = JSON.parse(cleaned);
  } catch {
    return { ok: false, status: 500, error: 'Claude returned invalid JSON', raw: raw.slice(0, 500) };
  }

  const facts = (Array.isArray(generated.facts) ? generated.facts : []) as Fact[];
  const normalized = normalizePieces(topic, generated);

  // Deterministic repetition controls: drop same-platform near-duplicates, then
  // report fact-budget / hook / entity / machinery drift for the operator.
  const sorted = [...normalized].sort((a, b) => a.day_offset - b.day_offset || a.sort_order - b.sort_order);
  const { kept, dropped } = dedupePieces(sorted);
  const report = repetitionReport(kept, dropped.length);

  // Replace old drafts only now that new content parsed — a failed generation
  // used to leave the topic with no drafts at all.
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
    repetition_report: report,
  };
}
