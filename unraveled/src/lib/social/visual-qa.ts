/**
 * Visual-QA gate — the critical anti-fabrication check (see plan).
 *
 * Muse renders a social visual, then our system checks it BEFORE Muse may post.
 * A vision model judges the rendered asset against the vetted copy, the exact
 * on-screen text, and (when available) our real source image, and FAILS anything
 * fabricated, wrong-subject, off-brand, or carrying on-screen text we didn't
 * write. "When in doubt, fail." Returns { pass, reasons }.
 *
 * Cross-family by default: Gemini checks our Claude-authored briefs (CLAUDE.md
 * lineage separation). But a provider outage (e.g. Gemini out of credits -> 403)
 * must not take the gate down, so we fall back to Claude vision on an INFRA
 * error only — never on a genuine "fail" verdict. If BOTH providers are
 * unavailable we fail closed (never post an unchecked asset). Set
 * VISUAL_QA_PROVIDER=claude to make Claude primary.
 */
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { SOCIAL_MODEL, responseText } from '@/lib/social/claude';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface VisualQaResult {
  pass: boolean;
  reasons: string[];
  /** Which provider produced the verdict, for observability. */
  checked_by?: 'gemini' | 'claude';
}

export interface RenderedAsset {
  base64: string;
  mime: string;
}

export interface VisualQaInput {
  copy: string;
  on_screen_text: string;
  content_type: string;
  article_title: string;
  rendered: RenderedAsset;
  /** Additional frames/slides of the SAME asset set (carousel slides, video
   *  keyframes). All are judged together; any one failing fails the set. */
  frames?: RenderedAsset[];
  /** Our approved source image the render must stay faithful to, if we have one. */
  source?: RenderedAsset;
}

const SYSTEM = `You are an independent accuracy-and-brand reviewer for UnraveledTruth, a serious research publication on mythology, archaeology and ancient history. You are shown a social image/frame produced by an EXTERNAL tool from our brief. Your only job: decide if it is safe to publish.

FAIL (pass=false) if ANY of these are true:
- It depicts a FABRICATED or INVENTED subject — an artifact, document, person, place, or scene not supported by the article/brief.
- The subject is WRONG — a different figure, object, or era than the content is about.
- On-screen text is NOT present when the brief specifies text, is NOT verbatim from the provided copy, or ADDS any claim, statistic, quote, name, or date not in the provided copy.
- Text is garbled, misspelled, or shows AI letter-artifacts.
- It is OFF-BRAND: sensationalist, flashy, meme-like, clickbait, conspiratorial, or cartoonish. House style is editorial, restrained, photographic, quietly mysterious (National Geographic x The Economist).
- When a SOURCE image is provided, the render departs from its subject/composition in a way that changes what is depicted.

When uncertain, FAIL. Be strict — a wrong or fabricated image doing real-world harm is worse than a re-render.

Return ONLY JSON: {"pass": boolean, "reasons": ["short reason", ...]}. Reasons required when pass=false; keep 1-4 short clauses.`;

export function parseVisualQa(raw: string): VisualQaResult {
  try {
    let cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) cleaned = m[0];
    const obj = JSON.parse(cleaned) as { pass?: unknown; reasons?: unknown };
    const pass = obj.pass === true;
    const reasons = Array.isArray(obj.reasons) ? obj.reasons.filter((r): r is string => typeof r === 'string') : [];
    return { pass, reasons: pass ? reasons : (reasons.length ? reasons : ['Failed visual-QA (no reason returned)']) };
  } catch {
    // Unparseable verdict → fail closed (treated as a verdict, not an outage).
    return { pass: false, reasons: ['Visual-QA response could not be parsed; failing closed.'] };
  }
}

function buildUserPrompt(input: VisualQaInput, renderedCount: number): string {
  const multi = renderedCount > 1;
  const reviewLine = input.source
    ? `The FIRST image is our approved SOURCE (stay faithful to its subject). The ${multi ? `remaining ${renderedCount} images are the rendered slides/frames` : 'SECOND image is the rendered asset'} to review.`
    : multi
      ? `The ${renderedCount} images are the rendered slides/frames to review as one set.`
      : 'The image is the rendered asset to review.';
  return `CONTENT TYPE: ${input.content_type}
ARTICLE: ${input.article_title}

VETTED COPY (the only approved words; on-screen text must come from here):
"""${input.copy}"""

EXACT ON-SCREEN TEXT the visual should carry (verbatim; nothing added):
"""${input.on_screen_text}"""

${reviewLine}${multi ? ' If ANY slide/frame is fabricated, wrong, off-brand, or carries text not in the copy, FAIL the whole set.' : ''}
Judge strictly per your rules and return the JSON verdict.`;
}

/** A provider either returns a verdict (ok) or reports it is unavailable (infra
 *  error) so the orchestrator can try the other one. */
type ProviderOutcome = { ok: true; result: VisualQaResult } | { ok: false; reason: string };

async function geminiCheck(input: VisualQaInput): Promise<ProviderOutcome> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) return { ok: false, reason: 'Gemini not configured (no GOOGLE_AI_API_KEY)' };

  const rendered = [input.rendered, ...(input.frames ?? [])];
  try {
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: 'gemini-2.5-flash',
      systemInstruction: SYSTEM,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0,
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingBudget: 1024 },
      } as unknown as Record<string, unknown>,
    });

    const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [];
    if (input.source) parts.push({ inlineData: { mimeType: input.source.mime, data: input.source.base64 } });
    for (const a of rendered) parts.push({ inlineData: { mimeType: a.mime, data: a.base64 } });
    parts.push({ text: buildUserPrompt(input, rendered.length) });

    const response = await model.generateContent(parts);
    const result = parseVisualQa(response.response.text().trim());
    return { ok: true, result: { ...result, checked_by: 'gemini' } };
  } catch (err) {
    // Network / quota / 403 / 5xx — unavailable, so the orchestrator falls back.
    return { ok: false, reason: `Gemini unavailable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Claude media types must be one of these; anything else can't be sent as an image. */
function claudeMedia(mime: string): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  const m = mime.toLowerCase();
  if (m === 'image/jpeg' || m === 'image/jpg') return 'image/jpeg';
  if (m === 'image/gif') return 'image/gif';
  if (m === 'image/webp') return 'image/webp';
  return 'image/png';
}

async function claudeCheck(input: VisualQaInput): Promise<ProviderOutcome> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: 'Claude not configured (no ANTHROPIC_API_KEY)' };

  const rendered = [input.rendered, ...(input.frames ?? [])];
  try {
    const img = (a: RenderedAsset): Anthropic.ImageBlockParam =>
      ({ type: 'image', source: { type: 'base64', media_type: claudeMedia(a.mime), data: a.base64 } });
    const content: Anthropic.ContentBlockParam[] = [];
    if (input.source) content.push(img(input.source));
    for (const a of rendered) content.push(img(a));
    content.push({ type: 'text', text: buildUserPrompt(input, rendered.length) });

    const message = await anthropic.messages.create({
      model: SOCIAL_MODEL,
      max_tokens: 1024,
      system: SYSTEM,
      messages: [{ role: 'user', content }],
    });
    const result = parseVisualQa(responseText(message));
    return { ok: true, result: { ...result, checked_by: 'claude' } };
  } catch (err) {
    return { ok: false, reason: `Claude unavailable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function visualQa(input: VisualQaInput): Promise<VisualQaResult> {
  const checks = { gemini: geminiCheck, claude: claudeCheck };
  const primary = process.env.VISUAL_QA_PROVIDER === 'claude' ? 'claude' : 'gemini';
  const order: ('gemini' | 'claude')[] = primary === 'claude' ? ['claude', 'gemini'] : ['gemini', 'claude'];

  const reasons: string[] = [];
  for (const name of order) {
    const outcome = await checks[name](input);
    if (outcome.ok) return outcome.result; // a real verdict (pass OR fail) — do not fall back
    reasons.push(outcome.reason); // infra error — try the next provider
  }
  // Both providers unavailable: never post an unchecked asset.
  return { pass: false, reasons: [`Visual-QA unavailable on all providers (${reasons.join('; ')}); failing closed.`] };
}
