'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { active, completed, type Progress } from '../api/admin/editorial/batch/runner';
import { pending, type Flag } from '../api/admin/editorial/edit';

type Article = {
  id: string;
  title: string;
  updated_at: string | null;
  editorial_review: {
    flags?: Flag[];
    editorial_summary?: string;
    reviewed_at?: string;
    overall_quality?: string;
    status?: string;
  } | null;
};
type Target = { article: Article; flag: Flag };
type Preview = { original: string; replacement: string; reason: string };
type Action = 'auto' | 'preview' | 'apply' | 'dismiss';
const keyOf = ({article, flag}: Target) => article.id + ':' + flag.id;
const openFlags = (article: Article) => (article.editorial_review?.flags ?? []).filter(pending);
const severity = (flag: Flag) => flag.severity === 'high' ? 0 : flag.severity === 'medium' ? 1 : 2;

export function EditorialTab({ articleId, onSaved, compact }: { compact?: boolean; articleId?: string; onSaved?: () => void }) {
  const [rows, setRows] = useState<Article[]>([]);
  const [filter, setFilter] = useState(articleId ? 'all' : 'flagged');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [reports, setReports] = useState<Record<string,string>>({});
  const [preview, setPreview] = useState<(Preview & {key: string}) | null>(null);
  const [expanded, setExpanded] = useState<Record<string,boolean>>({});
  const [showList, setShowList] = useState(!compact);
  const [batch, setBatch] = useState<Progress | null>(null);
  const [batchError, setBatchError] = useState('');
  const [checking, setChecking] = useState(true);
  const generation = useRef(0);
  const processing = !!batch && active(batch);
  const lock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    setPreview(null);
    try {
      const response = await fetch('/api/admin/editorial/list', { cache:'no-store' });
      if (!response.ok) throw Error();
      const articles: Article[] = await response.json();
      setRows(articles.filter(a => !articleId || a.id === articleId));
      setReports({});
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }, [articleId]);

  useEffect(() => { void load(); }, [load]);

  const checkBatch = useCallback(async (body?: object) => {
    const request = ++generation.current;
    try {
      const response = await fetch('/api/admin/editorial/batch', body ? {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      } : {cache:'no-store'});
      const data = await response.json();
      if (generation.current !== request) return;
      if (!response.ok) throw Error(data.error || 'Could not confirm the batch.');
      setBatch(data);
      setBatchError('');
    } catch (error) {
      if (generation.current === request)
        setBatchError(error instanceof Error ? error.message : 'Check progress before retrying.');
    } finally {
      if (generation.current === request) setChecking(false);
    }
  }, []);

  useEffect(() => { void checkBatch(); }, [checkBatch]);
  const previousRun = useRef<string | null>(null);
  useEffect(() => {
    if (!batch) return;
    if (!active(batch)) {
      if (previousRun.current === batch.id) {
        previousRun.current = null;
        void load();
        onSaved?.();
      }
      return;
    }
    previousRun.current = batch.id;
    if (busy) return;
    const timer = setTimeout(() => void checkBatch(), 5000);
    return () => clearTimeout(timer);
  }, [batch, checkBatch, load, busy, onSaved]);

  async function queue(items: Target[]) {
    const count = new Set(items.map(t => t.article.id)).size;
    if (lock.current || processing || !items.length ||
        !confirm(`Check ${items.length} fixes across ${count} published article(s) in the background? AI-approved edits go live. This uses paid model calls. Uncertain fixes stay open.`)) return;
    lock.current = true;
    setMessage('');
    setBusy('Starting batch…');
    await checkBatch({items:items.map(({article,flag}) => ({
      dossierId:article.id, revision:article.updated_at, flagId:flag.id,
    }))});
    setBusy('');
    lock.current = false;
  }

  const targets = rows.flatMap(article => openFlags(article).map(flag => ({article, flag})));
  const visible = rows.filter(a => filter === 'all' || (filter === 'flagged' ? openFlags(a).length : !a.editorial_review));
  const high = targets.filter(t => t.flag.severity === 'high').length;

  async function review(article: Article) {
    if (lock.current || (article.editorial_review && !confirm('Replace this review with a new AI review? This uses paid model calls.'))) return;
    lock.current = true;
    setBusy('Reviewing ' + article.title);
    setMessage('');
    try {
      const response = await fetch('/api/admin/editorial/run', {method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({dossierId:article.id})});
      if (!response.ok) throw Error();
      await load();
      setMessage('Review saved · ' + article.title);
      onSaved?.();
    } catch { setMessage('Review not confirmed. Refresh before retrying.'); }
    finally { setBusy(''); lock.current = false; }
  }

  async function run(action: Action, target: Target) {
    if (lock.current || processing) return;
    const {article,flag} = target;
    if (action === 'auto' && !confirm('Check this fix with AI and save the accepted edit live? This uses a paid model call.')) return;
    lock.current = true;
    setMessage('');
    setBusy((action === 'preview' ? 'Preparing preview' : 'Saving') + ' · ' + article.title);
    const key = keyOf(target);
    try {
      const response = await fetch('/api/admin/editorial/apply-fix', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({dossierId:article.id, flagId:flag.id, revision:article.updated_at, action,
          ...(preview?.key === key && action === 'apply' && {original:preview.original, replacement:preview.replacement})}),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Save not confirmed.');
      if (action === 'preview') {
        setPreview({ ...data, key });
        setReports(prev => ({...prev,[key]:''}));
        return;
      }
      if (!data.ok || data.flag?.id !== flag.id || !data.revision) throw Error('Refresh to verify the save.');
      setRows(prev => prev.map(a => a.id === article.id && a.editorial_review ? {
        ...a, updated_at:data.revision, editorial_review:{...a.editorial_review,
          flags:a.editorial_review.flags?.map(f => f.id === flag.id ? data.flag : f)},
      } : a));
      setPreview(null);
      setMessage(action === 'dismiss' ? 'Dismissed without changing the article.' : 'Saved to the live article · ' + data.savedText);
      onSaved?.();
    } catch (e) {
      setReports(prev => ({...prev,[key]:e instanceof Error ? e.message : 'Refresh and retry.'}));
    } finally {
      setBusy('');
      lock.current = false;
    }
  }

  if (loading) return <p role="status">Loading editorial checks…</p>;
  if (failed) return <button className="ut-error" onClick={load}>Checks unavailable · Retry</button>;
  if (articleId && !rows.length) return <p>Editorial checks are available after publication.</p>;
  const blocked = !!busy || !!preview || processing;
  return <div className="space-y-4">
    <div className="ut-panel space-y-3">
      <h2>Published articles · {targets.length} open issues · {high} high severity</h2>
      <p>Auto-apply checks each suggestion with AI and saves accepted edits live. Uncertain fixes stay open.</p>
      <div className="ut-tools">
        {compact && <button disabled={!!busy || !!preview} aria-expanded={showList} onClick={() => setShowList(!showList)}>{showList ? 'Hide articles' : 'Review individually'}</button>}
        {showList && !articleId && ['flagged','unreviewed','all'].map(f => <button key={f} aria-pressed={f===filter}
          disabled={!!busy || !!preview} onClick={() => setFilter(f)}>{f === 'flagged' ? 'Open issues' : f === 'all' ? 'All articles' : 'Not reviewed'}</button>)}
        <button disabled={!!busy || !!preview} onClick={() => { setMessage(''); void load(); void checkBatch(); }}>Refresh</button>
        {!articleId && filter !== 'unreviewed' && targets.length > 0 &&
          <button className="ut-primary" disabled={blocked || checking || !!batchError} onClick={() => queue(targets)}>Auto-apply all fixes ({targets.length})</button>}
      </div>
      {(busy || message) && <p role="status" className="font-medium">{busy || message}</p>}
      {batchError && <div role="alert" className="ut-error">{batchError} <button className="ut-btn" onClick={() => void checkBatch()}>Check progress</button></div>}
      {batch && <div className="space-y-2">
        <p role="status"><strong>{processing ? 'Background edits' : 'Last batch'} · {batch.phase}</strong>
          {' · '}{completed(batch)} of {batch.total} checked · {batch.saved} applied · {batch.issues.length} need review
          {batch.phase === 'stopped' && ' · ' + (batch.total - completed(batch)) + ' not run'}
        </p>
        {processing && <>
          <progress className="w-full" aria-label="Fixes processed" max={batch.total} value={completed(batch)}/>
          <div className="ut-tools"><span>You can close this tab and check Today later.</span>
            <button disabled={batch.phase === 'stopping' || !!busy} onClick={async () => {
              setBusy('Stopping…'); await checkBatch({stop:batch.id}); setBusy('');
            }}>Stop after current fix</button>
          </div>
        </>}
        {!!batch.issues.length && <details><summary>Review exceptions</summary>
          {batch.issues.map(issue => {
            const target = targets.find(t => keyOf(t) === issue.key);
            return <p key={issue.key} className="py-2">{target?.article.title ?? 'Previous issue'} · {issue.reason}</p>;
          })}
        </details>}
      </div>}
    </div>
    {showList && !visible.length && <p>No matching articles.</p>}
    {showList && visible.map(article => {
      const flags = openFlags(article).sort((a,b) => severity(a)-severity(b));
      const reviewData = article.editorial_review;
      const open = !!articleId || expanded[article.id];
      return <section key={article.id} className="ut-panel space-y-3">
        {!articleId && <h3>{article.title}</h3>}
        <p className="ut-small">{reviewData ? `${flags.length} open · ${reviewData.reviewed_at?.slice(0,10) || reviewData.status || 'Reviewed'}` : 'Not reviewed'}</p>
        <div className="ut-tools">
          {!articleId && reviewData && <button aria-expanded={!!open} disabled={!!busy || !!preview} onClick={() => setExpanded(prev => ({...prev,[article.id]:!open}))}>{open ? 'Hide details' : 'Show issues'}</button>}
          {!!flags.length && <button disabled={blocked || checking || !!batchError} className="ut-primary" onClick={() => queue(flags.map(flag => ({article,flag})))}>Auto-apply article fixes ({flags.length})</button>}
          <button disabled={blocked || reviewData?.status === 'running'} onClick={() => review(article)}>{reviewData ? 'Re-run review' : 'Run review'}</button>
        </div>
        {open && <>
          {reviewData?.editorial_summary && <p>{reviewData.editorial_summary}</p>}
          {flags.map(flag => {
            const target = {article, flag};
            const key = keyOf(target);
            const editing = preview?.key === key;
            return <article className="space-y-3 border-t border-border pt-4" key={key}>
              <p className="ut-small">{flag.severity} severity · {flag.type?.replaceAll('_',' ')} · {flag.section}</p>
              <strong>{flag.issue}</strong>
              <blockquote className="border-l-2 border-border pl-3">{editing ? preview.original : flag.excerpt}</blockquote>
              <p><b>Recommendation</b> · {flag.suggested_fix}</p>
              {editing && <>
                <p>{preview.reason || 'Check this replacement before applying.'}</p>
                <label className="block">Replacement text
                  <textarea rows={4} className="block w-full border border-border rounded-lg p-3" value={preview.replacement}
                    disabled={!!busy} onChange={e => setPreview({...preview,replacement:e.target.value})} />
                </label>
              </>}
              <div className="ut-tools">
                {editing ? <>
                  <button className="ut-primary" disabled={!!busy || !preview.replacement.trim() || preview.replacement.trim() === preview.original}
                    onClick={() => run('apply',target)}>Accept &amp; save to live article</button>
                  <button disabled={!!busy} onClick={() => setPreview(null)}>Cancel edit</button>
                </> : <>
                  <button className="ut-primary" disabled={blocked} onClick={() => run('preview',target)}>Preview &amp; edit fix</button>
                  <button disabled={blocked} onClick={() => run('auto',target)}>Auto-apply fix</button>
                </>}
                <button disabled={processing || !!busy || (!!preview && !editing)} onClick={() => run('dismiss',target)}>Dismiss without editing</button>
              </div>
              {reports[key] && <p role="alert" className="ut-error">{reports[key]}</p>}
            </article>;
          })}
          {reviewData && !flags.length && <p>No open issues.</p>}
        </>}
      </section>;
    })}
  </div>;
}
