/**
 * Shared Claude settings for the social tools.
 *
 * Claude Opus 5.5: newer than the Opus 4.6 these routes used and cheaper
 * ($4/$20 vs $5/$25 per MTok). Thinking is always on, so:
 *   - responses can start with thinking blocks — read text by block type
 *   - thinking counts toward max_tokens — size limits with room for it
 *   - effort is the cost/depth control (default 'medium' on this model)
 */

import type Anthropic from '@anthropic-ai/sdk';

export const SOCIAL_MODEL = 'claude-opus-5-5';

/** All text blocks of a response, joined — never assume content[0] is text. */
export function responseText(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}
