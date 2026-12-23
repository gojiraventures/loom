import { queryPerplexityLLM } from '@/lib/research/llm/perplexity';
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const XAI_API_URL = "https://api.x.ai/v1/chat/completions";
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

interface AIResponse {
  content: string;
  model: string;
}

export async function queryAnthropic(
  prompt: string,
  systemPrompt?: string,
  opts: { maxTokens?: number } = {}
): Promise<AIResponse> {
  const response = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: opts.maxTokens ?? 4096,
      system: systemPrompt || "You are a rigorous research assistant.",
      messages: [{ role: "user", content: prompt }],
    }),
  });

  const data = await response.json();
  if (data.error) throw new Error(`Anthropic API error: ${data.error.message ?? JSON.stringify(data.error)}`);
  return {
    content: data.content?.[0]?.text || "",
    model: "claude",
  };
}

export async function queryPerplexity(
  prompt: string
): Promise<AIResponse> {
  // Agent API (the old chat/completions endpoint now returns 403)
  const res = await queryPerplexityLLM({
    provider: "perplexity",
    systemPrompt: "You are a fact-checking research assistant. Cite sources.",
    userPrompt: prompt,
    maxTokens: 4096,
  });
  return { content: res.text, model: "perplexity" };
}

/**
 * Web-grounded research using Claude's native web_search tool. Returns the model's
 * synthesized notes with sources. Falls back to Perplexity if the Anthropic call
 * fails, so research never silently loses its web grounding.
 *
 * Lineage note: this is GENERATOR-side (research). Entity VALIDATION stays on a
 * different family (see graph/entity-verifier) so generator != validator holds.
 */
export async function queryClaudeWebSearch(
  prompt: string,
  opts: { maxTokens?: number; maxSearches?: number } = {}
): Promise<AIResponse> {
  try {
    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: opts.maxTokens ?? 4096,
        system: "You are a research assistant. Search the web for current, verifiable information and summarize it with sources. Note what is verified vs. claimed; do not invent sources.",
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: opts.maxSearches ?? 5 }],
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const data = await response.json();
    if (data.error) throw new Error(`Anthropic web search error: ${data.error.message ?? JSON.stringify(data.error)}`);
    const text = Array.isArray(data.content)
      ? (data.content as Array<{ type?: string; text?: string }>)
          .filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim()
      : "";
    if (!text) throw new Error("Claude web search returned no text");
    return { content: text, model: "claude-web-search" };
  } catch (err) {
    console.warn(`[ai] Claude web search failed (${err instanceof Error ? err.message : String(err)}); falling back to Perplexity`);
    return queryPerplexity(prompt);
  }
}

export async function queryOpenAI(
  prompt: string,
  systemPrompt?: string
): Promise<AIResponse> {
  const response = await fetch(OPENAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY!}`,
    },
    body: JSON.stringify({
      model: "gpt-4o",
      messages: [
        { role: "system", content: systemPrompt || "You are a helpful assistant." },
        { role: "user", content: prompt },
      ],
      max_tokens: 1024,
    }),
  });

  const data = await response.json();
  if (data.error) throw new Error(`OpenAI API error: ${data.error.message ?? JSON.stringify(data.error)}`);
  return {
    content: data.choices?.[0]?.message?.content || "",
    model: "gpt-4o",
  };
}

export async function queryGrok(
  prompt: string,
  systemPrompt?: string
): Promise<AIResponse> {
  const response = await fetch(XAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.XAI_API_KEY!}`,
    },
    body: JSON.stringify({
      model: "grok-3",
      messages: [
        { role: "system", content: systemPrompt || "You are a helpful assistant." },
        { role: "user", content: prompt },
      ],
      max_tokens: 1024,
    }),
  });

  const data = await response.json();
  if (data.error) throw new Error(`xAI API error: ${data.error.message ?? JSON.stringify(data.error)}`);
  return {
    content: data.choices?.[0]?.message?.content || "",
    model: "grok-3",
  };
}

export async function queryGemini(
  prompt: string,
  systemPrompt?: string,
  maxOutputTokens = 1024,
): Promise<AIResponse> {
  const response = await fetch(
    `${GEMINI_API_URL}?key=${process.env.GOOGLE_AI_API_KEY!}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: systemPrompt
          ? { parts: [{ text: systemPrompt }] }
          : undefined,
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens },
      }),
    }
  );

  const data = await response.json();
  if (data.error) throw new Error(`Gemini API error: ${data.error.message ?? JSON.stringify(data.error)}`);
  return {
    content: data.candidates?.[0]?.content?.parts?.[0]?.text || "",
    model: "gemini-2.5-flash",
  };
}

export async function crossReference(prompt: string) {
  const [anthropic, perplexity] = await Promise.allSettled([
    queryAnthropic(prompt),
    queryPerplexity(prompt),
  ]);

  return {
    anthropic: anthropic.status === "fulfilled" ? anthropic.value : null,
    perplexity: perplexity.status === "fulfilled" ? perplexity.value : null,
  };
}
