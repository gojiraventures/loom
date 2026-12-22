import { saveArticle } from '@/app/api/admin/dossier/archive';
import { createServerSupabaseClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { triageFlags } from '@/lib/research/editorial/flag-triage';
import { revalidatePath } from 'next/cache';
import { locate, pending, type Flag } from '../edit';

export const maxDuration = 90;

function fail(error: string, status = 409) {
  return Response.json({ error }, { status });
}

export async function POST(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const { dossierId, flagId, action, revision, replacement, original } = await req.json();
  if (!dossierId || !flagId || !['preview','apply','auto','dismiss'].includes(action))
    return fail('Select an article, issue and action.', 400);
  const db = createServerSupabaseClient();
  const { data: row } = await db.from('topic_dossiers').select('*').eq('id', dossierId).single();
  if (!row?.published || revision === undefined || row.updated_at !== revision || row.editorial_review?.status === 'running')
    return fail('Article changed or under review. Refresh to check the latest version.');
  const flags: Flag[] = row.editorial_review?.flags ?? [];
  const found = flags.filter(f => f.id === flagId);
  const flag = found[0];
  if (found.length !== 1 || !pending(flag)) return fail('Issue changed. Refresh to check the latest review.');
  const output = structuredClone(row.synthesized_output);
  const dismiss = action === 'dismiss';
  let savedText = '';
  if (!dismiss) {
    const target = locate(output, flag);
    if (!target) return fail('No unique matching passage. Review the article manually.', 422);
    if (action === 'apply') {
      if (original !== target.original || typeof replacement !== 'string') return fail('Preview changed. Refresh first.');
      savedText = replacement.trim();
    } else {
      let verdict;
      try {
        [verdict] = await triageFlags(row.topic, [{ ...flag, context: target.context }]);
      } catch {
        return fail('Could not generate the fix. Retry later.', 502);
      }
      savedText = verdict?.verdict === 'reject' ? '' : verdict?.fix?.trim() || '';
      if (action === 'preview') return Response.json({ original: target.original, replacement: savedText, reason: verdict?.reason });
      if (!savedText || /^(replace (with|the)|change to|suggested fix:)/i.test(savedText))
        return fail(verdict?.reason || 'No suitable replacement. Review manually.', 422);
    }
    if (!savedText || savedText.length > 12000 || savedText.replace(/\s+/g,' ') === target.original.replace(/\s+/g,' '))
      return fail('No text change. Edit the replacement or dismiss the issue.', 422);
    target.replace(savedText);
  }
  const updated = { ...flag, status: dismiss ? 'dismissed' : 'resolved',
    resolved_at: new Date().toISOString(), resolved_by: action === 'auto' ? 'auto-triage' : 'editor' };
  const { data, error: failure } = await saveArticle(db, row, {
    editorial_review: { ...row.editorial_review, flags: flags.map(f => f === flag ? updated : f) },
    ...(!dismiss && { synthesized_output: output }),
  });
  if (failure || !data) return fail(failure?.message || 'Save not confirmed.', failure?.status ?? 500);
  if (!dismiss && row.slug) revalidatePath('/topics/' + row.slug);
  return Response.json({ ok: true, flag: updated, revision: data.updated_at, savedText });
}
