/**
 * POST /api/admin/dossier/entities/research
 *   Body: { type: 'person'|'institution', id: string }
 *
 * Researches a needs_review entity stub and saves the result over it as a
 * draft. Returns immediately; the work runs in after() so the admin can leave
 * the page. Progress is written to research_state / research_error on the row,
 * which the dossier Entities tab polls.
 *
 * Reuses the existing research + save routes (called with ADMIN_SCRIPT_SECRET)
 * so there is one implementation of each.
 */
import { after, NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

export const maxDuration = 300;

// A run older than this is treated as dead (function killed mid-flight).
const RESEARCH_STALE_MS = 6 * 60 * 1000;

type EntityType = 'person' | 'institution';

const TABLE = { person: 'people', institution: 'institutions' } as const;
const NAME_COL = { person: 'full_name', institution: 'name' } as const;

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-secret': process.env.ADMIN_SCRIPT_SECRET ?? '' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) ?? `${new URL(url).pathname} returned ${res.status}`);
  return data;
}

async function runResearch(origin: string, type: EntityType, stub: Record<string, unknown>) {
  const supabase = createServerSupabaseClient();
  const table = TABLE[type];
  try {
    const name = stub[NAME_COL[type]] as string;
    const data = await postJson(`${origin}/api/admin/${table}/research`, {
      name,
      description: (stub.short_bio as string | null) ?? '',
    });
    const entity = (type === 'person' ? data.person : data.institution) as Record<string, unknown>;

    // Keep the stub's slug so the save upserts over the stub (keeping its topic
    // links) instead of creating a duplicate row.
    const record = { ...entity, slug: stub.slug ?? entity.slug, status: 'draft' };
    const payload = {
      [type]: record,
      bio_sections: entity.bio_sections ?? [],
      suggested_relationships: entity.suggested_relationships ?? [],
      ...(type === 'person' ? { suggested_books: entity.suggested_books ?? [] } : {}),
    };
    await postJson(`${origin}/api/admin/${table}`, payload);

    await supabase.from(table)
      .update({ research_state: 'done', research_error: null })
      .eq('slug', record.slug as string);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[entities/research] ${type} ${stub.id}:`, message);
    await supabase.from(table)
      .update({ research_state: 'failed', research_error: message.slice(0, 500) })
      .eq('id', stub.id as string);
  }
}

export async function POST(req: NextRequest) {
  const { type, id } = await req.json().catch(() => ({})) as { type?: EntityType; id?: string };
  if ((type !== 'person' && type !== 'institution') || !id) {
    return NextResponse.json({ error: 'type and id are required' }, { status: 400 });
  }
  if (!process.env.ADMIN_SCRIPT_SECRET) {
    return NextResponse.json({ error: 'ADMIN_SCRIPT_SECRET is not set' }, { status: 500 });
  }

  const supabase = createServerSupabaseClient();
  const table = TABLE[type];
  const { data: stub, error } = await supabase
    .from(table)
    .select(`id, slug, short_bio, research_state, research_started_at, ${NAME_COL[type]}`)
    .eq('id', id)
    .single();
  if (error || !stub) return NextResponse.json({ error: error?.message ?? 'Not found' }, { status: 404 });

  const row = stub as unknown as Record<string, unknown>;
  const startedAt = row.research_started_at ? new Date(row.research_started_at as string).getTime() : 0;
  if (row.research_state === 'running' && Date.now() - startedAt < RESEARCH_STALE_MS) {
    return NextResponse.json({ ok: true, state: 'running' });
  }

  const { error: updErr } = await supabase.from(table)
    .update({ research_state: 'running', research_error: null, research_started_at: new Date().toISOString() })
    .eq('id', id);
  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });

  after(() => runResearch(req.nextUrl.origin, type, row));
  return NextResponse.json({ ok: true, state: 'running' });
}
