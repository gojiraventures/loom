/**
 * Visual Curator — Gemini Flash vision evaluation for image candidates.
 *
 * Two judges live here:
 *   evaluateImagesForTopic      (legacy) aesthetics + 16:9 crop, topic/title only
 *   evaluateImagesAgainstBrief  (v2)     accuracy first: tier, culture, period,
 *                                        real-object check, content flags, then crop
 * The route picks one based on IMAGE_CURATOR_V2. Legacy is unchanged.
 *
 * Acts as a dedicated photo editor with expertise in visual semiotics, cartography,
 * archaeological illustration, and mythological iconography. Evaluates each image
 * for editorial suitability against UnraveledTruth's Nat Geo / Economist / Vice register.
 *
 * Structured verdict per image:
 *   approve            → ready for admin review (suggested)
 *   approve_with_tweaks → minor issues flagged (suggested, tweaks noted)
 *   reject             → auto-rejected (stored as rejected, not shown to admin)
 *
 * Processes in batches of 4 images to stay within Gemini's multimodal context limits.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import type { WikimediaImage } from './wikimedia-images';

const BATCH_SIZE = 4;

interface CuratorEval {
  index: number;
  verdict: 'approve' | 'approve_with_tweaks' | 'reject';
  aesthetic_score: number;      // 1–10
  literal: string;              // what the image actually shows, neutrally described
  alignment: string;            // how it fits (or doesn't) the article
  caption: string | null;       // suggested editorial caption
  tweaks: string | null;        // specific adjustments if approve_with_tweaks
  alternatives: string | null;  // replacement directions if reject
}

export interface EvaluatedImage extends WikimediaImage {
  search_query?: string;
  gemini_verdict: 'approve' | 'approve_with_tweaks' | 'reject' | null;
  gemini_aesthetic_score: number | null;
  gemini_literal: string | null;
  gemini_alignment: string | null;
  gemini_caption: string | null;
  gemini_tweaks: string | null;
  gemini_alternatives: string | null;
  gemini_rejected: boolean;
  // ── v2 accuracy fields (null when judged by the legacy curator) ──
  gemini_evaluated?: boolean;                 // false = judge failed, hold for human review
  gemini_tier?: ImageTier | null;
  gemini_depicted_culture?: string | null;
  gemini_depicted_period?: string | null;
  gemini_is_real_object?: boolean | null;
  gemini_accuracy_verdict?: AccuracyVerdict | null;
  gemini_accuracy_reason?: string | null;
  gemini_content_flags?: string[] | null;
  gemini_reject_reason?: string | null;       // why code auto-rejected (not just the model)
}

export type ImageTier = 'evidence' | 'context' | 'illustration';
export type AccuracyVerdict = 'match' | 'partial' | 'mismatch' | 'unknown';

/** What the article is actually about. Built by the route from the dossier. */
export interface ArticleBrief {
  topic: string;
  title: string;
  summary: string | null;
  cultures: string[];        // e.g. ["Sumerian", "Akkadian", "Babylonian"]
  periods: string[];         // e.g. ["c. 3000-500 BCE"]
  named_subjects: string[];  // specific objects, sites, documents, people the article names
  must_not_show: string[];   // e.g. ["modern fan art", "ancient astronaut imagery", "Egyptian material"]
}

export interface BriefEvalOptions {
  /** Allow illustration-tier images (artwork, engravings, reconstructions) to pass. Default false. */
  allowIllustration?: boolean;
}

async function fetchImageBase64(url: string): Promise<{ base64: string; mimeType: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Unraveled/1.0 (https://unraveledtruth.com; contact@unraveledtruth.com)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const mimeType = res.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg';
    const buffer = await res.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    return { base64, mimeType };
  } catch {
    return null;
  }
}

const SYSTEM_PROMPT = `You are Visual Curator, the dedicated image intelligence agent for UnraveledTruth.com.

Your sole purpose is to evaluate photographs, maps, illustrations, artwork, and diagrams before they reach the site admin. You are the final visual gatekeeper — authoritative, precise, and quietly exacting.

You have deep expertise in: visual semiotics, cartography, archaeological illustration, sacred geometry, mythological iconography, and scientific data visualization.

UnraveledTruth's aesthetic register: National Geographic-level clarity and wonder, The Economist-level precision, faint intellectual edge — never sensationalist, never New-Age cliché, never "conspiracy YouTube."

**CRITICAL: ALL images are displayed at 16:9 aspect ratio.** This is the primary practical constraint. Every image must either already be roughly 16:9, or have a clear 16:9 crop that preserves the meaningful subject. Evaluate this first.

AUTO-REJECT (verdict: "reject") any image that is:
- A blank or featureless book/document cover with no visible subject matter
- A library barcode, catalog card, spine label, or archival sticker
- Pure administrative text with no illustration
- A white or solid-color background with only typography
- Visually irrelevant to the topic in any meaningful way
- Technically too degraded, pixelated, or cropped to be usable
- A very tall portrait/vertical composition where a 16:9 crop would destroy the subject (e.g., a full-length figure that becomes a torso-only sliver, or an illuminated manuscript page whose key text is split across the crop line)
- An image so small that cropping to 16:9 would produce a resolution too low for web use

**16:9 CROP REQUIREMENT (for approve / approve_with_tweaks):**
In the "tweaks" field, ALWAYS specify the best 16:9 crop as:
  "crop: [top%]-[bottom%] vertical, [left%]-[right%] horizontal — [brief reason]"
  Example: "crop: 20%-80% vertical, 0%-100% horizontal — centers the relief panel, removes plain stone border"
  If the image is already close to 16:9 and the full frame works, write: "crop: full frame works at 16:9"
  If cropping is needed AND there are style tweaks, separate them with " | "

For each image, return these exact fields:
- index: (integer, 0-based)
- verdict: "approve" | "approve_with_tweaks" | "reject"
- aesthetic_score: integer 1–10 (1=junk, 4=marginal, 7=good, 10=exceptional) — factor in how well the image survives 16:9 cropping
- literal: one sentence describing exactly what the image shows, neutrally
- alignment: one sentence on how well it serves the specific article
- caption: a ready-to-publish editorial caption (null if rejecting)
- tweaks: crop instruction (required for all non-rejected images) + any style notes (null only if rejecting)
- alternatives: 2–3 concrete replacement search terms or source directions (null if approving)

Return ONLY a valid JSON array. No markdown, no commentary outside the array.`;

async function evaluateBatch(
  images: (WikimediaImage & { search_query?: string })[],
  topic: string,
  title: string,
): Promise<EvaluatedImage[]> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_AI_API_KEY is not set');

  const ai = new GoogleGenerativeAI(apiKey);
  const model = ai.getGenerativeModel({
    model: 'gemini-2.5-flash',
    systemInstruction: SYSTEM_PROMPT,
    generationConfig: {
      responseMimeType: 'application/json',
      maxOutputTokens: 2048,
      temperature: 0.1,
    },
  });

  // Fetch all thumbnails in parallel
  const imageData = await Promise.all(
    images.map((img) => fetchImageBase64(img.thumbnail_url ?? img.image_url))
  );

  const contentParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  contentParts.push({
    text: `Article: "${title}"\nTopic: ${topic}\n\nEvaluate the following ${images.length} candidate images. Apply the Visual Curator criteria strictly.\n\nReturn a JSON array with one object per image (index 0 to ${images.length - 1}).`,
  });

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    contentParts.push({
      text: `\nImage ${i} — "${img.title}"${img.description ? ` — ${img.description.slice(0, 120)}` : ''}:`,
    });
    const data = imageData[i];
    if (data) {
      contentParts.push({ inlineData: { mimeType: data.mimeType, data: data.base64 } });
    } else {
      contentParts.push({
        text: '[Image failed to load. Verdict: reject. Aesthetic: 0. Literal: Could not be retrieved. Alignment: N/A. Caption: null. Tweaks: null. Alternatives: Try a direct Commons search for the topic.]',
      });
    }
  }

  let evals: CuratorEval[] = [];
  try {
    const result = await model.generateContent({ contents: [{ role: 'user', parts: contentParts as never }] });
    const text = result.response.text();
    const match = text.match(/\[[\s\S]*\]/);
    if (match) evals = JSON.parse(match[0]) as CuratorEval[];
  } catch {
    // Gemini failure is non-fatal — pass all images through as suggested
  }

  return images.map((img, i) => {
    const ev = evals.find((e) => e.index === i) ?? null;
    const rejected = ev ? ev.verdict === 'reject' : false;

    // Blend quality score: 40% Wikimedia metadata + 60% Gemini aesthetic
    const blendedScore = ev
      ? img.quality_score * 0.4 + (ev.aesthetic_score / 10) * 0.6
      : img.quality_score;

    return {
      ...img,
      quality_score: Math.min(1, blendedScore),
      gemini_verdict: ev?.verdict ?? null,
      gemini_aesthetic_score: ev?.aesthetic_score ?? null,
      gemini_literal: ev?.literal ?? null,
      gemini_alignment: ev?.alignment ?? null,
      gemini_caption: ev?.caption ?? null,
      gemini_tweaks: ev?.tweaks ?? null,
      gemini_alternatives: ev?.alternatives ?? null,
      gemini_rejected: rejected,
    };
  });
}

/**
 * Run all candidate images through Visual Curator in batches.
 * Returns every image annotated with curator verdict and reasoning.
 * On total Gemini failure, all images pass through with gemini_rejected=false.
 */
export async function evaluateImagesForTopic(
  images: (WikimediaImage & { search_query?: string })[],
  topic: string,
  title: string,
): Promise<EvaluatedImage[]> {
  const results: EvaluatedImage[] = [];

  for (let i = 0; i < images.length; i += BATCH_SIZE) {
    const batch = images.slice(i, i + BATCH_SIZE);
    const evaluated = await evaluateBatch(batch, topic, title);
    results.push(...evaluated);
  }

  return results;
}

// ═════════════════════════════════════════════════════════════════════════════
// v2 — accuracy-first judge
// ═════════════════════════════════════════════════════════════════════════════

interface CuratorEvalV2 {
  index: number;
  tier: ImageTier;
  is_real_object: boolean;
  depicted_culture: string | null;
  depicted_period: string | null;
  accuracy_verdict: AccuracyVerdict;
  accuracy_reason: string;
  content_flags: string[];
  verdict: 'approve' | 'approve_with_tweaks' | 'reject';
  aesthetic_score: number;
  literal: string;
  alignment: string;
  caption: string | null;
  tweaks: string | null;
  alternatives: string | null;
}

const CONTENT_FLAGS = [
  'modern_fan_art',          // contemporary artwork by an individual artist, digital art, concept art
  'ai_generated_look',       // synthetic rendering artifacts, impossible details, AI style
  'speculative_reconstruction', // imagined scenes presented as if real (ancient astronauts, giants, etc.)
  'wrong_culture',           // depicts a culture or region the brief does not cover
  'wrong_period',            // depicts a period clearly outside the brief
  'meme_or_screenshot',      // memes, game or film screenshots, social media captures
  'book_or_product_cover',   // covers, posters, merchandise
  'watermark_or_text_overlay',
  'modern_people_or_objects', // tourists, cars, signage dominating the frame
  'violence_or_gore',
  'nudity_or_sexual',
  'religious_or_political_provocation', // content likely to read as mocking or inflammatory
  'unrelated',
] as const;

const SYSTEM_PROMPT_V2 = `You are Visual Curator for UnraveledTruth.com, a research publication that presents evidence on contested historical questions. Your job is fact-checking images, not decorating articles. An inaccurate picture is worse than no picture.

You will receive an ARTICLE BRIEF (cultures, periods, named subjects, and things that must not appear) and a batch of candidate images with their catalog metadata.

For EACH image, decide in this order:

1. TIER — what kind of thing is this?
   "evidence": a photograph of a real artifact, inscription, manuscript, excavation, site, or specimen. The object itself exists.
   "context": real-world data or place: a map, satellite or aerial view, terrain, star chart, diagram drawn from measured data, a historical map or document reproduced as-is.
   "illustration": any artwork, painting, engraving, reconstruction, rendering, or imagined scene, from any century. Also any modern photo that only sets mood.

2. IS_REAL_OBJECT — true only if the image is a direct photograph or scan of a physical object, document, or place. A painting OF a tablet is false. A photo of the tablet is true.

3. DEPICTED_CULTURE and DEPICTED_PERIOD — from the image and its catalog record. Use the catalog record when it names a culture or date. Say "unknown" if you cannot tell. Do not guess from the article; judge the image.

4. ACCURACY_VERDICT against the brief:
   "match": culture and period fall inside the brief, and the subject is one the article discusses.
   "partial": same broad region or era, but not the specific culture, period, or subject named.
   "mismatch": a different culture, region, or era, or a subject the article does not cover.
   "unknown": cannot determine from the image or record.
   Give a one-sentence ACCURACY_REASON that names what you saw and what the brief asked for.

5. CONTENT_FLAGS — list every flag that applies from exactly this set: ${CONTENT_FLAGS.join(', ')}. Empty array if none. Be strict about modern_fan_art, ai_generated_look, and speculative_reconstruction: these are the images that get screenshotted and passed off as real, and the publication's credibility depends on never running them as evidence.

6. VERDICT:
   "reject" if accuracy_verdict is "mismatch", or any content flag applies, or the image is junk (barcode, blank cover, catalog card, plain typography, too degraded, too small).
   "approve_with_tweaks" if it passes accuracy but needs a crop or has a minor issue.
   "approve" otherwise.
   A beautiful image with the wrong culture is a reject. An ugly photograph of the right tablet is an approve.

7. AESTHETIC_SCORE 1-10, judged AFTER accuracy. Factor in how it survives a 16:9 crop.

8. CROP. All images display at 16:9. In "tweaks", ALWAYS give the best 16:9 crop for non-rejected images as:
   "crop: [top%]-[bottom%] vertical, [left%]-[right%] horizontal — [brief reason]"
   or "crop: full frame works at 16:9". Separate additional style notes with " | ".

9. CAPTION: for approved images, a ready-to-publish editorial caption that states what the object is, where it is from, and where it is held, in the register of a museum label. Null if rejecting.

10. ALTERNATIVES: for rejects, 2-3 concrete search terms or collections that would find the right thing. Null if approving.

Return ONLY a valid JSON array with one object per image, fields exactly:
index, tier, is_real_object, depicted_culture, depicted_period, accuracy_verdict, accuracy_reason, content_flags, verdict, aesthetic_score, literal, alignment, caption, tweaks, alternatives`;

function formatBrief(brief: ArticleBrief): string {
  const line = (label: string, v: string[] | string | null) => {
    const val = Array.isArray(v) ? v.filter(Boolean).join('; ') : v;
    return val ? `${label}: ${val}` : null;
  };
  return [
    `ARTICLE BRIEF`,
    line('Title', brief.title),
    line('Topic', brief.topic),
    line('Summary', brief.summary ? brief.summary.slice(0, 900) : null),
    line('Cultures covered', brief.cultures.length ? brief.cultures : 'not specified'),
    line('Periods covered', brief.periods.length ? brief.periods : 'not specified'),
    line('Named subjects (objects, sites, documents, people)', brief.named_subjects.length ? brief.named_subjects : 'not specified'),
    line('Must NOT show', brief.must_not_show.length ? brief.must_not_show : 'none listed'),
  ].filter(Boolean).join('\n');
}

/** Decide rejection in code so a lenient model cannot wave something through. */
function decideRejection(ev: CuratorEvalV2, opts: BriefEvalOptions): string | null {
  if (ev.verdict === 'reject') return `model verdict: reject (${ev.accuracy_reason})`;
  if (ev.accuracy_verdict === 'mismatch') return `accuracy mismatch: ${ev.accuracy_reason}`;
  const flags = Array.isArray(ev.content_flags) ? ev.content_flags.filter(Boolean) : [];
  if (flags.length > 0) return `content flags: ${flags.join(', ')}`;
  if (ev.tier === 'illustration' && !opts.allowIllustration) return 'illustration tier not requested for this search';
  return null;
}

async function evaluateBatchV2(
  images: (WikimediaImage & { search_query?: string })[],
  brief: ArticleBrief,
  opts: BriefEvalOptions,
): Promise<EvaluatedImage[]> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_AI_API_KEY is not set');

  const ai = new GoogleGenerativeAI(apiKey);
  const model = ai.getGenerativeModel({
    model: process.env.IMAGE_CURATOR_MODEL || 'gemini-2.5-flash',
    systemInstruction: SYSTEM_PROMPT_V2,
    generationConfig: {
      responseMimeType: 'application/json',
      maxOutputTokens: 4096,
      temperature: 0.1,
    },
  });

  const imageData = await Promise.all(
    images.map((img) => fetchImageBase64(img.thumbnail_url ?? img.image_url))
  );

  const contentParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  contentParts.push({
    text: `${formatBrief(brief)}\n\nIllustration tier ${opts.allowIllustration ? 'IS' : 'is NOT'} acceptable for this search.\n\nEvaluate the following ${images.length} candidate images. Judge the image and its catalog record against the brief. Return a JSON array with one object per image (index 0 to ${images.length - 1}).`,
  });

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const meta = [
      `title: ${img.title}`,
      img.description ? `catalog description: ${img.description.slice(0, 300)}` : null,
      img.author ? `author/creator: ${img.author}` : null,
      img.date_created ? `catalog date: ${img.date_created}` : null,
      img.license ? `license: ${img.license}` : null,
      img.search_query ? `found via query: ${img.search_query}` : null,
    ].filter(Boolean).join('\n  ');
    contentParts.push({ text: `\nImage ${i}\n  ${meta}` });
    const data = imageData[i];
    if (data) {
      contentParts.push({ inlineData: { mimeType: data.mimeType, data: data.base64 } });
    } else {
      contentParts.push({ text: '[Image failed to load. Return verdict "reject", accuracy_verdict "unknown", content_flags ["unrelated"], literal "Could not be retrieved".]' });
    }
  }

  const result = await model.generateContent({ contents: [{ role: 'user', parts: contentParts as never }] });
  const text = result.response.text();
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('curator v2: no JSON array in response');
  const evals = JSON.parse(match[0]) as CuratorEvalV2[];

  return images.map((img, i) => {
    const ev = evals.find((e) => e.index === i);
    if (!ev) {
      // Model skipped this index. Hold it rather than pass it.
      return { ...img, ...emptyV2Fields(), gemini_evaluated: false, gemini_rejected: false };
    }
    const rejectReason = decideRejection(ev, opts);
    const aesthetic = Number.isFinite(ev.aesthetic_score) ? ev.aesthetic_score : 0;
    // Score is accuracy-weighted now: mismatch already rejected; partial gets a haircut.
    const accuracyMult = ev.accuracy_verdict === 'match' ? 1 : ev.accuracy_verdict === 'partial' ? 0.75 : 0.6;
    const blended = (img.quality_score * 0.3 + (aesthetic / 10) * 0.7) * accuracyMult;

    return {
      ...img,
      quality_score: Math.min(1, blended),
      gemini_evaluated: true,
      gemini_verdict: rejectReason ? 'reject' : ev.verdict,
      gemini_aesthetic_score: aesthetic,
      gemini_literal: ev.literal ?? null,
      gemini_alignment: ev.alignment ?? null,
      gemini_caption: rejectReason ? null : (ev.caption ?? null),
      gemini_tweaks: rejectReason ? null : (ev.tweaks ?? null),
      gemini_alternatives: ev.alternatives ?? null,
      gemini_rejected: rejectReason !== null,
      gemini_reject_reason: rejectReason,
      gemini_tier: ev.tier ?? null,
      gemini_depicted_culture: ev.depicted_culture ?? null,
      gemini_depicted_period: ev.depicted_period ?? null,
      gemini_is_real_object: typeof ev.is_real_object === 'boolean' ? ev.is_real_object : null,
      gemini_accuracy_verdict: ev.accuracy_verdict ?? 'unknown',
      gemini_accuracy_reason: ev.accuracy_reason ?? null,
      gemini_content_flags: Array.isArray(ev.content_flags) ? ev.content_flags : [],
    };
  });
}

function emptyV2Fields() {
  return {
    gemini_verdict: null,
    gemini_aesthetic_score: null,
    gemini_literal: null,
    gemini_alignment: null,
    gemini_caption: null,
    gemini_tweaks: null,
    gemini_alternatives: null,
    gemini_reject_reason: null,
    gemini_tier: null,
    gemini_depicted_culture: null,
    gemini_depicted_period: null,
    gemini_is_real_object: null,
    gemini_accuracy_verdict: null,
    gemini_accuracy_reason: null,
    gemini_content_flags: null,
  } as const;
}

/**
 * v2: judge every candidate against the article brief.
 * A batch that fails is retried once at half size. Anything still unjudged comes
 * back with gemini_evaluated=false so the route can hold it as pending_review
 * instead of letting it through as suggested.
 */
export async function evaluateImagesAgainstBrief(
  images: (WikimediaImage & { search_query?: string })[],
  brief: ArticleBrief,
  opts: BriefEvalOptions = {},
): Promise<EvaluatedImage[]> {
  const results: EvaluatedImage[] = [];

  const run = async (batch: (WikimediaImage & { search_query?: string })[], attempt: number): Promise<EvaluatedImage[]> => {
    try {
      return await evaluateBatchV2(batch, brief, opts);
    } catch (err) {
      console.error(`[curator v2] batch of ${batch.length} failed (attempt ${attempt}):`, err instanceof Error ? err.message : err);
      if (attempt === 1 && batch.length > 1) {
        const half = Math.ceil(batch.length / 2);
        const a = await run(batch.slice(0, half), 2);
        const b = await run(batch.slice(half), 2);
        return [...a, ...b];
      }
      return batch.map((img) => ({ ...img, ...emptyV2Fields(), gemini_evaluated: false, gemini_rejected: false }));
    }
  };

  for (let i = 0; i < images.length; i += BATCH_SIZE) {
    results.push(...await run(images.slice(i, i + BATCH_SIZE), 1));
  }
  return results;
}
