/**
 * GET  /api/admin/images?topic=...
 *   Returns all non-rejected images for a topic, sorted by featured + quality.
 *
 * POST /api/admin/images
 *   Body: { topic, title, includeIllustration?, curatorV2? }
 *   Searches Wikimedia Commons, Met, Cleveland, LOC, Smithsonian, David Rumsey.
 *   Claude generates source-targeted queries plus an ARTICLE BRIEF from the dossier.
 *
 *   Curator v2 (IMAGE_CURATOR_V2=true, or body.curatorV2=true):
 *     - judge checks accuracy first (tier, culture, period, real object, content flags)
 *     - illustration/artwork searches are opt-in via includeIllustration and can
 *       never be featured
 *     - strict license guard: null/unknown licenses are rejected unless the source
 *       is CC0 or public domain by construction
 *     - a candidate the judge could not evaluate is stored as pending_review,
 *       never suggested
 *   Legacy (flag off): previous behaviour, unchanged.
 *
 * PATCH /api/admin/images
 *   Body: { id, status?, featured?, sort_order? }
 *
 * DELETE /api/admin/images?id=...
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { queryClaude } from '@/lib/research/llm/claude';
import { searchWikimediaImages } from '@/lib/external/wikimedia-images';
import { searchMetMuseumImages } from '@/lib/external/met-museum-images';
import { searchClevelandMuseumImages } from '@/lib/external/cleveland-museum-images';
import { searchLocImages } from '@/lib/external/loc-images';
import { searchSmithsonianImages } from '@/lib/external/smithsonian-images';
import { searchDavidRumseyImages } from '@/lib/external/david-rumsey-images';
import { evaluateImagesForTopic, evaluateImagesAgainstBrief } from '@/lib/external/gemini-image-eval';
import type { ArticleBrief, EvaluatedImage } from '@/lib/external/gemini-image-eval';
import type { WikimediaImage } from '@/lib/external/wikimedia-images';

// ── GET ───────────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const topic = new URL(req.url).searchParams.get('topic');
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('topic_images')
    .select('*')
    .eq('topic', topic)
    .neq('status', 'rejected')
    .order('featured', { ascending: false })
    .order('quality_score', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ images: data ?? [] });
}

// ── POST ──────────────────────────────────────────────────────────────────────

interface QuerySet {
  wikimedia: string[];
  museum: string[];
  map: string[];
  artistic: string[];
}

interface BriefFields {
  cultures: string[];
  periods: string[];
  named_subjects: string[];
  must_not_show: string[];
}

function isCuratorV2(bodyFlag: boolean | undefined): boolean {
  if (typeof bodyFlag === 'boolean') return bodyFlag;
  return process.env.IMAGE_CURATOR_V2 === 'true';
}

/**
 * v2 license guard. Sources that are open by construction pass on source alone.
 * Everything else must carry an explicit open license. Unknown is a reject.
 *   met_museum        query uses isPublicDomain=true
 *   cleveland_museum  query uses cc0=1
 *   smithsonian       adapter filters to CC0 open access
 *   loc               adapter labels Public Domain (residual risk: LOC "rights undetermined" items)
 *   david_rumsey      CC BY-NC-SA, NonCommercial: rejected
 *   wikimedia         must state CC0 / CC BY / CC BY-SA / public domain, and not NC or ND
 */
function isFreeToUseStrict(source: string, license?: string | null): boolean {
  if (source === 'met_museum' || source === 'cleveland_museum' || source === 'smithsonian' || source === 'loc') return true;
  if (source === 'david_rumsey') return false;
  if (!license) return false;
  const l = license.toLowerCase();
  if (/non-?commercial|\bnc\b|no ?deriv|\bnd\b|all rights reserved|fair use|rights managed/.test(l)) return false;
  return /cc0|cc[ -]by|public domain|\bpd\b|pdm|gfdl|attribution/.test(l);
}

/**
 * Free-to-use guard. Sources are already curated to open collections (Wikimedia
 * Commons is free-only; the museums are open-access/PD), so a null/empty license
 * is treated as OK. Only drops entries whose license clearly signals non-free use.
 */
function isFreeToUse(license?: string | null): boolean {
  if (!license) return true;
  return !/all rights reserved|fair use|non-?commercial|\bnc\b|no ?deriv|rights managed|©(?!.*(cc|public domain))/i.test(license);
}

export async function POST(req: NextRequest) {
  const { topic, title, includeIllustration, curatorV2 } = await req.json() as {
    topic: string; title: string; includeIllustration?: boolean; curatorV2?: boolean;
  };
  if (!topic || !title) return NextResponse.json({ error: 'topic and title required' }, { status: 400 });

  const v2 = isCuratorV2(curatorV2);
  // Legacy always searched artwork. v2 only does it when asked.
  const wantIllustration = v2 ? includeIllustration === true : true;

  const supabase = createServerSupabaseClient();

  // Dossier context for the brief (non-fatal if missing: brief degrades to topic/title)
  const { data: dossier } = await supabase
    .from('topic_dossiers')
    .select('summary, key_traditions, driving_question, synthesized_output')
    .eq('topic', topic)
    .maybeSingle();
  const synOutput = (dossier?.synthesized_output ?? null) as Record<string, unknown> | null;
  const dossierSummary: string | null =
    (synOutput?.executive_summary as string | undefined) ??
    (synOutput?.synthesis as string | undefined) ??
    (dossier?.summary as string | null) ?? null;
  const keyTraditions = (dossier?.key_traditions as string[] | null) ?? [];
  const drivingQuestion = (dossier?.driving_question as string | null) ?? null;

  // Claude generates three sets of queries targeted at each source type.
  // IMPORTANT: museum and map queries must be SHORT direct keywords (1–3 words).
  // Museum collection search engines (Met, SI, Cleveland) return far more results
  // from "dragon" or "flood myth" than from compound descriptive phrases.
  const queryResponse = await queryClaude({
    provider: 'claude',
    systemPrompt: `You generate image search queries for a research article across three source types.

CRITICAL RULE for "museum" and "map" queries: use SHORT, DIRECT keywords (1–3 words max).
Museum collection search engines return far more results from "dragon" than "ancient Chinese dragon deity bronze sculpture".
Bad: "Mesopotamian flood narrative cuneiform tablet relief"
Good: "flood myth", "deluge tablet", "Noah ark"

1. wikimedia: 4 documentary queries — sites, maps, photos, diagrams. Can be 2–5 words.
2. museum: 4 SHORT artifact/art keywords — sculptures, pottery, paintings, iconography. 1–3 words each.
3. map: 4 SHORT historical map keywords — for David Rumsey map archive. 1–3 words each. Think: "dragon vein", "ancient flood", "ley line", "world map", "sacred geometry".
4. artistic: 4 queries for ARTISTIC / ILLUSTRATIVE depictions on Wikimedia Commons — paintings, illustrations, engravings, artwork, mythological art of the subject. 2–5 words. e.g. "Anunnaki painting", "Sumerian gods illustration", "ancient astronaut art".

5. brief: what an image fact-checker needs to verify candidates against this article.
   - cultures: the specific cultures or civilizations the article actually covers (e.g. "Sumerian", "Akkadian", "Neo-Assyrian"). Be specific; "ancient" is not a culture.
   - periods: date ranges the article covers, as strings (e.g. "c. 3000-500 BCE").
   - named_subjects: specific artifacts, sites, inscriptions, documents, or people the article names (e.g. "Enuma Elish tablet", "Ziggurat of Ur", "Sumerian King List").
   - must_not_show: image types that would misrepresent the article. Always include "modern fan art" and "AI-generated imagery". Add adjacent cultures often confused with this topic (e.g. for a Sumerian article: "Egyptian material", "Maya material"), and any speculative imagery the article critiques rather than endorses (e.g. "ancient astronaut depictions").

Return ONLY valid JSON: { "wikimedia": [...4], "museum": [...4], "map": [...4], "artistic": [...4], "brief": { "cultures": [], "periods": [], "named_subjects": [], "must_not_show": [] } }`,
    userPrompt: `Article topic: "${topic}"
Article title: "${title}"
${drivingQuestion ? `Driving question: ${drivingQuestion}\n` : ''}${keyTraditions.length ? `Key traditions: ${keyTraditions.join(', ')}\n` : ''}${dossierSummary ? `Article summary:\n${dossierSummary.slice(0, 2500)}\n` : ''}
Generate search queries and the brief. Museum and map queries must be SHORT (1–3 words).

Return ONLY: { "wikimedia": [...], "museum": [...], "map": [...], "artistic": [...], "brief": {...} }`,
    jsonMode: true,
    maxTokens: 1024,
    temperature: 0.3,
  });

  let querySet: QuerySet = { wikimedia: [], museum: [], map: [], artistic: [] };
  let briefFields: BriefFields = { cultures: [], periods: [], named_subjects: [], must_not_show: [] };
  const strArr = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  try {
    const parsed = JSON.parse(queryResponse.text) as Record<string, unknown>;
    querySet.wikimedia = Array.isArray(parsed.wikimedia) ? parsed.wikimedia as string[] : [topic];
    querySet.museum = Array.isArray(parsed.museum) ? parsed.museum as string[] : [topic];
    querySet.map = Array.isArray(parsed.map) ? parsed.map as string[] : [topic];
    querySet.artistic = Array.isArray(parsed.artistic) ? parsed.artistic as string[] : [`${topic} art`];
    const b = (parsed.brief ?? {}) as Record<string, unknown>;
    briefFields = {
      cultures: strArr(b.cultures),
      periods: strArr(b.periods),
      named_subjects: strArr(b.named_subjects),
      must_not_show: Array.from(new Set(['modern fan art', 'AI-generated imagery', ...strArr(b.must_not_show)])),
    };
  } catch {
    querySet = { wikimedia: [topic, title], museum: [topic], map: [topic], artistic: [`${topic} art`, `${topic} painting`] };
    briefFields = { cultures: keyTraditions, periods: [], named_subjects: [], must_not_show: ['modern fan art', 'AI-generated imagery'] };
  }
  if (!wantIllustration) querySet.artistic = [];

  const brief: ArticleBrief = { topic, title, summary: dossierSummary, ...briefFields };

  // Fan out to all five sources in parallel
  const [wikimediaResults, metResults, clevelandResults, locResults, smithsonianResults, rumseyResults, artisticResults] = await Promise.all([
    Promise.all(
      querySet.wikimedia.map((q) => searchWikimediaImages(q, 10).catch(() => [] as WikimediaImage[]))
    ).then((res) => res.flatMap((imgs, i) => imgs.map((img) => ({ ...img, search_query: querySet.wikimedia[i], _source: 'wikimedia' })))),

    Promise.all(
      querySet.museum.map((q) => searchMetMuseumImages(q, 8).catch(() => []))
    ).then((res) => res.flatMap((imgs) => imgs.map((img) => ({ ...img, _source: 'met_museum' })))),

    Promise.all(
      querySet.museum.map((q) => searchClevelandMuseumImages(q, 8).catch(() => []))
    ).then((res) => res.flatMap((imgs) => imgs.map((img) => ({ ...img, _source: 'cleveland_museum' })))),

    Promise.all(
      querySet.map.map((q) => searchLocImages(q, 6).catch(() => []))
    ).then((res) => res.flatMap((imgs) => imgs.map((img) => ({ ...img, _source: 'loc' })))),

    Promise.all(
      querySet.museum.map((q) => searchSmithsonianImages(q, 6).catch(() => []))
    ).then((res) => res.flatMap((imgs) => imgs.map((img) => ({ ...img, _source: 'smithsonian' })))),

    Promise.all(
      querySet.map.map((q) => searchDavidRumseyImages(q, 6).catch(() => []))
    ).then((res) => res.flatMap((imgs) => imgs.map((img) => ({ ...img, _source: 'david_rumsey' })))),

    // Artistic / illustrative depictions from Wikimedia Commons (free-license).
    Promise.all(
      querySet.artistic.map((q) => searchWikimediaImages(q, 8).catch(() => [] as WikimediaImage[]))
    ).then((res) => res.flatMap((imgs, i) => imgs.map((img) => ({ ...img, search_query: querySet.artistic[i], _source: 'wikimedia' })))),
  ]);

  // Deduplicate by image_url across all sources, keep top N by quality.
  // Drop anything not clearly free-to-use (hard requirement for a public site).
  // v2: strict guard, and a larger pre-cut so the judge (not resolution) decides relevance.
  const seen = new Set<string>();
  const licenseRejected: string[] = [];
  const preCut = v2 ? Number(process.env.IMAGE_CURATOR_PRECUT ?? 90) : 60;
  const deduped = [...wikimediaResults, ...metResults, ...clevelandResults, ...locResults, ...smithsonianResults, ...rumseyResults, ...artisticResults]
    .filter((img) => {
      if (!img.image_url || seen.has(img.image_url)) return false;
      const ok = v2 ? isFreeToUseStrict(img._source, img.license) : isFreeToUse(img.license);
      if (!ok) { licenseRejected.push(img._source); return false; }
      seen.add(img.image_url);
      return true;
    })
    .sort((a, b) => b.quality_score - a.quality_score)
    .slice(0, preCut);

  if (deduped.length === 0) {
    return NextResponse.json({ ok: true, found: 0, message: 'No images found across any source' });
  }

  // Visual Curator (Gemini vision): structured verdict + auto-reject junk
  // Legacy: aesthetics judge, failures pass through as suggested.
  // v2: accuracy judge against the brief, failures held as pending_review.
  const evaluated: EvaluatedImage[] = v2
    ? await evaluateImagesAgainstBrief(deduped, brief, { allowIllustration: wantIllustration })
    : await evaluateImagesForTopic(deduped, topic, title).catch(() =>
        deduped.map((img) => ({
          ...img,
          gemini_verdict: null,
          gemini_aesthetic_score: null,
          gemini_literal: null,
          gemini_alignment: null,
          gemini_caption: null,
          gemini_tweaks: null,
          gemini_alternatives: null,
          gemini_rejected: false,
        }))
      );

  const passedImages = evaluated.filter((img) => !img.gemini_rejected && img.gemini_evaluated !== false);
  const rejectedImages = evaluated.filter((img) => img.gemini_rejected);
  const heldImages = evaluated.filter((img) => img.gemini_evaluated === false);

  type WithSource = typeof evaluated[0] & { _source?: string };
  const getSource = (img: WithSource) => img._source ?? 'wikimedia';
  const statusFor = (img: EvaluatedImage): 'suggested' | 'rejected' | 'pending_review' => {
    if (img.gemini_rejected) return 'rejected';
    if (v2 && img.gemini_evaluated === false) return 'pending_review';
    return 'suggested';
  };

  // Upsert (skip on conflict = don't overwrite admin decisions)
  const rows = evaluated.map((img) => ({
    topic,
    source: getSource(img),
    search_query: img.search_query ?? null,
    title: img.title,
    description: img.description ?? img.gemini_literal,
    image_url: img.image_url,
    thumbnail_url: img.thumbnail_url,
    source_page_url: img.source_page_url,
    license: img.license,
    license_url: img.license_url,
    attribution: img.attribution,
    author: img.author,
    date_created: img.date_created,
    width: img.width || null,
    height: img.height || null,
    mime_type: img.mime_type,
    quality_score: img.quality_score,
    status: statusFor(img),
    gemini_verdict: img.gemini_verdict,
    gemini_aesthetic_score: img.gemini_aesthetic_score,
    gemini_literal: img.gemini_literal,
    gemini_alignment: img.gemini_alignment,
    gemini_caption: img.gemini_caption,
    gemini_tweaks: img.gemini_tweaks,
    gemini_alternatives: img.gemini_alternatives,
    // v2 accuracy columns (migration 006). Null under legacy.
    ...(v2 ? {
      tier: img.gemini_tier ?? null,
      depicted_culture: img.gemini_depicted_culture ?? null,
      depicted_period: img.gemini_depicted_period ?? null,
      is_real_object: img.gemini_is_real_object ?? null,
      accuracy_verdict: img.gemini_accuracy_verdict ?? null,
      accuracy_reason: img.gemini_accuracy_reason ?? null,
      content_flags: img.gemini_content_flags ?? null,
      reject_reason: img.gemini_reject_reason ?? null,
      curator_version: 2,
      provenance: {
        source: getSource(img),
        source_page_url: img.source_page_url,
        license: img.license,
        license_url: img.license_url,
        attribution: img.attribution,
        author: img.author,
        date_created: img.date_created,
        search_query: img.search_query ?? null,
        judged_at: new Date().toISOString(),
      },
    } : {}),
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from('topic_images')
    .upsert(rows, { onConflict: 'topic,image_url', ignoreDuplicates: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const sourceCounts = {
    wikimedia: passedImages.filter((i) => getSource(i) === 'wikimedia').length,
    met_museum: passedImages.filter((i) => getSource(i) === 'met_museum').length,
    cleveland_museum: passedImages.filter((i) => getSource(i) === 'cleveland_museum').length,
    loc: passedImages.filter((i) => getSource(i) === 'loc').length,
    smithsonian: passedImages.filter((i) => getSource(i) === 'smithsonian').length,
    david_rumsey: passedImages.filter((i) => getSource(i) === 'david_rumsey').length,
  };

  const rejectReasons: Record<string, number> = {};
  for (const img of rejectedImages) {
    const key = (img.gemini_reject_reason ?? 'legacy').split(':')[0];
    rejectReasons[key] = (rejectReasons[key] ?? 0) + 1;
  }

  return NextResponse.json({
    ok: true,
    curator: v2 ? 'v2' : 'legacy',
    found: passedImages.length,
    rejected: rejectedImages.length,
    pending_review: heldImages.length,
    license_rejected: licenseRejected.length,
    reject_reasons: rejectReasons,
    sources: sourceCounts,
    queries: querySet,
    brief: v2 ? brief : undefined,
  });
}

// ── PATCH ─────────────────────────────────────────────────────────────────────

export async function PATCH(req: NextRequest) {
  const body = await req.json() as { id: string; status?: string; featured?: boolean; sort_order?: number };
  const { id, ...updates } = body;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { error } = await supabase
    .from('topic_images')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// ── DELETE ────────────────────────────────────────────────────────────────────

export async function DELETE(req: NextRequest) {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from('topic_images').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
