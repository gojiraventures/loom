'use client';
import { EditorialTab } from '../EditorialTab';
import { QuickDecision, requestDecision } from './QuickDecision';
import { References } from './References';
import { Priorities } from './Priorities';
import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  queues,
  sections,
  workUrl,
  isQueue,
  citationState,
  editorialLabel,
  type Queue,
} from '@/lib/admin-work';
import { AdminShell } from './AdminShell';
import { AdminSidebar } from './AdminSidebar';
import { SIDEBAR_GROUPS } from './navigation';

type Row = Record<string, string>;
const button =
  'inline-flex items-center border border-border rounded-md px-3 py-2 text-xs font-medium hover:bg-ground-light disabled:opacity-50';
function destination(r: Row) {
  if (r.platform)
    return '/admin/distribution/content?topic=' + encodeURIComponent(r.topic) + '&piece=' + r.id;
  if (r.full_name || r.name) return '/admin/library/people?name=' + encodeURIComponent(r.full_name || r.name);
  if (r.job_type || r.session_id || r.status === 'pending_review')
    return '/admin/research/projects?session=' + (r.session_id || r.id);
  if (r.updated_at) return '/admin/editorial/articles/' + encodeURIComponent(r.topic);
  return '/admin/research/projects?lead=' + r.id;
}
function Citation({ row, refresh }: { row: Row; refresh: (action: string) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(action: string) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/health/citations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, action, reviewer_note: note, previous: row.reviewer_note }),
      });
      if (!response.ok || !(await response.json()).ok) throw Error();
      refresh(action);
    } catch {
      setError('Decision not confirmed. Refresh to verify or retry.');
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <strong>{citationState(row)}</strong>
      {row.citation_type === 'doi' && (
        <a
          className="ml-3 underline"
          target="_blank"
          rel="noreferrer"
          href={'https://doi.org/' + encodeURI(row.citation_raw.replace(/^doi:\s*/i, ''))}
        >
          Inspect DOI ↗
        </a>
      )}
      <p className="max-h-32 overflow-y-auto" tabIndex={0}>{row.claim_text}</p>
      <p>
        {row.resolved_title} ·{' '}
        {/^https?:\/\//i.test(row.citation_raw) ? (
          <a className="underline" href={row.citation_raw} rel="noreferrer" target="_blank">
            {row.citation_raw}
          </a>
        ) : (
          row.citation_raw
        )}
      </p>
      <p className="text-text-secondary">
        {row.agent_id} · {row.resolution_status} {row.source_issue} {row.error_detail}
      </p>
      {row.reviewer_note && <p className="whitespace-pre-wrap">{row.reviewer_note}</p>}
      {!row.reviewed && (
        <textarea
          rows={2} aria-label="Evidence or reason"
          className="border border-border rounded p-2 w-full"
          value={note}
          placeholder="Enter evidence or a reason to ignore"
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      <div className="ut-tools">
        {(row.reviewed
          ? ['Reopen']
          : [
              'Save evidence',
              'Ignore with reason',
              ...(row.resolution_status === 'resolved' ? ['Confirm support'] : []),
            ]
        ).map((action) => (
          <button
            key={action}
            className={button}
            disabled={busy || (!row.reviewed && !note.trim())}
            onClick={() => save(action)}
          >
            {action === 'Save evidence' ? 'Save note · keep open' : action}
          </button>
        ))}
      </div>
      <a className="ut-small underline" href={destination(row)}>Inspect investigation →</a>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
function List({
  id,
  page = 1,
  preview = false,
  filters = '',
}: {
  id: Queue;
  page?: number;
  preview?: boolean;
  filters?: string;
}) {
  const [result, setResult] = useState<{ rows: Row[]; total: number } | null>();
  const [cardPage, setCardPage] = useState(1);
  const currentPage = preview ? cardPage : page;
  const [version, setVersion] = useState(0);
  const [section, title, defaultScope, action] = queues[id];
  const scope = new URLSearchParams(filters).get('range') === 'all' ? 'All reviewed citations' : defaultScope;
  const link = (page = 1) => workUrl(id, page) + (filters ? '&' + filters : '');
  const [selected, setSelected] = useState<string[]>([]);
  const [batchNote, setBatchNote] = useState('');
  const [outcome, setOutcome] = useState('');
  const [saving, setSaving] = useState(false);
  const profiles = !preview && (id === 'people' || id === 'institutions');
  const eligible = (result?.rows ?? []).filter(r => r.status === 'needs_review' && r.research_state !== 'running');
  async function draftSelected() {
    const targets = eligible.filter(r => selected.includes(r.id));
    if (saving || !targets.length || !confirm('Save ' + targets.length + ' selected profiles as private drafts?')) return;
    setSaving(true);
    const failed: string[] = [];
    for (const r of targets) {
      try {
        await requestDecision('/api/admin/dossier/entities', {
          id:r.id, expected:'needs_review', action:'draft', type:id === 'people' ? 'person' : 'institution',
        });
      } catch { failed.push(r.id); }
    }
    setSelected(failed);
    setOutcome((targets.length - failed.length) + ' private drafts saved · ' + failed.length + ' unconfirmed.');
    setSaving(false);
    refresh();
  }
  async function annotate() {
    const targets = result?.rows.filter((r) => selected.includes(r.id)) ?? [];
    if (!targets.length || !batchNote.trim() || saving) return;
    if (!confirm('Add this note to ' + targets.length + ' selected issues? All remain open.')) return;
    setSaving(true);
    const failed: string[] = [];
    for (const r of targets) {
      try {
        const response = await fetch('/api/admin/health/citations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: r.id,
            previous: r.reviewer_note,
            action: 'Save evidence',
            reviewer_note: batchNote,
          }),
        });
        if (!response.ok || !(await response.json()).ok) throw Error();
      } catch {
        failed.push(r.id);
      }
    }
    setSelected(failed);
    setSaving(false);
    if (!failed.length) setBatchNote('');
    setOutcome(
      targets.length - failed.length + ' saved · ' + failed.length + ' unconfirmed. All issues remain open.',
    );
    refresh();
  }
  const refresh = () => {
    setResult(undefined);
    setVersion((n) => n + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/work?queue=' + id + '&page=' + currentPage + (preview ? '&preview=1' : '&' + filters), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data.rows) || !Number.isInteger(data.total)) throw Error();
        if (controller.signal.aborted) return;
        if (preview && cardPage > Math.max(1,data.total)) {
          setCardPage(Math.max(1,data.total));
          return;
        }
        setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult(null);
      });
    return () => controller.abort();
  }, [id, currentPage, cardPage, preview, version, filters]);
  const offset = (currentPage - 1) * (preview ? 1 : 50);
  return (
    <section className="ut-tile rounded-xl bg-white border border-border p-5 min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-start">
        <div>
          <a className="font-semibold hover:underline" href={link()}>
            {title} ↗
          </a>
          <p className="text-xs mt-1 text-text-secondary">{scope}</p>
        </div>
        {result && (
          <a href={link()} className="text-xs font-medium rounded-full bg-ground-light px-3 py-1">
            {['Open', 'Active', 'Matching', 'Completed'][section]} {result.total.toLocaleString()}
            {!preview && result.rows.length > 0 && ' · showing ' + (offset + 1) + '–' + (offset + result.rows.length)}
          </a>
        )}
      </div>
      {outcome && <p className="rounded-lg bg-ground-lighter p-3 text-sm" role="status">{outcome}</p>}
      {!preview && id === 'citations' && selected.length > 0 && (
        <div className="ut-tools">
          <input
            aria-label="Batch evidence note"
            placeholder="Evidence or triage note"
            maxLength={3000}
            className="flex-1"
            value={batchNote}
            disabled={saving}
            onChange={(e) => setBatchNote(e.target.value)}
          />
          <button disabled={saving || !batchNote.trim() || !result} onClick={annotate}>
            {saving ? 'Saving…' : 'Add note to ' + selected.length}
          </button>
          <button disabled={saving} onClick={() => setSelected([])}>
            Clear
          </button>
        </div>
      )}
      {result === undefined ? (
        <p role="status">Loading…</p>
      ) : result === null ? (
        <button className={button} onClick={refresh}>
          Unavailable · Retry
        </button>
      ) : (
        <>
          {!result.total && <p className="text-sm text-text-tertiary">No matching records</p>}
          {result.rows.map((r) => {
            const label = r.claim_text || r.full_name || r.name || r.title || r.job_type || r.topic;
            const date = r.reviewed_at || r.published_at || r.updated_at || r.created_at;
            return (
              <article key={r.id || r.topic} className="border-t border-border pt-3 text-sm break-words">
                {profiles && eligible.includes(r) && <label className="ut-small flex gap-2 mb-1">
                  <input type="checkbox" checked={selected.includes(r.id)} disabled={saving}
                    onChange={e => setSelected(e.target.checked ? [...selected,r.id] : selected.filter(k => k !== r.id))}/>
                  Select for draft
                </label>}
                {preview && id === 'citations' ? (
                  <Citation row={r} refresh={action => {
                    setOutcome(action === 'Save evidence' ? 'Evidence saved. Issue remains open.' : 'Decision saved. Issue closed.');
                    refresh();
                  }} />
                ) : !preview && r.citation_raw !== undefined ? (
                  <fieldset className="min-w-0" disabled={saving}>
                    {id === 'citations' && (
                      <label className="ut-small flex gap-2 mb-2">
                        <input
                          type="checkbox"
                          checked={selected.includes(r.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked ? [...selected, r.id] : selected.filter((n) => n !== r.id),
                            )
                          }
                        />{' '}
                        Select for triage · {date && new Date(date).toLocaleDateString()}
                      </label>
                    )}
                    <Citation
                      row={r}
                      refresh={() => {
                        setSelected([]);
                        refresh();
                      }}
                    />
                  </fieldset>
                ) : (
                  <>
                    {id === 'leads' ? <strong>{label}</strong> : <a
                      className={preview ? 'line-clamp-2 hover:underline' : 'font-semibold hover:underline'}
                      href={r.citation_raw !== undefined ? workUrl(id) : destination(r)}
                    >
                      {label}
                    </a>}
                    <p className="text-xs mt-1 text-text-secondary">
                      {[
                        r.platform, r.content_type?.replaceAll('_', ' '),
                        r.citation_raw !== undefined
                          ? citationState(r)
                          : editorialLabel(r.stage || r.status || (id === 'articles' ? 'draft' : '')).replaceAll('_', ' '),
                        date && new Date(date).toLocaleDateString(),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {section === 0 ? (
                      <fieldset className="min-w-0" disabled={saving || selected.length > 0}><QuickDecision kind={id} row={r} href={destination(r)} done={message => {
                        setOutcome(message);
                        refresh();
                      }} /></fieldset>
                    ) : !preview && (
                      <div className="my-3 space-y-2">
                        <p>
                          {r.job_type && (
                            <span className="block ut-small">
                              Job {r.id} · Session {r.session_id} · Created{' '}
                              {new Date(r.created_at).toLocaleString()} · Updated{' '}
                              {r.updated_at ? new Date(r.updated_at).toLocaleString() : 'unknown'}
                            </span>
                          )}
                          {r.problem ||
                            r.last_error ||
                            r.extraction_notes ||
                            r.short_bio ||
                            r.angle ||
                            r.text_content ||
                            (r.job_type ? '' : r.session_id)}
                        </p>
                        <a className={button} href={destination(r)}>
                          {action} →
                        </a>
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
          {preview && result.total > 1 && (
            <nav className="ut-tools" aria-label={title + ' records'}>
              <button disabled={cardPage === 1} onClick={() => {setResult(undefined); setCardPage(cardPage - 1)}}>Previous</button>
              <span className="ut-small">{cardPage} of {result.total.toLocaleString()}</span>
              <button disabled={cardPage >= result.total} onClick={() => {setResult(undefined); setCardPage(cardPage + 1)}}>Next</button>
            </nav>
          )}
          {!preview && (
            <nav className="flex gap-3">
              {page > 1 && (
                <a className={button} href={link(page - 1)}>
                  Previous
                </a>
              )}
              <button className={button} onClick={refresh}>
                Refresh
              </button>
              {offset + result.rows.length < result.total && (
                <a className={button} href={link(page + 1)}>
                  Next
                </a>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
export function CommandCenterView() {
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl tracking-tight font-semibold">Today</h1>
        <p className="mt-2 text-sm text-text-secondary">
          Act on a card here. Open its heading for the full queue.
        </p>
        <button className={button + ' mt-4'} onClick={() => location.reload()}>
          Refresh
        </button>
      </header>

      <QueueSection name={sections[0]} index={0} />
      <Priorities />
      {sections.slice(1).map((name, i) => (
        <QueueSection key={name} name={name} index={i + 1} />
      ))}
    </div>
  );
}

function QueueSection({ name, index }: { name: string; index: number }) {
  const [open, setOpen] = useState(index === 0);
  return (
    <details open={open} className="ut-panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-lg font-semibold py-1">
            <span
              className={
                'inline-block rounded-full w-2 h-2 mr-2 ' + ['bg-amber-500', 'bg-sky-500', 'bg-red-500', 'bg-emerald-600'][index]
              }
            />
            {name}
      </summary>
      {(open || index === 0) && (
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3 items-start">
            {index === 0 && <div className="lg:col-span-2 2xl:col-span-3"><EditorialTab compact /></div>}
            {(Object.keys(queues) as Queue[])
              .filter((k) => queues[k][0] === index)
              .map((k) => (
                <List key={k} id={k} preview />
              ))}
          </div>
      )}
    </details>
  );
}
export function WorkPage() {
  const params = useSearchParams();
  const path = usePathname();
  const key =
    params.get('queue') ||
    (path.endsWith('/entities') ? 'people' : path.endsWith('/jobs') ? 'jobs' : 'citations');
  const page = Number(params.get('page') || 1);
  if (!isQueue(key)) return <a href="/admin/command-center">Unknown queue · Command Center</a>;
  const query = new URLSearchParams();
  for (const name of ['q', 'session', 'resolution', 'type', 'range', 'order', 'job', 'age', 'reference']) {
    const value = params.get(name);
    if (value) query.set(name, value);
  }
  const reference = key === 'citations' ? params.get('reference') || '' : '';
  const grouped = key === 'citations' && params.get('grouped') === '1' && !reference;
  const graph = key === 'people' || key === 'institutions';
  return (
    <AdminShell
      sidebar={
        <AdminSidebar groups={SIDEBAR_GROUPS} activeView={graph ? 'entities' : key} onSelect={() => {}} />
      }
    >
      <div className="max-w-4xl mx-auto py-8 px-5 space-y-5">
        {path === '/admin/work' && <a className="text-sm" href="/admin/command-center">← Today</a>}
        <h1 className="font-semibold text-2xl">
          {graph ? 'Entity and relationship review' : queues[key][1]}
        </h1>
        {['jobs', 'completed', 'failures', 'approvals'].includes(key) && (
          <section className="ut-panel space-y-4">
            <nav className="ut-tools">
              {(['jobs', 'failures', 'approvals', 'completed'] as const).map((k) => (
                <a
                  className={button}
                  key={k}
                  aria-current={key === k ? 'page' : undefined}
                  href={workUrl(k) + '&' + query.toString()}
                >
                  {k === 'jobs' ? 'Active' : queues[k][1]}
                </a>
              ))}
              <a href="/admin/system/health">Service health</a>
            </nav>
            <form className="ut-tools" action="/admin/work">
              <input type="hidden" name="queue" value={key} />
              <input
                name="job"
                placeholder="Job type"
                aria-label="Job type"
                defaultValue={params.get('job') || ''}
              />
              <input
                name="session"
                placeholder="Session ID"
                aria-label="Session ID"
                defaultValue={params.get('session') || ''}
              />
              <select name="age" aria-label="Last updated" defaultValue={params.get('age') || ''}>
                <option value="">Any update time</option>
                <option value="1">No updates for 1 hour</option>
                <option value="24">No updates for 24 hours</option>
              </select>
              <button>Filter</button>
              <a href={workUrl(key)}>Reset</a>
            </form>
          </section>
        )}
        {graph && (
          <div className="space-y-3">
            <a className={button} href={workUrl('people')}>
              People
            </a>{' '}
            <a className={button} href={workUrl('institutions')}>
              Institutions
            </a>{' '}
            <a className={button} href="/admin/knowledge?mode=review">
              Enrichment review
            </a>
            <p className="text-sm">
              <a href="/admin/library/relationships">
                Review existing relationships and possible duplicates →
              </a>{' '}
              Decisions are private. Automated proposals and merges are pending.
            </p>
          </div>
        )}
        {(key === 'citations' || key === 'decisions') && (
          <div>
            <a className={button} href={workUrl('citations')}>
              Open issues
            </a>{' '}
            <a className={button} href={workUrl('decisions')}>
              Recent decisions
            </a>{' '}
            <a className={button} href="/admin/editorial/citations?grouped=1">
              Group draft references
            </a>
          </div>
        )}
        {(grouped || reference) && <References selected={reference} />}
        {!grouped && !reference && (key === 'citations' || key === 'decisions') && (
          <form className="ut-panel space-y-3" action="/admin/work">
            <input type="hidden" name="queue" value={key} />
            {params.get('session') && (
              <p className="ut-small">
                <input type="hidden" name="session" value={params.get('session')!} />
                Investigation · {params.get('session')}
              </p>
            )}
            <div className="ut-tools">
              <input
                name="q"
                className="flex-1"
                type="search"
                placeholder="Claim, citation, agent or note"
                aria-label="Search citations"
                defaultValue={params.get('q') || ''}
              />
              <select
                aria-label="Issue category"
                name="resolution"
                defaultValue={params.get('resolution') || ''}
              >
                <option value="">All categories</option>
                <option value="unresolvable">Source lookup</option>
                <option value="paywall_suspected">Source unavailable</option>
                <option value="needs_human">Claim review</option>
                <option value="resolved">Source resolved</option>
              </select>
              <select aria-label="Source type" name="type" defaultValue={params.get('type') || ''}>
                <option value="">All sources</option>
                {['doi', 'url', 'journal', 'book', 'canonical'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              {key === 'decisions' ? (
                <select name="range" aria-label="History window" defaultValue={params.get('range') || ''}>
                  <option value="">Last seven days</option>
                  <option value="all">All history</option>
                </select>
              ) : (
                <select name="order" aria-label="Sort by age" defaultValue={params.get('order') || ''}>
                  <option value="">Oldest first</option>
                  <option value="newest">Newest first</option>
                </select>
              )}
              <button className="ut-primary">Apply</button>
              <a href={workUrl(key)}>Reset</a>
            </div>
          </form>
        )}
        {!grouped && (
          <List key={key + page + query.toString()} id={key} page={page} filters={query.toString()} />
        )}
      </div>
    </AdminShell>
  );
}
