/** Collapses any run of whitespace (including newlines from LLM output) to a single space, then trims. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
