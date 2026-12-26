import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isAdminViewer } from '@/lib/auth';
import { candidatePreview } from '@/lib/gate/release-data';
import { createServerSupabaseClient } from '@/lib/supabase';
import '../../releases.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Phone preview · Admin', robots: { index: false } };

/** The candidate's page in a phone-sized frame (390 × 844), short page or full report. */
export default async function PhonePreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  if (!(await isAdminViewer())) notFound();
  const [{ id }, { view }] = await Promise.all([params, searchParams]);
  const c = await candidatePreview(id);
  if (!c) notFound();
  const { data: d } = await createServerSupabaseClient().from('topic_dossiers').select('slug, title').eq('id', c.dossier_id).single();
  if (!d?.slug) notFound();
  const src = `/topics/${d.slug}?candidate=${id}${view === 'deep' ? '&view=deep' : ''}`;
  return (
    <main className="rel" style={{ justifyItems: 'center' }}>
      <p className="rel-small"><Link href={`/admin/releases/${id}`}>Back to the release</Link> · {d.title} · {view === 'deep' ? 'full report' : 'short page'} on a phone (390 px wide) ·{' '}
        <Link href={`/admin/releases/${id}/phone${view === 'deep' ? '' : '?view=deep'}`}>{view === 'deep' ? 'Show the short page' : 'Show the full report'}</Link></p>
      <iframe className="rel-phone" src={src} title="Phone preview" />
    </main>
  );
}
