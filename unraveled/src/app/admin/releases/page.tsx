import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isAdminViewer } from '@/lib/auth';
import { listPending } from '@/lib/gate/release-data';
import { BatchApprove } from './actions';
import './releases.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Releases · Admin', robots: { index: false } };

const VERDICT: Record<string, [string, string]> = {
  pass: ['Passes every check', 'rel-ok'],
  improves: ['Better, nothing new wrong', 'rel-ok'],
  fail: ['Blocked by the gate', 'rel-bad'],
  could_not_run: ['A check could not run', 'rel-bad'],
};

export default async function ReleasesPage() {
  if (!(await isAdminViewer())) notFound();
  const pending = await listPending();
  const rows = pending.map((p) => {
    const waiting = (p.run?.soft_fails ?? []).filter((s) => !p.signoffs.some((o) => o.claim_key === s.key && o.decision === 'accept'));
    const ok = !!p.run && (p.run.verdict === 'pass' || (p.run.verdict === 'improves' && !p.candidate.is_new_report));
    return { p, waiting, ok, oneClick: ok && p.current && waiting.length === 0 };
  });
  const oneClick = rows.filter((r) => r.oneClick);
  return (
    <main className="rel">
      <section className="rel-card">
        <span className="rel-kicker">Releases</span>
        <h1>Every report a change touches</h1>
        <p className="rel-small">Each row is one report at one exact version, checked by the gate. Open any row to read every change before you approve it.</p>
      </section>
      <section className="rel-card rel-access">
        The app, scripts, background jobs and Muse can&apos;t approve. Someone with owner access to the database, including Claude&apos;s connector, could bypass this. Any bypass is logged and you&apos;d be alerted.
      </section>
      <section className="rel-card rel-scroll">
        {rows.length === 0 ? <p>Nothing is waiting for approval.</p> : (
          <table className="rel-table">
            <thead><tr><th>Report</th><th>Gate</th><th>Changes</th><th>Sign-offs waiting</th><th></th></tr></thead>
            <tbody>
              {rows.map(({ p, waiting }) => {
                const [label, cls] = p.run ? VERDICT[p.run.verdict] : ['No gate run yet', 'rel-warnpill'];
                return (
                  <tr key={p.candidate.id}>
                    <td><b>{p.title}</b><br /><span className="rel-small">{p.candidate.is_new_report ? 'New report' : 'Live report'} · version <code>{p.candidate.fingerprint.slice(0, 8)}</code></span></td>
                    <td><span className={`rel-pill ${cls}`}>{label}</span>{!p.current && <p className="rel-small">Changed since the gate run: needs a new run.</p>}</td>
                    <td>{p.run ? `${p.run.fixed.length} fixed · ${p.run.new_failures.length} new · ${p.run.still_open.length} still open` : '—'}</td>
                    <td>{waiting.length ? <span className="rel-pill rel-warnpill">{waiting.length} waiting for you</span> : 'None'}</td>
                    <td><Link href={`/admin/releases/${p.candidate.id}`}>Open and read</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <BatchApprove items={oneClick.map(({ p }) => ({ id: p.candidate.id, title: p.title }))} />
      {rows.some((r) => !r.oneClick) && (
        <p className="rel-small">Reports with a sign-off waiting, a blocked gate, or a change since the gate run are left out of &ldquo;Approve all&rdquo;. Open each one to decide.</p>
      )}
    </main>
  );
}
