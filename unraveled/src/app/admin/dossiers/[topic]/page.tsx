'use client';

/**
 * /admin/dossiers/[topic] — Dossier Workshop detail view (Phase 2).
 * Mirrors every action in the ContentTab's per-dossier expand panel,
 * organized into tabs: Overview · Research · Editorial · Media · Entities · Audio · Social · Settings.
 * Calls the same endpoints as ContentTab — no API changes.
 */

import { useState, useEffect, useCallback, useRef, use } from 'react';
import { pagePlacement, isPageCandidate, SLOTS, SLOT_INFO, type Slot } from '@/lib/topic-image-slots';
import { isAboutOwnProcess } from '@/lib/research/scope-gate';
import { AdminShell } from '../../_components/AdminShell';
import { SIDEBAR_GROUPS } from '../../_components/navigation';
import { AdminSidebar } from '../../_components/AdminSidebar';
import {VersionHistory} from '../../_components/VersionHistory';
import {editorialLabel} from '@/lib/admin-work';
import { StatusBadge } from '../../_components/StatusBadge';



// ── Types ────────────────────────────────────────────────────────────────────

interface ComponentRecord { id: string; label: string; reason: string; enabled: boolean; data: unknown; }

interface Dossier {
  revision: string;
  id: string;
  topic: string;
  title: string;
  slug: string | null;
  related_slugs?: string[] | null;
  editorial_review?: {
    decisions?: {state:string;decidedAt:string;note:string;revision:string}[];
    operator?: {state:string;revision:string;note:string};
    status?: string;
    editorial_summary?: string;
    error?: string;
    flags?: { severity: string; type: string; section: string; excerpt: string; issue: string }[];
  } | null;
  published: boolean;
  featured: boolean;
  best_convergence_score: number;
  key_traditions: string[];
  summary: string | null;
  synthesized_output: Record<string, unknown> | null;
  last_researched_at: string | null;
  published_at: string | null;
  llm_perspectives: unknown[] | null;
  recommended_components: ComponentRecord[] | null;
  selected_components: ComponentRecord[] | null;
  driving_question: string | null;
  overview_summary: string | null;
}

interface EntityRecord {
  id: string;
  full_name?: string;
  name?: string;
  slug: string | null;
  status: string;
  credibility_tier?: string;
  institution_type?: string;
  short_bio: string | null;
  topic_role: string | null;
  topic_context: string | null;
  source: 'extracted' | 'linked';
  research_state?: 'running' | 'done' | 'failed' | null;
  research_error?: string | null;
  research_started_at?: string | null;
}

type EntityType = 'person' | 'institution';

// Matches the server: a run older than this was killed mid-flight.
const RESEARCH_STALE_MS = 6 * 60 * 1000;

function researchPhase(e: EntityRecord, now: number): 'running' | 'failed' | null {
  if (e.research_state === 'failed') return 'failed';
  if (e.research_state !== 'running') return null;
  const started = e.research_started_at ? new Date(e.research_started_at).getTime() : 0;
  return now - started > RESEARCH_STALE_MS ? 'failed' : 'running';
}

function fmtElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

interface TopicImage {
  id: string;
  topic: string;
  source: string;
  title: string;
  description: string | null;
  image_url: string;
  thumbnail_url: string | null;
  source_page_url: string | null;
  license: string | null;
  attribution: string;
  author: string | null;
  width: number | null;
  height: number | null;
  status: 'suggested' | 'approved' | 'rejected' | 'pending_review';
  featured: boolean;
  quality_score: number;
  sort_order?: number | null;
  gemini_verdict: 'approve' | 'approve_with_tweaks' | 'reject' | null;
  gemini_aesthetic_score: number | null;
  gemini_caption: string | null;
  gemini_tweaks: string | null;
  hero_position: string | null;
  cropped_url: string | null;
  // curator v2 (null on legacy rows)
  tier?: 'evidence' | 'context' | 'illustration' | null;
  depicted_culture?: string | null;
  depicted_period?: string | null;
  is_real_object?: boolean | null;
  accuracy_verdict?: 'match' | 'partial' | 'mismatch' | 'unknown' | null;
  accuracy_reason?: string | null;
  content_flags?: string[] | null;
  curator_version?: number | null;
}

interface SocialPiece {
  id: string;
  topic: string;
  platform: string;
  content_type: string;
  status: string;
  text_content: string | null;
  scheduled_at: string | null;
}

type WorkshopTab = 'research' | 'overview' | 'media' | 'entities' | 'publish' | 'editorial' | 'audio' | 'social' | 'settings';

// The workshop is a guided sequence. Tab ids are kept stable for ?tab= deep links.
const STEPS: { id: WorkshopTab; label: string; group: string; blurb: string }[] = [
  { id: 'research',  label: 'Research',          group: 'Before publishing', blurb: 'The research behind the article. This is done once a synthesis exists; add a research round here if something is missing.' },
  { id: 'overview',  label: 'Framing',           group: 'Before publishing', blurb: 'The URL, the driving question and the summary readers see first.' },
  { id: 'media',     label: 'Images',            group: 'Before publishing', blurb: 'Choose the hero image and the images that appear in the article.' },
  { id: 'entities',  label: 'People & groups',   group: 'Before publishing', blurb: 'People and institutions named in the research. Research and publish their profiles, or skip them.' },
  { id: 'publish',   label: 'Review & publish',  group: 'Go live',           blurb: 'Check everything is ready, then put the article live.' },
  { id: 'editorial', label: 'Editorial check',   group: 'After publishing',  blurb: 'An AI review of the live article for errors and weak spots. Apply or dismiss each flag.' },
  { id: 'audio',     label: 'Audio',             group: 'After publishing',  blurb: 'A narrated podcast version of the article.' },
  { id: 'social',    label: 'Social',            group: 'After publishing',  blurb: 'Posts that promote the article. Approve and schedule them in the Social content.' },
  { id: 'settings',  label: 'Advanced',          group: 'Advanced',          blurb: 'Hero image prompts for outside tools, and interactive components on the article.' },
];
const ALIASES: Record<string, WorkshopTab> = { overview: 'overview', framing: 'overview', images: 'media', people: 'entities' };

const SESSION_STATUS_LABELS: Record<string, string> = {
  pending:         'Queued',
  researching:     'Layer 1 — Research agents',
  researched:      'Layer 1 complete',
  cross_validating:'Layer 2 — Cross-validation',
  converging:      'Layer 3 — Convergence',
  debating:        'Layer 4 — Debate',
  synthesizing:    'Layer 5 — Synthesis',
  complete:        'Complete',
  failed:          'Failed',
  pending_review:  'Awaiting Review',
};

// ── Helpers ──────────────────────────────────────────────────────────────────

async function safeJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text); }
  catch {
    if ([504, 502, 503, 408].includes(res.status)) {
      throw new Error(`Request timed out (${res.status}). The pipeline runs for 3–5 minutes — try again or check Vercel logs.`);
    }
    throw new Error(`Server error (${res.status}): ${text.slice(0, 120)}`);
  }
}

// ── Readiness computation ────────────────────────────────────────────────────

type StepState = 'done' | 'todo' | 'optional' | 'locked' | 'loading' | 'unavailable';

function computeSteps(
  dossier: Dossier | null,
  entities: { people: EntityRecord[]; institutions: EntityRecord[] } | null,
  images: TopicImage[] | null,
  audioUrl: string | null | undefined,
  socialCount: number,
  hasSession: boolean,
): Record<WorkshopTab, { state: StepState; note?: string }> | null {
  const d = dossier;
  if (!d) return null;
  const framingMissing = [!d.slug && 'URL', !d.driving_question && 'driving question', !d.overview_summary && 'summary'].filter(Boolean);
  const allEntities = entities ? [...entities.people, ...entities.institutions] : [];
  const toReview = allEntities.filter((e) => e.status === 'needs_review').length;
  const unpublishedDrafts = allEntities.filter((e) => e.status === 'draft').length;
  const hero = images ? pagePlacement(images).hero : null;
  return {
    research:  d.synthesized_output ? { state: 'done' } : { state: 'todo', note: 'No synthesis yet' },
    overview:  framingMissing.length === 0 ? { state: 'done' } : { state: 'todo', note: `Missing ${framingMissing.join(', ')}` },
    media:     images === null ? { state: 'loading' } : hero ? { state: 'done' } : { state: 'todo', note: 'No hero image' },
    entities:  !hasSession ? { state: 'optional', note: 'No research session' }
             : entities === null ? { state: 'loading' }
             : toReview > 0 ? { state: 'todo', note: `${toReview} to review` }
             : { state: 'done', note: unpublishedDrafts > 0 ? `${unpublishedDrafts} draft${unpublishedDrafts === 1 ? '' : 's'} not published` : undefined },
    publish:   d.published ? { state: 'done', note: 'Live' } : { state: 'todo', note: 'Not live yet' },
    editorial: d.published ? { state: 'optional' } : { state: 'locked', note: 'After publishing' },
    audio:     audioUrl ? { state: 'done' } : { state: 'optional' },
    social:    socialCount > 0 ? { state: 'done', note: `${socialCount} posts` } : { state: 'optional' },
    settings:  { state: 'optional' },
  };
}

/** The step to suggest next: the first unfinished required step, else the first untouched after-publish step. */
function nextStepId(steps: ReturnType<typeof computeSteps>): WorkshopTab | null {
  if (!steps) return null;
  const order = STEPS.filter((st) => st.id !== 'settings');
  return order.find((st) => steps[st.id].state === 'todo')?.id
    ?? order.find((st) => steps[st.id].state === 'optional' && st.group === 'After publishing' && st.id !== 'editorial')?.id
    ?? null;
}

// ── Small shared UI atoms ────────────────────────────────────────────────────

function MonoLabel({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)' }}>
      {children}
    </span>
  );
}

function ActionBtn({ onClick, disabled, variant = 'default', title, children }: {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  variant?: 'default' | 'gold' | 'teal' | 'danger' | 'publish';
  children: React.ReactNode;
}) {
  const colors: Record<string, { color: string; border: string; bg: string; hoverBg: string }> = {
    default:  { color: 'var(--color-text-tertiary)', border: 'var(--color-border)', bg: 'transparent', hoverBg: 'var(--color-border)' },
    gold:     { color: 'var(--color-gold)', border: 'var(--color-gold)', bg: 'var(--color-gold-dim)', hoverBg: 'var(--color-gold-dim)' },
    teal:     { color: 'var(--color-teal)', border: 'var(--color-teal)', bg: 'var(--color-teal-dim)', hoverBg: 'var(--color-teal-dim)' },
    danger:   { color: 'var(--status-failed)', border: 'var(--status-failed)', bg: 'var(--status-failed-bg)', hoverBg: 'var(--status-failed-bg)' },
    publish:  { color: '#fff', border: 'var(--color-gold)', bg: 'var(--color-gold)', hoverBg: 'var(--color-gold)' },
  };
  const c = colors[variant];
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: c.color, border: `1px solid ${c.border}`, background: c.bg, padding: '5px 10px', borderRadius: '3px', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1, transition: 'opacity 0.15s' }}
    >
      {children}
    </button>
  );
}

function StatusMsg({ msg }: { msg: string }) {
  if (!msg) return null;
  const isError = msg.startsWith('error') || msg.startsWith('Error') || msg.startsWith('failed') || msg.startsWith('Failed');
  return (
    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: isError ? 'var(--status-failed)' : 'var(--status-complete)' }}>
      {msg}
    </span>
  );
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0 6px', marginTop: '16px' }}>
      <MonoLabel>{label}</MonoLabel>
    </div>
  );
}

// ── Image detail modal ──────────────────────────────────────────────────────

// Editorial purpose of each AI hero angle — the "why this works" context.
const ANGLE_RATIONALE: Record<string, string> = {
  literal: 'Depicts the subject directly and unmistakably — the strongest choice for instant recognition and for thumbnails on search and social.',
  symbolic: 'Trades literal depiction for metaphor and mood — best when the topic is abstract or the literal object would read as visually dull.',
  environmental: 'Places the subject in its world and setting — gives the piece scale, atmosphere, and editorial gravitas.',
  detail: 'An extreme close-up on a single telling detail — builds intrigue and a premium, gallery-like feel.',
};

function angleOf(img: TopicImage): string {
  const t = (img.title || '').toLowerCase();
  return (['literal', 'symbolic', 'environmental', 'detail'].find((a) => t.includes(a))) ?? '';
}

function ImageDetailModal({ img, onClose }: { img: TopicImage | null; onClose: () => void }) {
  if (!img) return null;
  const angle = angleOf(img);
  const rationale = ANGLE_RATIONALE[angle];
  const isAI = img.source?.includes('grok') || img.source?.includes('generated') || img.license === 'AI Generated';
  const label = 'var(--admin-label-sm)';
  const box: React.CSSProperties = { border: '1px solid var(--color-border)', borderRadius: '3px', padding: '12px', background: 'var(--color-ground)' };
  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--color-ground-light)', border: '1px solid var(--color-border)', borderRadius: '4px', maxWidth: '1000px', width: '100%', maxHeight: '90vh', overflow: 'auto', display: 'flex', flexWrap: 'wrap' }}
      >
        {/* Image */}
        <div style={{ flex: '1 1 420px', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '320px' }}>
          <img src={img.cropped_url || img.image_url} alt={img.title} style={{ maxWidth: '100%', maxHeight: '90vh', objectFit: 'contain' }} />
        </div>
        {/* Context */}
        <div style={{ flex: '1 1 360px', minWidth: '320px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div>
              <p style={{ fontFamily: 'var(--font-serif)', fontSize: '18px', color: 'var(--color-text-primary)' }}>{img.title}</p>
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
                {[img.author || img.source, img.width && img.height ? `${img.width}×${img.height}` : null, img.quality_score ? `Q${img.quality_score}` : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            <button onClick={onClose} style={{ fontSize: '18px', color: 'var(--color-text-tertiary)', lineHeight: 1, padding: '2px 6px' }}>✕</button>
          </div>

          {/* Why this image */}
          <div style={box}>
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: label, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>Why this image</p>
            {angle && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-primary)', marginBottom: rationale ? '4px' : 0 }}><strong style={{ textTransform: 'capitalize' }}>{angle} angle.</strong></p>}
            {rationale && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>{rationale}</p>}
            {img.gemini_caption && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', fontStyle: 'italic', marginTop: '6px' }}>{img.gemini_caption}</p>}
            {(img.gemini_verdict || img.gemini_aesthetic_score != null) && (
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: label, color: 'var(--color-text-tertiary)', marginTop: '6px' }}>
                {img.gemini_verdict ? `AI review: ${img.gemini_verdict.replace(/_/g, ' ')}` : ''}{img.gemini_aesthetic_score != null ? ` · aesthetic ${img.gemini_aesthetic_score}/10` : ''}
              </p>
            )}
            {!rationale && !img.gemini_caption && (
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                {img.description ? 'Generated to the house editorial style from the prompt below.' : 'Sourced image — see attribution below.'}
              </p>
            )}
          </div>

          {/* Prompt used */}
          {img.description && (
            <div style={box}>
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: label, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>
                {isAI ? 'Prompt used' : 'Description'}
              </p>
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap', maxHeight: '220px', overflow: 'auto' }}>
                {img.description}
              </p>
            </div>
          )}

          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' }}>
            {img.attribution}{img.license ? ` · ${img.license}` : ''}
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Workshop page ────────────────────────────────────────────────────────────

export default function DossierWorkshopPage({ params }: { params: Promise<{ topic: string }> }) {
  const { topic: rawTopic } = use(params);
  const topic = decodeURIComponent(rawTopic);

  const [activeTab, setActiveTab] = useState<WorkshopTab>('research');
  const dossierLoadedRef = useRef(false);
  // Deep links (e.g. Studio "Needs you") open a step directly: ?tab=entities.
  // Without one, the workshop opens on the suggested next step once data is in.
  const deepLinkedRef = useRef(false);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    const id = t ? (ALIASES[t] ?? (STEPS.some((st) => st.id === t) ? t as WorkshopTab : null)) : null;
    if (id) { setActiveTab(id); deepLinkedRef.current = true; }
  }, []);
  const [dossier, setDossier]   = useState<Dossier | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');

  // Readiness-related loaded state
  const [entities, setEntities] = useState<{ people: EntityRecord[]; institutions: EntityRecord[] } | null>(null);
  const [images, setImages]     = useState<TopicImage[] | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null | undefined>(undefined); // undefined = not yet loaded
  const [socialPieces, setSocialPieces] = useState<SocialPiece[] | null>(null);
  const [modalImage, setModalImage] = useState<TopicImage | null>(null);
  const [placementMsg, setPlacementMsg] = useState('');

  // Overview tab state
  const [slugInput,   setSlugInput]   = useState('');
  const [slugSuggesting, setSlugSuggesting] = useState(false);
  const [publishStatus, setPublishStatus] = useState('');
  const [featStatus,    setFeatStatus]    = useState('');
  const [dqValue, setDqValue] = useState('');
  const [dqStatus, setDqStatus] = useState('');
  const [dqGenerating, setDqGenerating] = useState(false);
  const [overviewGenerating, setOverviewGenerating] = useState(false);
  const [overviewStatus, setOverviewStatus] = useState('');
  const [llmStatus, setLlmStatus] = useState('');
  const [componentGenStatus, setComponentGenStatus] = useState('');
  const [componentsOpen, setComponentsOpen] = useState(false);
  const [componentStatus, setComponentStatus] = useState<Record<string, string>>({});

  // Research tab state
  const [enhanceOpen, setEnhanceOpen] = useState(false);
  const [enhanceQuestions, setEnhanceQuestions] = useState<string[]>(['']);
  const [enhanceSources, setEnhanceSources] = useState('');
  const [enhanceStatus, setEnhanceStatus] = useState('');
  const [deepDiveOpen, setDeepDiveOpen] = useState(false);
  const [deepDiveFocus, setDeepDiveFocus] = useState('');
  const [deepDiveQuestions, setDeepDiveQuestions] = useState('');
  const [deepDiveStatus, setDeepDiveStatus] = useState('');
  const [resynthStatus, setResynthStatus] = useState('');
  const [previewing, setPreviewing] = useState(false);

  // Entities tab state
  const [entitiesOpen, setEntitiesOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractMsg, setExtractMsg] = useState('');
  const [entityStatuses, setEntityStatuses] = useState<Record<string, string>>({});
  const [entityNow, setEntityNow] = useState(() => Date.now());
  const [confirmSkipAll, setConfirmSkipAll] = useState(false);

  // Audio tab state
  const [audioGenerating, setAudioGenerating] = useState(false);
  const [audioMsg, setAudioMsg] = useState('');
  const [audioGeneratedAt, setAudioGeneratedAt] = useState<string | null>(null);

  // Media tab state (search/generate state; images loaded via readiness loader)
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateMsg, setGenerateMsg] = useState('');
  const [heroKeywords, setHeroKeywords] = useState('');
  const [heroReference, setHeroReference] = useState<{ dataUrl: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [cropStatus, setCropStatus] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Social tab state
  const [socialGenerating, setSocialGenerating] = useState(false);
  const [socialMsg, setSocialMsg] = useState('');

  // Editorial tab state
  const [editorialData, setEditorialData] = useState<Array<{ id?: string; slug?: string; editorial_review?: { overall_quality?: string; flags?: Array<{ id: string; severity: string; type: string; section: string; excerpt: string; issue: string; suggested_fix: string; status?: string }> } }> | null>(null);
  const [flagActionStatus, setFlagActionStatus] = useState<Record<string, string>>({});
  const [editorialRunning, setEditorialRunning] = useState(false);
  const [editorialMsg, setEditorialMsg] = useState('');

  // ── Data loading ───────────────────────────────────────────────────────────

  const [profilesFailed, setProfilesFailed] = useState(false);
  const [imagesFailed, setImagesFailed] = useState(false);

  const fetchProfiles = useCallback(async (id: string) => {
    try {
      const response = await fetch('/api/admin/dossier/entities?session_id=' + encodeURIComponent(id));
      if (!response.ok) throw Error();
      const data: { people: EntityRecord[]; institutions: EntityRecord[] } = await response.json();
      setEntities({
        people: data.people.filter(p => p.status !== 'archived'),
        institutions: data.institutions.filter(i => i.status !== 'archived'),
      });
      setProfilesFailed(false);
    } catch {
      setProfilesFailed(true);
    }
  }, []);

  const reloadImages = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/images?topic=' + encodeURIComponent(topic));
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!Array.isArray(data.images)) throw Error();
      setImages(data.images);
      setImagesFailed(false);
    } catch {
      setImagesFailed(true);
    }
  }, [topic]);

  const loadDossier = useCallback(async () => {
    // Only the first load shows the skeleton; reloads after actions update in place.
    if (!dossierLoadedRef.current) setLoading(true);
    setError('');
    try {
      // Load dossier + find session ID in parallel
      const [dossierRes, sessRes] = await Promise.all([
        fetch(`/api/admin/dossier?topic=${encodeURIComponent(topic)}`),
        fetch('/api/admin/sessions?topic='+encodeURIComponent(topic)),
      ]);
      if(!sessRes.ok||!dossierRes.ok)throw Error('Article or investigation unavailable. Reload to retry.');
      const dossierData = await dossierRes.json() as { dossier?: Dossier };
      const sessData    = await sessRes.json()    as { sessions?: Array<{ id: string; topic: string; status: string; created_at: string }> };

      if (!dossierData.dossier) { setError('Dossier not found'); setLoading(false); return; }
      const d = dossierData.dossier;
      setDossier(d);
      dossierLoadedRef.current = true;
      setSlugInput(d.slug ?? '');
      setDqValue(d.driving_question ?? '');
      // Auto-suggest an SEO/GEO slug when none exists yet, so publish isn't blocked.
      if (!d.slug) suggestSlug();

      // Most-recent complete session for this topic
      const sessions = (sessData.sessions ?? [])
        .filter((s) => s.topic === topic && s.status === 'complete')
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      const sid = sessions[0]?.id ?? null;
      setSessionId(sid);

      // Load readiness data in parallel (non-blocking — fine to fail)
      Promise.all([
        reloadImages(),
        sid && fetchProfiles(sid),
        // Audio
        fetch(`/api/admin/audio?topic=${encodeURIComponent(topic)}`)
          .then((r) => r.json())
          .then((r: { audio_url?: string | null; audio_generated_at?: string | null }) => {
            setAudioUrl(r.audio_url ?? null);
            setAudioGeneratedAt(r.audio_generated_at ?? null);
          })
          .catch(() => setAudioUrl(null)),
        // Social pieces
        fetch(`/api/admin/social/pieces?topic=${encodeURIComponent(topic)}`)
          .then((r) => r.json())
          .then((r: { pieces?: SocialPiece[] }) => setSocialPieces(r.pieces ?? []))
          .catch(() => setSocialPieces([])),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [topic, reloadImages, fetchProfiles]);

  useEffect(() => { loadDossier(); }, [loadDossier]);

  // ── Overview actions ───────────────────────────────────────────────────────

  const suggestSlug = async () => {
    setSlugSuggesting(true);
    try {
      const res = await fetch('/api/admin/dossier/slug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json() as { slug?: string; error?: string };
      if (res.ok && data.slug) setSlugInput(data.slug);
    } catch { /* non-fatal — admin can type one */ } finally {
      setSlugSuggesting(false);
    }
  };

  const [decisionMsg,setDecisionMsg]=useState('');
  const decision=dossier?.editorial_review?.operator;
  const stage=decision&&decision.revision===dossier?.revision?decision.state:'draft';
  async function decide(state:string){
    const note=state==='changes_needed'?window.prompt('What needs to change?'):'';
    if(state==='changes_needed'&&!note?.trim())return;
    setDecisionMsg('Saving…');
    try{
      const response=await fetch('/api/admin/dossier/decision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic,state,note,revision:dossier?.revision})});
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.error||'Save failed');
      await loadDossier();
      setDecisionMsg('');
    }catch(error){setDecisionMsg(error instanceof Error?error.message:'Save failed. Retry.')}
  }

  const publishOrUpdate = async () => {
    if (!slugInput.trim()) return;
    const isUpdate = dossier?.published ?? false;
    setPublishStatus(isUpdate ? 'updating…' : 'publishing…');
    try {
      const res = await fetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, slug: slugInput.trim(), revision:dossier?.revision }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      setPublishStatus(isUpdate ? `updated → ${data.url}` : `live → ${data.url}`);
      loadDossier();
    } catch (err) {
      setPublishStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const [slugSaveMsg, setSlugSaveMsg] = useState('');
  const [qaMsg, setQaMsg] = useState('');
  const runQa = async () => {
    setQaMsg('');
    setDossier((d) => d && { ...d, editorial_review: { ...(d.editorial_review ?? {}), status: 'running' } });
    try {
      const res = await fetch('/api/admin/dossier/qa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic }) });
      if (!res.ok) { const data = await safeJson(res); throw new Error(data.error as string); }
    } catch (err) {
      setQaMsg(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const [relatedInput, setRelatedInput] = useState<string | null>(null);
  const [relatedMsg, setRelatedMsg] = useState('');
  const saveRelated = async () => {
    if (relatedInput === null) return;
    setRelatedMsg('saving…');
    try {
      const res = await fetch('/api/admin/dossier', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, revision:dossier?.revision, related_slugs: relatedInput.split(',').map((x) => x.trim()).filter(Boolean) }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      setDossier((d) => d && { ...d, revision:data.revision as string, related_slugs: data.related_slugs as string[] });
      setRelatedInput(null);
      setRelatedMsg('saved ✓');
    } catch (err) {
      setRelatedMsg(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const saveSlug = async () => {
    setSlugSaveMsg('saving…');
    try {
      const res = await fetch('/api/admin/dossier', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, slug: slugInput.trim(), revision:dossier?.revision }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      setDossier((d) => d && { ...d, revision:data.revision as string, slug: data.slug as string });
      setSlugInput(data.slug as string);
      setSlugSaveMsg('saved ✓');
    } catch (err) {
      setSlugSaveMsg(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const unpublish = async () => {
    if (!window.confirm(`Unpublish "${dossier?.title ?? topic}"?\n\nThis removes the live article from the site (search, listings, and its public URL). You can re-publish it anytime.`)) return;
    setPublishStatus('unpublishing…');
    try {
      const res = await fetch('/api/admin/publish', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      if (!res.ok) { const d = await safeJson(res); throw new Error(d.error as string ?? 'Failed'); }
      setPublishStatus('unpublished');
      loadDossier();
    } catch (err) {
      setPublishStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const toggleFeature = async () => {
    if (!dossier) return;
    const next = !dossier.featured;
    setFeatStatus('saving…');
    try {
      const res = await fetch('/api/admin/dossier', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, revision:dossier?.revision, featured: next }),
      });
      if (!res.ok) throw new Error('Failed');
      setFeatStatus(next ? 'featured ★' : 'unfeatured');
      loadDossier();
    } catch { setFeatStatus('error'); }
  };

  const saveDrivingQuestion = async () => {
    setDqStatus('saving…');
    try {
      const res = await fetch('/api/admin/dossier', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, revision:dossier?.revision, driving_question: dqValue }),
      });
      if (!res.ok) throw new Error('Failed');
      const saved=await safeJson(res);
      setDossier(d=>d&&{...d,revision:saved.revision as string,driving_question:saved.driving_question as string});
      setDqStatus('saved ✓');
      setTimeout(() => setDqStatus(''), 2500);
    } catch { setDqStatus('error'); }
  };

  const generateDrivingQuestion = async () => {
    setDqGenerating(true);
    setDqStatus('generating…');
    try {
      const res = await fetch('/api/admin/dossier/driving-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json() as { ok?: boolean; driving_question?: string; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'Failed');
      setDqValue(data.driving_question ?? '');
      await loadDossier();
      setDqStatus('generated ✓');
      setTimeout(() => setDqStatus(''), 3000);
    } catch (err) {
      setDqStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setDqGenerating(false); }
  };

  const generateOverview = async () => {
    if (!dossier) return;
    setOverviewGenerating(true);
    setOverviewStatus('generating…');
    try {
      const res = await fetch('/api/admin/dossier/overview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json() as { overview_summary?: string; error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? 'Failed');
      setOverviewStatus('generated ✓');
      loadDossier();
      setTimeout(() => setOverviewStatus(''), 5000);
    } catch (err) {
      setOverviewStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setOverviewGenerating(false); }
  };

  const generateLLMPerspectives = async () => {
    if (!dossier) return;
    setLlmStatus('generating…');
    try {
      const output = dossier.synthesized_output;
      const res = await fetch('/api/reports/llm-perspectives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          title: dossier.title,
          summary: (output?.executive_summary as string)?.slice(0, 300) ?? dossier.summary ?? '',
        }),
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      setLlmStatus('done ✓');
      loadDossier();
    } catch { setLlmStatus('error'); }
  };

  const generateComponentRecs = async () => {
    setComponentGenStatus('generating…');
    try {
      const res = await fetch('/api/admin/components/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      if (!res.ok) throw new Error('Failed');
      setComponentGenStatus('');
      loadDossier();
    } catch { setComponentGenStatus('error'); }
  };

  const toggleComponent = async (componentId: string, enabled: boolean) => {
    if (!dossier) return;
    const recs = dossier.recommended_components ?? [];
    const base: ComponentRecord[] = (dossier.selected_components ?? []).length > 0
      ? (dossier.selected_components ?? []) : recs;
    const updated = base.map((c) => c.id === componentId ? { ...c, enabled } : c);
    if (!updated.some((c) => c.id === componentId)) {
      const rec = recs.find((c) => c.id === componentId);
      if (rec) updated.push({ ...rec, enabled });
    }
    setComponentStatus((s) => ({ ...s, [componentId]: 'saving…' }));
    try {
      const res = await fetch('/api/admin/dossier', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, revision:dossier?.revision, selected_components: updated }),
      });
      if (!res.ok) throw new Error('Failed');
      setComponentStatus((s) => ({ ...s, [componentId]: enabled ? 'enabled ✓' : 'disabled' }));
      loadDossier();
    } catch { setComponentStatus((s) => ({ ...s, [componentId]: 'error' })); }
  };

  // ── Research actions ───────────────────────────────────────────────────────

  const resynthesize = async () => {
    if (!dossier) return;
    setResynthStatus('running…');
    try {
      const res = await fetch('/api/admin/resynthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: dossier.title }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      setResynthStatus(`done — ${data.findingsUsed} findings`);
      loadDossier();
    } catch (err) {
      setResynthStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const launchEnhance = async () => {
    if (!dossier) return;
    const questions = enhanceQuestions.filter((q) => q.trim());
    if (questions.length === 0) return;
    setEnhanceStatus('queuing…');
    setEnhanceOpen(false);
    try {
      const res = await fetch('/api/research/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: dossier.title, research_questions: questions, source_urls: enhanceSources.trim() || undefined }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      const sid = (data.session_id ?? (data.session_ids as string[])?.[0]) as string;
      const batchCount = Math.ceil(questions.length / 3);
      setEnhanceStatus(batchCount > 1 ? `${batchCount} batches running — check Sessions tab` : `running — session ${sid.slice(0, 8)}…`);
      const poll = setInterval(async () => {
        try {
          const r = await fetch(`/api/research/${sid}`);
          if (!r.ok) return;
          const rd = await r.json() as { session?: { status: string; error_log?: string[] } };
          const st = rd.session?.status ?? 'pending';
          if (st === 'pending_review') { clearInterval(poll); setEnhanceStatus('complete — awaiting your review in Sessions tab'); }
          else if (st === 'failed') { clearInterval(poll); setEnhanceStatus(`failed — ${(rd.session?.error_log ?? []).join('; ')}`); }
          else setEnhanceStatus(`${SESSION_STATUS_LABELS[st] ?? st}…`);
        } catch { /* network blip */ }
      }, 8000);
    } catch (err) {
      setEnhanceStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const launchDeepDive = async () => {
    if (!dossier || !deepDiveFocus.trim()) return;
    const questions = deepDiveQuestions.trim()
      ? deepDiveQuestions.split('\n').map((q) => q.trim()).filter(Boolean)
      : [`What specific evidence exists related to: ${deepDiveFocus}`];
    setDeepDiveStatus('queuing…');
    setDeepDiveOpen(false);
    try {
      const res = await fetch('/api/research/deep-dive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: dossier.title, research_questions: questions, focus_areas: deepDiveFocus }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error as string);
      const sid = data.session_id as string;
      setDeepDiveStatus(`running — session ${sid.slice(0, 8)}…`);
      const poll = setInterval(async () => {
        try {
          const r = await fetch(`/api/research/${sid}`);
          if (!r.ok) return;
          const rd = await r.json() as { session?: { status: string; error_log?: string[] } };
          const st = rd.session?.status ?? 'pending';
          if (st === 'complete') { clearInterval(poll); setDeepDiveStatus('complete — refresh to see updated content'); loadDossier(); }
          else if (st === 'failed') { clearInterval(poll); setDeepDiveStatus(`failed — ${(rd.session?.error_log ?? []).join('; ')}`); }
          else setDeepDiveStatus(`${SESSION_STATUS_LABELS[st] ?? st}…`);
        } catch { /* network blip */ }
      }, 8000);
    } catch (err) {
      setDeepDiveStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // ── Entities actions ───────────────────────────────────────────────────────

  const loadEntities = () => sessionId && fetchProfiles(sessionId);

  const extractEntities = async () => {
    if (!sessionId) return;
    setExtracting(true);
    setExtractMsg('');
    try {
      const res = await fetch('/api/admin/dossier/entities', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, topic }),
      });
      const data = await res.json() as { ok?: boolean; created_people?: number; created_institutions?: number; error?: string };
      if (!res.ok) { setExtractMsg(`Error: ${data.error}`); return; }
      setExtractMsg(`Done — ${data.created_people} people, ${data.created_institutions} institutions extracted`);
      await loadEntities();
    } catch (err) {
      setExtractMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setExtracting(false); }
  };

  const patchEntity = (id: string, patch: Partial<EntityRecord>) => {
    setEntities((prev) => prev && {
      people: prev.people.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      institutions: prev.institutions.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  };

  const promoteEntity = async (type: EntityType, id: string) => {
    setEntityStatuses((s) => ({ ...s, [id]: 'saving…' }));
    const res = await fetch('/api/admin/dossier/entities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id, action: 'draft' }),
    });
    setEntityStatuses((s) => ({ ...s, [id]: res.ok ? 'draft ✓' : 'error' }));
    if (res.ok) loadEntities();
  };

  const setEntityPublished = async (type: EntityType, id: string, publish: boolean) => {
    setEntityStatuses((s) => ({ ...s, [id]: publish ? 'publishing…' : 'unpublishing…' }));
    const res = await fetch('/api/admin/dossier/entities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id, action: publish ? 'publish' : 'draft' }),
    });
    setEntityStatuses((s) => { const n = { ...s }; delete n[id]; return n; });
    if (res.ok) patchEntity(id, { status: publish ? 'published' : 'draft' });
    else setEntityStatuses((s) => ({ ...s, [id]: 'error' }));
  };

  const skipEntity = async (type: EntityType, id: string) => {
    await fetch('/api/admin/dossier/entities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id, action: 'skip' }),
    });
    setEntities((prev) => {
      if (!prev) return prev;
      return type === 'person'
        ? { ...prev, people: prev.people.filter((p) => p.id !== id) }
        : { ...prev, institutions: prev.institutions.filter((i) => i.id !== id) };
    });
  };

  // Research runs server-side (survives leaving the page); progress comes back via polling.
  const researchEntity = async (type: EntityType, id: string) => {
    patchEntity(id, { research_state: 'running', research_error: null, research_started_at: new Date().toISOString() });
    try {
      const res = await fetch('/api/admin/dossier/entities/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id }),
      });
      if (!res.ok) { const d = await safeJson(res); throw new Error((d.error as string) ?? `research ${res.status}`); }
    } catch (err) {
      patchEntity(id, { research_state: 'failed', research_error: err instanceof Error ? err.message : String(err) });
    }
  };

  const pendingEntities = (): { type: EntityType; e: EntityRecord }[] => [
    ...(entities?.people ?? []).map((e) => ({ type: 'person' as const, e })),
    ...(entities?.institutions ?? []).map((e) => ({ type: 'institution' as const, e })),
  ].filter(({ e }) => e.status === 'needs_review' && researchPhase(e, Date.now()) !== 'running');

  const researchAllEntities = () => {
    for (const { type, e } of pendingEntities()) void researchEntity(type, e.id);
  };

  const skipAllEntities = async () => {
    setConfirmSkipAll(false);
    await Promise.all(pendingEntities().map(({ type, e }) => skipEntity(type, e.id)));
  };

  const anyEntityResearching = [...(entities?.people ?? []), ...(entities?.institutions ?? [])]
    .some((e) => researchPhase(e, entityNow) === 'running');

  // While research is running: tick the timer every second, re-poll every 5s.
  useEffect(() => {
    if (!anyEntityResearching) return;
    const tick = setInterval(() => setEntityNow(Date.now()), 1000);
    const poll = setInterval(() => { void loadEntities(); }, 5000);
    return () => { clearInterval(tick); clearInterval(poll); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyEntityResearching, sessionId]);

  // ── Audio actions ──────────────────────────────────────────────────────────

  const generateAudio = async () => {
    setAudioGenerating(true);
    setAudioMsg('Writing script then generating audio — takes 60–120 seconds…');
    try {
      const res = await fetch('/api/admin/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json() as { error?: string; audio_url?: string; wav_size_mb?: number };
      if (!res.ok) throw new Error(data.error);
      setAudioMsg(`Generated — ${data.wav_size_mb} MB WAV`);
      setAudioUrl(data.audio_url ?? null);
      setAudioGeneratedAt(new Date().toISOString());
    } catch (err) {
      setAudioMsg(`Failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setAudioGenerating(false); }
  };

  const deleteAudio = async () => {
    if (!confirm('Delete this podcast audio?')) return;
    await fetch(`/api/admin/audio?topic=${encodeURIComponent(topic)}`, { method: 'DELETE' });
    setAudioUrl(null);
    setAudioGeneratedAt(null);
    setAudioMsg('');
  };

  // ── Media actions ──────────────────────────────────────────────────────────

  const searchImages = async () => {
    if (!dossier) return;
    setSearching(true);
    setSearchMsg('Generating queries and searching archives…');
    try {
      const res = await fetch('/api/admin/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: dossier.title }),
      });
      const data = await res.json() as { found?: number; rejected?: number; error?: string; sources?: Record<string, number> };
      if (!res.ok) throw new Error(data.error);
      const sources = data.sources ?? {};
      const parts = Object.entries(sources).map(([k, v]) => `${v} ${k}`);
      setSearchMsg(`Found ${data.found} images${parts.length ? ` (${parts.join(', ')})` : ''}${data.rejected ? ` — ${data.rejected} auto-rejected` : ''}`);
      reloadImages();
    } catch (err) {
      setSearchMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSearching(false); }
  };

  const generateHeroImages = async () => {
    setGenerating(true);
    setGenerateMsg(`Gemini is writing prompts and generating images${heroReference ? ' (reference-guided)' : ''} — ~2 min…`);
    try {
      const res = await fetch('/api/admin/images/generate-hero', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          keywords: heroKeywords.trim() || undefined,
          referenceImage: heroReference?.dataUrl,
        }),
      });
      const data = await res.json() as { generated?: number; errors?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Unknown error');
      setGenerateMsg(data.errors?.length ? `Generated ${data.generated}/4 — errors: ${data.errors.join(' | ')}` : `Generated ${data.generated}/4 AI hero images`);
      reloadImages();
    } catch (err) {
      setGenerateMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setGenerating(false); }
  };

  const updateImage = async (id: string, patch: Partial<Pick<TopicImage, 'status' | 'featured'>>) => {
    await fetch('/api/admin/images', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    setImages((imgs) => imgs?.map((img) => img.id === id ? { ...img, ...patch } : img) ?? null);
  };

  // ── Page placement (Media tab) ────────────────────────────────────────────
  type ImageLocation = Slot | 'gallery' | 'off';

  const LOCATION_LABEL: Record<ImageLocation, string> = {
    hero: 'Hero (top + share preview)',
    inline1: 'Inline 1 (after Evidence)',
    inline2: 'Inline 2 (after Summary)',
    inline3: 'Inline 3 (after Debate)',
    gallery: 'Primary Sources gallery',
    off: 'Not on the page',
  };

  const moveImage = async (id: string, to: ImageLocation) => {
    if (!images) return;
    const pl = pagePlacement(images);
    const slots: Record<Slot, string | null> = { hero: pl.hero?.id ?? null, inline1: pl.inline1?.id ?? null, inline2: pl.inline2?.id ?? null, inline3: pl.inline3?.id ?? null };
    const gallery = pl.gallery.map((i) => i.id);
    const from: ImageLocation = SLOTS.find((sl) => slots[sl] === id) ?? (gallery.includes(id) ? 'gallery' : 'off');
    if (from === to) return;

    // Take the image out of where it was
    const galleryIdx = gallery.indexOf(id);
    if (from === 'gallery') gallery.splice(galleryIdx, 1);
    else if (from !== 'off') slots[from] = null;

    // Put it in its new spot; whatever was there swaps into the old spot
    if (to === 'gallery') gallery.push(id);
    else if (to !== 'off') {
      const occupant = slots[to];
      slots[to] = id;
      if (occupant) {
        if (from === 'gallery') gallery.splice(galleryIdx, 0, occupant);
        else if (from !== 'off') slots[from] = occupant;
      }
    }

    setPlacementMsg('saving…');
    try {
      const res = await fetch('/api/admin/images/placement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, slots, gallery }),
      });
      if (!res.ok) { const d = await safeJson(res); throw new Error((d.error as string) ?? `save ${res.status}`); }
      await reloadImages();
      setPlacementMsg('');
    } catch (err) {
      setPlacementMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const uploadFile = async (file: File) => {
    if (!dossier) return;
    setUploading(true);
    setUploadMsg(`Uploading ${file.name}…`);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('topic', topic);
      form.append('title', dossier.title);
      const res = await fetch('/api/admin/images/upload', { method: 'POST', body: form });
      const data = await res.json() as { error?: string; gemini_caption?: string };
      if (!res.ok) throw new Error(data.error);
      setUploadMsg(`Uploaded — ${data.gemini_caption ?? 'reviewed'}`);
      reloadImages();
    } catch (err) {
      setUploadMsg(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const applyCrop = async (img: TopicImage) => {
    if (!img.gemini_tweaks) { setCropStatus((s) => ({ ...s, [img.id]: 'No crop hint in tweaks' })); return; }
    const m = img.gemini_tweaks.match(/crop:\s*(\d+)%-(\d+)%\s*vertical,\s*(\d+)%-(\d+)%\s*horizontal/i);
    if (!m) { setCropStatus((s) => ({ ...s, [img.id]: 'No crop hint found' })); return; }
    setCropStatus((s) => ({ ...s, [img.id]: 'cropping…' }));
    try {
      const res = await fetch('/api/admin/images/crop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: img.id, top: parseInt(m[1])/100, bottom: parseInt(m[2])/100, left: parseInt(m[3])/100, right: parseInt(m[4])/100 }),
      });
      const data = await res.json() as { error?: string; width?: number; height?: number };
      if (!res.ok) { setCropStatus((s) => ({ ...s, [img.id]: `error: ${data.error}` })); return; }
      setCropStatus((s) => ({ ...s, [img.id]: `cropped ✓ (${data.width}×${data.height})` }));
      reloadImages();
    } catch (err) {
      setCropStatus((s) => ({ ...s, [img.id]: `error: ${err instanceof Error ? err.message : String(err)}` }));
    }
  };

  // ── Social actions ─────────────────────────────────────────────────────────

  const generateSocial = async () => {
    setSocialGenerating(true);
    setSocialMsg('generating…');
    try {
      const res = await fetch('/api/admin/social/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json() as { count?: number; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Failed');
      setSocialMsg(`Generated ${data.count ?? 0} pieces — review in Social Queue`);
      // Reload pieces
      fetch(`/api/admin/social/pieces?topic=${encodeURIComponent(topic)}`)
        .then((r) => r.json())
        .then((r: { pieces?: SocialPiece[] }) => setSocialPieces(r.pieces ?? []))
        .catch(() => {});
    } catch (err) {
      setSocialMsg(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSocialGenerating(false); }
  };

  // ── Editorial tab load ─────────────────────────────────────────────────────

  useEffect(() => {
    if (activeTab === 'editorial' && editorialData === null) {
      fetch('/api/admin/editorial/list')
        .then((r) => r.json())
        .then((data) => {
          // editorialList is an array of { id, title, slug, editorial_review }
          const arr = Array.isArray(data) ? data : [];
          // Find the matching dossier by slug or title
          const match = arr.find((item: { slug?: string; title?: string }) =>
            item.slug === dossier?.slug || item.title === dossier?.title
          );
          setEditorialData(match ? [match] : []);
        })
        .catch(() => setEditorialData([]));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, dossier?.slug, dossier?.title]);

  const runEditorialReview = async () => {
    if (!dossier?.id) { setEditorialMsg('error: dossier id not loaded yet'); return; }
    setEditorialRunning(true);
    setEditorialMsg('running review…');
    try {
      const res = await fetch('/api/admin/editorial/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossierId: dossier.id }),
      });
      const data = await res.json() as { flags?: unknown[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Failed');
      setEditorialMsg('review complete ✓');
      setEditorialData(null); // force reload on next tab open
    } catch (err) {
      setEditorialMsg(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setEditorialRunning(false); }
  };

  const applyFlagFix = async (flag: { id: string }) => {
    if (!dossier?.id) return;
    setFlagActionStatus((s) => ({ ...s, [flag.id]: 'applying…' }));
    try {
      const res = await fetch('/api/admin/editorial/apply-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossierId: dossier.id, flagId: flag.id }),
      });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'Fix failed');
      setFlagActionStatus((s) => ({ ...s, [flag.id]: 'fixed ✓' }));
      setEditorialData((prev) => {
        if (!prev) return prev;
        return prev.map((item) => item.editorial_review ? {
          ...item,
          editorial_review: {
            ...item.editorial_review,
            flags: item.editorial_review.flags?.map((f) => f.id === flag.id ? { ...f, status: 'resolved' } : f),
          },
        } : item);
      });
      loadDossier();
    } catch (err) {
      setFlagActionStatus((s) => ({ ...s, [flag.id]: `error: ${err instanceof Error ? err.message : String(err)}` }));
    }
  };

  const dismissFlag = async (flag: { id: string }) => {
    if (!dossier?.id) return;
    setFlagActionStatus((s) => ({ ...s, [flag.id]: 'dismissing…' }));
    try {
      const res = await fetch('/api/admin/editorial/apply-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossierId: dossier.id, flagId: flag.id, action: 'dismiss' }),
      });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'Failed');
      setFlagActionStatus((s) => ({ ...s, [flag.id]: 'dismissed' }));
      setEditorialData((prev) => {
        if (!prev) return prev;
        return prev.map((item) => item.editorial_review ? {
          ...item,
          editorial_review: {
            ...item.editorial_review,
            flags: item.editorial_review.flags?.map((f) => f.id === flag.id ? { ...f, status: 'dismissed' } : f),
          },
        } : item);
      });
    } catch (err) {
      setFlagActionStatus((s) => ({ ...s, [flag.id]: `error: ${err instanceof Error ? err.message : String(err)}` }));
    }
  };

  // ── Steps (computed live) ─────────────────────────────────────────────────

  const steps = computeSteps(dossier, entities, images, audioUrl, socialPieces?.length ?? 0, Boolean(sessionId));
  if (steps && profilesFailed) steps.entities = { state: 'unavailable', note: 'Profile check unavailable' };
  if (steps && imagesFailed) steps.media = { state: 'unavailable', note: 'Image check unavailable' };
  const nextStep = nextStepId(steps);
  const stepsSettled = steps !== null && !Object.values(steps).some((st) => st.state === 'loading');

  // Refresh while the quality check runs in the background
  const qaRunning = dossier?.editorial_review?.status === 'running';
  useEffect(() => {
    if (!qaRunning) return;
    const t = setInterval(() => { void loadDossier(); }, 8000);
    return () => clearInterval(t);
  }, [qaRunning, loadDossier]);

  // Open on the suggested next step once everything has loaded (unless deep-linked)
  useEffect(() => {
    if (!stepsSettled || deepLinkedRef.current) return;
    deepLinkedRef.current = true;
    if (nextStep) setActiveTab(nextStep);
  }, [stepsSettled, nextStep]);

  // ── Rendering ──────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div data-theme="light">
        <AdminShell
          sidebar={<AdminSidebar groups={SIDEBAR_GROUPS} activeView="dossiers" onSelect={() => {}} />}
        >
          <div className="px-6 py-8">
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="animate-pulse h-8 rounded" style={{ background: 'var(--color-ground-light)' }} />
              ))}
            </div>
          </div>
        </AdminShell>
      </div>
    );
  }

  if (error || !dossier) {
    return (
      <div data-theme="light">
        <AdminShell
          sidebar={<AdminSidebar groups={SIDEBAR_GROUPS} activeView="dossiers" onSelect={() => {}} />}
        >
          <div className="px-6 py-8">
            <a href="/admin/editorial/articles" style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)', textDecoration: 'none' }}>
              ← Dossiers
            </a>
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--status-failed)', marginTop: '16px' }}>
              {error || 'Dossier not found'}
            </p>
          </div>
        </AdminShell>
      </div>
    );
  }

  const output = dossier.synthesized_output;

  return (
    <div data-theme="light">
      <ImageDetailModal img={modalImage} onClose={() => setModalImage(null)} />
      <AdminShell
        sidebar={<AdminSidebar groups={SIDEBAR_GROUPS} activeView="dossiers" onSelect={() => {}} />}
      >
        <div className="ut-article-layout flex min-h-screen">
          {/* Step rail: the workshop in order */}
          <nav
            aria-label="Article steps"
            style={{ width: '236px', flexShrink: 0, borderRight: '1px solid var(--color-border)', padding: '24px 14px', position: 'sticky', top: 0, height: '100vh', overflowY: 'auto', background: 'var(--color-ground-light)' }}
          >
            {(() => {
              let n = 0;
              const groups = [...new Set(STEPS.map((st) => st.group))];
              const ICON: Record<StepState, { sym: string; color: string }> = {
                done:     { sym: '✓', color: 'var(--status-complete)' },
                todo:     { sym: '●', color: 'var(--color-gold)' },
                optional: { sym: '○', color: 'var(--color-text-tertiary)' },
                locked:   { sym: '○', color: 'var(--color-border)' },
                unavailable: { sym: '!', color: 'var(--status-failed)' },
                loading:  { sym: '…', color: 'var(--color-text-tertiary)' },
              };
              return groups.map((g) => {
                const stepsInGroup = (
                <div style={{ marginBottom: '18px' }}>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>{g}</p>
                  {STEPS.filter((st) => st.group === g).map((st) => {
                    const num = st.id === 'settings' ? null : ++n;
                    const info = steps?.[st.id] ?? { state: 'loading' as StepState };
                    const active = activeTab === st.id;
                    const icon = ICON[info.state];
                    return (
                      <button
                        key={st.id}
                        aria-current={active ? "step" : undefined}
                        onClick={() => setActiveTab(st.id)}
                        style={{ display: 'flex', gap: '8px', width: '100%', textAlign: 'left', alignItems: 'flex-start', padding: '7px 8px', marginBottom: '2px', borderRadius: '3px', cursor: 'pointer',
                          background: active ? 'var(--color-gold-dim)' : 'transparent', border: `1px solid ${active ? 'var(--color-gold)' : 'transparent'}`, opacity: info.state === 'locked' ? 0.6 : 1 }}
                      >
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: icon.color, width: '12px', flexShrink: 0, lineHeight: '18px' }}>{icon.sym}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: '13px', lineHeight: '18px', color: active ? 'var(--color-gold)' : 'var(--color-text-primary)', fontWeight: nextStep === st.id ? 600 : 400 }}>
                            {num !== null && <span style={{ color: 'var(--color-text-tertiary)', fontWeight: 400 }}>{num}. </span>}{st.label}
                          </span>
                          {(info.note || nextStep === st.id) && (
                            <span style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: nextStep === st.id ? 'var(--color-gold)' : 'var(--color-text-tertiary)', marginTop: '1px' }}>
                              {nextStep === st.id ? `Next${info.note ? ` · ${info.note}` : ''}` : info.note}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
                );
                if (g === 'After publishing' || g === 'Advanced') {
                  return (
                    <details key={g} style={{ marginBottom: '12px' }}>
                      <summary style={{ cursor: 'pointer', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-text-tertiary)', padding: '8px 4px' }}>
                        {g}
                      </summary>
                      {stepsInGroup}
                    </details>
                  );
                }
                return <div key={g}>{stepsInGroup}</div>;
              });
            })()}
          </nav>

          {/* Main content */}
          <div className="flex-1 min-w-0 px-8 py-6" style={{ maxWidth: '1040px' }}>

            {/* Breadcrumb */}
            <div className="flex items-center gap-2 mb-3" style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)' }}>
              <a href="/admin/editorial/articles" style={{ color: 'var(--color-text-tertiary)', textDecoration: 'none' }}>← All articles</a>
            </div>

            {/* Title: full width, never squeezed by buttons */}
            <h1 className="font-serif text-2xl text-text-primary leading-tight" style={{ maxWidth: '60ch' }}>{dossier.title}</h1>
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              <StatusBadge status={dossier.published ? 'published' : 'draft'} label={dossier.published ? 'Published' : editorialLabel(stage)} />
              {dossier.featured && <StatusBadge status="complete" label="Featured" />}

              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' }}>{topic}</span>
              {dossier.published && dossier.slug && (
                <a href={`/topics/${dossier.slug}`} target="_blank" rel="noopener noreferrer"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--status-complete)', textDecoration: 'none' }}>
                  View live →
                </a>
              )}
            </div>

            <div className="ut-tools my-4">
              {sessionId&&<><a href={'/admin/research/projects?session='+sessionId}>Investigation</a><a href={'/admin/editorial/citations?session='+sessionId}>Citation issues</a></>}
              <button className="ut-primary" onClick={()=>setActiveTab('publish')}>Review &amp; publish</button>
              {dossier.published&&<a href={'/admin/distribution/content?topic='+encodeURIComponent(topic)}>Social content</a>}
            </div>
            {(profilesFailed || imagesFailed) && (
              <div className="ut-error ut-tools mb-3" role="alert">
                Some checks failed. Previously loaded data may be out of date.
                {profilesFailed && <button onClick={() => void loadEntities()}>Retry profiles</button>}
                {imagesFailed && <button onClick={reloadImages}>Retry images</button>}
              </div>
            )}
            {steps && (
              <section aria-label="Article preparation" className="mb-4">
                <div className="ut-tools mb-2">
                  <h2 className="mr-auto font-semibold">Article preparation</h2>
                  {nextStep && nextStep !== activeTab && (
                    <button onClick={() => setActiveTab(nextStep)}>
                      {steps[nextStep].state === 'optional' ? 'Optional' : 'Next'} · {STEPS.find(s => s.id === nextStep)?.label} →
                    </button>
                  )}
                </div>
                <div className="ut-grid">
                  {STEPS.filter(s => s.group === 'Before publishing').map(s => {
                    const { state, note } = steps[s.id];
                    return (
                      <button key={s.id} className="ut-kpi text-left text-sm" aria-pressed={activeTab === s.id}
                        onClick={() => setActiveTab(s.id)}>
                        <b>{s.label}</b>
                        <span className="block mt-1">{state === 'todo' ? 'Needs attention' : state === 'done' ? 'Complete' : state === 'loading' ? 'Checking…' : state === 'optional' ? 'Optional' : 'Unavailable'}</span>
                        {note && <span className="block ut-small">{note}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            <VersionHistory key={topic+dossier.revision+(dossier.editorial_review?.decisions?.length??0)} topic={topic} current={{...dossier,revision:undefined}} decisions={dossier.editorial_review?.decisions} revision={dossier.revision} />

            {/* Step intro */}
            {(() => {
              const idx = STEPS.findIndex((st) => st.id === activeTab);
              const st = STEPS[idx];
              const info = steps?.[st.id];
              return (
                <div style={{ marginTop: '22px', marginBottom: '18px', paddingBottom: '14px', borderBottom: '1px solid var(--color-border)' }}>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-text-tertiary)' }}>
                    {st.id === 'settings' ? st.group : `Step ${idx + 1} of ${STEPS.length - 1} · ${st.group}`}
                  </p>
                  <h2 className="font-serif text-xl text-text-primary" style={{ marginTop: '2px' }}>{st.label}</h2>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '70ch', lineHeight: 1.5 }}>{st.blurb}</p>
                  {info?.state === 'locked' && (
                    <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-gold)', marginTop: '6px' }}>
                      This step opens after the article is published. <button onClick={() => setActiveTab('publish')} style={{ color: 'var(--color-gold)', textDecoration: 'underline' }}>Go to Review &amp; publish →</button>
                    </p>
                  )}
                </div>
              );
            })()}

            {/* ── REVIEW & PUBLISH STEP ───────────────────────────────────── */}
            {activeTab === 'publish' && steps && (() => {
              const required: { id: WorkshopTab; label: string; ok: boolean; note?: string }[] = [
                { id: 'research', label: 'Research synthesis exists', ok: steps.research.state === 'done', note: steps.research.note },
                { id: 'overview', label: 'URL is set', ok: Boolean(slugInput.trim()) },
                { id: 'research', label: 'Article is about the topic, not our research process', ok: !isAboutOwnProcess(output as Parameters<typeof isAboutOwnProcess>[0]), note: 'The research agents mostly declined this topic; re-research it before publishing' },
                { id: 'publish', label: 'Passed the quality check', ok: dossier.editorial_review?.status === 'passed', note: dossier.editorial_review?.status === 'running' ? 'running now' : dossier.editorial_review?.editorial_summary ?? 'not run yet' },
              ];
              const recommended: { id: WorkshopTab; label: string; ok: boolean; note?: string }[] = [
                { id: 'overview', label: 'Driving question and summary written', ok: steps.overview.state === 'done', note: steps.overview.note },
                { id: 'media', label: 'Hero image chosen', ok: steps.media.state === 'done', note: steps.media.note },
                { id: 'entities', label: 'People & groups reviewed', ok: steps.entities.state === 'done', note: steps.entities.note },
              ];
              const requiredOk = required.every((r) => r.ok);
              const row = (r: { id: WorkshopTab; label: string; ok: boolean; note?: string }, kind: 'required' | 'recommended') => (
                <li key={r.label} className="flex items-center gap-3" style={{ padding: '8px 10px', border: '1px solid var(--color-border)', borderRadius: '3px', background: 'var(--color-ground-light)' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', width: '14px', color: r.ok ? 'var(--status-complete)' : kind === 'required' ? 'var(--status-failed)' : 'var(--color-gold)' }}>{r.ok ? '✓' : kind === 'required' ? '✕' : '!'}</span>
                  <span style={{ flex: 1, fontSize: '13px', color: 'var(--color-text-primary)' }}>
                    {r.label}{!r.ok && r.note && <span style={{ color: 'var(--color-text-tertiary)' }}> · {r.note}</span>}
                  </span>
                  {!r.ok && <ActionBtn onClick={() => setActiveTab(r.id)}>Fix →</ActionBtn>}
                </li>
              );
              return (
                <div className="space-y-6">
                  <div>
                    <MonoLabel>Required</MonoLabel>
                    <ul className="space-y-2 mt-2">{required.map((r) => row(r, 'required'))}</ul>
                  </div>
                  <div>
                    <MonoLabel>Recommended</MonoLabel>
                    <ul className="space-y-2 mt-2">{recommended.map((r) => row(r, 'recommended'))}</ul>
                  </div>
                  <div>
                    <MonoLabel>Quality check</MonoLabel>
                    <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '70ch' }}>
                      Fact-checks every section against the web, looks for contradictions, cut-off text, internal codes and bad citations, fixes what it can, then re-checks, for up to six rounds. Runs in the background; usually 10 to 30 minutes.
                    </p>
                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      <ActionBtn onClick={() => void runQa()} disabled={dossier.editorial_review?.status === 'running'} variant="gold">
                        {dossier.editorial_review?.status === 'running' ? 'Checking…' : dossier.editorial_review?.status === 'passed' ? 'Run again' : 'Run quality check'}
                      </ActionBtn>
                      {qaMsg && <StatusMsg msg={qaMsg} />}
                    </div>
                    {dossier.editorial_review?.status !== 'running' && (dossier.editorial_review?.flags ?? []).filter((f) => f.severity !== 'low').length > 0 && (
                      <ul className="space-y-1 mt-3">
                        {(dossier.editorial_review?.flags ?? []).filter((f) => f.severity !== 'low').slice(0, 12).map((f, i) => (
                          <li key={i} style={{ fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                            <span style={{ fontFamily: 'var(--font-mono)', color: f.severity === 'high' ? 'var(--status-failed)' : 'var(--color-gold)' }}>{f.severity}</span>{' '}
                            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-tertiary)' }}>{f.section}</span>: {f.issue}
                            {f.excerpt && <span style={{ color: 'var(--color-text-tertiary)' }}> (&ldquo;{f.excerpt.slice(0, 120)}&rdquo;)</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div style={{ border: `1px solid ${dossier.published ? 'var(--status-complete)' : 'var(--color-gold)'}`, borderRadius: '3px', padding: '14px' }}>
                    {dossier.published ? (
                      <>
                        <p style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}>
                          This article is live at <a href={`/topics/${dossier.slug}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--status-complete)' }}>/topics/{dossier.slug}</a>. Edits you make in the other steps show up on the live page straight away; there is nothing to re-publish.
                        </p>
                        <div className="flex items-center gap-2 flex-wrap mt-3">
                          <a className="text-sm underline" href={`/admin/distribution/generate?topic=${encodeURIComponent(topic)}`}>Create social post →</a>
                          <ActionBtn onClick={unpublish} disabled={publishStatus === 'unpublishing…'} variant="danger">Unpublish</ActionBtn>
                          {publishStatus && <StatusMsg msg={publishStatus} />}
                        </div>
                      </>
                    ) : (
                      <>
                        <p style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}>
                          {stage!=='approved' ? 'Approve this revision before publishing.' : requiredOk
                            ? recommended.every((r) => r.ok) ? 'Everything is ready.' : 'Ready to publish. The recommended items above are still open; you can publish now and finish them later.'
                            : 'Finish the required items above to publish.'}
                        </p>
                        <div className="flex items-center gap-2 flex-wrap mt-3">
                          <strong>{stage.replaceAll('_',' ')}</strong>
                          {stage==='changes_needed'&&<span>{decision?.note}</span>}
                          {stage==='in_review'?<>
                            <ActionBtn disabled={decisionMsg==='Saving…'} onClick={()=>void decide('changes_needed')}>Request changes</ActionBtn>
                            <ActionBtn disabled={!requiredOk||decisionMsg==='Saving…'} onClick={()=>void decide('approved')}>Approve revision</ActionBtn>
                          </>:stage!=='approved'&&<ActionBtn disabled={decisionMsg==='Saving…'} onClick={()=>void decide('in_review')}>Submit for review</ActionBtn>}
                          {decisionMsg&&<span role="status">{decisionMsg}</span>}
                          <ActionBtn onClick={publishOrUpdate} disabled={stage!=='approved'||!requiredOk || publishStatus.endsWith('…')} variant="publish">
                            {publishStatus === 'publishing…' ? 'Publishing…' : `↑ Publish to /topics/${slugInput.trim() || '…'}`}
                          </ActionBtn>
                          {publishStatus && <StatusMsg msg={publishStatus} />}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* ── OVERVIEW TAB ─────────────────────────────────────────────── */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* Slug */}
                <div>
                  <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>
                    URL Slug
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      value={slugInput}
                      onChange={(e) => setSlugInput(e.target.value)}
                      placeholder={slugSuggesting ? 'generating…' : 'auto-generated on publish'}
                      style={{ flex: 1, maxWidth: '320px', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none' }}
                    />
                    <ActionBtn onClick={suggestSlug} disabled={slugSuggesting} variant="teal">
                      {slugSuggesting ? '…' : '✦ Suggest'}
                    </ActionBtn>
                    {dossier.published ? (
                      <ActionBtn onClick={publishOrUpdate} disabled={!slugInput.trim() || slugInput.trim() === dossier.slug || publishStatus.endsWith('…')} title="Changes the live article's URL.">
                        Change live URL
                      </ActionBtn>
                    ) : (
                      <ActionBtn onClick={() => void saveSlug()} disabled={!slugInput.trim() || slugInput.trim() === dossier.slug || slugSaveMsg === 'saving…'} title="Saves the URL. Does not publish.">
                        Save URL
                      </ActionBtn>
                    )}
                    {slugSaveMsg && <StatusMsg msg={slugSaveMsg} />}
                  </div>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                    {dossier.published ? `Live at /topics/${dossier.slug}` : `Will be /topics/${slugInput.trim() || '…'} once published.`}
                  </p>
                </div>

                {/* Companion articles */}
                <div>
                  <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>
                    Companion articles
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      value={relatedInput ?? (dossier.related_slugs ?? []).join(', ')}
                      onChange={(e) => setRelatedInput(e.target.value)}
                      placeholder="Paste article URLs or slugs, comma-separated"
                      style={{ flex: 1, maxWidth: '520px', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none' }}
                    />
                    <ActionBtn onClick={() => void saveRelated()} disabled={relatedInput === null || relatedMsg === 'saving…'}>Save</ActionBtn>
                    {relatedMsg && <StatusMsg msg={relatedMsg} />}
                  </div>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                    Shown first under &quot;Related research&quot; on this article, and this article shows on theirs.
                  </p>
                </div>

                {/* Featured toggle */}
                <div className="flex items-center gap-3">
                  <ActionBtn
                    onClick={toggleFeature}
                    disabled={!dossier.published || featStatus === 'saving…'}
                    variant={dossier.featured ? 'gold' : 'default'}
                  >
                    {dossier.featured ? '★ Featured' : '☆ Feature'}
                  </ActionBtn>
                  {!dossier.published && (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                      Publish first to enable featuring
                    </span>
                  )}
                  {featStatus && <StatusMsg msg={featStatus} />}
                </div>

                {/* Driving Question */}
                <div>
                  <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '6px' }}>
                    Driving Question
                    <span style={{ fontWeight: 'normal', textTransform: 'none', letterSpacing: 'normal', marginLeft: '6px', opacity: 0.6 }}>
                      — shown above the article title. 15–35 words.
                    </span>
                  </label>
                  <div className="flex gap-2 items-start">
                    <input
                      value={dqValue}
                      onChange={(e) => setDqValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveDrivingQuestion(); }}
                      placeholder="The single question this research investigates. Plain language."
                      style={{ flex: 1, background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none' }}
                    />
                    <ActionBtn onClick={generateDrivingQuestion} disabled={dqGenerating} variant="teal">
                      {dqGenerating ? '…' : '✦ Generate'}
                    </ActionBtn>
                    <ActionBtn onClick={saveDrivingQuestion} disabled={dqStatus === 'saving…'} variant="gold">
                      Save
                    </ActionBtn>
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    {dqValue && (
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                        {dqValue.trim().split(/\s+/).length} words
                      </span>
                    )}
                    {dqStatus && <StatusMsg msg={dqStatus} />}
                  </div>
                </div>

                {/* Overview Summary */}
                <div>
                  <div className="flex items-center gap-3">
                    <MonoLabel>Overview Summary</MonoLabel>
                    <ActionBtn onClick={generateOverview} disabled={overviewGenerating}>
                      {overviewGenerating ? '⏳ Generating…' : dossier.overview_summary ? '↺ Re-generate' : '✦ Generate'}
                    </ActionBtn>
                    {dossier.overview_summary && !overviewStatus && (
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--status-complete)', opacity: 0.7 }}>ready</span>
                    )}
                    {overviewStatus && <StatusMsg msg={overviewStatus} />}
                  </div>
                  {dossier.overview_summary && (
                    <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.6, marginTop: '8px', padding: '10px 12px', background: 'var(--color-ground-light)', borderRadius: '3px' }}>
                      {dossier.overview_summary}
                    </p>
                  )}
                </div>

                {/* LLM Perspectives */}
                <div>
                  <div className="flex items-center gap-3">
                    <MonoLabel>AI Perspectives</MonoLabel>
                    <ActionBtn onClick={generateLLMPerspectives} disabled={llmStatus === 'generating…'}>
                      {llmStatus === 'generating…' ? 'Querying AIs…' : dossier.llm_perspectives ? '↺ Re-run' : '◈ Generate'}
                    </ActionBtn>
                    {llmStatus && llmStatus !== 'generating…' && <StatusMsg msg={llmStatus} />}
                  </div>
                  {dossier.llm_perspectives && Array.isArray(dossier.llm_perspectives) && (
                    <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-mono)' }}>
                      {dossier.llm_perspectives.length} perspectives generated
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── RESEARCH TAB ─────────────────────────────────────────────── */}
            {activeTab === 'research' && (
              <div className="space-y-6">
                {/* Synthesis preview */}
                {output && (
                  <div>
                    <div className="flex items-center gap-3 mb-3">
                      <MonoLabel>Synthesis Preview</MonoLabel>
                      <button
                        onClick={() => setPreviewing(!previewing)}
                        style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', background: 'transparent', border: '1px solid var(--color-border)', padding: '3px 8px', borderRadius: '3px', cursor: 'pointer' }}
                      >
                        {previewing ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    {previewing && (
                      <div className="space-y-4" style={{ background: 'var(--color-ground-light)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '16px' }}>
                        {output.executive_summary != null && (
                          <div>
                            <MonoLabel>Executive Summary</MonoLabel>
                            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.6, marginTop: '6px' }}>
                              {String(output.executive_summary).slice(0, 600)}{String(output.executive_summary).length > 600 ? '…' : ''}
                            </p>
                          </div>
                        )}
                        {Array.isArray(output.jaw_drop_layers) && output.jaw_drop_layers.length > 0 && (
                          <div>
                            <MonoLabel>Jaw-Drop Layers ({(output.jaw_drop_layers as unknown[]).length})</MonoLabel>
                            <div className="space-y-2 mt-2">
                              {(output.jaw_drop_layers as { level: number; title: string; content: string }[]).slice(0, 3).map((l) => (
                                <div key={l.level} className="flex gap-3 p-2" style={{ background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '2px' }}>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-gold)', flexShrink: 0, width: '16px' }}>{l.level}</span>
                                  <div>
                                    <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)' }}>{l.title}</div>
                                    <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginTop: '2px', lineHeight: 1.5 }}>{String(l.content).slice(0, 200)}…</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {Array.isArray(output.open_questions) && (
                          <div>
                            <MonoLabel>Open Questions ({(output.open_questions as unknown[]).length})</MonoLabel>
                            <ul className="mt-2 space-y-1">
                              {(output.open_questions as string[]).slice(0, 4).map((q, i) => (
                                <li key={i} style={{ fontSize: '12px', color: 'var(--color-text-secondary)', display: 'flex', gap: '8px' }}>
                                  <span style={{ color: 'var(--color-gold)', opacity: 0.5 }}>·</span>
                                  {q}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {!output && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    No synthesis yet. Complete a research session to generate synthesis.
                  </p>
                )}

                {/* Re-synthesize */}
                <div>
                  <div className="flex items-center gap-3">
                    <MonoLabel>Re-synthesize</MonoLabel>
                    <ActionBtn onClick={resynthesize} disabled={resynthStatus === 'running…'}>
                      {resynthStatus === 'running…' ? 'Running…' : '↺ Re-synthesize All Findings'}
                    </ActionBtn>
                    {resynthStatus && <StatusMsg msg={resynthStatus} />}
                  </div>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                    Runs the full synthesis pass over all existing findings. Takes 2–4 min.
                  </p>
                </div>

                {/* Enhance */}
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <MonoLabel>Enhance</MonoLabel>
                    <ActionBtn onClick={() => { setEnhanceOpen(!enhanceOpen); setDeepDiveOpen(false); }} variant="gold">
                      {enhanceOpen ? '− Close' : '+ New Research Round'}
                    </ActionBtn>
                    {enhanceStatus && <StatusMsg msg={enhanceStatus} />}
                  </div>
                  {enhanceOpen && (
                    <div style={{ background: 'var(--color-gold-dim)', border: '1px solid var(--color-gold)', borderRadius: '3px', padding: '14px', marginTop: '8px' }}>
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-gold)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                        Enhance — New Research Round
                      </p>
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)', marginBottom: '10px' }}>
                        Up to 9 questions, auto-batched in groups of 3. Results await review before merging.
                      </p>
                      <div className="space-y-2 mb-3">
                        {enhanceQuestions.map((q, i) => (
                          <div key={i} className="flex gap-2">
                            <input
                              value={q}
                              onChange={(e) => {
                                const updated = [...enhanceQuestions];
                                updated[i] = e.target.value;
                                setEnhanceQuestions(updated);
                              }}
                              placeholder={`Research question ${i + 1}`}
                              style={{ flex: 1, background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-primary)', outline: 'none' }}
                            />
                            {enhanceQuestions.length > 1 && (
                              <button onClick={() => setEnhanceQuestions(enhanceQuestions.filter((_, idx) => idx !== i))}
                                style={{ background: 'none', border: 'none', color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: '0 6px', fontSize: '16px' }}>
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {enhanceQuestions.length < 9 && (
                        <button onClick={() => setEnhanceQuestions([...enhanceQuestions, ''])}
                          style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', background: 'none', border: 'none', cursor: 'pointer', marginBottom: '10px' }}>
                          + Add question
                        </button>
                      )}
                      <div className="mb-3">
                        <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '4px' }}>
                          Source Material <span style={{ fontWeight: 'normal', textTransform: 'none', letterSpacing: 'normal', opacity: 0.6 }}>(optional — articles, URLs, or excerpts agents must cite)</span>
                        </label>
                        <textarea
                          rows={3}
                          value={enhanceSources}
                          onChange={(e) => setEnhanceSources(e.target.value)}
                          placeholder="https://example.com/article&#10;Or paste excerpt text"
                          style={{ width: '100%', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none', resize: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div className="flex gap-3 items-center">
                        <ActionBtn onClick={launchEnhance} disabled={!enhanceQuestions.some((q) => q.trim())} variant="gold">
                          Launch Enhancement →
                        </ActionBtn>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                          Runs 3–5 min. Awaits review before updating article.
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Deep Dive */}
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <MonoLabel>Deep Dive</MonoLabel>
                    <ActionBtn onClick={() => { setDeepDiveOpen(!deepDiveOpen); setEnhanceOpen(false); }}>
                      {deepDiveOpen ? '− Close' : '⬧ Targeted Rabbit Hole'}
                    </ActionBtn>
                    {deepDiveStatus && <StatusMsg msg={deepDiveStatus} />}
                  </div>
                  {deepDiveOpen && (
                    <div style={{ background: 'var(--color-teal-dim)', border: '1px solid var(--color-teal)', borderRadius: '3px', padding: '14px', marginTop: '8px' }}>
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-teal)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '10px' }}>
                        Deep Dive — Targeted Rabbit Holes
                      </p>
                      <div className="mb-3">
                        <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '4px' }}>
                          Focus Areas
                        </label>
                        <textarea
                          rows={4}
                          value={deepDiveFocus}
                          onChange={(e) => setDeepDiveFocus(e.target.value)}
                          placeholder="Names, books, events, claims to investigate specifically"
                          style={{ width: '100%', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none', resize: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div className="mb-3">
                        <label style={{ display: 'block', fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginBottom: '4px' }}>
                          Research Questions <span style={{ fontWeight: 'normal', textTransform: 'none', letterSpacing: 'normal', opacity: 0.6 }}>(one per line — blank to auto-generate)</span>
                        </label>
                        <textarea
                          rows={3}
                          value={deepDiveQuestions}
                          onChange={(e) => setDeepDiveQuestions(e.target.value)}
                          placeholder="Optional — leave blank to generate automatically"
                          style={{ width: '100%', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-primary)', outline: 'none', resize: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div className="flex gap-3 items-center">
                        <ActionBtn onClick={launchDeepDive} disabled={!deepDiveFocus.trim()} variant="teal">
                          Launch Deep Dive →
                        </ActionBtn>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                          Runs 3–5 min. Synthesis includes all prior sessions.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── EDITORIAL TAB ────────────────────────────────────────────── */}
            {activeTab === 'editorial' && (
              <div className="space-y-6">
                <div className="flex items-center gap-3">
                  <MonoLabel>Editorial Review</MonoLabel>
                  <ActionBtn onClick={runEditorialReview} disabled={editorialRunning || !dossier.published}>
                    {editorialRunning ? 'Running…' : dossier.published ? '↺ Re-run Review' : 'Publish first'}
                  </ActionBtn>
                  {editorialMsg && <StatusMsg msg={editorialMsg} />}
                </div>

                {editorialData === null && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>Loading…</p>
                )}
                {editorialData !== null && editorialData.length === 0 && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    {dossier.published ? 'No editorial review found for this dossier. Run a review to generate flags.' : 'Publish this dossier first, then run an editorial review.'}
                  </p>
                )}
                {editorialData !== null && editorialData.length > 0 && (() => {
                  const item = editorialData[0];
                  const quality = item.editorial_review?.overall_quality;
                  const flags = item.editorial_review?.flags ?? [];
                  const outstanding = flags.filter((f) => !f.status || f.status === 'pending');
                  const severityOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
                  const sorted = [...flags].sort((a, b) => (severityOrder[a.severity] ?? 2) - (severityOrder[b.severity] ?? 2));
                  return (
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                          Quality: <span style={{ color: quality === 'high' ? 'var(--status-complete)' : quality === 'medium' ? 'var(--status-running)' : quality === 'low' ? 'var(--status-failed)' : 'var(--color-text-tertiary)' }}>
                            {quality ?? 'unknown'}
                          </span>
                        </span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                          · {outstanding.length} outstanding of {flags.length} flag{flags.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      {flags.length === 0 ? (
                        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--status-complete)' }}>No flags — editorial review clean.</p>
                      ) : (
                        <div className="space-y-2">
                          {sorted.map((flag) => {
                            const resolved = flag.status === 'resolved';
                            const dismissed = flag.status === 'dismissed';
                            const sevColor = resolved || dismissed ? 'var(--color-border)' : flag.severity === 'high' ? 'var(--status-failed)' : flag.severity === 'medium' ? 'var(--status-running)' : 'var(--color-text-tertiary)';
                            const actionMsg = flagActionStatus[flag.id];
                            return (
                              <div key={flag.id} style={{ border: `1px solid ${sevColor}`, background: 'var(--color-ground-light)', borderRadius: '3px', padding: '10px 12px', opacity: resolved || dismissed ? 0.55 : 1 }}>
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.06em', color: sevColor, border: `1px solid ${sevColor}`, padding: '1px 5px', borderRadius: '2px' }}>
                                    {resolved ? 'fixed' : dismissed ? 'dismissed' : flag.severity}
                                  </span>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-secondary)' }}>{flag.type}</span>
                                  {flag.section && (
                                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' }}>§ {flag.section}</span>
                                  )}
                                </div>
                                <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5, marginBottom: '6px' }}>
                                  {flag.issue}
                                </p>
                                {flag.excerpt && (
                                  <blockquote style={{ borderLeft: '2px solid var(--color-border)', paddingLeft: '8px', fontFamily: 'var(--font-serif)', fontSize: '12px', fontStyle: 'italic', color: 'var(--color-text-tertiary)', margin: '0 0 6px' }}>
                                    &ldquo;{flag.excerpt}&rdquo;
                                  </blockquote>
                                )}
                                {flag.suggested_fix && (
                                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-teal)', marginTop: '4px', marginBottom: '8px' }}>
                                    Fix: {flag.suggested_fix}
                                  </div>
                                )}
                                {!resolved && !dismissed && (
                                  <div className="flex gap-2 items-center">
                                    <ActionBtn onClick={() => applyFlagFix(flag)} disabled={actionMsg === 'applying…'} variant="gold">
                                      {actionMsg === 'applying…' ? 'Applying…' : '✓ Apply Fix'}
                                    </ActionBtn>
                                    <ActionBtn onClick={() => dismissFlag(flag)} disabled={actionMsg === 'dismissing…'}>
                                      Dismiss
                                    </ActionBtn>
                                    {actionMsg && actionMsg.startsWith('error') && (
                                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--status-failed)' }}>{actionMsg}</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* ── MEDIA TAB ────────────────────────────────────────────────── */}
            {activeTab === 'media' && (
              <div className="space-y-4">
                {/* Action bar */}
                <div className="flex items-center gap-2 flex-wrap">
                  <ActionBtn onClick={searchImages} disabled={searching}>
                    {searching ? 'Searching…' : '⊕ Search Archives'}
                  </ActionBtn>
                  <ActionBtn onClick={generateHeroImages} disabled={generating}>
                    {generating ? 'Generating…' : '✦ Generate AI Hero'}
                  </ActionBtn>
                  <label
                    style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', border: '1px solid var(--color-border)', padding: '5px 10px', borderRadius: '3px', cursor: 'pointer' }}
                  >
                    ↑ Upload
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f); }}
                    />
                  </label>
                  <ActionBtn onClick={reloadImages}>↺ Refresh</ActionBtn>
                </div>

                {/* Hero generation steering — keywords + optional reference image.
                    House style/art direction is always preserved; these only influence subject/composition. */}
                <div style={{ border: '1px solid var(--color-border)', borderRadius: '3px', padding: '10px', background: 'var(--color-ground-light)' }}>
                  <MonoLabel>AI Hero — steering (optional)</MonoLabel>
                  <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: '8px' }}>
                    <input
                      type="text"
                      value={heroKeywords}
                      onChange={(e) => setHeroKeywords(e.target.value)}
                      placeholder="Keywords to influence subject/mood (e.g. towering winged figures, ziggurat, ominous)"
                      style={{ flex: '1 1 320px', minWidth: '240px', fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--color-text-primary)', background: 'var(--color-ground)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '6px 8px' }}
                    />
                    <label
                      style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', border: '1px solid var(--color-border)', padding: '6px 10px', borderRadius: '3px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                      ↑ Reference image
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const r = new FileReader();
                          r.onload = () => setHeroReference({ dataUrl: String(r.result), name: f.name });
                          r.readAsDataURL(f);
                        }}
                      />
                    </label>
                    {heroReference && (
                      <span className="flex items-center gap-2" style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-secondary)' }}>
                        <img src={heroReference.dataUrl} alt="reference" style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '2px' }} />
                        <span style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{heroReference.name}</span>
                        <button onClick={() => setHeroReference(null)} style={{ color: 'var(--color-text-tertiary)' }}>✕</button>
                      </span>
                    )}
                  </div>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '6px' }}>
                    Upload only images you have the right to use — the reference guides composition; the output is a new AI image in the house style.
                  </p>
                </div>

                {(searchMsg || generateMsg || uploadMsg) && (
                  <StatusMsg msg={searchMsg || generateMsg || uploadMsg} />
                )}

                {/* Images grid */}
                {images === null && <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>Loading…</p>}
                {images !== null && images.length === 0 && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    No images yet. Search archives or generate AI hero images.
                  </p>
                )}
                {images !== null && images.length > 0 && (() => {
                  const pl = pagePlacement(images);
                  const locationOf = (img: TopicImage): ImageLocation =>
                    SLOTS.find((sl) => pl[sl]?.id === img.id) ?? (pl.gallery.some((g) => g.id === img.id) ? 'gallery' : 'off');
                  const offPage = images
                    .filter((i) => isPageCandidate(i) && locationOf(i) === 'off')
                    .sort((a, b) => Number(b.status === 'pending_review') - Number(a.status === 'pending_review') || (b.quality_score ?? 0) - (a.quality_score ?? 0));
                  const socialGraphics = images.filter((i) => !isPageCandidate(i));
                  const smallMono = { fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' } as const;

                  const imageCard = (img: TopicImage) => {
                    const loc = locationOf(img);
                    return (
                      <div key={img.id} style={{ display: 'flex', gap: '12px', border: `1px solid ${loc === 'off' ? 'var(--color-border)' : 'var(--color-gold)'}`, background: 'var(--color-ground-light)', borderRadius: '3px', padding: '10px', alignItems: 'flex-start' }}>
                        {(img.thumbnail_url || img.image_url) && (
                          <button
                            onClick={() => setModalImage(img)}
                            title="Click to enlarge and see prompt + context"
                            style={{ position: 'relative', padding: 0, border: 0, background: 'none', cursor: 'zoom-in', flexShrink: 0, borderRadius: '2px', overflow: 'hidden' }}
                          >
                            <img
                              src={img.cropped_url || img.thumbnail_url || img.image_url}
                              alt={img.title}
                              style={{ width: '120px', height: '80px', objectFit: 'cover', display: 'block', borderRadius: '2px' }}
                            />
                            <span style={{ position: 'absolute', bottom: 2, right: 2, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: '9px', lineHeight: 1, padding: '2px 3px', borderRadius: '2px' }}>⤢</span>
                          </button>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {img.title}
                          </p>
                          <p style={{ ...smallMono, marginBottom: '4px' }}>
                            {img.source}{img.width && img.height ? ` · ${img.width}×${img.height}` : ''}{img.quality_score ? ` · Q${img.quality_score}` : ''}
                            {img.status === 'pending_review' && <span style={{ color: 'var(--status-running)' }}> · AI couldn&apos;t judge this one, check it yourself</span>}
                          </p>
                          {img.gemini_caption && (
                            <p style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--admin-label)', color: 'var(--color-text-secondary)', fontStyle: 'italic', marginBottom: '4px' }}>{img.gemini_caption}</p>
                          )}
                          {img.curator_version === 2 && (
                            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', marginBottom: '4px',
                              color: img.accuracy_verdict === 'match' ? 'var(--status-complete)' : img.accuracy_verdict === 'partial' ? 'var(--color-text-secondary)' : 'var(--color-text-tertiary)' }}>
                              {(img.tier ?? 'untiered').toUpperCase()}
                              {img.is_real_object === false ? ' · not a real object' : ''}
                              {img.depicted_culture ? ` · ${img.depicted_culture}` : ''}
                              {img.depicted_period ? ` · ${img.depicted_period}` : ''}
                              {img.accuracy_verdict ? ` · accuracy: ${img.accuracy_verdict}` : ''}
                              {img.accuracy_reason ? ` — ${img.accuracy_reason}` : ''}
                            </p>
                          )}
                          <div className="flex gap-2 flex-wrap items-center mt-1">
                            <label style={{ ...smallMono, display: 'flex', alignItems: 'center', gap: '6px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                              Shows on page:
                              <select
                                value={loc}
                                onChange={(e) => void moveImage(img.id, e.target.value as ImageLocation)}
                                disabled={placementMsg === 'saving…'}
                                style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: loc === 'off' ? 'var(--color-text-secondary)' : 'var(--color-gold)', background: 'var(--color-ground)', border: `1px solid ${loc === 'off' ? 'var(--color-border)' : 'var(--color-gold)'}`, borderRadius: '3px', padding: '4px 6px', textTransform: 'none', letterSpacing: 0 }}
                              >
                                {(['off', ...SLOTS, 'gallery'] as ImageLocation[]).map((o) => (
                                  <option key={o} value={o} disabled={o === 'hero' && img.tier === 'illustration'}>
                                    {LOCATION_LABEL[o]}{o === 'hero' && img.tier === 'illustration' ? ' (not for illustrations)' : ''}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {img.gemini_tweaks && img.gemini_tweaks.includes('crop:') && (
                              <ActionBtn onClick={() => applyCrop(img)} disabled={cropStatus[img.id] === 'cropping…'}>
                                {cropStatus[img.id] ?? '✂ Apply Crop Hint'}
                              </ActionBtn>
                            )}
                            {loc === 'off' && (
                              <ActionBtn onClick={() => updateImage(img.id, { status: 'rejected' })} title="Remove from this list. It will not be suggested again.">
                                ✕ Discard
                              </ActionBtn>
                            )}
                            {img.source_page_url && (
                              <a href={img.source_page_url} target="_blank" rel="noopener noreferrer"
                                style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', textDecoration: 'none', border: '1px solid var(--color-border)', padding: '5px 10px', borderRadius: '3px' }}>
                                Source →
                              </a>
                            )}
                          </div>
                          {img.license && (
                            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: img.license.toLowerCase().includes('public domain') ? 'var(--status-complete)' : 'var(--color-text-tertiary)', marginTop: '4px' }}>
                              {img.license}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  };

                  return (
                    <>
                      <div>
                        <div className="flex items-center gap-3 flex-wrap">
                          <MonoLabel>On the page, top to bottom</MonoLabel>
                          {placementMsg && <StatusMsg msg={placementMsg} />}
                        </div>
                        <p style={{ ...smallMono, marginTop: '4px' }}>
                          This is exactly what readers see. The article opens in Overview, which shows only the hero; everything below the hero appears when a reader switches to Deep Dive. Use the &quot;Shows on page&quot; menu on any image to put it in a spot; whatever was there swaps to the image&apos;s old spot.
                        </p>
                        <div className="space-y-3 mt-3">
                          {SLOTS.map((sl) => (
                            <div key={sl}>
                              <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-gold)', marginBottom: '4px' }}>
                                {SLOT_INFO[sl].label} <span style={{ color: 'var(--color-text-tertiary)', textTransform: 'none', letterSpacing: 0 }}>· {SLOT_INFO[sl].where}</span>
                              </p>
                              {pl[sl] ? imageCard(pl[sl]) : (
                                <div style={{ ...smallMono, border: '1px dashed var(--color-border)', borderRadius: '3px', padding: '14px 10px' }}>
                                  Empty. Pick an image below and choose &quot;{LOCATION_LABEL[sl]}&quot;.
                                </div>
                              )}
                            </div>
                          ))}
                          {pl.gallery.length > 0 && (
                            <div>
                              <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-gold)', marginBottom: '4px' }}>
                                Primary Sources gallery ({pl.gallery.length}) <span style={{ color: 'var(--color-text-tertiary)', textTransform: 'none', letterSpacing: 0 }}>· Deep Dive view only, small grid near the end</span>
                              </p>
                              <div className="space-y-2">{pl.gallery.map(imageCard)}</div>
                            </div>
                          )}
                        </div>
                      </div>

                      {offPage.length > 0 && (
                        <div>
                          <MonoLabel>Not on the page ({offPage.length})</MonoLabel>
                          <p style={{ ...smallMono, marginTop: '4px' }}>Candidates from searches and AI generation. Readers don&apos;t see these.</p>
                          <div className="space-y-2 mt-2">{offPage.map(imageCard)}</div>
                        </div>
                      )}

                      {socialGraphics.length > 0 && (
                        <p style={smallMono}>
                          {socialGraphics.length} social graphic{socialGraphics.length === 1 ? '' : 's'} for this topic {socialGraphics.length === 1 ? 'is' : 'are'} used for social posts only and never shown in the article. Manage them in the Social tab.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* ── ENTITIES TAB ─────────────────────────────────────────────── */}
            {activeTab === 'entities' && (
              <div className="space-y-4">
                {/* Extract / refresh */}
                <div className="flex items-center gap-3 flex-wrap">
                  {sessionId ? (
                    <>
                      <ActionBtn onClick={extractEntities} disabled={extracting} variant="gold">
                        {extracting ? 'Extracting…' : '⬦ Extract Entities'}
                      </ActionBtn>
                      <ActionBtn onClick={loadEntities}>↺ Refresh</ActionBtn>
                    </>
                  ) : (
                    <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                      No complete session found for this topic — run research first.
                    </p>
                  )}
                  {extractMsg && <StatusMsg msg={extractMsg} />}
                </div>

                {/* Bulk actions */}
                {entities !== null && (() => {
                  const n = pendingEntities().length;
                  if (n === 0) return null;
                  return (
                    <div className="flex items-center gap-2 flex-wrap">
                      <ActionBtn onClick={researchAllEntities} variant="gold" title="Research every entity below and save each as a draft. Runs in the background; you can leave this page.">
                        Research + draft all ({n})
                      </ActionBtn>
                      {confirmSkipAll ? (
                        <>
                          <ActionBtn onClick={() => void skipAllEntities()} variant="danger">Confirm skip {n}</ActionBtn>
                          <ActionBtn onClick={() => setConfirmSkipAll(false)}>Cancel</ActionBtn>
                        </>
                      ) : (
                        <ActionBtn onClick={() => setConfirmSkipAll(true)} variant="danger">Skip all</ActionBtn>
                      )}
                    </div>
                  );
                })()}

                {entities !== null && ([
                  { type: 'person' as const, label: 'People', list: entities.people, publicBase: '/people' },
                  { type: 'institution' as const, label: 'Institutions', list: entities.institutions, publicBase: '/institutions' },
                ]).filter((g) => g.list.length > 0).map((g) => (
                  <div key={g.type}>
                    <MonoLabel>{g.label} ({g.list.length})</MonoLabel>
                    <div className="space-y-2 mt-2">
                      {g.list.map((e) => {
                        const phase = researchPhase(e, entityNow);
                        const elapsed = e.research_started_at ? entityNow - new Date(e.research_started_at).getTime() : 0;
                        const linkStyle = { fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase' as const, letterSpacing: '0.06em', padding: '4px 8px', borderRadius: '3px', textDecoration: 'none' };
                        return (
                          <div key={e.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', border: '1px solid var(--color-border)', background: 'var(--color-ground-light)', borderRadius: '3px', padding: '10px 12px' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '2px' }}>
                                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)' }}>{e.full_name ?? e.name}</span>
                                <StatusBadge status={e.status} />
                              </div>
                              {e.topic_role && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-gold)', marginBottom: '2px' }}>{e.topic_role}</div>}
                              {e.short_bio && <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', lineHeight: 1.5 }}>{e.short_bio}</div>}
                              {phase === 'running' && (
                                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--status-running)', marginTop: '4px' }}>
                                  Researching… {fmtElapsed(elapsed)} (usually about 1 min). Safe to leave this page.
                                </div>
                              )}
                              {phase === 'failed' && (
                                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--status-failed)', marginTop: '4px' }}>
                                  Research failed: {e.research_state === 'running' ? 'timed out' : (e.research_error ?? 'unknown error')}
                                </div>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', flexShrink: 0 }}>
                              {e.status === 'needs_review' && phase !== 'running' && (
                                <>
                                  <ActionBtn onClick={() => void researchEntity(g.type, e.id)} title="Research this entity on the web, write a full profile, and save it as a draft. Runs in the background.">
                                    {phase === 'failed' ? 'Retry research' : 'Research + draft'}
                                  </ActionBtn>
                                  <ActionBtn onClick={() => promoteEntity(g.type, e.id)} disabled={entityStatuses[e.id] === 'saving…'} variant="teal" title="Save as a draft as-is, with no research. You can research or edit it later.">
                                    {entityStatuses[e.id] ?? 'Quick draft'}
                                  </ActionBtn>
                                </>
                              )}
                              {(e.status === 'draft' || e.status === 'published') && e.slug && (
                                <a href={`${g.publicBase}/${e.slug}`} target="_blank" rel="noopener noreferrer"
                                  style={{ ...linkStyle, color: e.status === 'draft' ? 'var(--color-teal)' : 'var(--status-complete)', border: `1px solid ${e.status === 'draft' ? 'var(--color-teal)' : 'var(--status-complete)'}` }}>
                                  {e.status === 'draft' ? 'Preview draft →' : 'View live →'}
                                </a>
                              )}
                              {e.status === 'draft' && (
                                <ActionBtn onClick={() => void setEntityPublished(g.type, e.id, true)} disabled={Boolean(entityStatuses[e.id])} variant="gold" title="Make this profile public and linkable from dossiers.">
                                  {entityStatuses[e.id] ?? 'Publish'}
                                </ActionBtn>
                              )}
                              {e.status === 'published' && (
                                <ActionBtn onClick={() => void setEntityPublished(g.type, e.id, false)} disabled={Boolean(entityStatuses[e.id])} title="Take this profile off the public site (back to draft).">
                                  {entityStatuses[e.id] ?? 'Unpublish'}
                                </ActionBtn>
                              )}
                              {phase !== 'running' && e.status !== 'published' && <ActionBtn onClick={() => skipEntity(g.type, e.id)} variant="danger">Skip</ActionBtn>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {entities !== null && entities.people.length === 0 && entities.institutions.length === 0 && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    No entities extracted yet. Click &quot;Extract Entities&quot; above.
                  </p>
                )}
                {entities === null && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    {sessionId ? 'Loading entities…' : 'No complete session found.'}
                  </p>
                )}
              </div>
            )}

            {/* ── AUDIO TAB ────────────────────────────────────────────────── */}
            {activeTab === 'audio' && (
              <div className="space-y-4">
                {audioUrl ? (
                  <div className="space-y-3">
                    <audio controls src={audioUrl} style={{ width: '100%', height: '40px' }} />
                    {audioGeneratedAt && (
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' }}>
                        Generated {new Date(audioGeneratedAt).toLocaleDateString()}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <ActionBtn onClick={generateAudio} disabled={audioGenerating}>
                        {audioGenerating ? 'Regenerating…' : '↻ Regenerate'}
                      </ActionBtn>
                      <ActionBtn onClick={deleteAudio} variant="danger">Delete</ActionBtn>
                    </div>
                  </div>
                ) : audioUrl === undefined ? (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>Loading…</p>
                ) : (
                  <ActionBtn onClick={generateAudio} disabled={audioGenerating} variant="gold">
                    {audioGenerating ? '⏳ Generating…' : '▶ Generate Podcast Audio'}
                  </ActionBtn>
                )}
                {audioMsg && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: audioMsg.startsWith('Failed') ? 'var(--status-failed)' : 'var(--color-text-tertiary)', lineHeight: 1.6 }}>
                    {audioMsg}
                  </p>
                )}
              </div>
            )}

            {/* ── SOCIAL TAB ───────────────────────────────────────────────── */}
            {activeTab === 'social' && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 flex-wrap">
                  <ActionBtn onClick={generateSocial} disabled={socialGenerating} variant="gold">
                    {socialGenerating ? 'Generating…' : socialPieces && socialPieces.length > 0 ? '↺ Regenerate Social Package' : '✦ Generate Social Package'}
                  </ActionBtn>
                  <a href={`/admin/distribution/content?topic=${encodeURIComponent(topic)}`} style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', textDecoration: 'none', border: '1px solid var(--color-border)', padding: '5px 10px', borderRadius: '3px' }}>
                    → Manage in Social Queue
                  </a>
                  {socialMsg && <StatusMsg msg={socialMsg} />}
                </div>

                {socialPieces === null && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>Loading…</p>
                )}
                {socialPieces !== null && socialPieces.length === 0 && (
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label)', color: 'var(--color-text-tertiary)' }}>
                    No social content yet. Generate a package above.
                  </p>
                )}
                {socialPieces !== null && socialPieces.length > 0 && (() => {
                  const byPlatform = socialPieces.reduce<Record<string, SocialPiece[]>>((acc, p) => {
                    (acc[p.platform] = acc[p.platform] ?? []).push(p);
                    return acc;
                  }, {});
                  const byStatus = socialPieces.reduce<Record<string, number>>((acc, p) => {
                    acc[p.status] = (acc[p.status] ?? 0) + 1;
                    return acc;
                  }, {});
                  return (
                    <div className="space-y-4">
                      {/* Summary */}
                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        {Object.entries(byStatus).map(([st, count]) => (
                          <div key={st} style={{ border: '1px solid var(--color-border)', background: 'var(--color-ground-light)', borderRadius: '3px', padding: '8px 12px', textAlign: 'center' }}>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>{count}</div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>{st}</div>
                          </div>
                        ))}
                      </div>
                      {/* Per platform */}
                      {Object.entries(byPlatform).map(([platform, pieces]) => (
                        <div key={platform}>
                          <MonoLabel>{platform} ({pieces.length})</MonoLabel>
                          <div className="space-y-1 mt-2">
                            {pieces.map((piece) => (
                              <div key={piece.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid var(--color-border)', background: 'var(--color-ground-light)', borderRadius: '3px', padding: '8px 12px' }}>
                                <StatusBadge status={piece.status} />
                                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', flexShrink: 0 }}>
                                  {piece.content_type}
                                </span>
                                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--color-text-secondary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {piece.text_content?.slice(0, 120) ?? '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* ── SETTINGS TAB ─────────────────────────────────────────────── */}
            {activeTab === 'settings' && (
              <div className="space-y-6">
                {/* Visual Strategy */}
                {typeof output?.visual_strategy === 'string' ? (
                  <div>
                    <MonoLabel>Visual Strategy — Hero Image Prompts</MonoLabel>
                    <pre style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--admin-label)', color: 'var(--color-text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap', background: 'var(--color-ground-light)', border: '1px solid var(--color-border)', borderRadius: '3px', padding: '12px', maxHeight: '300px', overflowY: 'auto', marginTop: '8px' }}>
                      {output.visual_strategy as string}
                    </pre>
                    <div className="mt-2">
                      <ActionBtn onClick={async () => {
                        await navigator.clipboard.writeText(output.visual_strategy as string);
                      }}>
                        Copy All
                      </ActionBtn>
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                        Paste into Grok Imagine or Gemini. All prompts are 16:9.
                      </p>
                    </div>
                  </div>
                ) : output ? (
                  <div>
                    <MonoLabel>Visual Strategy</MonoLabel>
                    <div className="flex items-center gap-3 mt-2">
                      <ActionBtn onClick={async () => {
                        const res = await fetch('/api/admin/visual-strategy', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ topic }),
                        });
                        if (res.ok) loadDossier();
                      }}>
                        + Generate Visual Strategy
                      </ActionBtn>
                    </div>
                  </div>
                ) : null}

                {/* Component Recommendations */}
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <MonoLabel>Interactive Components</MonoLabel>
                    {(dossier.recommended_components ?? []).length === 0 ? (
                      <ActionBtn onClick={generateComponentRecs} disabled={componentGenStatus === 'generating…'}>
                        {componentGenStatus === 'generating…' ? 'Generating…' : '+ Generate Recommendations'}
                      </ActionBtn>
                    ) : null}
                    {componentGenStatus === 'error' && <StatusMsg msg="error" />}
                  </div>
                  {(dossier.recommended_components ?? []).length > 0 && (
                    <div className="space-y-2">
                      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-tertiary)' }}>
                        Enable to show on the published report.
                      </p>
                      {(dossier.selected_components?.length ? dossier.selected_components : dossier.recommended_components ?? []).map((comp) => (
                        <div key={comp.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', border: '1px solid var(--color-border)', background: 'var(--color-ground-light)', borderRadius: '3px', padding: '10px 12px' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-sm)', color: 'var(--color-text-primary)' }}>{comp.label}</p>
                            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)', marginTop: '2px', lineHeight: 1.4 }}>{comp.reason}</p>
                            {componentStatus[comp.id] && (
                              <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-teal)', marginTop: '4px' }}>{componentStatus[comp.id]}</p>
                            )}
                          </div>
                          <button
                            onClick={() => toggleComponent(comp.id, !comp.enabled)}
                            style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', textTransform: 'uppercase', letterSpacing: '0.06em', border: '1px solid', padding: '4px 8px', borderRadius: '3px', cursor: 'pointer', flexShrink: 0, background: comp.enabled ? 'var(--color-teal-dim)' : 'transparent', color: comp.enabled ? 'var(--color-teal)' : 'var(--color-text-tertiary)', borderColor: comp.enabled ? 'var(--color-teal)' : 'var(--color-border)' }}
                          >
                            {comp.enabled ? 'Enabled ✓' : 'Disabled'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Next step */}
            {(() => {
              const idx = STEPS.findIndex((st) => st.id === activeTab);
              const following = STEPS[idx + 1];
              const target = nextStep && nextStep !== activeTab ? nextStep : following && following.id !== 'settings' ? following.id : null;
              if (!target) return null;
              const t = STEPS.find((st) => st.id === target)!;
              return (
                <div className="flex items-center justify-end gap-3" style={{ marginTop: '32px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--admin-label-xs)', color: 'var(--color-text-tertiary)' }}>
                    {target === nextStep ? 'Suggested next' : 'Next'}
                  </span>
                  <ActionBtn onClick={() => { setActiveTab(target); window.scrollTo({ top: 0 }); }} variant="gold">
                    {STEPS.findIndex((st) => st.id === target) + 1}. {t.label} →
                  </ActionBtn>
                </div>
              );
            })()}
          </div>

        </div>
      </AdminShell>
    </div>
  );
}
