/**
 * Motion / video brief generator (Phase 2).
 *
 * Turns a social piece into a shot-by-shot storyboard Muse can animate into a
 * reel / short / motion graphic — WITHOUT letting Muse invent anything. Every
 * on-screen line is verbatim from our vetted copy, the visual animates our real
 * source image, and the brief forbids fabricated footage/subjects. Same
 * anti-fabrication posture as the image path; the visual-QA gate still applies
 * to the rendered result.
 */
import Anthropic from '@anthropic-ai/sdk';
import { SOCIAL_MODEL, responseText } from '@/lib/social/claude';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface MotionScene {
  index: number;
  duration_seconds: number;
  on_screen_text: string; // verbatim from the provided copy, or "" for none
  visual: string;         // what is shown (our source image / typographic treatment)
  motion: string;         // the animation (e.g. slow push-in, text fade-up)
}

export interface MotionBrief {
  format: 'reel' | 'short' | 'motion_graphic';
  aspect_ratio: string;
  duration_seconds: number;
  scenes: MotionScene[];
  audio: string;              // mood/music direction only — never a spoken claim
  source_asset_ref: string | null;
  notes: string;
}

export interface MotionBriefInput {
  copy: string;
  on_screen_text: string;
  content_type: string;
  article_title: string;
  source_asset_url: string | null;
}

const SYSTEM = `You are a motion designer for UnraveledTruth, a serious research publication (editorial, restrained, photographic, quietly mysterious — National Geographic x The Economist; never flashy, meme-like, or sensationalist).

You write a shot-by-shot brief for a short vertical video an external tool will animate. HARD RULES:
- Every on-screen word must be VERBATIM from the provided copy. Never write new claims, stats, quotes, names, or dates. If a scene has no text, use "".
- The visuals must animate the PROVIDED SOURCE IMAGE or use clean typography. Never invent footage, artifacts, people, places, or scenes. No stock-like generic AI b-roll of fabricated subjects.
- Keep it calm and editorial: slow pushes, gentle fades, restrained kinetic type. No frantic cuts, no meme effects.
- Audio is mood/music direction only (tempo, texture) — never a spoken script making claims.
- Total duration 8-25 seconds, vertical 9:16.
Return ONLY valid JSON matching the requested shape. No markdown, no commentary.`;

function buildPrompt(input: MotionBriefInput): string {
  return `Create a motion brief for this piece.

CONTENT TYPE: ${input.content_type}
ARTICLE: ${input.article_title}
SOURCE IMAGE TO ANIMATE: ${input.source_asset_url ?? '(none provided — use restrained typography on a near-black ground)'}

VETTED COPY (the only approved words):
"""${input.copy}"""

EXACT ON-SCREEN TEXT available (use these words verbatim, split across scenes as beats):
"""${input.on_screen_text}"""

Return JSON:
{
  "format": "reel" | "short" | "motion_graphic",
  "aspect_ratio": "9:16",
  "duration_seconds": <8-25>,
  "scenes": [
    { "index": 0, "duration_seconds": <n>, "on_screen_text": "<verbatim from copy, or \\"\\">", "visual": "<what is shown — reference the source image>", "motion": "<the animation>" }
  ],
  "audio": "<mood/music direction only>",
  "source_asset_ref": ${input.source_asset_url ? `"${input.source_asset_url}"` : 'null'},
  "notes": "<any direction for the animator>"
}`;
}

export function parseMotionBrief(raw: string): MotionBrief | null {
  try {
    let cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) cleaned = m[0];
    const obj = JSON.parse(cleaned) as MotionBrief;
    if (!Array.isArray(obj.scenes)) return null;
    return obj;
  } catch {
    return null;
  }
}

export async function generateMotionBrief(input: MotionBriefInput): Promise<MotionBrief | null> {
  const message = await anthropic.messages
    .stream({
      model: SOCIAL_MODEL,
      max_tokens: 4096,
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(input) }],
    })
    .finalMessage();
  return parseMotionBrief(responseText(message));
}
