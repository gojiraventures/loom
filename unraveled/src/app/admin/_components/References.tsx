'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { Group } from '../../api/admin/references/group';
type Summary = Omit<Group, 'ids' | 'sessions'> & { count: number; runs: number };
export function References({ selected }: { selected: string }) {
  const [rows, setRows] = useState<Summary[] | null>();
  const [q, setQ] = useState('');
  const params = useSearchParams();
  const [filter, setFilter] = useState(params.get('filter') || '');
  const [limit, setLimit] = useState(15);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/references', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRows(null);
      });
    return () => controller.abort();
  }, []);
  if (rows === null)
    return (
      <button className="ut-error" onClick={() => location.reload()}>
        References unavailable · Retry
      </button>
    );
  if (!rows) return <p>Grouping draft references…</p>;
  const labels = Array.from(new Set(rows.map((r) => r.candidate?.label).filter(Boolean)));
  const visible = rows.filter((r) =>
    selected
      ? r.key === selected
      : (!filter ||
          filter === r.type ||
          filter === r.candidate?.label ||
          (filter === 'variants' && r.forms.length > 1) ||
          (filter === 'repeated' && r.count > 1) ||
          (filter === 'unmatched' && !r.candidate)) &&
        [...r.forms, r.candidate?.detail].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <section className="ut-panel space-y-3">
      <div className="ut-tools">
        <h2 className="text-lg font-semibold">Draft references</h2>
        {selected && <a href="/admin/editorial/citations?grouped=1">All groups</a>}
      </div>
      {!selected && (
        <>
          <p className="ut-small">
            Open issues from each draft’s latest completed investigation. Lookup notes are from Dec 18, 2026.
            Book titles ignore case, punctuation and accents. Check the author, edition and passage before
            deciding each claim.
          </p>
          <div className="ut-tools">
            {['repeated', 'variants', 'Catalog candidate', 'Check DOI'].map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(filter === f ? '' : f);
                  setQ('');
                  setLimit(15);
                }}
              >
                {f === 'variants' ? 'Formatting variants' : f === 'repeated' ? 'Repeated references' : f}
              </button>
            ))}
          </div>
          <div className="ut-tools">
            <input
              type="search"
              className="flex-1"
              aria-label="Find reference"
              placeholder="Title, author or identifier"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(15);
              }}
            />
            <select
              aria-label="Reference filter"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setLimit(15);
              }}
            >
              <option value="">All references</option>
              <option value="repeated">Repeated references</option>
              <option value="variants">Formatting variants</option>
              <option value="book">Books</option>
              <option value="doi">DOIs</option>
              <option value="url">URLs</option>
              {labels.map((l) => (
                <option key={l}>{l}</option>
              ))}
              <option value="unmatched">No lookup note</option>
            </select>
          </div>
          <p className="ut-small">
            {visible.length} groups · {visible.reduce((n, r) => n + r.count, 0)} open issues
          </p>
        </>
      )}
      {visible.slice(0, limit).map((r) => (
        <article className="border-t border-border pt-3 break-words space-y-1" key={r.key}>
          <p className="ut-small">
            {r.type} ·{' '}
            {!selected && (
              <>
                {r.count} open · {r.runs} {r.runs === 1 ? 'investigation' : 'investigations'} ·{' '}
              </>
            )}
            {r.candidate?.label || 'No lookup note'}
          </p>
          <a className="font-semibold underline" href={'/admin/editorial/citations?reference=' + r.key}>
            {r.title}
          </a>
          {r.forms.length > 1 && (
            <details>
              <summary>{r.forms.length} formatting variants</summary>
              {r.forms.map((v) => (
                <p key={v}>{v}</p>
              ))}
            </details>
          )}
          {r.candidate && (
            <p className="text-sm">
              {r.candidate.detail}{' '}
              {r.candidate.url && (
                <a className="underline" target="_blank" rel="noreferrer" href={r.candidate.url}>
                  Inspect record ↗
                </a>
              )}
            </p>
          )}
          {r.type === 'book' && (
            <a
              className="ut-small underline"
              target="_blank"
              rel="noreferrer"
              href={'https://search.worldcat.org/search?q=' + encodeURIComponent(r.title)}
            >
              Search WorldCat ↗
            </a>
          )}
        </article>
      ))}
      {!visible.length && <p>No matching open references.</p>}
      {visible.length > limit && (
        <button className="ut-btn" onClick={() => setLimit((n) => n + 30)}>
          Show more
        </button>
      )}
    </section>
  );
}
