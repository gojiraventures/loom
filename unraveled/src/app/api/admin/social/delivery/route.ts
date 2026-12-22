import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { receipt } from '@/lib/social/buffer-receipt';
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const db = createServerSupabaseClient();
  const {
    data,
    error: failure,
    count,
  } = await db
    .from('social_content_pieces')
    .select('id,topic,platform,ref:supplementary->>buffer_post_id', { count: 'exact' })
    .in('platform', ['instagram', 'facebook'])
    .eq('status', 'scheduled')
    .lt('scheduled_at', new Date(Date.now() - 3600000).toISOString())
    .order('scheduled_at');
  if (failure || !data || data.length !== count)
    return Response.json({ error: 'Queue unavailable' }, { status: 503 });
  const linked = data.filter((r) => r.ref);
  const missing = data.filter((r) => !r.ref);
  const probe = linked.length ? await receipt(linked[0].ref) : null;
  return Response.json(
    { linked: linked.length, missing, probe: probe?.status },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
