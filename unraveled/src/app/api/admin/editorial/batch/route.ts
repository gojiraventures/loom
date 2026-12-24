import { after } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { switchOn } from '@/lib/ops-switches';
import { pending, type Flag } from '../edit';
import { enqueue, keyOf, progress, stopBatch } from './runner';
import { batchStore, runEditorialBatch } from './store';

export const maxDuration = 300;
const input = z.array(z.object({
  dossierId:z.string().uuid(), flagId:z.string().min(1).max(250), revision:z.string().nullable(),
})).min(1).max(1000);
const fail = (error:string,status = 503) => Response.json({error},{status});
const unavailable = () => fail('Batch status unavailable. Refresh before retrying.');

export async function GET() {
  const {error} = await requireAdmin();
  if (error) return error;
  try {
    const latest = await batchStore().read();
    return Response.json(latest ? progress(latest) : null,{headers:{'Cache-Control':'private, no-store'}});
  } catch { return unavailable(); }
}

export async function POST(req:Request) {
  const {error} = await requireAdmin();
  if (error) return error;
  try {
    const body = await req.json();
    const store = batchStore();
    if (body.stop) {
      const result = await stopBatch(store,body.stop);
      return result ? Response.json(progress(result)) : fail('Batch changed. Refresh to check.',409);
    }
    // Batch auto-fix rewrote live articles with no independent check (23 Dec).
    // It stays off until fixes go through the publishing gate.
    if (await switchOn('content_freeze'))
      return fail('Batch auto-fix is switched off while published content is frozen.',423);
    const parsed = input.safeParse(body.items);
    if (!parsed.success) return fail('Select between 1 and 1,000 pending issues.',400);
    const items = parsed.data;
    if (new Set(items.map(keyOf)).size !== items.length) return fail('Duplicate issue.',400);
    const {data,error:loadError} = await createServerSupabaseClient().from('topic_dossiers')
      .select('id,updated_at,editorial_review').eq('published',true);
    if (loadError || !data) return unavailable();
    for (const item of items) {
      const row = data.find(d => d.id === item.dossierId);
      if (!row || row.updated_at !== item.revision || row.editorial_review?.status === 'running' ||
        !row.editorial_review?.flags?.some((f:Flag) => f.id === item.flagId && pending(f)))
        return fail('The review changed. Refresh before starting a batch.',409);
    }
    const result = await enqueue(store,items);
    if (!result) return fail('Another batch started. Refresh to see progress.',409);
    after(runEditorialBatch);
    return Response.json(progress(result),{status:202});
  } catch { return unavailable(); }
}
