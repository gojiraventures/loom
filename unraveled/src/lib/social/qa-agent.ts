/**
 * Social QA Agent — brand safety and quality gate for social content.
 *
 * Evaluates post text (and optionally a design image) against the
 * UnraveledTruth brand checklist. Returns structured PASS / FLAG / BLOCK.
 *
 * Runs on Gemini: posts are written by Claude, and the checker must not be
 * the same model family as the writer (lineage separation).
 *
 * The article is the only source of truth. QA checks that a post faithfully
 * represents the article; it never uses outside knowledge to dispute or
 * "correct" the article's findings or conclusions.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';

export type QASeverity = 'pass' | 'flag' | 'block';

export interface QAIssue {
  category: 'spelling' | 'brand' | 'tone' | 'factual' | 'platform' | 'balance';
  severity: 'flag' | 'block';
  description: string;
  suggestion: string;
}

export interface QAResult {
  result: QASeverity;
  issues: QAIssue[];
  summary: string;
  /** Suspected problem with the article itself, for a human editor. Never affects result. */
  article_note?: string;
}

const QA_SYSTEM = `You are the brand quality assurance agent for UnraveledTruth, a research publication examining cross-cultural convergence patterns in mythology, archaeology, and ancient history.

BRAND IDENTITY:
- Tagline: "No ads. No sponsors. Just evidence."
- Voice: Intellectually rigorous, treats fringe-adjacent topics with scholarly care, presents both advocate and skeptic positions fairly
- Design: Dark color palette (near-black backgrounds), off-white or teal text, editorial serif typography
- Anti-patterns: "mind-blowing", "shocking", "what they don't want you to know", "ancient wisdom", "let's dive in", "buckle up", "thread time", sensationalist register

EVALUATION CRITERIA:

SPELLING & GRAMMAR
- Check all text for spelling errors, grammar issues
- Flag misspelled proper nouns (tradition names, historical figures, sacred texts)
- Verify non-English terms (Sanskrit, Hebrew, Greek, Arabic, etc.)

BRAND CONSISTENCY
- Dark palette: if image provided, background should be near-black, not white/light gray
- Typography should feel editorial, not playful or corporate
- Convergence score shown must match the reference score exactly
- No stock photography, clip art, or generic "AI art" aesthetics

TONE & BALANCE
- Must not oversell claims beyond what the source article states
- Must not use sensationalist language (flag: "mind-blowing", "shocking", etc.)
- Must maintain advocate/skeptic balance — never presents one side as correct
- Must treat all cultural traditions with equal respect (no exoticizing, no dismissiveness)
- "Audience test": appropriate for a) an academic researcher, b) a member of the referenced cultural community, c) a casual reader

FIDELITY TO THE ARTICLE (category "factual")
The article is the ONLY source of truth for this check. Your job is to confirm the post faithfully represents what the article says — not to judge whether the article is right.
- A post claim that contradicts SOURCE ARTICLE FACTS is a "block". Quote the claim and the article line it contradicts.
- A specific claim (date, number, name, "X shows Y") that the article facts don't contain is a "flag": the post may be adding something the article didn't say.
- Confidence must match: the post must not state as established what the article marks low-confidence or contested, and must not drop the skeptic side the article gives.
- Convergence score (if mentioned) must match reference.
- NEVER use your own outside knowledge to dispute, correct, or reframe the article's findings or conclusions, and never suggest wording that changes what the article concluded. If you believe the article itself may be wrong, do NOT raise it as an issue — put it only in "article_note" for a human editor. It must not affect "result".

PLATFORM COMPLIANCE
- X/Twitter: no single post over 280 chars; no raw convergence score numbers (e.g. "42/100") in X post text
- Instagram captions: first line hooks before truncation (~125 chars)
- Facebook: no hashtag spam

OUTPUT FORMAT — return ONLY valid JSON:
{
  "result": "pass" | "flag" | "block",
  "issues": [
    {
      "category": "spelling" | "brand" | "tone" | "factual" | "platform" | "balance",
      "severity": "flag" | "block",
      "description": "specific issue",
      "suggestion": "how to fix it"
    }
  ],
  "summary": "one-sentence overall assessment",
  "article_note": "optional — only if you suspect the ARTICLE itself has an error; never affects result"
}

Rules:
- "block" result if ANY issue has severity "block" (factual errors, offensive content, wrong score)
- "flag" result if issues exist but none are blockers
- "pass" if no issues found
- Be specific — vague flags are useless. Name the exact word/phrase/claim that's problematic.`;

function buildQAPrompt(opts: {
  platform: string;
  content_type: string;
  text_content: string;
  supplementary: Record<string, unknown> | null;
  article_title: string;
  convergence_score: number;
  article_facts?: string;
  has_image: boolean;
}): string {
  const threadPosts = opts.supplementary?.posts as string[] | undefined;
  const slides = opts.supplementary?.slides as { header?: string; body: string }[] | undefined;

  let content = `POST TEXT:\n${opts.text_content}`;

  if (threadPosts?.length) {
    content += `\n\nTHREAD POSTS (${threadPosts.length} total):\n${threadPosts.map((p, i) => `[${i + 1}] ${p} (${p.length} chars)`).join('\n')}`;
  }
  if (slides?.length) {
    content += `\n\nCARROUSEL SLIDES (${slides.length} total):\n${slides.map((s, i) => `[${i + 1}] ${s.header ? `${s.header}: ` : ''}${s.body}`).join('\n')}`;
  }

  return `Evaluate this ${opts.platform.toUpperCase()} ${opts.content_type.replace(/_/g, ' ')} post for UnraveledTruth.

REFERENCE ARTICLE: "${opts.article_title}"
REFERENCE CONVERGENCE SCORE: ${opts.convergence_score}/100
PLATFORM: ${opts.platform}
${opts.article_facts ? `\nSOURCE ARTICLE FACTS:\n${opts.article_facts}\n` : '\nSOURCE ARTICLE FACTS: (unavailable — flag any specific factual claim you cannot verify)\n'}
${opts.has_image ? 'NOTE: An image has been provided — evaluate visual brand consistency too.\n' : ''}
${content}

Return the JSON QA assessment.`;
}

/** Compact fact sheet from the article for the QA fact-check (~2-3K tokens). */
export function articleFactSheet(output: {
  executive_summary?: string;
  key_findings?: { finding: string; confidence: number }[];
  jaw_drop_layers?: { title?: string; content?: string }[];
  advocate_case?: string;
  skeptic_case?: string;
  traditions_analyzed?: string[];
} | null | undefined): string | undefined {
  if (!output) return undefined;
  const parts: string[] = [];
  if (output.executive_summary) parts.push(`Summary: ${output.executive_summary.slice(0, 1200)}`);
  if (output.key_findings?.length) {
    parts.push('Key findings (confidence 0-1):\n' + output.key_findings.slice(0, 12)
      .map((f) => `- ${f.finding} (${f.confidence})`).join('\n'));
  }
  if (output.jaw_drop_layers?.length) {
    parts.push('Notable layers:\n' + output.jaw_drop_layers.slice(0, 5)
      .map((l) => `- ${l.title ?? ''}: ${(l.content ?? '').slice(0, 300)}`).join('\n'));
  }
  if (output.advocate_case) parts.push(`Advocate case: ${output.advocate_case.slice(0, 600)}`);
  if (output.skeptic_case) parts.push(`Skeptic case: ${output.skeptic_case.slice(0, 600)}`);
  if (output.traditions_analyzed?.length) parts.push(`Traditions: ${output.traditions_analyzed.join(', ')}`);
  return parts.length ? parts.join('\n\n') : undefined;
}

export async function runQA(opts: {
  platform: string;
  content_type: string;
  text_content: string;
  supplementary: Record<string, unknown> | null;
  article_title: string;
  convergence_score: number;
  article_facts?: string;
  image_base64?: string;
  image_mime?: string;
}): Promise<QAResult> {
  const prompt = buildQAPrompt({ ...opts, has_image: !!opts.image_base64 });

  const apiKey = process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_AI_API_KEY is not set');
  const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
    model: 'gemini-2.5-flash',
    systemInstruction: QA_SYSTEM,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
      // Thinking shares the output cap — give it a fixed allowance on top
      maxOutputTokens: 4096,
      thinkingConfig: { thinkingBudget: 1024 },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
  });

  const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [];
  if (opts.image_base64 && opts.image_mime) {
    parts.push({ inlineData: { mimeType: opts.image_mime, data: opts.image_base64 } });
  }
  parts.push({ text: prompt });

  const response = await model.generateContent(parts);
  const raw = response.response.text().trim();

  try {
    // Strip markdown code fences if present
    let cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    // Extract the first JSON object if there's surrounding text
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) cleaned = jsonMatch[0];
    return JSON.parse(cleaned) as QAResult;
  } catch (parseErr) {
    console.error('[qa-agent] Failed to parse response. Raw output:', raw);
    console.error('[qa-agent] Parse error:', parseErr);
    return {
      result: 'flag',
      issues: [{
        category: 'brand',
        severity: 'flag',
        description: 'QA agent returned unparseable response',
        suggestion: 'Re-run QA or review manually',
      }],
      summary: 'QA response could not be parsed — manual review recommended',
    };
  }
}
