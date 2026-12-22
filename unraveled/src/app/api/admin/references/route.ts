import { requireAdmin } from '@/lib/auth';
import { references } from './read';
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    const groups = await references();
    return Response.json(
      groups.map(({ ids, sessions, ...g }) => ({ ...g, count: ids.length, runs: sessions.length })),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch {
    return Response.json({ error: 'References unavailable' }, { status: 503 });
  }
}
