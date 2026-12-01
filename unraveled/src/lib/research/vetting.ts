/**
 * Before research: is this topic worth running, and which agents should run it?
 *
 * vetTopic: holds topics that duplicate an existing article (a second
 *   Paperclip piece, a third Tesla piece) or that the agent roster can't
 *   research (the Weinstein-Thiel run: a contemporary network of living people,
 *   where every specialist declined and the pipeline published the refusals).
 * selectAgents: picks specialists by judgement instead of substring keyword
 *   matching (which sent a Sasquatch topic to an archaeoastronomer and missed
 *   the cryptozoologist). Falls back to the keyword roster on any failure.
 */
import { createServerSupabaseClient } from '@/lib/supabase';
import { queryClaude } from '@/lib/research/llm/claude';
import { parseJsonResponse } from '@/lib/research/llm/parse';
import { RESEARCH_AGENTS } from '@/lib/research/agents/definitions';

export interface VetInput {
  topic: string;
  title: string;
  research_questions: string[];
  description?: string;
}

export interface VetResult {
  decision: 'go' | 'hold';
  reason: string;
  duplicate_of?: string | null;
}

const VET_MODEL = 'claude-opus-5-5';

export async function vetTopic(input: VetInput): Promise<VetResult> {
  const supabase = createServerSupabaseClient();
  const { data: existing } = await supabase
    .from('topic_dossiers')
    .select('slug, title, published')
    .neq('topic', input.topic)
    .not('synthesized_output', 'is', null);
  const catalog = (existing ?? []).map((d) => `- ${d.slug ?? '(no slug)'} | ${d.published ? 'LIVE' : 'draft'} | ${d.title}`).join('\n');
  const domains = [...new Set(RESEARCH_AGENTS.map((a) => a.domain))].join('; ');

  const res = await queryClaude({
    provider: 'claude',
    model: VET_MODEL,
    systemPrompt: `You vet research topics before an expensive multi-agent research run for a publication that investigates history, mythology, archaeology, religion, folklore, anomalies and the history of science across cultures.
Decide "hold" only for one of these reasons:
1. DUPLICATE: an existing article (live or draft) already answers substantially the same question. A related topic with a clearly different central question is NOT a duplicate.
2. OUT OF SCOPE: the research agents (domains: ${domains}) cannot meaningfully research it, typically because it centres on the current activities, finances or networks of living people, current politics or breaking news.
Otherwise "go". Return ONLY JSON: {"decision":"go|hold","reason":"one sentence","duplicate_of":"slug or null"}`,
    userPrompt: `PROPOSED TOPIC: ${input.title} (${input.topic})
${input.description ? `DESCRIPTION: ${input.description}\n` : ''}RESEARCH QUESTIONS:\n${input.research_questions.map((q) => `- ${q}`).join('\n')}

EXISTING ARTICLES:\n${catalog || '(none)'}`,
    jsonMode: true,
    maxTokens: 4000,
  });
  const parsed = parseJsonResponse(res) as Partial<VetResult> | null;
  if (!parsed || (parsed.decision !== 'go' && parsed.decision !== 'hold')) {
    throw new Error('Topic vetting returned unparseable output');
  }
  return { decision: parsed.decision, reason: parsed.reason ?? '', duplicate_of: parsed.duplicate_of ?? null };
}

/** Choose 8-16 specialists for a topic; returns null so callers fall back to RACI. */
export async function selectAgents(input: VetInput): Promise<string[] | null> {
  try {
    const roster = RESEARCH_AGENTS.map((a) => `${a.id}: ${a.name}. ${a.domain}. ${a.primaryExpertise.slice(0, 6).join(', ')}`).join('\n');
    const res = await queryClaude({
      provider: 'claude',
      model: VET_MODEL,
      systemPrompt: `Choose the research specialists whose expertise directly bears on the topic and its research questions. Prefer depth over breadth: 8 to 16 agents. Always include at least one specialist able to assess physical/scientific evidence and one able to assess sceptical/mainstream explanations when the topic involves contested claims. Exclude specialists whose domain has no real connection to the topic. Return ONLY JSON: {"agents":["agent-id", ...]} using ids from the roster.`,
      userPrompt: `TOPIC: ${input.title} (${input.topic})
${input.description ? `DESCRIPTION: ${input.description}\n` : ''}RESEARCH QUESTIONS:\n${input.research_questions.map((q) => `- ${q}`).join('\n')}

ROSTER:\n${roster}`,
      jsonMode: true,
      maxTokens: 4000,
    });
    const parsed = parseJsonResponse(res) as { agents?: string[] } | null;
    const valid = new Set(RESEARCH_AGENTS.map((a) => a.id));
    const picked = [...new Set((parsed?.agents ?? []).filter((id) => valid.has(id)))].slice(0, 16);
    return picked.length >= 5 ? picked : null;
  } catch (err) {
    console.warn('[vetting] agent selection failed, using keyword roster:', err instanceof Error ? err.message : err);
    return null;
  }
}
