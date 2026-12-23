/**
 * Visual-QA gate — the critical anti-fabrication check (see plan).
 *
 * Muse renders a social visual, then our system checks it BEFORE Muse may post.
 * An independent cross-family vision model (Gemini — our copy/briefs are
 * Claude-authored) judges the rendered asset against the vetted copy, the exact
 * on-screen text, and (when available) our real source image. It FAILS anything
 * that is fabricated, wrong-subject, off-brand, or carries on-screen text we
 * didn't write. "When in doubt, fail." Returns { pass, reasons }.
 */
import { GoogleGenerativeAI } from '@google/generative-ai';

export interface VisualQaResult {
  pass: boolean;
  reasons: string[];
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
    // Unparseable verdict → fail closed.
    return { pass: false, reasons: ['Visual-QA response could not be parsed; failing closed.'] };
  }
}

export async function visualQa(input: VisualQaInput): Promise<VisualQaResult> {
  const apiKey = process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) return { pass: false, reasons: ['Visual-QA is not configured (no vision key); failing closed.'] };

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

  const renderedAssets = [input.rendered, ...(input.frames ?? [])];
  const multi = renderedAssets.length > 1;
  const reviewLine = input.source
    ? `The FIRST image is our approved SOURCE (stay faithful to its subject). The ${multi ? `remaining ${renderedAssets.length} images are the rendered slides/frames` : 'SECOND image is the rendered asset'} to review.`
    : multi
      ? `The ${renderedAssets.length} images are the rendered slides/frames to review as one set.`
      : 'The image is the rendered asset to review.';

  const prompt = `CONTENT TYPE: ${input.content_type}
ARTICLE: ${input.article_title}

VETTED COPY (the only approved words; on-screen text must come from here):
"""${input.copy}"""

EXACT ON-SCREEN TEXT the visual should carry (verbatim; nothing added):
"""${input.on_screen_text}"""

${reviewLine}${multi ? ' If ANY slide/frame is fabricated, wrong, off-brand, or carries text not in the copy, FAIL the whole set.' : ''}
Judge strictly per your rules and return the JSON verdict.`;

  const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [];
  if (input.source) parts.push({ inlineData: { mimeType: input.source.mime, data: input.source.base64 } });
  for (const a of renderedAssets) parts.push({ inlineData: { mimeType: a.mime, data: a.base64 } });
  parts.push({ text: prompt });

  try {
    const response = await model.generateContent(parts);
    return parseVisualQa(response.response.text().trim());
  } catch (err) {
    return { pass: false, reasons: [`Visual-QA call failed; failing closed: ${err instanceof Error ? err.message : String(err)}`] };
  }
}
