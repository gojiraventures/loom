import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isAdminViewer } from '@/lib/auth';
import { loadRelease } from '@/lib/gate/release-data';
import { shownFields, undoWarnings, versionChanges, wordDiff, type Change } from '@/lib/gate/release-view';
import { CHECKS, type GateIssue } from '@/lib/gate/types';
import { ApproveButton, SignOff, TakeDown } from '../actions';
import { releaseSummary } from '@/lib/gate/release-summary';
import '../releases.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Release · Admin', robots: { index: false } };

const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';

function Diff({ c }: { c: Change }) {
  if (c.before !== null && c.after !== null) {
    const d = wordDiff(c.before, c.after);
    return (
      <div className="rel-pair">
        <div><span className="rel-lab">Live now</span><p className="rel-t">{d.filter((p) => p.op !== 'ins').map((p, i) => p.op === 'del' ? <del key={i}>{p.text}</del> : <span key={i}>{p.text}</span>)}</p></div>
        <div><span className="rel-lab">After approval</span><p className="rel-t">{d.filter((p) => p.op !== 'del').map((p, i) => p.op === 'ins' ? <ins key={i}>{p.text}</ins> : <span key={i}>{p.text}</span>)}</p></div>
      </div>
    );
  }
  return (
    <div className="rel-pair">
      <div><span className="rel-lab">Live now</span>{c.before === null ? <p className="rel-t rel-none">Not shown</p> : <p className="rel-t"><del>{c.before}</del></p>}</div>
      <div><span className="rel-lab">After approval</span>{c.after === null ? <p className="rel-t rel-none">Hidden from readers</p> : <p className="rel-t"><ins>{c.after}</ins></p>}</div>
    </div>
  );
}

function IssueList({ items }: { items: GateIssue[] }) {
  return <ul className="rel-list">{items.map((i, n) => <li key={n}><b>{CHECKS[i.check]?.name ?? i.check}</b>: {i.where}. {i.reason}{i.excerpt ? <> &ldquo;{i.excerpt}&rdquo;</> : null}</li>)}</ul>;
}

export default async function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminViewer())) notFound();
  const { id } = await params;
  const r = await loadRelease(id);
  if (!r) notFound();
  const c = r.candidate, run = r.run;
  const cand = { report: c.report, plan: c.plan, cards: c.cards };
  let changes: Change[] = [], changeError: string | null = null;
  try { changes = versionChanges(r.live && !c.is_new_report ? r.live : null, cand); } catch (e) { changeError = (e as Error).message; }

  const isConflict = (i: GateIssue) => i.check === 'change_conflict' || i.check === 'dangling_reference';
  const conflicts = (run?.new_failures ?? []).filter(isConflict);
  const ownNew = (run?.new_failures ?? []).filter((i) => !isConflict(i));
  const soft = run?.soft_fails ?? [];
  const decided = new Map(r.signoffs.map((s) => [s.claim_key, s]));
  const waiting = soft.filter((s) => decided.get(s.key)?.decision !== 'accept');
  const gateOk = !!run && (run.verdict === 'pass' || (run.verdict === 'improves' && !c.is_new_report));
  const ready = gateOk && r.current && waiting.length === 0 && !r.approved;
  const blockedReason = r.approved ? `Already released by ${r.approved.approved_by} on ${when(r.approved.approved_at)}.`
    : !run ? 'No gate run on this exact version yet.'
    : !gateOk ? 'The gate did not pass this version. It cannot be approved.'
    : !r.current ? 'The report changed after the gate run. It needs a new gate run before it can be approved.'
    : waiting.length ? `Waiting for your decision on ${waiting.length} claim${waiting.length === 1 ? '' : 's'} above. Approval unlocks when each is accepted.` : null;

  // Undo: what the older version would show, and any removed claim it would bring back.
  let undo = { possible: false, warnings: [] as string[] };
  if (r.lastRelease?.details.prior && r.live) {
    try {
      const older = shownFields({ report: r.live.report, plan: r.lastRelease.details.prior.plan ?? null, cards: r.lastRelease.details.prior.cards ?? [] });
      const text = [...older.values()].map((f) => f.text).join('\n') + '\n' + (r.lastRelease.details.prior.cards ?? []).map((x) => x.context ?? x.bio ?? '').join('\n');
      undo = { possible: true, warnings: undoWarnings(r.removed, r.lastRelease.at, text) };
    } catch { undo = { possible: true, warnings: ['The older version could not be read to check it. Hiding the section is safer.'] }; }
  }
  const sections = r.live ? [
    ...[...shownFields(r.live).entries()].map(([path, f]) => ({ path, where: f.where, text: f.text })),
    ...(r.live.report.audio_script ? [{ path: 'audio', where: 'Audio overview' }] : []),
    ...r.live.cards.map((x) => ({ path: `card:${x.kind}:${x.slug}`, where: `Card: ${x.name}`, text: (x.context || x.bio || '').trim() || undefined })),
  ] : [];
  const base = r.slug ? `/topics/${r.slug}?candidate=${c.id}` : null;

  return (
    <main className="rel">
      <section className="rel-card">
        <span className="rel-kicker"><Link href="/admin/releases">Releases</Link> · {c.is_new_report ? 'New report' : 'Change to a live report'}</span>
        <h1>{r.title}</h1>
        <p className="rel-small">It goes live only if you approve this exact version.</p>
        <div className="rel-meta">
          <span>Version <code>{c.fingerprint}</code></span>
          {run && <span>Checked {when(run.ran_at)}</span>}
          <span>Prepared by {c.created_by}{c.batch ? ` · ${c.batch}` : ''}</span>
          {run && <span>Gate checker: {run.checker}</span>}
        </div>
      </section>

      {run && (() => {
        // R130 5: what Mike reads first.
        const s = releaseSummary(run, changes);
        return (
          <section className="rel-card">
            <h2>In short</h2>
            {s.signoffs.length > 0 && <p className="rel-error">Waiting for your sign-off ({s.signoffs.length}), below: the checker could not read the source for these.</p>}
            {s.lines.map((l) => <p key={l} className="rel-small" style={{ margin: '4px 0' }}>{l}</p>)}
            {s.noted.length > 0 && <ul className="rel-list">{s.noted.map((x) => <li key={x}>{x}</li>)}</ul>}
          </section>
        );
      })()}

      <section className="rel-card rel-access">
        The app, scripts, background jobs and Muse can&apos;t approve. Someone with owner access to the database, including Claude&apos;s connector, could bypass this. Any bypass is logged and you&apos;d be alerted.
      </section>

      <section className="rel-card">
        <h2>What the gate said</h2>
        {!run ? <p>No gate run on this exact version yet.</p> : (
          <>
            <div className="rel-verdict">
              <div className="rel-v"><span className={`rel-pill ${gateOk ? 'rel-ok' : 'rel-bad'}`}>
                {run.verdict === 'pass' ? 'Passes every check' : run.verdict === 'improves' ? (c.is_new_report ? 'Not enough for a new report' : 'Passes the rule for live reports') : run.verdict === 'fail' ? 'Blocked' : 'A check could not run: blocked'}
              </span><p className="rel-small">{c.is_new_report ? 'A new report must pass every check.' : 'A live report may improve in steps: nothing new may be wrong, and nothing false, contradictory or wrongly sourced may be added.'}</p></div>
              <div className="rel-v"><b>{run.fixed.length}</b><span>existing problems fixed</span></div>
              <div className="rel-v"><b>{run.new_failures.length}</b><span>new problems</span></div>
              <div className="rel-v"><b>{run.still_open.length}</b><span>existing problems still open (recorded, not blocking)</span></div>
            </div>
            {conflicts.length > 0 && <><h2 style={{ marginTop: 14 }}>Conflicts with the rest of the page ({conflicts.length}, these block)</h2>
              <p className="rel-small" style={{ marginTop: 0 }}>The changed text contradicts something readers see elsewhere, or untouched text still relies on what the change removed.</p><IssueList items={conflicts} /></>}
            {ownNew.length > 0 && <><h2 style={{ marginTop: 14 }}>Problems in the changed text ({ownNew.length}, these block)</h2><IssueList items={ownNew} /></>}
            {run.fixed.length > 0 && <><h2 style={{ marginTop: 14 }}>Fixed by this change</h2><IssueList items={run.fixed} /></>}
          </>
        )}
      </section>

      <section className="rel-card">
        <h2>What changed ({changes.length})</h2>
        {changeError && <p className="rel-error">This version&apos;s plan could not be applied to the report: {changeError}. It cannot be approved as it stands.</p>}
        {changes.length === 0 && !changeError && <p>Nothing readers see changes.</p>}
        {changes.map((ch) => <div key={ch.path} className="rel-ch"><p className="rel-where">{ch.where}</p><Diff c={ch} /></div>)}
        <p className="rel-small">Every change readers would see is listed here. Nothing is summarised away.</p>
      </section>

      <section className="rel-card">
        <h2>How readers will see it</h2>
        {base ? (
          <p className="rel-links">
            <a href={base} target="_blank" rel="noopener">Short page, desktop</a>
            <a href={`${base}&view=deep`} target="_blank" rel="noopener">Full report, desktop</a>
            <a href={`/admin/releases/${c.id}/phone`} target="_blank" rel="noopener">Short page, phone</a>
            <a href={`/admin/releases/${c.id}/phone?view=deep`} target="_blank" rel="noopener">Full report, phone</a>
          </p>
        ) : <p className="rel-small">This report has no address yet, so it can&apos;t be previewed.</p>}
        <p className="rel-small">Previews show this exact version, visible only to you. Nothing goes live until you approve.</p>
      </section>

      {soft.length > 0 && (
        <section className="rel-card">
          <h2>Needs your sign-off ({soft.length})</h2>
          <p className="rel-small" style={{ marginTop: 0 }}>The checker couldn&apos;t read the source for these claims. <b>Each one blocks this release until you decide.</b> Read the passage, then choose.</p>
          <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>
            {soft.map((s) => {
              const d = decided.get(s.key);
              return (
                <div key={s.key} className="rel-sign">
                  <p className="rel-t" style={{ margin: 0 }}>&ldquo;{s.claim}&rdquo;</p>
                  {s.note && <p className="rel-error" style={{ margin: 0 }}>{s.note}</p>}
                  <p className="rel-small" style={{ margin: 0 }}>Source: {s.source}{s.url && <> · <a href={s.url} target="_blank" rel="noopener">open the source</a></>}</p>
                  {s.passage ? <blockquote className="rel-passage">{s.passage}</blockquote> : <p className="rel-error">No passage was found on the source page. Check the source yourself before accepting.</p>}
                  {d && <p className="rel-small">Your decision: <b>{d.decision === 'accept' ? 'accepted' : d.decision === 'cut' ? 'cut' : 'sent back'}</b>, {d.decided_by}, {when(d.decided_at)}</p>}
                  {run && <SignOff runId={run.id} claimKey={s.key} current={d?.decision ?? null} />}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {run && run.still_open.length > 0 && (
        <section className="rel-card">
          <h2>Old problems on this page ({run.still_open.length}): not part of this change, not blocking, worst first</h2>
          <p className="rel-small" style={{ marginTop: 0 }}>False or contradictory ones are at the top and on the fix list. They need their own release.</p>
          <IssueList items={run.still_open} />
        </section>
      )}

      <section className="rel-agree">
        <h2 style={{ margin: 0 }}>What you&apos;re agreeing to</h2>
        <p>Publish version <code>{c.fingerprint.slice(0, 12)}</code> of this report exactly as shown above. If anyone or anything changes it after the gate run, even by one character, it will not go live.</p>
        <p className="rel-small">Recorded with your name, the time and this version. Approving needs your two-step code.</p>
        <ApproveButton candidateId={c.id} title={r.title} ready={ready} blockedReason={blockedReason} />
      </section>

      {r.published && (
        <section className="rel-card">
          <h2>Take down (always one step)</h2>
          <p className="rel-small" style={{ margin: '0 0 10px' }}>No gate run needed. Each is logged. Nothing taken down can come back without passing the gate and your approval.</p>
          <TakeDown dossierId={c.dossier_id} slug={r.slug ?? null} sections={sections} undo={undo} />
        </section>
      )}
    </main>
  );
}
