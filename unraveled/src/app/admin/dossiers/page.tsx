'use client';

/**
 * /admin/dossiers — Dossier list view (Phase 2 of admin rebuild).
 * Builds alongside the legacy /admin → content tab; does not retire it.
 * Calls the same endpoints as ContentTab: /api/admin/sessions + /api/admin/dossier.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { AdminShell } from '../_components/AdminShell';
import { SIDEBAR_GROUPS } from '../_components/navigation';
import { AdminSidebar } from '../_components/AdminSidebar';
import { StatusBadge } from '../_components/StatusBadge';



// ── Types ────────────────────────────────────────────────────────────────────

interface Dossier {
  topic: string;
  title: string;
  slug: string | null;
  published: boolean;
  featured: boolean;
  updated_at: string;
  stage?:string;
  key_traditions: string[];
  summary: string | null;
  synthesized_output: Record<string, unknown> | null;
  last_researched_at: string | null;
  published_at: string | null;
  llm_perspectives: unknown[] | null;
  recommended_components: unknown[] | null;
  driving_question: string | null;
  overview_summary: string | null;
  session_id?: string;
}

// ── Readiness chips from dossier fields only ────────────────────────────────
// (Hero / Audio / Entities require extra fetches — shown in the workshop detail.)

interface ReadinessChip {
  label: string;
  pass: boolean | null; // null = unknown
}

function computeListReadiness(d: Dossier, pendingCount: number): ReadinessChip[] {
  return [
    { label: 'Synthesis',  pass: Boolean(d.synthesized_output) },
    { label: 'Slug',       pass: Boolean(d.slug) },
    { label: 'Driving Q',  pass: Boolean(d.driving_question) },
    { label: 'Overview',   pass: Boolean(d.overview_summary) },
    { label: 'Review',     pass: pendingCount === 0 ? null : false },
  ];
}

// ── List page ────────────────────────────────────────────────────────────────

type FilterStatus = 'all' | 'published' | 'unpublished' | 'needs_review';
type SortBy = 'unpublished' | 'oldest' | 'title';

export default function DossiersListPage() {
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [pendingEnhancements, setPendingEnhancements] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [sortBy, setSortBy] = useState<SortBy>('unpublished');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      // Complete, uncapped list — the single source of truth for what exists.
      const dossiersRes = await fetch('/api/admin/dossiers');
      const dossiersData = await dossiersRes.json() as { dossiers?: Dossier[]; pending?: Record<string, number>; error?: string };
      if (!dossiersRes.ok) throw new Error(dossiersData.error ?? 'Failed to load dossiers');
      setDossiers(dossiersData.dossiers ?? []);

      if (dossiersData.pending == null) throw Error('Review counts unavailable. Refresh to retry.');
      const enhMap = dossiersData.pending;
      setPendingEnhancements(enhMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const matching = dossiers.filter(d => [d.title,d.topic,d.slug].some(t => t?.toLowerCase().includes(search.trim().toLowerCase())));
  const filtered = matching
    .filter((d) => {
      if (filter === 'published')    return d.published;
      if (filter === 'unpublished')  return !d.published;
      if (filter === 'needs_review') return (pendingEnhancements[d.topic] ?? 0) > 0;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'unpublished') {
        if (a.published !== b.published) return a.published ? 1 : -1;
        return a.updated_at.localeCompare(b.updated_at);
      }
      if (sortBy === 'oldest') return a.updated_at.localeCompare(b.updated_at);
      return a.title.localeCompare(b.title);
    });

  const totalPending = dossiers.reduce((n, d) => n + (pendingEnhancements[d.topic] || 0), 0);

  return (
    <div data-theme="light">
      <AdminShell
        sidebar={
          <AdminSidebar
            groups={SIDEBAR_GROUPS}
            activeView="dossiers"
            onSelect={() => {/* no-op: all nav is href-based on this page */}}
          />
        }
      >
        <div className="px-6 py-8 max-w-4xl">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="font-serif text-2xl text-text-primary">All articles</h1>
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                {loading ? '…' : `${dossiers.length} articles`}
                {!loading && dossiers.filter((d) => d.published).length > 0 && (
                  <span style={{ color: 'var(--status-complete)', marginLeft: '6px' }}>
                    · {dossiers.filter((d) => d.published).length} published
                  </span>
                )}
              </p>
            </div>
            <button
              onClick={load}
              style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)', border: '1px solid var(--color-border)', padding: '5px 10px', background: 'transparent', cursor: 'pointer', borderRadius: '3px' }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--color-gold)'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--color-text-tertiary)'; }}
            >
              ↺ Refresh
            </button>
          </div>

          {/* Pending enhancements notice */}
          {totalPending > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid var(--color-gold)', background: 'var(--color-gold-dim)', borderRadius: '3px', padding: '10px 14px', marginBottom: '20px' }}>
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-gold opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-gold" />
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-gold)' }}>
                {totalPending} enhancement {totalPending === 1 ? 'batch' : 'batches'} awaiting review
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', color: 'var(--color-text-tertiary)' }}>
                → approve in Sessions tab
              </span>
            </div>
          )}

          {!loading && !error && (
            <div className="ut-panel space-y-3 mb-4">
              <div className="ut-tools">
                <input type="search" value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search title, topic or slug" aria-label="Search articles" className="flex-1"/>
                <select aria-label="Sort articles" value={sortBy} onChange={e => setSortBy(e.target.value as SortBy)}>
                  <option value="unpublished">Unpublished first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="title">Title A–Z</option>
                </select>
              </div>
              <div className="ut-tools">
                {([
                  ['all','All',matching.length],
                  ['published','Published',matching.filter(d => d.published).length],
                  ['unpublished','Unpublished',matching.filter(d => !d.published).length],
                  ['needs_review','Needs review',matching.filter(d => pendingEnhancements[d.topic] > 0).length],
                ] as const).map(([value,label,count]) =>
                  <button key={value} aria-pressed={value === filter} onClick={() => setFilter(value)}>{label} ({count})</button>
                )}
              </div>
            </div>
          )}

          {/* Loading / Error / Empty */}
          {loading && (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="animate-pulse h-16 rounded" style={{ background: 'var(--color-ground-light)' }} />
              ))}
            </div>
          )}
          {!loading && error && (
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--status-failed)' }}>{error}</p>
          )}
          {!loading && !error && dossiers.length === 0 && (
            <div style={{ border: '1px solid var(--color-border)', borderRadius: '3px', padding: '48px', textAlign: 'center' }}>
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
                No completed research yet. Launch a session from the Investigations.
              </p>
            </div>
          )}
          {!loading && !error && filtered.length === 0 && dossiers.length > 0 && (
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
              No articles match. Try another title or clear the filters.
            </p>
          )}

          {/* Dossier cards */}
          {!loading && !error && (
            <div className="space-y-2">
              {filtered.map((d) => {
                const chips = computeListReadiness(d, pendingEnhancements[d.topic] ?? 0);
                const missing = chips.filter(c => c.pass === false && c.label !== 'Review').map(c => c.label);
                const pendingCount = pendingEnhancements[d.topic] ?? 0;

                return (
                  <article key={d.topic} className="ut-panel flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[min(100%,16rem)]">
                      <Link className="font-semibold" href={`/admin/editorial/articles/${encodeURIComponent(d.topic)}`}>
                        {d.title}
                      </Link>
                      <p className="ut-small mt-1">{d.slug ? '/' + d.slug : d.topic}{d.featured && ' · Featured'}</p>
                      {!!missing.length && <p className="text-sm text-amber-800">Missing · {missing.join(', ')}</p>}
                      {pendingCount > 0 && <p className="text-sm">{pendingCount} pending review {pendingCount === 1 ? 'batch' : 'batches'}</p>}
                    </div>
                    <div className="ut-tools">
                      {d.published ? <StatusBadge status="published"/> : <StatusBadge status="draft" label={d.stage?.replaceAll('_',' ') || 'Draft'}/>}
                      {d.published && d.published_at && <span className="ut-small">{new Date(d.published_at).toLocaleDateString()}</span>}
                      {d.published && d.slug && <a target="_blank" rel="noopener noreferrer" href={'/topics/' + d.slug}>View live ↗</a>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </AdminShell>
    </div>
  );
}
