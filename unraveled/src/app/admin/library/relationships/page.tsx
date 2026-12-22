'use client';
import { useEffect, useState } from 'react';
import { AdminShell } from '../../_components/AdminShell';
import { AdminSidebar } from '../../_components/AdminSidebar';
import { SIDEBAR_GROUPS } from '../../_components/navigation';
import { choices, normalized, type Pair } from './model';
type Data = { profiles: number; missing: number; pairs: Pair[] };
const api = '/api/admin/relationships';
function Review({ pair, done }: { pair: Pair; done: () => void }) {
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [history, setHistory] = useState('');
  async function read(version: number) {
    setHistory('Loading…');
    try {
      const res = await fetch(api + '?key=' + pair.key + '&version=' + version);
      if (!res.ok) throw Error();
      const d = await res.json();
      setHistory([new Date(d.at).toLocaleString(), d.decision, d.source, d.note].join('\n'));
    } catch {
      setHistory('Decision unavailable. Select it again to retry.');
    }
  }
  return (
    <details className="ut-panel">
      <summary className="font-medium">
        {pair.left.name} → {pair.right.name}
        <p className="ut-small mt-1">
          {pair.relation.replaceAll('_', ' ')} ·{' '}
          {pair.version ? 'Reviewed · ' + pair.version + ' saved' : 'Awaiting review'}
        </p>
      </summary>
      <p className="my-3">{pair.detail || 'No description supplied'}</p>
      <div className="ut-grid">
        {[pair.left, pair.right].map((p, i) => (
          <article key={i} className="ut-kpi">
            <b>{p.name}</b>
            <p className="ut-small">
              {p.kind} · {p.status} · {p.slug}
            </p>
            <p className="my-3">{p.short_bio || 'Biography unavailable'}</p>
            <a className="underline" href={'/admin/library/people?name=' + encodeURIComponent(p.name)}>
              Open profile →
            </a>
          </article>
        ))}
      </div>
      {pair.version > 0 && (
        <div className="ut-tools my-3">
          {Array.from({ length: pair.version }, (_, i) => (
            <button key={i} onClick={() => read(pair.version - i)}>
              Decision {pair.version - i}
            </button>
          ))}
          <p className="w-full whitespace-pre-wrap">{history}</p>
        </div>
      )}
      <form
        className="mt-4 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setPending(true);
          try {
            const res = await fetch(api, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...Object.fromEntries(form), key: pair.key, version: pair.version }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) throw Error(data.error);
            done();
          } catch (err) {
            setMessage(err instanceof Error ? err.message : 'Review failed. Retry.');
            setPending(false);
          }
        }}
      >
        <div className="ut-tools">
          <select required defaultValue="" aria-label="Review decision" name="decision">
            <option value="" disabled>
              Choose decision
            </option>
            {choices[pair.kind].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input
            className="flex-1"
            name="source"
            required
            maxLength={1000}
            placeholder="Source and locator"
            aria-label="Source and locator"
          />
        </div>
        <textarea
          name="note"
          aria-label="Evidence and rationale"
          placeholder="Supporting or conflicting passage and rationale"
          className="border border-border rounded-lg w-full p-3"
          required
          maxLength={3000}
        />
        <div className="ut-tools">
          <button className="ut-primary" disabled={pending}>
            {pending ? 'Saving…' : 'Save internal review'}
          </button>
          <p role="status">{message}</p>
        </div>
      </form>
    </details>
  );
}
export default function Relationships() {
  const [data, setData] = useState<Data | null>();
  const [kind, setKind] = useState('relationship');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(api, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (!controller.signal.aborted) {
          if(!attempt){
            const params=new URLSearchParams(location.search);
            if(params.get('kind')==='identity')setKind('identity');
            setQ(params.get('q')||'');
          }
          setData(d);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      });
    return () => controller.abort();
  }, [attempt]);
  const items =
    data?.pairs.filter(
      (p) =>
        p.kind === kind &&
        (!status || (status === 'reviewed') === !!p.version) &&
        normalized([p.left.name, p.right.name, p.relation, p.detail].join(' ')).includes(normalized(q)),
    ) ?? [];
  function reload() {
    setData(undefined);
    setAttempt((a) => a + 1);
  }
  return (
    <AdminShell
      sidebar={<AdminSidebar groups={SIDEBAR_GROUPS} activeView="relationships" onSelect={() => {}} />}
    >
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-5">
        <h1>Relationships</h1>
        <p className="text-sm">
          Review existing links and possible name matches. Decisions are private. Profiles and public
          relationships stay unchanged.
        </p>
        <div className="ut-tools">
          {['relationship', 'identity'].map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setPage(1);
                setQ('');
                setStatus('');
              }}
            >
              {k === 'identity' ? 'Possible duplicates' : 'Existing relationships'}
            </button>
          ))}
          <a href="/admin/editorial/entities">Profile queue</a>
        </div>
        <div className="ut-panel ut-tools">
          <input
            className="flex-1"
            type="search"
            placeholder="Name, relationship or description"
            aria-label="Search relationships"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Review status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="open">Awaiting review</option>
            <option value="reviewed">Reviewed</option>
          </select>
          <button onClick={reload}>Refresh</button>
        </div>
        {saved && <p role="status">Review saved.</p>}
        {data === undefined ? (
          'Loading records…'
        ) : !data ? (
          <button className="ut-error" onClick={reload}>
            Records unavailable · Retry
          </button>
        ) : (
          <>
            <p className="ut-small">
              {data.profiles} profiles · {items.length} matching records ·{' '}
              {items.filter((p) => !p.version).length} awaiting review{' '}
              {data.missing > 0 && ' · ' + data.missing + ' relationships missing an endpoint'}
            </p>
            {items.slice((page - 1) * 15, page * 15).map((pair) => (
              <Review
                pair={pair}
                key={pair.key}
                done={() => {
                  setSaved(true);
                  setPage(1);
                  reload();
                }}
              />
            ))}
            <div className="ut-tools">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              Page {page}
              <button disabled={page * 15 >= items.length} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}
