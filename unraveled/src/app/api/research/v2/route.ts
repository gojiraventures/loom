/**
 * POST /api/research/v2
 *
 * Pipeline v2 research launcher (Studio). Validates input, blocks duplicate
 * launches, then queues the full job DAG via launchResearchSession (shared
 * with the automatic research queue). The tick cron runs the jobs.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { launchResearchSession, TopicHeldError } from '@/lib/research/launch';



export async function POST(req: NextRequest) {
  const { error: authError } = await requireAdmin();
  if (authError) return authError;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { topic, title, research_questions, description, source_urls, differentiation_context, force } = body as Record<string, unknown>;

  if (typeof topic !== 'string' || !topic.trim())
    return NextResponse.json({ error: 'topic is required' }, { status: 400 });
  if (typeof title !== 'string' || !title.trim())
    return NextResponse.json({ error: 'title is required' }, { status: 400 });
  if (!Array.isArray(research_questions))
    return NextResponse.json({ error: 'research_questions must be an array' }, { status: 400 });

  const topicStr = topic.trim();
  const titleStr = title.trim();
  const questionsArr = research_questions.map(String);
  // Studio sends a list; older callers send newline-separated text. Accept both.
  const sourceUrlsStr = (Array.isArray(source_urls) ? source_urls.map(String).join('\n') : typeof source_urls === 'string' ? source_urls : '').trim();

  // Reject duplicate launches — block if any non-terminal session already exists for this topic
  const supabase = createServerSupabaseClient();
  const { data: existing } = await supabase
    .from('research_sessions')
    .select('id, status')
    .eq('topic', topicStr)
    .not('status', 'in', '("complete","failed")')
    .limit(1);

  if (existing && existing.length > 0) {
    return NextResponse.json(
      { error: `A research session for "${topicStr}" is already running (id: ${existing[0].id}, status: ${existing[0].status}). Stop it before launching a new one.` },
      { status: 409 },
    );
  }

  try {
    const result = await launchResearchSession({
      topic: topicStr,
      title: titleStr,
      research_questions: questionsArr,
      description: typeof description === 'string' ? description : undefined,
      source_urls: sourceUrlsStr || undefined,
      differentiation_context: typeof differentiation_context === 'string' ? differentiation_context : undefined,
      skipVetting: force === true,
    });
    return NextResponse.json({ ...result, status: 'queued' }, { status: 202 });
  } catch (err) {
    if (err instanceof TopicHeldError) {
      return NextResponse.json({ error: err.message, held: true, duplicate_of: err.duplicateOf }, { status: 409 });
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[research/v2] Failed to launch "${topicStr}":`, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

