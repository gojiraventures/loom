'use client';
import { useState } from 'react';
import { editorialLabel } from '@/lib/admin-work';
import { compareSections, readSnapshot, type Sections } from './version-diff';

type Version = {
  id: string;
  version_number?: number;
  created_at: string;
  change_summary: string | null;
  session_id: string | null;
};
type Decision = { state: string; decidedAt: string; note: string; revision: string };
const control = 'border border-border rounded-md px-3 py-2 text-sm bg-white max-w-full';

async function request(topic: string, id?: string) {
  const params = new URLSearchParams({ topic });
  if (id) params.set('id', id);
  const response = await fetch('/api/admin/dossier/versions?' + params, { cache: 'no-store' });
  if (!response.ok) throw Error();
  return response.json();
}

export function VersionHistory({
  topic,
  current,
  decisions,
  revision,
}: {
  topic: string;
  current: Sections | null;
  decisions?: Decision[];
  revision: string;
}) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [cache, setCache] = useState<Record<string, Sections>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [partial, setPartial] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changesOnly, setChangesOnly] = useState(true);
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/dossier/versions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, revision }),
      });
      const data = await response.json();
      if (!response.ok || !data.id) throw Error(data.error || 'Checkpoint not confirmed. Retry.');
      setMessage('Checkpoint saved · ' + data.id.slice(5, 12));
      setRight('');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Checkpoint not confirmed. Retry.');
    } finally {
      setBusy(false);
    }
  }
  async function load(side?: 'left' | 'right', id?: string) {
    setBusy(true);
    setFailed(false);
    try {
      if (!side) {
        const { versions: list, archiveUnavailable } = await request(topic);
        setPartial(!!archiveUnavailable);
        if (!Array.isArray(list)) throw Error();
        setVersions(list);
        id = list[0]?.id;
        side = 'left';
      }
      if (id && !cache[id]) {
        const { snapshot, article } = await request(topic, id);
        const value = id.startsWith('edit-') ? article : snapshot;
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
        setCache((old) => ({ ...old, [id!]: article ?? readSnapshot(snapshot) }));
      }
      if (side === 'left') setLeft(id || '');
      else setRight(id || '');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const asPackage = left.startsWith('edit-') && (!right || right.startsWith('edit-'));
  function visibleArticle(row: Sections): Sections {
    if (!asPackage) return (row.synthesized_output as Sections) ?? {};
    return Object.fromEntries(
      Object.entries(row).filter(([key]) => !['revision', 'updated_at', 'id', 'topic'].includes(key)),
    );
  }
  function selected(id: string) {
    if (!id) return current ? visibleArticle(current) : null;
    const row = cache[id];
    return row && id.startsWith('edit-') ? visibleArticle(row) : row;
  }
  const a = selected(left),
    b = selected(right);
  const diff = a && b ? compareSections(a, b) : [];
  const changed = diff.filter((d) => d.state !== 'Same');
  function selector(side: 'left' | 'right', value: string) {
    const version = versions.find((v) => v.id === value);
    return (
      <div className="space-y-1 min-w-0">
        <select
          aria-label={side === 'left' ? 'Earlier research' : 'Compare against'}
          disabled={busy}
          value={value}
          className={control + ' w-full'}
          onChange={(e) => void load(side, e.target.value)}
        >
          {side === 'right' && <option value="">Current article</option>}
          {versions.map((v) => (
            <option key={v.id} value={v.id} disabled={v.id === (side === 'left' ? right : left)}>
              {v.id.startsWith('edit-') ? 'Article ' + v.id.slice(5, 12) : 'Research v' + v.version_number} ·{' '}
              {new Date(v.created_at).toLocaleString()}
            </option>
          ))}
        </select>
        {version && (
          <p className="text-xs text-text-secondary">
            {version.change_summary}{' '}
            {version.session_id && (
              <a
                className="underline"
                href={'/admin/research/projects?session=' + encodeURIComponent(version.session_id)}
              >
                Inspect investigation
              </a>
            )}
          </p>
        )}
      </div>
    );
  }
  return (
    <section className="mt-4 rounded-lg border border-border p-4 text-sm space-y-3">
      <button
        className="w-full text-left font-semibold"
        aria-expanded={open}
        onClick={() => {
          if (!open && !left && !busy) void load();
          setOpen(!open);
        }}
      >
        {open ? '−' : '+'} Version history and review decisions
      </button>
      {open && (
        <>
          {decisions?.length ? (
            <ol className="space-y-2">
              {[...decisions].reverse().map((d, i) => (
                <li key={i} className="border-l-2 border-border pl-3">
                  <b>{editorialLabel(d.state)}</b> · {new Date(d.decidedAt).toLocaleString()} ·{' '}
                  {d.revision === revision ? 'Current revision' : d.revision.slice(0, 10)}{' '}
                  {d.note && <p>{d.note}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p>No editorial decisions recorded on this article.</p>
          )}
          <p className="text-text-secondary">
            Article checkpoints capture the stored article before an admin edit or decision. Research
            snapshots compare only synthesized sections, before source linking. Comparisons leave the article
            unchanged.
          </p>
          <div className="flex gap-3 items-center flex-wrap">
            <button className={control} disabled={busy} onClick={() => void save()}>
              Save current checkpoint
            </button>
            <span role="status">{message}</span>
          </div>
          {partial && (
            <p role="alert">
              Article checkpoints unavailable.{' '}
              <button
                className={control}
                onClick={() => {
                  setRight('');
                  void load();
                }}
              >
                Retry
              </button>
            </p>
          )}
          {failed ? (
            <p role="alert">
              Couldn’t load version.{' '}
              <button
                className={control}
                onClick={() => {
                  setRight('');
                  void load();
                }}
              >
                Reload history
              </button>
            </p>
          ) : busy ? (
            <p role="status">Loading versions…</p>
          ) : !versions.length ? (
            <p>{partial ? 'No research versions found.' : 'No saved versions.'}</p>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                {selector('left', left)}
                {selector('right', right)}
              </div>
              {!b ? (
                <p>Current article content unavailable. Select a saved version to compare.</p>
              ) : (
                <>
                  <div className="flex gap-4 flex-wrap items-center">
                    <b>
                      {changed.length} of {diff.length} sections differ
                    </b>
                    <label>
                      <input
                        type="checkbox"
                        checked={changesOnly}
                        onChange={(e) => setChangesOnly(e.target.checked)}
                      />{' '}
                      Differences only
                    </label>
                  </div>
                  {(changesOnly ? changed : diff).map((row) => (
                    <details key={row.key} className="border-t border-border py-2">
                      <summary className="cursor-pointer capitalize">
                        {row.key.replaceAll('_', ' ')} · {row.state}
                      </summary>
                      <div className="grid gap-3 md:grid-cols-2 mt-3">
                        {[row.left, row.right].map((text, i) => (
                          <div key={i} className="bg-ground-light min-w-0 p-3 rounded">
                            <b>
                              {i === 0
                                ? 'Earlier selection'
                                : right
                                  ? 'Comparison selection'
                                  : 'Current article'}
                            </b>
                            <p className="whitespace-pre-wrap break-words mt-2 leading-relaxed">{text}</p>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
