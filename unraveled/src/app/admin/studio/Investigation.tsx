'use client';
import { useEffect, useState } from 'react';
import { assignment, blockers } from './blockers';
import type { ResearchJob } from './page';
type Hit = { id: string; topic: string; title: string; status: string; created_at: string };
export function SessionSearch() {
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState<string | null>(null);
  const [result, setResult] = useState<{ rows: Hit[]; total: number } | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (search === null) return;
    const controller = new AbortController();
    fetch('/api/admin/investigations?' + new URLSearchParams({ q: search, page: String(page) }), {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d) => {
        if (!controller.signal.aborted) setResult(d);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult(null);
      });
    return () => controller.abort();
  }, [search, page, attempt]);
  function run(n: number) {
    setResult(undefined);
    setPage(n);
    setAttempt((a) => a + 1);
  }
  return (
    <section className="ut-panel mb-5 space-y-3">
      <form
        className="ut-tools"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(term);
          run(1);
        }}
      >
        <input
          type="search"
          className="flex-1"
          placeholder="Search all investigations by topic"
          aria-label="Topic search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button className="ut-primary">Search history</button>
        <a href="/admin/research/leads">Topic leads</a>
        <a href="/admin/work?queue=leads">Pending briefs</a>
      </form>
      {search !== null && (
        <>
          {result === undefined ? (
            <p>Searching…</p>
          ) : result === null ? (
            <button onClick={() => run(page)}>History unavailable · Retry</button>
          ) : (
            <>
              <p className="ut-small">
                {result.total} matching investigations · page {page}
              </p>
              {result.rows.map((s) => (
                <a
                  key={s.id}
                  className="flex flex-wrap justify-between gap-2 border-t border-border pt-2"
                  href={'/admin/research/projects?session=' + s.id}
                >
                  {s.title || s.topic}
                  <span className="ut-small">
                    {s.status} · {new Date(s.created_at).toLocaleDateString()}
                  </span>
                </a>
              ))}
              <div className="ut-tools">
                <button disabled={page === 1} onClick={() => run(page - 1)}>
                  Previous
                </button>
                <button disabled={page * 12 >= result.total} onClick={() => run(page + 1)}>
                  Next
                </button>
                <button onClick={() => setSearch(null)}>Close results</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
type Finding = {
  id: string;
  claim_text: string;
  claim_type: string;
  agent_id: string;
  evidence_type: string;
  sources: unknown[];
};
type Run = {
  jobs: ResearchJob[];
  claims: Finding[] | null;
  total: number | null;
  issues: number | null;
  costs: { provider: string; estimated_cost_usd: number | null }[] | null;
};
function sourceLabel(source: unknown) {
  if (typeof source === 'string') return source;
  if (!source || typeof source !== 'object') return 'Source details unavailable';
  const s = source as Record<string, unknown>;
  const label = [s.title, s.author, s.year, s.doi].filter(Boolean).join(' · ');
  if (typeof s.url === 'string' && /^https?:\/\//i.test(s.url))
    return (
      <a href={s.url} rel="noreferrer" target="_blank" className="underline">
        {label || s.url} ↗
      </a>
    );
  return label || 'Source details unavailable';
}
export function useInvestigation(id: string, refresh: ResearchJob[]) {
  const [page, setPage] = useState(1);
  const [run, setRun] = useState<Run | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fetch('/api/admin/investigations?session=' + encodeURIComponent(id) + '&page=' + page, {
      signal: c.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d) => {
        if (!c.signal.aborted) setRun(d);
      })
      .catch(() => {
        if (!c.signal.aborted) setRun(null);
      });
    return () => c.abort();
  }, [id, page, refresh, attempt]);
  const change = (n: number) => {
    setRun(undefined);
    setPage(n);
    setAttempt((x) => x + 1);
  };
  const costs = run?.costs?.filter((c) => c.estimated_cost_usd != null);
  const spent = costs?.reduce((sum, c) => sum + Number(c.estimated_cost_usd), 0);
  const dependencies = blockers(run?.jobs ?? []);
  const panel =
    run === undefined ? (
      <p>Loading investigation…</p>
    ) : run === null ? (
      <button className="ut-error" onClick={() => change(page)}>
        Investigation unavailable · Retry
      </button>
    ) : (
      <div className="space-y-3">
        {dependencies.summary && (
          <div className="ut-panel text-sm">
            <strong>{dependencies.summary}</strong>
            <p>Review the prerequisite steps below before retrying. A retry can incur API charges.</p>
          </div>
        )}
        <div className="ut-grid">
          <div className="ut-kpi">
            <strong>
              {run.jobs.filter((j) => j.status === 'complete').length} / {run.jobs.length}
            </strong>
            Steps completed
          </div>
          <div className="ut-kpi">
            <strong>{costs?.length ? '$' + spent?.toFixed(3) : 'Unavailable'}</strong>Estimated cost ·{' '}
            {costs?.length ?? 0} priced calls{' '}
            {run.costs && run.costs.length !== costs?.length ? '(partial)' : ''}
          </div>
          <a className="ut-kpi" href={'/admin/editorial/citations?session=' + id}>
            <strong>{run.issues ?? 'Unavailable'}</strong>Open citation issues →
          </a>
        </div>
        <details className="ut-panel">
          <summary>Evidence review · {run.total ?? 'Unavailable'} findings</summary>
          {!run.claims ? (
            <button className="ut-btn" onClick={() => change(page)}>
              Retry findings
            </button>
          ) : (
            run.claims.map((f) => (
              <article key={f.id} className="py-3 border-t border-border space-y-2">
                <p className="ut-small">
                  {f.agent_id} · {f.claim_type} · {f.evidence_type}
                </p>
                <p>{f.claim_text}</p>
                {Array.isArray(f.sources) && f.sources.length ? (
                  f.sources.map((s, i) => (
                    <p className="ut-small" key={i}>
                      {i + 1}. {sourceLabel(s)}
                    </p>
                  ))
                ) : (
                  <p className="ut-small">No sources recorded</p>
                )}
              </article>
            ))
          )}
          <div className="ut-tools">
            <button disabled={page <= 1} onClick={() => change(page - 1)}>
              Previous
            </button>
            Page {page}
            <button disabled={page * 10 >= (run.total ?? 0)} onClick={() => change(page + 1)}>
              Next
            </button>
          </div>
        </details>
        <details className="ut-panel">
          <summary>Run timeline · {run.jobs.filter((j) => j.status === 'failed').length} failed</summary>
          {run.jobs.map((j) => (
            <div className="border-t border-border py-2" key={j.id}>
              {[j.job_type.replaceAll('_', ' '), ...assignment(j), j.status].filter(Boolean).join(' · ')}
              <p className="ut-small">{new Date(j.updated_at).toLocaleString()}</p>
              {j.last_error && <p className="text-red-700">{j.last_error}</p>}
            </div>
          ))}
        </details>
      </div>
    );
  return { sessionJobs: run?.jobs ?? [], panel, ready: !!run };
}
