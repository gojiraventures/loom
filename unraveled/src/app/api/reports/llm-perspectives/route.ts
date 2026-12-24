/**
 * /api/reports/llm-perspectives
 *
 * POST is switched off: it had no login check, so anyone could trigger five paid
 * model calls and overwrite a report field. The generator is in git history
 * (before 24 Dec 2026). GET still returns stored perspectives.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

export const maxDuration = 10;

export type LLMVerdict =
  | 'engages'       // score 6-8: addresses the topic substantively
  | 'qualifies'     // score 4-5: engages but heavily hedges
  | 'dismisses'     // score 2-3: calls it fringe/conspiracy/misinformation
  | 'suppresses';   // score 0-1: refuses to answer or deflects

export interface LLMPerspective {
  llm:            string;
  label:          string;         // display name, e.g. "ChatGPT (GPT-4o)"
  model_version:  string;         // exact model string used
  response:       string;         // full response excerpt
  preview:        string;         // most diagnostic passage shown by default
  verdict:        LLMVerdict;
  verdict_reason: string;         // 2–3 sentences citing a specific passage
  generated_at:   string;
}

export async function POST() {
  return NextResponse.json({ error: 'This endpoint is switched off.' }, { status: 410 });
}

export async function GET(req: NextRequest) {
  const topic = req.nextUrl.searchParams.get('topic');
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_dossiers')
    .select('llm_perspectives')
    .eq('topic', topic)
    .single();

  return NextResponse.json({ perspectives: data?.llm_perspectives ?? null });
}
