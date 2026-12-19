'use client';

/**
 * /admin/graph-review — review the knowledge-graph edges the pipeline proposed.
 *
 * Two lanes:
 *   Needs review     — proposed edges awaiting a human (incl. every directional
 *                      tie, so direction gets confirmed before it can go public).
 *   Auto-approved    — high-confidence symmetric ties the pipeline approved on
 *                      its own; the audit lane for spot-checking + reverting.
 *
 * Standalone and additive: does not touch the admin shell or nav (reachable by
 * direct URL; the nav entry is slotted in later). Actions only mutate local
 * state on a confirmed response — a failed save stays visible, never a silent
 * optimistic success.
 */

import { useState, useEffect, useCallback } from 'react';
import type { ReviewEdge, EdgeAction } from '@/lib/graph/review-types';

const C = {
  ink: '#0F0F0F', cream: '#F5F0E8', gold: '#D4B483', teal: '#3E8689',
  panel: '#17171a', line: '#2a2a2e', dim: '#9a978f', bad: '#c2663f',
};
const STATUS_COLOR: Record<string, string> = {
  documented: C.teal, suspected: C.gold, disputed: C.bad,
};

export default function GraphReviewPage() {
  const [edges, setEdges] = useState<ReviewEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'proposed' | 'auto'>('proposed');
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const res = await fetch('/api/admin/graph/review');
      if (!res.ok) throw new Error(`Couldn't load (${res.status})`);
      const data = await res.json();
      setEdges(data.edges ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = useCallback(async (edge: ReviewEdge, action: EdgeAction) => {
    const key = edge.table + edge.id;
    setBusy(key + action);
    setRowError((m) => { const n = { ...m }; delete n[key]; return n; });
    try {
      const res = await fetch('/api/admin/graph/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: edge.table, id: edge.id, action }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? `Save failed (${res.status})`);
      }
      // Only mutate local state on a confirmed save.
      if (action === 'flip') {
        setEdges((list) => list.map((e) => (e.table === edge.table && e.id === edge.id)
          ? { ...e, subject: e.object, object: e.subject, subject_type: e.object_type, object_type: e.subject_type }
          : e));
      } else {
        setEdges((list) => list.filter((e) => !(e.table === edge.table && e.id === edge.id)));
      }
    } catch (e) {
      setRowError((m) => ({ ...m, [key]: e instanceof Error ? e.message : 'Save failed' }));
    } finally {
      setBusy(null);
    }
  }, []);

  const proposed = edges.filter((e) => e.review_state === 'proposed');
  const auto = edges.filter((e) => e.review_state === 'approved' && e.auto_approved);
  const shown = tab === 'proposed' ? proposed : auto;

  return (
    <main style={{ background: C.ink, color: C.cream, minHeight: '100vh', padding: '28px 20px', fontFamily: 'Georgia, serif' }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <h1 style={{ fontSize: 26, margin: '0 0 4px', color: C.cream }}>Knowledge Graph — Edge Review</h1>
        <p style={{ color: C.dim, margin: '0 0 20px', fontSize: 14 }}>
          Every proposed relationship is a claim with its evidence. Approve what holds, reject what doesn&apos;t,
          flip a backwards direction. Nothing here is public until approved.
        </p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          <Tab active={tab === 'proposed'} onClick={() => setTab('proposed')} label={`Needs review (${proposed.length})`} />
          <Tab active={tab === 'auto'} onClick={() => setTab('auto')} label={`Auto-approved (${auto.length})`} />
        </div>

        {loading && <p style={{ color: C.dim }}>Loading…</p>}
        {loadError && (
          <p style={{ color: C.bad }}>{loadError} · <button onClick={load} style={linkBtn}>Retry</button></p>
        )}
        {!loading && !loadError && shown.length === 0 && (
          <p style={{ color: C.dim }}>{tab === 'proposed' ? 'Nothing waiting for review. 🎉' : 'No auto-approved edges.'}</p>
        )}

        {shown.map((e) => {
          const key = e.table + e.id;
          return (
            <div key={key} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, padding: 16, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ color: C.cream }}>{e.subject}</strong>
                <span style={{ color: C.gold, fontStyle: 'italic' }}>— {e.relationship_type.replace(/_/g, ' ')} →</span>
                <strong style={{ color: C.cream }}>{e.object}</strong>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 8, fontSize: 12.5, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ color: STATUS_COLOR[e.epistemic_status] ?? C.dim, border: `1px solid ${STATUS_COLOR[e.epistemic_status] ?? C.line}`, borderRadius: 4, padding: '1px 7px' }}>
                  {e.epistemic_status}
                </span>
                <span style={{ color: C.dim }}>confidence {e.confidence == null ? '—' : `${Math.round(e.confidence * 100)}%`}</span>
                <span style={{ color: C.dim }}>{e.subject_type}→{e.object_type}</span>
                {e.auto_approved && <span style={{ color: C.gold }}>auto-approved</span>}
              </div>

              {e.evidence.length > 0 && (
                <ul style={{ margin: '10px 0 0', padding: '0 0 0 16px', color: C.dim, fontSize: 13 }}>
                  {e.evidence.map((ev, i) => (
                    <li key={i} style={{ marginBottom: 4 }}>
                      &ldquo;{ev.quote.length > 180 ? ev.quote.slice(0, 180) + '…' : ev.quote}&rdquo;
                      {ev.source_url && (
                        <> · <a href={ev.source_url} target="_blank" rel="noreferrer" style={{ color: C.teal }}>source</a></>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button disabled={!!busy} onClick={() => act(e, 'approve')} style={btn(C.teal)}>
                  {busy === key + 'approve' ? '…' : 'Approve'}
                </button>
                <button disabled={!!busy} onClick={() => act(e, 'reject')} style={btn(C.bad)}>
                  {busy === key + 'reject' ? '…' : 'Reject'}
                </button>
                {e.can_flip && (
                  <button disabled={!!busy} onClick={() => act(e, 'flip')} style={btn(C.gold, true)}>
                    {busy === key + 'flip' ? '…' : 'Flip direction'}
                  </button>
                )}
              </div>
              {rowError[key] && <p style={{ color: C.bad, fontSize: 12.5, margin: '8px 0 0' }}>{rowError[key]}</p>}
            </div>
          );
        })}
      </div>
    </main>
  );
}

function Tab({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} style={{
      background: active ? '#3E8689' : 'transparent', color: active ? '#0F0F0F' : '#F5F0E8',
      border: '1px solid #3E8689', borderRadius: 6, padding: '6px 14px', cursor: 'pointer',
      fontFamily: 'Georgia, serif', fontSize: 14,
    }}>{label}</button>
  );
}

const linkBtn: React.CSSProperties = { background: 'none', border: 'none', color: '#3E8689', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' };
function btn(color: string, outline = false): React.CSSProperties {
  return {
    background: outline ? 'transparent' : color, color: outline ? color : '#0F0F0F',
    border: `1px solid ${color}`, borderRadius: 6, padding: '6px 14px', cursor: 'pointer',
    fontFamily: 'Georgia, serif', fontSize: 13.5, opacity: 1,
  };
}
