'use client';
import { useEffect, useState } from 'react';
import { BufferCheck } from './BufferCheck';
import type { audit } from '../../api/admin/audit/model';
type Snapshot = ReturnType<typeof audit>;
export function Priorities() {
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [area, setArea] = useState('Today');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(5);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let controller: AbortController;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      try {
        const r = await fetch('/api/admin/audit', { signal });
        if (!r.ok) throw Error();
        const next = await r.json();
        if (!signal.aborted) {
          setData(next);
          setFailed(false);
        }
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 900000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [attempt]);
  const items =
    data?.items.filter(
      (i) =>
        (area === 'Today' ? i.priority < 4 : i.area === area) &&
        (i.title + ' ' + i.note).toLowerCase().includes(q.toLowerCase().trim()),
    ) ?? [];
  return (
    <section className="ut-panel space-y-4" aria-label="Daily priorities">
      <div className="ut-tools">
        <h2 className="text-xl font-semibold flex-1">Top priorities</h2>
        {data && <span className="ut-small">Checked {new Date(data.at).toLocaleTimeString()}</span>}
        <button onClick={() => setAttempt((x) => x + 1)}>Refresh audit</button>
      </div>
      {failed && (
        <p role="alert" className="ut-error">
          Audit unavailable. {data && 'Showing the last successful check.'}
        </p>
      )}
      {!data && !failed && <p>Checking records…</p>}
      {data && (
        <>
          <div className="ut-grid">
            {Object.entries({
              Editorial: data.blocked + ' drafts with blockers · ' + data.issues + ' open citations',
              Research:
                data.affected +
                ' dependent steps waiting · ' +
                data.failedRoots +
                ' failed prerequisites · ' +
                data.approvalRoots +
                ' approvals',
              Knowledge: data.pairs + ' possible matches · ' + data.incomplete + ' incomplete profiles',
              Distribution: data.gaps + ' articles to check · ' + data.overdue + ' overdue posts',
            }).map(([name, note]) => (
              <button
                key={name}
                className="ut-kpi text-left"
                aria-pressed={area === name}
                onClick={() => {
                  setArea(name);
                  setQ('');
                  setLimit(10);
                }}
              >
                <strong>{name}</strong>
                <span className="block ut-small">{note}</span>
              </button>
            ))}
          </div>
          <div className="ut-tools">
            <button
              aria-pressed={area === 'Today'}
              onClick={() => {
                setArea('Today');
                setQ('');
                setLimit(5);
              }}
            >
              Today
            </button>
            <b>{area === 'Today' ? `${Math.min(limit, items.length)} of ${items.length} priorities` : `${area} · ${items.length}`}</b>
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(10);
              }}
              placeholder="Filter by topic or issue"
              aria-label="Filter audit"
            />
          </div>
          <p className="ut-small">
            {
              {
                Today:
                  'The first five grouped actions are shown below. Overdue deliveries, research decisions and stalled work appear first. Checks refresh every 15 minutes while this page is visible.',
                Editorial:
                  'Draft checks cover URL, quality and approval. Citation groups use investigation, resolution and source type. Open citations alone do not block publishing.',
                Research:
                  'All logged estimates total $' +
                  data.cost.toFixed(2) +
                  ' · ' +
                  data.unpriced +
                  ' unpriced calls · ' +
                  data.stale +
                  ' steps unchanged for 24h · ' +
                  data.overlap +
                  ' possible overlaps. Check prerequisites before retrying.',
                Knowledge:
                  'Compare biographies before taking action. Possible matches include previously reviewed pairs. Missing biographies and URLs are flagged.',
                Distribution:
                  'Published articles without a hero, campaign or future promotion. Scheduled posts an hour past due are flagged.',
              }[area]
            }
          </p>
          {area === 'Distribution' && <BufferCheck />}
          {items.slice(0, limit).map((i, index) => (
            <a
              className="block border-t border-border py-2 break-words hover:underline"
              href={i.href}
              key={i.href + index}
            >
              <span className="ut-small">{i.area} · </span>
              <strong className="text-sm">{i.title} ↗</strong>
              <span className="block ut-small">{i.note}</span>
            </a>
          ))}
          {!items.length && <p>No matching priorities.</p>}
          {items.length > limit && (
            <button className="ut-btn" onClick={() => setLimit((n) => n + 20)}>
              Show more · {items.length - limit} remaining
            </button>
          )}
        </>
      )}
    </section>
  );
}
