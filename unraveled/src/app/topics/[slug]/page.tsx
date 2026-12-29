import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ConvergenceMap } from '@/components/viz/ConvergenceMap';
import { FIT_WITHOUT_SCROLL, NarrativeTimeline } from '@/components/viz/NarrativeTimeline';
import { SharedElementsGrid } from '@/components/viz/SharedElementsGrid';
import { GRID_CHECKED_SLUGS } from '@/lib/gate/grid';
import { TraditionNetwork } from '@/components/viz/TraditionNetwork';
import { getDossier } from '@/lib/research/storage/dossiers';
import { applyEdits, applyHides, baseName, dropDanglingCitations, hiddenCultureBases, shownItems } from '@/lib/gate/hides';
import { Prose } from '@/components/topic/Prose';
import { parsePlan, readerPlan } from '@/lib/gate/reader-plan';
import { isAdminViewer } from '@/lib/auth';
import type { ReportRow } from '@/lib/gate/types';
import { slugToTopic, getTopicEntities } from '@/lib/topics';
import { FLOOD_NARRATIVES, MIN_MAP_TRADITIONS, sourcedTraditions } from '@/lib/viz/topics/flood';
import { synthesisToVizNarratives } from '@/lib/viz/transform';
import { getTopicMedia } from '@/lib/research/intelligence/gatherer';
import { MediaSection } from '@/components/media/MediaSection';
import { TopicTOC } from '@/components/TopicTOC';
import { RelatedResearch } from '@/components/RelatedResearch';
import { ComponentRenderer } from '@/components/interactive/ComponentRenderer';
import { FeedbackForm } from '@/components/FeedbackForm';
import { ContentGate } from '@/components/ContentGate';
import { ShareButtons } from '@/components/ShareButtons';
import { DrivingQuestion } from '@/components/DrivingQuestion';
import type { SynthesizedOutput } from '@/lib/research/types';
import { normalizeWhitespace } from '@/lib/text';
import { pagePlacement } from '@/lib/topic-image-slots';
import type { TocSection } from '@/components/TopicTOC';
import type { ComponentRecord } from '@/lib/interactive/types';
import { ViewToggle } from '@/components/topic/ViewToggle';
import { loadEntityIndex, segmentText } from '@/lib/entity-linker';
import { REPORT_TYPE_LABEL, REPORT_TYPE_METHOD } from '@/lib/research/report-type';
import { HEALTH_DISCLAIMER, showsHealthNote } from '@/lib/research/health-sensitivity';
import { safetyNoteFor } from '@/lib/research/safety-notes';
import { SafetyNote } from '@/components/topic/SafetyNote';
import { LinkedText } from '@/components/LinkedText';
import { CitedText } from '@/components/CitedText';
import { MaybeCited } from '@/components/MaybeCited';
import { AudioHero } from '@/components/topic/AudioHero';
import { OverviewSummary } from '@/components/topic/OverviewSummary';
import { OriginContext } from '@/components/topic/OriginContext';
import { TopFindings, shownExplanations } from '@/components/topic/TopFindings';
import { DebateTeaser } from '@/components/topic/DebateTeaser';
import { AddedSection, AddedSectionBody, sectionAnchor } from '@/components/topic/AddedSection';
import { overviewFindingCount } from '@/lib/gate/overview-count';
import { hasCitationMarkers } from '@/lib/citation-markers';
import { TraditionSamples } from '@/components/topic/TraditionSamples';
import { SignupCTA } from '@/components/topic/SignupCTA';
import { Paras } from '@/components/Paras';
import { reportTitle } from '@/lib/report-title';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.unraveledtruth.com';

// Article content lives in the DB (synthesized_output) and gets edited after
// publish (e.g. editorial fixes), so the page can't be cached forever. ISR: serve
// cached HTML, regenerate at most once a minute so content edits appear without a
// redeploy. (Profile routes use force-dynamic; articles are higher-traffic, so
// ISR keeps them cheap.) Cache Components is off, so this classic config applies.
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const topic = await slugToTopic(slug);
  if (!topic) return {};
  const dossier = await getDossier(topic);
  if (!dossier) return {};

  // Keywords and tags come from the same approved plan as the page, so a hidden
  // tradition leaves the metadata too.
  let output = dossier.synthesized_output as SynthesizedOutput | null;
  if (output) {
    try {
      const plan = await readerPlan(dossier.id, slug);
      const { createServerSupabaseClient } = await import('@/lib/supabase');
      const { data: meta } = await createServerSupabaseClient().from('topic_dossiers').select(READER_COLUMNS).eq('topic', topic).single();
      const stored = { ...(meta ?? {}), id: dossier.id, topic, slug, title: dossier.title ?? topic, synthesized_output: output } as unknown as ReportRow;
      output = applyHides(plan.edits.length ? applyEdits(stored, plan.edits) : stored, plan.hides).synthesized_output as unknown as SynthesizedOutput;
    } catch (err) {
      console.error(`[topic] reader plan for ${slug} could not be applied to metadata:`, err);
    }
  }
  const title = reportTitle({ synthesized_output: output, title: dossier.title, topic });
  const description = normalizeWhitespace(dossier.summary ?? output?.executive_summary ?? '').slice(0, 155);
  const canonicalUrl = `${BASE_URL}/topics/${slug}`;

  // OG image = the page's hero image (same placement as the page body). Social
  // design variants are never used: they bake in a headline that goes stale when
  // the dossier is retitled, and they're square post graphics, not link cards.
  const { createServerSupabaseClient } = await import('@/lib/supabase');
  const supabase = createServerSupabaseClient();
  const { data: ogCandidates } = await supabase
    .from('topic_images')
    .select('id, status, featured, source, sort_order, quality_score, image_url, cropped_url')
    .eq('topic', topic)
    .eq('status', 'approved');
  const heroImg = pagePlacement(ogCandidates ?? []).hero;

  const ogImageFallback = heroImg?.cropped_url ?? heroImg?.image_url;
  const traditionsForOg = (output?.traditions_analyzed ?? []).length;
  const generatedOg = `${BASE_URL}/api/og?title=${encodeURIComponent(title)}&traditions=${traditionsForOg}`;
  const ogImage = ogImageFallback ?? generatedOg;
  const keywords = output?.traditions_analyzed ?? [];

  return {
    title: { absolute: `${title} — Unraveled Truth` },
    description,
    keywords,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'article',
      title: `${title} — Unraveled Truth`,
      description,
      url: canonicalUrl,
      siteName: 'Unraveled',
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
      publishedTime: (dossier as Record<string, unknown>).published_at as string | undefined,
      modifiedTime: dossier.updated_at,
      tags: keywords,
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} — Unraveled Truth`,
      description,
      images: [ogImage],
    },
  };
}

// Flood slugs get the richer hand-curated data with spread connections
const FLOOD_SLUGS = new Set([
  'the-great-flood',
  'the-great-flood-cross-civilizational-evidence',
]);

/** The report fields outside synthesized_output that readers see; reader-plan edits can target them. */
const READER_COLUMNS = 'audio_url, llm_perspectives, quick_brief, published_at, updated_at, slug, selected_components, driving_question, overview_summary, overview_advocate_summary, overview_skeptic_summary, overview_findings, narrative_bridge, finding_connectors, debate_intro, section_transitions, origin_context';

/** Scores are hidden from readers (Mike, 24 Dec). Kept in the data; flip only with a decision on record. */
const SHOW_SCORES = false;

/** Fewer traditions than this and the shared-elements grid and its diagram are hidden (24 Dec). */
const MIN_GRID_TRADITIONS = 4;

export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string; preview?: string; candidate?: string }>;
}) {
  const [{ slug }, { view, preview, candidate }] = await Promise.all([params, searchParams]);
  const viewMode: 'overview' | 'deep' = view === 'deep' ? 'deep' : 'overview';
  // Admin preview of a version waiting for approval (approval screen). Never shown to readers.
  const candidatePlan = candidate && /^[0-9a-f-]{36}$/.test(candidate) && (await isAdminViewer())
    ? await (await import('@/lib/gate/release-data')).candidatePreview(candidate) : null;
  const topic = candidatePlan?.topic ?? await slugToTopic(slug);
  if (!topic) notFound();

  const dossier = await getDossier(topic);
  if (!dossier) notFound();

  const storedOutput = dossier.synthesized_output as SynthesizedOutput;
  if (!storedOutput) notFound();
  storedOutput.title = normalizeWhitespace(storedOutput.title);
  if (storedOutput.subtitle) storedOutput.subtitle = normalizeWhitespace(storedOutput.subtitle);

  // Only treat this as having a convergence score when the topic is an actual
  // cross-tradition comparison — single-subject investigations don't get one.
  const hasConvergenceScore = storedOutput.convergence_breakdown
    ? storedOutput.convergence_breakdown.applicable
    : storedOutput.convergence_score > 0;

  // Fetch approved media (anchors + discovered) — ordered: anchors first, then by quality
  const mediaItems = await getTopicMedia(topic);

  const allEntities = await getTopicEntities(dossier.id);

  // Fetch approved images + audio
  const { createServerSupabaseClient } = await import('@/lib/supabase');
  const supabase = createServerSupabaseClient();

  const [{ data: topicImages }, { data: storedMeta }] = await Promise.all([
    supabase
      .from('topic_images')
      .select('id, status, title, description, image_url, thumbnail_url, cropped_url, source_page_url, license, license_url, attribution, author, width, height, featured, hero_position, gemini_caption, source, sort_order, quality_score')
      .eq('topic', topic)
      .eq('status', 'approved')
      .order('featured', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('quality_score', { ascending: false })
      .limit(12),
    supabase
      .from('topic_dossiers')
      .select(READER_COLUMNS)
      .eq('topic', topic)
      .single(),
  ]);

  // Safe removals: hide, never delete. The page renders a filtered copy, so a
  // hidden section leaves no gap. Only a local preview supplies hides for now.
  // Always rendered through applyHides: it also strips raw markdown and scores.
  const plan = candidatePlan && candidatePlan.dossier_id === dossier.id ? parsePlan(candidatePlan.plan) : await readerPlan(dossier.id, slug, preview);
  const stored = { ...(storedMeta ?? {}), id: dossier.id, topic, slug, title: dossier.title ?? topic, synthesized_output: storedOutput } as unknown as ReportRow;
  let shown: ReportRow;
  try {
    shown = applyHides(plan.edits.length ? applyEdits(stored, plan.edits) : stored, plan.hides);
  } catch (err) {
    // A plan that no longer fits the stored report is ignored, never half-applied.
    console.error(`[topic] reader plan for ${slug} could not be applied:`, err);
    shown = applyHides(stored, []);
  }
  // A citation number with no listed source is never shown as a link (R57); it is logged for repair.
  { const d = dropDanglingCitations(shown); if (d.dropped.length) { console.warn(`[topic] ${slug}: citation numbers with no source left out: ${d.dropped.join(', ')}`); shown = d.report; } }
  const output = shown.synthesized_output;
  const hiddenBases = hiddenCultureBases(plan.hides);
  // In a candidate preview the cards are the candidate's: the cards it shows, with its wording.
  const candCards = candidatePlan ? new Map(candidatePlan.cards.map((c) => [`${c.kind}:${c.slug}`, c])) : null;
  const entities = allEntities
    .filter((e) => !plan.hideEntities.includes(e.slug) && (!candCards || candCards.has(`${e.kind}:${e.slug}`)))
    .map((e) => { const c = candCards?.get(`${e.kind}:${e.slug}`); return c ? { ...e, bio: c.bio, context: c.context ?? null } : e; });
  const shownCultureBases = Object.keys(output.how_cultures_describe).map(baseName);
  const dossierMeta = { ...storedMeta, ...Object.fromEntries(Object.entries(shown).filter(([k]) => storedMeta && k in storedMeta)) } as typeof storedMeta;

  // Hero, inline images and gallery; same placement the admin Media tab shows.
  const placement = pagePlacement(topicImages ?? []);
  const heroImage = placement.hero;
  const galleryImages = [placement.inline1, placement.inline2, placement.inline3, ...placement.gallery]
    .filter((i) => i !== null);
  // Audio is hidden when the report's text has changed, until it is re-recorded (24 Dec).
  const audioUrl = plan.hideAudio ? null : (dossierMeta?.audio_url ?? null);
  const quickBrief = (dossierMeta?.quick_brief as string | null) ?? null;
  const drivingQuestion = (dossierMeta?.driving_question as string | null) ?? null;
  const publishedAt = (dossierMeta?.published_at as string | null) ?? null;
  const updatedAt = (dossierMeta?.updated_at as string | null) ?? null;
  const selectedComponents = ((dossierMeta?.selected_components ?? []) as ComponentRecord[]).filter((c) => c.enabled);

  // Overview mode fields (fall back to existing content if not yet populated)
  const overviewSummary: string =
    (dossierMeta?.overview_summary as string | null) ??
    quickBrief ??
    output.executive_summary.split('\n\n').slice(0, 3).join('\n\n');
  const overviewAdvocate = (dossierMeta?.overview_advocate_summary as string | null) ?? null;
  const overviewSkeptic = (dossierMeta?.overview_skeptic_summary as string | null) ?? null;
  const overviewFindings = (dossierMeta?.overview_findings as string[] | null) ?? undefined;
  const narrativeBridge = (dossierMeta?.narrative_bridge as string | null) ?? null;
  const findingConnectors = (dossierMeta?.finding_connectors as string[] | null) ?? null;
  const debateIntro = (dossierMeta?.debate_intro as string | null) ?? null;
  const sectionTransitions = (dossierMeta?.section_transitions as string[] | null) ?? null;
  const originContext = (dossierMeta?.origin_context as string | null) ?? null;
  // Sections an approved plan adds (shown in both views, before the debate) and whether the overview cites sources.
  const addedSections = shown.added_sections ?? [];
  const overviewCites = [overviewSummary, originContext, narrativeBridge, debateIntro, overviewAdvocate, overviewSkeptic, ...shownExplanations(output.jaw_drop_layers, overviewFindings, overviewFindingCount(shown)), ...(findingConnectors ?? []), ...(sectionTransitions ?? []), ...addedSections.map((x) => x.text)].some((t) => hasCitationMarkers(t));

  // Load entity index for auto-linking mentions in text
  const entityIndex = await loadEntityIndex();
  const traditionEntries = Object.entries(output.how_cultures_describe) as [string, string][];
  const traditionSamples = traditionEntries.slice(0, 2) as [string, string][];

  // Helper: pull a specific component for contextual inline placement
  function getComponent(id: string): ComponentRecord | undefined {
    return selectedComponents.find((c) => c.id === id);
  }

  const canonicalUrl = `${BASE_URL}/topics/${slug}`;

  // ── JSON-LD schemas ────────────────────────────────────────────────────────
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'ScholarlyArticle',
    headline: output.title,
    description: dossier.summary?.slice(0, 160) ?? output.executive_summary?.slice(0, 160),
    author: { '@type': 'Organization', name: 'Unraveled', url: BASE_URL },
    publisher: {
      '@type': 'Organization',
      name: 'Unraveled',
      logo: { '@type': 'ImageObject', url: `${BASE_URL}/logo.png` },
    },
    mainEntityOfPage: canonicalUrl,
    ...(publishedAt ? { datePublished: publishedAt } : {}),
    ...(updatedAt ? { dateModified: updatedAt } : {}),
    keywords: output.traditions_analyzed.join(', '),
    citation: output.sources
      .filter((s) => s.url || s.title)
      .slice(0, 20)
      .map((s) => ({
        '@type': 'ScholarlyArticle',
        name: s.title,
        ...(s.author ? { author: s.author } : {}),
        ...(s.url ? { url: s.url } : {}),
      })),
    ...(heroImage ? { image: heroImage.cropped_url ?? heroImage.image_url } : {}),
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Research', item: `${BASE_URL}/topics` },
      { '@type': 'ListItem', position: 3, name: output.title, item: canonicalUrl },
    ],
  };

  const shownQuestions = shownItems(output.open_questions);
  const faqSchema = shownQuestions.length > 0 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: shownQuestions.slice(0, 8).map((q) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: `This question remains open in the current research. See the full evidence dossier at ${canonicalUrl} for the advocate and skeptic cases.`,
      },
    })),
  } : null;

  // Map/timeline are only shown when:
  //  - It's a flood topic (always has rich hand-curated data), OR
  //  - The convergence_map component is in selectedComponents and enabled
  const mapEnabled = FLOOD_SLUGS.has(slug) || !!getComponent('convergence_map')?.enabled;
  const timelineEnabled = FLOOD_SLUGS.has(slug) || !!getComponent('narrative_timeline')?.enabled;
  const vizNarratives = mapEnabled || timelineEnabled
    ? (FLOOD_SLUGS.has(slug)
      // Hand-curated map data: a culture whose entry is hidden leaves the map and timeline too.
      // Only markers whose date was checked against a readable source (24 Dec), for traditions shown on the page.
      ? FLOOD_NARRATIVES.filter((n) => n.verified && !hiddenBases.has(baseName(n.tradition)) && (/Record$/.test(n.tradition) || shownCultureBases.some((b) => baseName(n.tradition) === b || baseName(n.tradition).split("/").includes(b))))
      : synthesisToVizNarratives(output))
    : [];

  const showResearchSummary = !!quickBrief;
  // A comparison grid (and its connection diagram) needs enough traditions to compare.
  const gridTraditions = new Set(output.shared_elements_matrix.flatMap((e) => Object.entries(e.traditions ?? {}).filter(([, v]) => v).map(([t]) => t)));
  const showGrid = GRID_CHECKED_SLUGS.has(slug) && output.shared_elements_matrix.length > 0 && gridTraditions.size >= MIN_GRID_TRADITIONS;

  const mapMarkers = vizNarratives.length;
  // The flood map waits for enough sourced traditions to show a spread (Mike, 25 Dec).
  const showMap = mapEnabled && vizNarratives.length > 0 && (!FLOOD_SLUGS.has(slug) || sourcedTraditions(vizNarratives) >= MIN_MAP_TRADITIONS);
  // The timeline leaves out geological events; with fewer than two dated traditions it says nothing (24 Dec).
  const timelineDates = vizNarratives.filter((n) => n.type !== 'geological').length;
  const showTimeline = timelineEnabled && timelineDates >= 2;

  // ── Table of Contents ──────────────────────────────────────────────────────
  const tocSections: TocSection[] = [
    ...(quickBrief || output.executive_summary ? [{ id: 'quick-brief', label: 'Quick Brief' }] : []),
    ...(showMap ? [{ id: 'geographic-spread', label: 'Geographic Spread' }] : []),
    ...(showTimeline ? [{ id: 'chronology', label: 'Chronology' }] : []),
    { id: 'the-evidence', label: 'The Evidence' },
    ...(showResearchSummary ? [{ id: 'research-summary', label: 'Summary' }] : []),
    ...addedSections.filter((x) => x.place === 'before_debate').map((x) => ({ id: sectionAnchor(x.id), label: x.title })),
    { id: 'the-debate', label: 'The Debate' },
    ...addedSections.filter((x) => x.place === 'after_debate').map((x) => ({ id: sectionAnchor(x.id), label: x.title })),
    ...(showGrid ? [{ id: 'shared-elements', label: 'Shared Elements' }] : []),
    ...(Object.keys(output.how_cultures_describe).length > 0 ? [{ id: 'in-their-own-words', label: 'How Traditions Tell It' }] : []),
    { id: 'open-questions', label: 'Open Questions' },
    ...(output.sources.length > 0 ? [{ id: 'sources', label: 'Sources' }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col">
      {candidatePlan && (
        <div role="note" style={{ background: '#fbefd5', color: '#5a3d00', padding: '8px 16px', fontSize: 14, textAlign: 'center' }}>
          Preview of version {candidatePlan.fingerprint.slice(0, 8)}, waiting for your approval. Readers do not see this.
        </div>
      )}
      {/* ── Structured Data ───────────────────────────────────────────────── */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />
      )}

      {viewMode === 'deep' && <TopicTOC sections={tocSections} />}

      <Header />

      {viewMode === 'deep' && <DrivingQuestion question={drivingQuestion} />}

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      {heroImage ? (
        <section className="relative border-b border-border overflow-hidden" style={{ aspectRatio: '16/7' }}>
          {/* Hero image */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={heroImage.cropped_url ?? heroImage.image_url}
            alt={heroImage.gemini_caption ?? heroImage.title}
            className="absolute inset-0 w-full h-full object-cover"
            style={{ objectPosition: heroImage.hero_position ?? 'center' }}
          />

          {/* Always-dark scrim — mode-independent, ensures legibility on any image */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />

          {/* Content */}
          <div className="relative h-full flex flex-col justify-end px-6 pb-6 pt-16">
            <div className="max-w-[var(--spacing-content)] mx-auto w-full">
              <div className="flex items-end justify-between gap-8">
                {/* Text block — frosted glass card for extra legibility on busy images */}
                <div className="flex-1 rounded bg-black/40 backdrop-blur-[2px] px-5 py-4 max-w-3xl">
                  <div className="flex items-center justify-between mb-2">
                    <ViewToggle slug={slug} currentView={viewMode} />
                    <ShareButtons slug={slug} title={output.title} placement="top" />
                  </div>
                  <h1 className="font-serif text-[clamp(20px,3.8vw,46px)] font-normal leading-[1.05] tracking-tight mb-2 text-white drop-shadow-sm">
                    {output.title}
                  </h1>
                  <p className="text-sm text-white/75 leading-relaxed mb-3 max-w-2xl">
                    {output.subtitle}
                  </p>
                  {output.report_type && (
                    <div className="mb-3 flex items-start gap-2">
                      <span className="font-mono text-[7px] tracking-[0.15em] uppercase text-gold border border-gold/40 px-1.5 py-0.5 rounded shrink-0">{REPORT_TYPE_LABEL[output.report_type]}</span>
                      <span className="text-[11px] text-white/55 leading-snug max-w-xl">{REPORT_TYPE_METHOD[output.report_type]}</span>
                    </div>
                  )}
                  {/* Attribution */}
                  <p className="font-mono text-[7px] text-white/25 mt-3">
                    {imageCredit(heroImage)}
                    {heroImage.source_page_url && (
                      <a href={heroImage.source_page_url} target="_blank" rel="noopener noreferrer" className="ml-1 hover:text-white/45 transition-colors">↗</a>
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="px-6 pt-16 pb-12 border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto">
            <div className="flex items-center justify-between mb-0">
              <ViewToggle slug={slug} currentView={viewMode} />
              <ShareButtons slug={slug} title={output.title} placement="top" />
            </div>
            <div className="flex items-start justify-between gap-8 mt-4">
              <div className="flex-1">
                <h1 className="font-serif text-[clamp(28px,5vw,54px)] font-normal leading-[1.05] tracking-tight mb-3">
                  {output.title}
                </h1>
                <p className="text-lg text-text-secondary leading-relaxed max-w-2xl mb-5">
                  {output.subtitle}
                </p>
                {output.report_type && (
                  <div className="mb-5 flex items-start gap-2">
                    <span className="font-mono text-[9px] tracking-[0.15em] uppercase text-gold border border-gold/30 px-2 py-0.5 rounded shrink-0">{REPORT_TYPE_LABEL[output.report_type]}</span>
                    <span className="text-xs text-text-tertiary leading-snug max-w-xl">{REPORT_TYPE_METHOD[output.report_type]}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Re-check notice — every report is being re-checked by the publishing gate (Dec 2026). It comes off when a
          plan that passed the gate's source check is published (the plan carries sources_rechecked; R65). ── */}
      {!plan.sourcesRechecked && (
      <section className="border-b border-border bg-gold/5">
        <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-4 flex items-start gap-3">
          <span className="font-mono text-[9px] tracking-[0.18em] uppercase text-gold shrink-0 pt-0.5">Note</span>
          <p className="text-xs text-text-secondary leading-relaxed max-w-3xl">We&rsquo;re re-checking every source in this report.</p>
        </div>
      </section>
      )}

      {/* ── Health disclaimer — medical/health reports are not medical advice ── */}
      {safetyNoteFor(slug) ? (
        <SafetyNote note={safetyNoteFor(slug)!} />
      ) : showsHealthNote(output as unknown as Record<string, unknown>) && (
        <section className="border-b border-border bg-gold/5">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-4 flex items-start gap-3">
            <span className="font-mono text-[9px] tracking-[0.18em] uppercase text-gold shrink-0 pt-0.5">Health note</span>
            <p className="text-xs text-text-secondary leading-relaxed max-w-3xl">{HEALTH_DISCLAIMER}</p>
          </div>
        </section>
      )}

      {/* ── Overview Mode ────────────────────────────────────────────────── */}
      {viewMode === 'overview' && (
        <>
          {audioUrl && <AudioHero audioUrl={audioUrl} title={output.title} />}
          <OverviewSummary summary={overviewSummary} />
          {originContext && <OriginContext text={originContext} />}
          <TopFindings
            layers={output.jaw_drop_layers}
            slug={slug}
            overviewExplanations={overviewFindings}
            narrativeBridge={narrativeBridge}
            findingConnectors={findingConnectors}
            maxShown={overviewFindingCount(shown)}
          />
          {addedSections.filter((x) => x.place === 'before_debate').map((x) => <AddedSection key={x.id} section={x} />)}
          <DebateTeaser
            advocateCase={output.advocate_case ?? ''}
            skepticCase={output.skeptic_case ?? ''}
            slug={slug}
            advocateSummary={overviewAdvocate}
            skepticSummary={overviewSkeptic}
            debateIntro={debateIntro}
            transitionIn={sectionTransitions?.[0] ?? null}
          />
          {addedSections.filter((x) => x.place === 'after_debate').map((x) => <AddedSection key={x.id} section={x} />)}
          {traditionSamples.length > 0 && (
            <TraditionSamples
              traditions={traditionSamples}
              slug={slug}
              totalCount={traditionEntries.length}
              transitionIn={sectionTransitions?.[1] ?? null}
              intro={addedSections.some((x) => x.place === 'in_cultures') ? <>{addedSections.filter((x) => x.place === 'in_cultures').map((x) => <AddedSectionBody key={x.id} text={x.text} />)}</> : undefined}
            />
          )}
          {(overviewCites || traditionSamples.some(([, d]) => hasCitationMarkers(d))) && output.sources.length > 0 && <SourcesList sources={output.sources} />}
          <SignupCTA
            topicTitle={output.title}
            slug={slug}
            findingsCount={output.jaw_drop_layers.length}
            traditionsCount={traditionEntries.length}
            hasTimeline={showTimeline}
          />
        </>
      )}

      {/* ── Deep Dive Mode ───────────────────────────────────────────────── */}
      {viewMode === 'deep' && (
        <>

      {/* ── Quick Brief ──────────────────────────────────────────────────── */}
      {(quickBrief || output.executive_summary) && (
        <section className="border-b border-border bg-ground-light/20" id="quick-brief">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-8">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-gold block mb-3">
              Quick Brief
            </span>
            <div className="prose-sm max-w-2xl">
              <Prose text={quickBrief ?? output.executive_summary} />
            </div>
          </div>
        </section>
      )}

      {/* ── Podcast Audio ────────────────────────────────────────────────── */}
      {audioUrl && (
        <section className="border-b border-border bg-ground-light/20">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-5 flex items-center gap-4">
            <div className="shrink-0">
              <span className="font-mono text-[8px] uppercase tracking-widest text-text-tertiary block mb-1">Listen</span>
              <span className="font-mono text-[9px] uppercase tracking-widest text-gold">Audio Overview</span>
            </div>
            <audio
              controls
              src={audioUrl}
              className="flex-1 h-9 accent-gold"
              preload="metadata"
            />
          </div>
        </section>
      )}

      {/* Images are distributed inline between content sections below */}

      {/* ── World Map ─────────────────────────────────────────────────────── */}
      {showMap && (
        <section id="geographic-spread" className="border-b border-border" data-dark>
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-6">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Geographic Spread
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-3">
              Watch the Narratives Light Up Across the Globe
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed max-w-2xl mb-6">
              {mapMarkers} marker{mapMarkers === 1 ? '' : 's'}: traditions described on this page and dated geological events, each placed where it was recorded. Drag the time scrubber to see when each was documented. Click any marker for its source.
            </p>
          </div>
          <div className="max-w-5xl mx-auto px-6 pb-12">
            <ConvergenceMap narratives={vizNarratives} />
          </div>
        </section>
      )}

      {/* ── Timeline ────────────────────────────────────────────────────── */}
      {showTimeline && (
        <section id="chronology" className="border-b border-border" data-dark>
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-6">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Chronology
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-3">
              When Each Tradition Documented the Event
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed max-w-2xl mb-6">
              The documented dates for each tradition described on this page.{timelineDates > FIT_WITHOUT_SCROLL ? ' Scroll right for the full picture.' : ''} Click any marker to see its source.
            </p>
          </div>
          <div className="max-w-5xl mx-auto px-6 pb-12">
            <div className="border border-border">
              <NarrativeTimeline narratives={vizNarratives} />
            </div>
          </div>
        </section>
      )}

      {/* ── Jaw-Drop Layers ──────────────────────────────────────────────── */}
      <section id="the-evidence" className="border-b border-border">
        <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
          <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
            The Evidence
          </span>
          {/* R65: the findings are no longer ordered by how hard they are to explain away. */}
          <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-8">
            What We Found
          </h2>
          <div className="space-y-px">
            {output.jaw_drop_layers.map((layer, i) => (
              <div key={i} className="flex gap-0 border border-border bg-ground-light/20">
                {/* No level bar: the model's level is a ranking, not evidence (24 Dec). */}
                <div className="w-1 shrink-0 bg-gold/40" />
                <div className="flex-1 p-5">
                  <div className="flex items-start gap-4">
                    <span className="font-mono text-[11px] text-gold shrink-0 mt-0.5 w-5">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="flex-1">
                      {layer.title?.trim() && <h3 className="font-serif text-lg sm:text-xl mb-2.5">{layer.title}</h3>}
                      {/* R65: one paragraph per blank-line-separated block; text without breaks renders as before. */}
                      <div className="mb-3"><Paras text={layer.content} className="text-sm text-text-secondary leading-[1.8]" cited="always" /></div>
                      {layer.evidence_hook?.trim() && (
                        <p className="font-mono text-[11px] text-gold/80 border-l-2 border-gold/25 pl-3 italic">
                          {layer.evidence_hook}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Tradition Deep Dive — after Evidence, before image ───────────── */}
      {getComponent('tradition_deep_dive') && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <ComponentRenderer component={getComponent('tradition_deep_dive')!} />
          </div>
        </section>
      )}

      {/* ── Inline image 1 — after Evidence ─────────────────────────────── */}
      {galleryImages[0] && (
        <figure className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-6">
            <a href={galleryImages[0].source_page_url ?? galleryImages[0].image_url} target="_blank" rel="noopener noreferrer" className="block group overflow-hidden">
              <div className="aspect-[16/7] overflow-hidden bg-ground-light/30">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={galleryImages[0].cropped_url ?? galleryImages[0].image_url}
                  alt={galleryImages[0].gemini_caption ?? galleryImages[0].title}
                  className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity duration-300"
                  style={{ objectPosition: galleryImages[0].hero_position ?? 'center' }}
                />
              </div>
            </a>
            <figcaption className="py-3 flex items-start justify-between gap-4">
              <p className="text-xs text-text-secondary leading-snug max-w-2xl">
                {galleryImages[0].gemini_caption ?? galleryImages[0].title}
              </p>
              <p className="font-mono text-[8px] text-text-tertiary shrink-0 text-right">
                {imageCredit(galleryImages[0])}
              </p>
            </figcaption>
          </div>
        </figure>
      )}

      {/* ── Executive Summary — only when a separate brief exists; otherwise the
           brief above already showed it (24 Dec: Tartaria showed it twice) ── */}
      {showResearchSummary && output.executive_summary?.trim() && (
      <section id="research-summary" className="border-b border-border">
        <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
          <h2 className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary font-normal mb-6">
            Research Summary
          </h2>
          <div className="space-y-4">
            {output.executive_summary.split('\n\n').map((p, i) => (
              <p key={i} className="text-sm text-text-secondary leading-[1.85]">
                <LinkedText segments={segmentText(p, entityIndex)} />
              </p>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* ── Inline image 2 — after Summary ──────────────────────────────── */}
      {galleryImages[1] && (
        <figure className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-6">
            <a href={galleryImages[1].source_page_url ?? galleryImages[1].image_url} target="_blank" rel="noopener noreferrer" className="block group overflow-hidden">
              <div className="aspect-[16/7] overflow-hidden bg-ground-light/30">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={galleryImages[1].cropped_url ?? galleryImages[1].image_url}
                  alt={galleryImages[1].gemini_caption ?? galleryImages[1].title}
                  className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity duration-300"
                  style={{ objectPosition: galleryImages[1].hero_position ?? 'center' }}
                />
              </div>
            </a>
            <figcaption className="py-3 flex items-start justify-between gap-4">
              <p className="text-xs text-text-secondary leading-snug max-w-2xl">
                {galleryImages[1].gemini_caption ?? galleryImages[1].title}
              </p>
              <p className="font-mono text-[8px] text-text-tertiary shrink-0 text-right">
                {imageCredit(galleryImages[1])}
              </p>
            </figcaption>
          </div>
        </figure>
      )}

      {addedSections.filter((x) => x.place === 'before_debate').map((x) => <AddedSection key={x.id} section={x} />)}

      {/* ── Advocate vs Skeptic (a hidden case leaves no empty column) ───── */}
      {(output.advocate_case?.trim() || output.skeptic_case?.trim()) && (
      <section id="the-debate" className="border-b border-border">
        <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
          <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
            The Debate
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-4">Two Cases. You Decide.</h2>
          {output.debate_note && (
            <p className="text-sm text-text-secondary leading-relaxed max-w-2xl mb-8 border-l-2 border-gold/40 pl-4">
              {output.debate_note}
            </p>
          )}
          <div className={`grid ${output.advocate_case?.trim() && output.skeptic_case?.trim() ? 'sm:grid-cols-2' : ''} gap-px border border-border`}>
            {output.advocate_case?.trim() && (
            <div className="p-6 bg-ground-light/20">
              <div className="flex items-center gap-2 mb-4">
                <div className="w-1.5 h-1.5 rounded-full bg-teal" />
                <span className="font-mono text-[10px] tracking-[0.2em] uppercase text-teal">The Advocate</span>
              </div>
              <div className="space-y-3">
                {(output.advocate_case ?? '').split('\n\n').filter(Boolean).map((p, i) => (
                  <p key={i} className="text-sm text-text-secondary leading-[1.8]">
                    <LinkedText segments={segmentText(p.replace(/\*\*(.*?)\*\*/g, '$1'), entityIndex)} />
                  </p>
                ))}
              </div>
            </div>
            )}
            {output.skeptic_case?.trim() && (
            <div className={`p-6 bg-ground-light/20 ${output.advocate_case?.trim() ? 'border-t sm:border-t-0 sm:border-l border-border' : ''}`}>
              <div className="flex items-center gap-2 mb-4">
                <div className="w-1.5 h-1.5 rounded-full bg-gold" />
                <span className="font-mono text-[10px] tracking-[0.2em] uppercase text-gold">The Skeptic</span>
              </div>
              <div className="space-y-3">
                {(output.skeptic_case ?? '').split('\n\n').filter(Boolean).map((p, i) => (
                  <p key={i} className="text-sm text-text-secondary leading-[1.8]">
                    <LinkedText segments={segmentText(p.replace(/\*\*(.*?)\*\*/g, '$1'), entityIndex)} />
                  </p>
                ))}
              </div>
            </div>
            )}
          </div>
        </div>
      </section>
      )}
      {addedSections.filter((x) => x.place === 'after_debate').map((x) => <AddedSection key={x.id} section={x} />)}

      {/* ── Where It Stands — neutral post-debate standings, NO winner ────── */}
      {output.where_it_stands && (
        <section id="where-it-stands" className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">After the Debate</span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-2">Where It Stands</h2>
            <p className="text-sm text-text-tertiary max-w-2xl mb-8 leading-relaxed">No verdict — the state of the evidence. You still decide.</p>
            <div className="grid sm:grid-cols-2 gap-6">
              {([
                ['What both sides accept', output.where_it_stands.agreed, 'text-teal'],
                ['What is disputed', output.where_it_stands.disputed, 'text-gold'],
                ['What is still unresolved', output.where_it_stands.unresolved, 'text-text-tertiary'],
                ['What would settle it', output.where_it_stands.would_settle, 'text-text-tertiary'],
              ] as const).filter(([, items]) => shownItems(items).length > 0).map(([label, items, color]) => (
                <div key={label} className="border border-border rounded p-5">
                  <h3 className={`font-mono text-[10px] tracking-[0.18em] uppercase ${color} mb-3`}>{label}</h3>
                  <ul className="space-y-2">
                    {shownItems(items).map((it, i) => (
                      <li key={i} className="text-sm text-text-secondary leading-snug flex gap-2">
                        <span className="text-text-tertiary shrink-0">·</span><span><MaybeCited text={it} /></span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Inline image 3 — after Debate ───────────────────────────────── */}
      {galleryImages[2] && (
        <figure className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-6">
            <a href={galleryImages[2].source_page_url ?? galleryImages[2].image_url} target="_blank" rel="noopener noreferrer" className="block group overflow-hidden">
              <div className="aspect-[16/7] overflow-hidden bg-ground-light/30">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={galleryImages[2].cropped_url ?? galleryImages[2].image_url}
                  alt={galleryImages[2].gemini_caption ?? galleryImages[2].title}
                  className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity duration-300"
                  style={{ objectPosition: galleryImages[2].hero_position ?? 'center' }}
                />
              </div>
            </a>
            <figcaption className="py-3 flex items-start justify-between gap-4">
              <p className="text-xs text-text-secondary leading-snug max-w-2xl">
                {galleryImages[2].gemini_caption ?? galleryImages[2].title}
              </p>
              <p className="font-mono text-[8px] text-text-tertiary shrink-0 text-right">
                {imageCredit(galleryImages[2])}
              </p>
            </figcaption>
          </div>
        </figure>
      )}

      {/* ── Debate Simulator — after The Debate section ──────────────────── */}
      {getComponent('debate_simulator') && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <ComponentRenderer component={getComponent('debate_simulator')!} />
          </div>
        </section>
      )}

      {/* ── Shared Elements + Network ─────────────────────────────────────── */}
      {showGrid && (
        <section id="shared-elements" className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Pattern Analysis
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-3">Shared Structural Elements</h2>
            <p className="text-text-secondary mb-8 max-w-xl text-sm">
              Theme alone is not convergence — structure is. These specific narrative elements appear independently across isolated traditions.
            </p>

            {/* Grid */}
            <div className="border border-border overflow-x-auto mb-10">
              <div className="p-4">
                <SharedElementsGrid matrix={output.shared_elements_matrix} />
              </div>
            </div>

            {/* Network */}
            <div className="grid sm:grid-cols-2 gap-6 items-start">
              <div>
                <p className="font-mono text-[9px] tracking-[0.2em] uppercase text-text-tertiary mb-3">
                  Tradition Connections
                </p>
                <p className="text-sm text-text-secondary mb-4 leading-relaxed">
                  Node size = number of shared elements. Edge thickness = strength of connection. Click any tradition to see what it shares.
                </p>
                <ContentGate requiredRole="paid" feature="Full relationship graph">
                  <div className="border border-border p-4">
                    <TraditionNetwork matrix={output.shared_elements_matrix} />
                  </div>
                </ContentGate>
              </div>
              <div>
                <p className="font-mono text-[9px] tracking-[0.2em] uppercase text-text-tertiary mb-3">
                  Key Findings
                </p>
                <div className="space-y-2">
                  {shownItems(output.key_findings, (kf) => kf.finding).map((kf, i) => (
                    <div key={i} className="flex gap-3 p-3 border border-border bg-ground-light/20">
                      <div>
                        <p className="text-xs text-text-secondary leading-relaxed">
                          <LinkedText segments={segmentText(kf.finding, entityIndex)} />
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── How Cultures Describe ────────────────────────────────────────── */}
      {Object.keys(output.how_cultures_describe).length > 0 && (
        <section id="in-their-own-words" className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <h2 className="font-serif text-2xl sm:text-3xl mb-8">How Each Tradition Tells It</h2>
            {addedSections.filter((x) => x.place === 'in_cultures').map((x) => <div key={x.id} className="mb-8"><AddedSectionBody text={x.text} /></div>)}
            <div className="grid sm:grid-cols-2 gap-px border border-border">
              {Object.entries(output.how_cultures_describe).map(([tradition, description]) => (
                <div key={tradition} className="p-5 bg-ground-light/20 border-b border-r border-border">
                  <span className="font-mono text-[9px] tracking-[0.2em] uppercase text-text-tertiary block mb-2">
                    {tradition}
                  </span>
                  <p className="text-sm text-text-secondary leading-[1.75]"><MaybeCited text={description} /></p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Watch & Listen ───────────────────────────────────────────────── */}
      {mediaItems.length > 0 && (
        <MediaSection items={mediaItems.map((m) => ({
          id: m.id,
          type: m.type as 'youtube' | 'podcast' | 'article' | 'reddit_thread' | 'documentary',
          title: m.title,
          description: m.description ?? null,
          url: m.url,
          embed_url: m.embed_url ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          channel_name: m.channel_name ?? null,
          channel_subscriber_count: m.channel_subscriber_count ?? null,
          view_count: m.view_count ?? null,
          duration_seconds: m.duration_seconds ?? null,
          published_at: m.published_at ?? null,
          quality_score: m.quality_score ?? 0.5,
          is_anchor: m.is_anchor ?? false,
          featured: m.featured ?? false,
        }))} />
      )}

      {/* ── Open Questions ───────────────────────────────────────────────── */}
      <section id="open-questions" className="border-b border-border">
        <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
          <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
            Unresolved
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-3">Open Questions</h2>
          <p className="text-text-secondary mb-6 max-w-xl text-sm">
            What neither the Advocate nor the Skeptic can fully explain.
          </p>
          <div className="space-y-px">
            {shownItems(output.open_questions).map((q, i) => (
              <div key={i} className="flex gap-4 py-4 border-b border-border/50 last:border-b-0">
                <span className="font-mono text-[9px] text-gold shrink-0 mt-0.5">{String(i + 1).padStart(2, '0')}</span>
                <p className="text-sm text-text-secondary leading-relaxed">{q}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── LLM Perspectives (AI comparison) — Phase 1: the graded version
           (engages/qualifies/dismisses/suppresses) is taken down; a cut-off /
           technical refusal was being scored as "suppresses". Parked for a
           neutral, grade-free rebuild. Component + stored data retained. ── */}

      {/* ── Remaining images — small grid before sources ─────────────────── */}
      {galleryImages.length > 3 && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-8 pb-6">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Primary Sources
            </span>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {galleryImages.slice(3).map((img) => (
                <a
                  key={img.id}
                  href={img.source_page_url ?? img.image_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group relative block overflow-hidden border border-border"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-ground-light/30">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.cropped_url ?? img.thumbnail_url ?? img.image_url}
                      alt={img.gemini_caption ?? img.title}
                      className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity duration-300"
                      style={{ objectPosition: img.hero_position ?? 'center' }}
                    />
                  </div>
                  <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-2">
                    <p className="font-mono text-[7px] text-white/60 leading-tight line-clamp-1">
                      {imageCredit(img)}
                    </p>
                  </div>
                </a>
              ))}
            </div>
            <p className="font-mono text-[8px] text-text-tertiary/50 mt-3">
              Images sourced under open licenses. Click any image for full attribution and source.
            </p>
          </div>
        </section>
      )}

      {/* ── Related Research ─────────────────────────────────────────────── */}
      {/* ── Convergence Methodology — the transparent breakdown, always shown when applicable ── */}
      {/* Hidden (24 Dec): no scores on report pages. The count was stored, not recomputed, and rests on the shared-elements grid. */}
      {SHOW_SCORES && hasConvergenceScore && output.convergence_breakdown && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Methodology
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-4">How We Assess Convergence</h2>
            <p className="text-sm text-text-secondary max-w-2xl mb-6 leading-relaxed">
              Convergence here means independent traditions describing the same core elements. We count how many of
              those elements recur across three or more unconnected traditions. It is not a measure of whether any
              claim is true — only of how much the accounts overlap.
            </p>
            <div className="max-w-2xl mb-6">
              <div className="inline-block border border-border rounded px-4 py-3">
                <div className="font-mono text-2xl text-text-primary tabular-nums">
                  {output.convergence_breakdown.convergingElements}<span className="text-text-tertiary text-base">/{output.convergence_breakdown.totalElements}</span>
                </div>
                <div className="font-mono text-[9px] uppercase tracking-wider text-text-tertiary mt-1">Core elements that recur across ≥3 independent traditions</div>
              </div>
            </div>
            <p className="text-xs text-text-tertiary leading-relaxed max-w-xl">
              Related traditions (e.g. Sumerian, Akkadian, Babylonian) are grouped into one independence cluster so
              borrowing between neighbors can&apos;t inflate the count. Circumstantial or speculative evidence is
              noted as such, not treated as independent confirmation.{' '}
              <a href="/method#convergence" className="text-gold hover:underline underline-offset-2">
                Full methodology →
              </a>
            </p>
          </div>
        </section>
      )}
      {getComponent('source_type_breakdown') && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <ComponentRenderer component={getComponent('source_type_breakdown')!} />
          </div>
        </section>
      )}

      <RelatedResearch currentSlug={slug} traditions={output.traditions_analyzed} />

      {/* ── Sources ──────────────────────────────────────────────────────── */}
      {output.sources.length > 0 && <SourcesList sources={output.sources} />}

      {/* ── Share — bottom, more prominent ──────────────────────────────────── */}
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-8 w-full border-t border-border/40">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <span className="font-mono text-[9px] uppercase tracking-widest text-text-tertiary shrink-0">
            Share this research
          </span>
          <ShareButtons slug={slug} title={output.title} placement="bottom" />
        </div>
      </div>

      {/* ── Creator attribution callout ──────────────────────────────────── */}
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 pb-10">
        <div className="border-t border-border/40 pt-6 flex items-center justify-between gap-4 flex-wrap">
          <p className="font-mono text-[9px] text-text-tertiary">
            Want to use this research? Everything here is free with attribution.
          </p>
          <a
            href="/creators"
            className="font-mono text-[9px] text-gold/70 hover:text-gold transition-colors shrink-0"
          >
            See how →
          </a>
        </div>
      </div>

      {/* ── Feedback Form ─────────────────────────────────────────────────── */}
      <FeedbackForm articleId={slug} articleTitle={output.title} />

        </>
      )}

      {/* ── Entities In This Report — near the bottom (24 Dec), unconditional so
           Googlebot's default (overview) crawl still sees it ── */}
      {entities.length > 0 && (
        <section className="border-b border-border">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-12">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Entities In This Report
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-6">
              People &amp; institutions referenced
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {entities.slice(0, 20).map((e) => (
                <a
                  key={`${e.kind}-${e.id}`}
                  href={`/${e.kind === 'person' ? 'people' : 'institutions'}/${e.slug}`}
                  className="block border border-border bg-ground-light/10 p-5 hover:border-gold/30 hover:bg-gold/3 transition-colors group"
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <p className="font-serif text-sm group-hover:text-gold transition-colors leading-snug">
                      {e.name}
                    </p>
                    <span className="font-mono text-[7px] uppercase tracking-widest text-text-tertiary border border-border px-1.5 py-0.5 flex-shrink-0">
                      {e.kind === 'person' ? 'Person' : 'Institution'}
                    </span>
                  </div>
                  <p className="font-mono text-[8px] uppercase tracking-widest text-gold/80 mb-2">
                    {e.role.replace(/_/g, ' ')}
                  </p>
                  {(e.context ?? e.bio) && (
                    <p className="text-xs text-text-tertiary leading-relaxed line-clamp-2">{e.context ?? e.bio}</p>
                  )}
                </a>
              ))}
            </div>
            {entities.length > 20 && (
              <p className="font-mono text-[9px] text-text-tertiary mt-4">+{entities.length - 20} more</p>
            )}
          </div>
        </section>
      )}


      <Footer />
    </div>
  );
}

type Source = SynthesizedOutput['sources'][number];

/** The source list (first three for everyone, the rest for subscribers). Also shown under the overview when its text cites sources. */
function SourcesList({ sources }: { sources: Source[] }) {
  return (
        <section id="sources">
          <div className="max-w-[var(--spacing-content)] mx-auto px-6 pt-12 pb-16">
            <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-text-tertiary">
              Sources
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl mt-2 mb-6">Primary References</h2>
            <div className="space-y-0">
              {/* First 3 sources — visible to everyone */}
              {sources.slice(0, 3).map((s, i) => (
                <SourceRow key={i} s={s} i={i} />
              ))}
            </div>
            {/* Remaining sources — requires free account */}
            {sources.length > 3 && (
              <ContentGate requiredRole="paid" feature="Full linked source bibliography">
                <div className="space-y-0">
                  {sources.slice(3).map((s, i) => (
                    <SourceRow key={i + 3} s={s} i={i + 3} />
                  ))}
                </div>
              </ContentGate>
            )}
          </div>
        </section>
  );
}

function SourceRow({ s, i }: { s: Source; i: number }) {
  return (
    <div id={`source-${i + 1}`} className="flex items-start gap-4 py-3 border-b border-border/40 last:border-b-0 scroll-mt-24">
      <span className="font-mono text-[9px] text-text-tertiary shrink-0 w-5 mt-0.5">
        {String(i + 1).padStart(2, '0')}
      </span>
      <div className="flex-1 min-w-0">
        <span className="text-sm text-text-secondary">
          {s.author && <span className="text-text-primary">{s.author}. </span>}
          <span className="italic">{s.title}</span>
          {s.year && <span className="text-text-tertiary"> ({s.year})</span>}
          {s.page_or_section && <span className="text-text-tertiary">, {s.page_or_section}</span>}
        </span>
        <div className="flex items-center gap-2 mt-1 flex-wrap">
          <span className="font-mono text-[8px] tracking-wider uppercase text-text-tertiary border border-border px-1">
            {(s.source_type ?? '').replace(/_/g, ' ')}
          </span>
          {s.url && (
            <a href={s.url} target="_blank" rel="noopener noreferrer"
              className="font-mono text-[9px] text-gold/60 hover:text-gold truncate max-w-[200px]">
              {s.url}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}


// AI images get a plain "AI Generated" disclosure; the generator's name isn't a credit.
function imageCredit(img: { author: string | null; license: string | null }) {
  if (img.license === 'AI Generated') return 'Image: AI Generated';
  // Self-owned/uploaded images need no attribution clutter (was showing "Site owner · Own").
  if (img.author === 'Site owner' || img.license === 'Own') return '';
  return `${img.author ? `${img.author} · ` : ''}${img.license ?? 'Open license'}`;
}
