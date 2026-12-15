/**
 * Prose fact-check panel: multiple web-grounded checkers from different model
 * families, run together, their flags unioned. No single family can pass or fail
 * an article alone (see modelIssues quorum logic).
 *
 * This is allowed to include the prose author's family (Claude) under the
 * WEB-GROUNDED FACT-CHECK EXCEPTION in CLAUDE.md: each checker judges the prose
 * against *retrieved external evidence*, not its own generative priors, so the
 * same-family blind-spot risk is mitigated — and the union of several families
 * is strictly more coverage than any one.
 *
 * Each adapter returns an LLMResponse (text + token/cost fields) so the existing
 * parseJsonResponse + trackCost plumbing works unchanged. An adapter THROWS on a
 * missing key or a provider error; the panel treats a throwing checker as "down"
 * and relies on the others (fail-closed only when too few checkers remain).
 */
import { queryPerplexityLLM } from '@/lib/research/llm/perplexity';
import type { LLMResponse } from '@/lib/research/llm/types';

export interface PanelChecker {
  id: string;      // stable id for logging / dedupe
  family: string;  // model lineage family
  run(system: string, prompt: string, maxTokens: number): Promise<LLMResponse>;
}

// ── Perplexity (web-native) ─────────────────────────────────────────────────
const perplexity: PanelChecker = {
  id: 'perplexity',
  family: 'perplexity',
  run: (system, prompt, maxTokens) =>
    queryPerplexityLLM({ provider: 'perplexity', model: 'sonar-pro', systemPrompt: system, userPrompt: prompt, maxTokens, temperature: 0.1 }),
};

// ── OpenAI (Responses API + web search) ─────────────────────────────────────
const openai: PanelChecker = {
  id: 'openai',
  family: 'openai',
  async run(system, prompt, maxTokens) {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error('OPENAI_API_KEY not set');
    const start = Date.now();
    const r = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o', tools: [{ type: 'web_search_preview' }], input: `${system}\n\n${prompt}`, max_output_tokens: maxTokens }),
    });
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json() as OpenAIResponse;
    const text = d.output_text ?? (d.output ?? []).flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('\n');
    return { text: text ?? '', model: d.model ?? 'gpt-4o', inputTokens: d.usage?.input_tokens ?? 0, outputTokens: d.usage?.output_tokens ?? 0, provider: 'openai', durationMs: Date.now() - start };
  },
};

// ── xAI Grok (OpenAI-compatible Responses API + web search) ─────────────────
const xai: PanelChecker = {
  id: 'grok',
  family: 'xai',
  async run(system, prompt, maxTokens) {
    const key = process.env.XAI_API_KEY;
    if (!key) throw new Error('XAI_API_KEY not set');
    const start = Date.now();
    const r = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'grok-4', tools: [{ type: 'web_search' }], input: `${system}\n\n${prompt}`, max_output_tokens: maxTokens }),
    });
    if (!r.ok) throw new Error(`xAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json() as OpenAIResponse;
    const text = d.output_text ?? (d.output ?? []).flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('\n');
    return { text: text ?? '', model: d.model ?? 'grok-4', inputTokens: d.usage?.input_tokens ?? 0, outputTokens: d.usage?.output_tokens ?? 0, provider: 'xai', durationMs: Date.now() - start };
  },
};

// ── Claude (Messages API + web search tool) ─────────────────────────────────
// Permitted in the panel under the CLAUDE.md web-grounded fact-check exception.
const claude: PanelChecker = {
  id: 'claude',
  family: 'anthropic',
  async run(system, prompt, maxTokens) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY not set');
    const start = Date.now();
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: maxTokens,
        system,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!r.ok) throw new Error(`Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json() as AnthropicResponse;
    const text = (d.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
    return { text, model: d.model ?? 'claude-sonnet-4-6', inputTokens: d.usage?.input_tokens ?? 0, outputTokens: d.usage?.output_tokens ?? 0, provider: 'claude', durationMs: Date.now() - start };
  },
};

/**
 * The active fact-check panel. All four families carry API keys. Perplexity may
 * be out of credits (401) at times; the panel tolerates a down member as long as
 * the quorum in modelIssues is met.
 */
export const FACT_CHECK_PANEL: PanelChecker[] = [perplexity, openai, xai, claude];

/** Minimum distinct checkers that must return before QA will trust the result. */
export const FACT_CHECK_QUORUM = 2;

/**
 * Fail-closed quorum check. Returns a message when too few checkers reported
 * (QA must then treat the article as unverified), or null when the union stands.
 * One or two down providers are fine as long as the quorum is met — a single
 * dead provider (e.g. Perplexity out of credits) must never block QA on its own.
 */
export function panelQuorumFailure(
  okCheckers: Set<string>,
  checkerErrors: Map<string, string>,
  total: number,
): string | null {
  if (okCheckers.size >= FACT_CHECK_QUORUM) return null;
  const down = [...checkerErrors].map(([id, e]) => `${id}: ${e}`).join('; ');
  return `fact-check panel: only ${okCheckers.size} of ${total} checkers available (need ${FACT_CHECK_QUORUM})${down ? ` — ${down}` : ''}`;
}

// ── Minimal response shapes (only the fields we read) ───────────────────────
interface OpenAIResponse {
  output_text?: string;
  output?: { content?: { type?: string; text?: string }[] }[];
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}
interface AnthropicResponse {
  content?: { type?: string; text?: string }[];
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}
