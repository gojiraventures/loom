import type { LLMRequest, LLMResponse } from './types';

/**
 * Perplexity Agent API (POST /v1/agent). The old /chat/completions "Sonar"
 * endpoint now returns 403 ("Sonar is now the Agent API"), and several
 * callers swallowed that error and carried on without web research.
 *
 * Model: perplexity/sonar with web_search, so fact-checking stays on the
 * Perplexity lineage (CLAUDE.md: fact-check = Perplexity). Legacy model names
 * ('sonar', 'sonar-pro') map to it.
 */
const AGENT_URL = 'https://api.perplexity.ai/v1/agent';
const DEFAULT_MODEL = 'perplexity/sonar';

function resolveModel(model?: string): string {
  if (!model || /^sonar(-pro)?$/.test(model)) return DEFAULT_MODEL;
  return model;
}

interface AgentOutputItem {
  type: string;
  content?: { type: string; text?: string }[];
  results?: { url?: string; title?: string }[];
}

export async function queryPerplexityLLM(request: LLMRequest): Promise<LLMResponse> {
  const start = Date.now();
  const apiKey = process.env.PERPLEXITY_API_KEY;
  if (!apiKey) throw new Error('PERPLEXITY_API_KEY is not set');
  const model = resolveModel(request.model);

  const response = await fetch(AGENT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      instructions: request.systemPrompt,
      input: request.userPrompt,
      tools: [{ type: 'web_search' }],
      max_output_tokens: request.maxTokens ?? 4096,
      temperature: request.temperature ?? 0.2,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    // Some keys aren't enabled for the Agent API yet while others have had the
    // legacy endpoint retired; fall back so either kind of key works.
    if ((response.status === 401 || response.status === 403 || response.status === 404) && model === DEFAULT_MODEL) {
      return queryLegacyChat(request, apiKey, start, `${response.status}: ${err.slice(0, 200)}`);
    }
    throw new Error(`Perplexity error ${response.status}: ${err.slice(0, 500)}`);
  }

  const data = await response.json() as {
    status?: string;
    model?: string;
    output?: AgentOutputItem[];
    usage?: { input_tokens?: number; output_tokens?: number };
    error?: { message?: string } | null;
    incomplete_details?: { reason?: string } | null;
  };
  if (data.error) throw new Error(`Perplexity error: ${data.error.message ?? JSON.stringify(data.error)}`);

  const text = (data.output ?? [])
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text' && c.text)
    .map((c) => c.text)
    .join('');
  if (!text) throw new Error(`Perplexity returned no text (status ${data.status ?? 'unknown'})`);

  let parsed: unknown = undefined;
  if (request.jsonMode) {
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (match) {
        try { parsed = JSON.parse(match[1]); } catch { /* leave undefined */ }
      }
    }
  }

  return {
    text,
    parsed,
    model: data.model ?? model,
    inputTokens: data.usage?.input_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
    stopReason: data.status === 'incomplete' && /max_output_tokens/.test(data.incomplete_details?.reason ?? '') ? 'max_tokens' : data.status,
    provider: request.provider,
    durationMs: Date.now() - start,
  };
}

/** Legacy chat/completions endpoint (sonar-pro), used only when the Agent API rejects the key. */
async function queryLegacyChat(request: LLMRequest, apiKey: string, start: number, agentError: string): Promise<LLMResponse> {
  const res = await fetch('https://api.perplexity.ai/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'sonar-pro',
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens ?? 4096,
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: request.userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Perplexity error: Agent API ${agentError}; legacy ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error('Perplexity (legacy) returned no text');
  let parsed: unknown = undefined;
  if (request.jsonMode) {
    try { parsed = JSON.parse(text); } catch {
      const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (match) { try { parsed = JSON.parse(match[1]); } catch { /* leave undefined */ } }
    }
  }
  return {
    text,
    parsed,
    model: 'sonar-pro',
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    stopReason: data.choices?.[0]?.finish_reason === 'length' ? 'max_tokens' : data.choices?.[0]?.finish_reason,
    provider: request.provider,
    durationMs: Date.now() - start,
  };
}
