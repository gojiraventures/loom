'use client';

import { useRef, useState } from 'react';
import type { Queue } from '@/lib/admin-work';
import { isAboutOwnProcess } from '@/lib/research/scope-gate';
import { PostPreview } from '../distribution/PostPreview';

type Row = Record<string, string>;

export async function requestDecision(url: string, body: object, method = 'POST') {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok || !(data.ok || data.piece || data.qa)) throw Error(data.error || 'Save not confirmed. Refresh to check.');
  return data;
}

export function QuickDecision({ kind, row, done, href }: {
  kind: Queue; row: Row; done: (message: string) => void; href: string;
}) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [ready, setReady] = useState('');
  const lock = useRef(false);
  const { id, status, topic } = row;
  function action(label: string, work: () => Promise<string>, warning?: string, disabled = false) {
    return <button type="button" className="ut-primary" disabled={disabled || !!busy} onClick={async () => {
      if (lock.current || (warning && !confirm(warning))) return;
      lock.current = true;
      setBusy(label);
      setError('');
      try { done(await work()); }
      catch (e) { setError(e instanceof Error ? e.message : 'Not confirmed. Refresh and check.'); }
      finally { setBusy(''); lock.current = false; }
    }}>{busy === label ? 'Saving…' : label}</button>;
  }
  const profile = kind === 'people' || kind === 'institutions';
  const draft = status === 'draft';
  const name = row.full_name || row.name || row.title || topic;
  const job = row.job_type?.replaceAll('_', ' ');
  const post = kind === 'posts';
  return <div className="space-y-2 mt-2">
    {kind === 'approvals' && <p className="ut-small">Approving completes this step and lets research continue.</p>}
    {kind === 'leads' && row.angle && <p className="ut-small max-h-24 overflow-y-auto">{row.angle}</p>}
    {profile && <p className="max-h-32 overflow-y-auto">{row.short_bio || row.extraction_notes || 'No profile text yet.'}</p>}
    {post && <p className="line-clamp-3">{row.text_content}</p>}
    {post && preview && <PostPreview key={id + row.updated_at} id={id} revision={row.updated_at} platform={row.platform} onReady={setReady}/>}
    <div className="ut-tools">
      {kind === 'leads' && action('Approve & queue research', async () => {
        await requestDecision('/api/admin/work/lead', { id });
        return 'Queued for research · ' + name;
      }, 'Queue “' + name + '” for research? When it runs, it can incur API charges.')}
      {kind === 'approvals' && action('Approve ' + job, async () => {
        await requestDecision('/api/jobs/' + id + '/approve', {});
        return 'Approved ' + job + ' · ' + name;
      })}
      {kind === 'evidence' && action('Approve & synthesize', async () => {
        await requestDecision('/api/admin/review-session', { sessionId: id, action: 'approve' });
        return 'Evidence approved · ' + name;
      }, 'Merge evidence and rewrite “' + name + '”? This can update the live article and uses paid model calls.')}
      {profile && row.research_state === 'running' && <p>Research in progress</p>}
      {profile && draft && !row.short_bio && <p>Add a bio before publishing.</p>}
      {profile && row.research_state !== 'running' && action(draft ? 'Publish profile' : 'Approve as draft', async () => {
        await requestDecision('/api/admin/dossier/entities', { id, expected: status,
          type: kind === 'people' ? 'person' : 'institution', action: draft ? 'publish' : 'draft' });
        return (draft ? 'Published · ' : 'Saved as a private draft · ') + name;
      }, draft ? 'Make the profile for ' + name + ' public?' : undefined, draft && !row.short_bio)}
      {kind === 'articles' && row.qa === 'running' && <p>Quality check running</p>}
      {kind === 'articles' && row.qa !== 'running' && row.qa !== 'passed' &&
        action('Run quality check', async () => {
          await requestDecision('/api/admin/dossier/qa', {topic});
          return 'Quality check queued · ' + name;
        }, 'Check and automatically correct this draft using paid AI calls?')}
      {kind === 'articles' && row.qa === 'passed' && row.stage !== 'approved' && action(row.stage === 'in_review' ? 'Approve revision' : 'Submit for review', async () => {
        const res = await fetch('/api/admin/dossier?topic=' + encodeURIComponent(topic), {cache:'no-store'});
        const { dossier } = await res.json();
        if (!res.ok || !dossier?.revision || dossier.updated_at !== row.updated_at) throw Error('Article changed. Refresh first.');
        const approve = row.stage === 'in_review';
        if (approve && (!dossier.slug?.trim() || !dossier.synthesized_output || isAboutOwnProcess(dossier.synthesized_output)))
          throw Error('Open the article to resolve its URL or research requirements first.');
        await requestDecision('/api/admin/dossier/decision', { topic, revision: dossier.revision, note: '', state: approve ? 'approved' : 'in_review' });
        return (approve ? 'Approved, still unpublished · ' : 'Submitted for review · ') + name;
      })}
      {post && status === 'rejected' && action('Fix & save draft', async () => {
        await requestDecision('/api/admin/social/fix', {piece_id:id, revision:row.updated_at});
        return 'Corrected draft saved. Run QA again before approval.';
      })}
      {post && draft && <>
        <button onClick={() => { setReady(''); setPreview(!preview); }}>{preview ? 'Hide preview' : 'Preview post'}</button>
        {action('Run QA', async () => {
          const data = await requestDecision('/api/admin/social/qa', {piece_id:id});
          return 'QA ' + data.qa.result + ' · ' + data.qa.summary;
        })}
        {preview && action('Approve post', async () => {
          await requestDecision('/api/admin/social/pieces', { id, status:'approved', revision:row.updated_at }, 'PATCH');
          return 'Approved, not scheduled · ' + name;
        }, undefined, !ready || ready !== row.updated_at)}
      </>}
      {kind !== 'leads' && <a href={href}>{profile ? 'View profile' : post ? (status === 'approved' ? 'Open scheduling' : 'Open post') : kind === 'articles' ? 'Review article' : 'Inspect investigation'} →</a>}
    </div>
    {error && <p role="alert" className="ut-error">{error}</p>}
  </div>;
}
