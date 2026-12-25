/**
 * Health rules for a rendered report page (Mike, 25 Dec): no error text, no section
 * that has only its headings, no heading with nothing under it. Used by
 * scripts/gate/check-all-pages.mts.
 */
const ERROR_TEXT = /Application error|Internal Server Error|This page couldn.t load|Something went wrong|Unhandled Runtime Error|__next_error__|NEXT_NOT_FOUND|\bundefined\b|\bNaN\b|\[object Object\]/;
const decode = (t: string) => t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
export const pageText = (h: string) => decode(h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const wordCount = (t: string) => (t ? t.split(' ').length : 0);

export function pageProblems(html: string): string[] {
  const problems: string[] = [];
  const main = html.replace(/<script[\s\S]*?<\/script>/g, ' ');
  const visible = pageText(main);
  const err = visible.match(ERROR_TEXT);
  if (err) problems.push(`error text "${err[0]}" …${visible.slice(Math.max(0, err.index! - 60), err.index! + 60)}…`);
  // Rating widgets were removed from every report (Mike, 25 Dec)
  if (/aria-label="Article rating"|aria-label="Rate \d star|No ratings yet/.test(main)) problems.push('rating widget on the page');
  // Sections with nothing but their headings (an audio player counts as content).
  for (const m of main.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)) {
    const id = /id="([^"]+)"/.exec(m[1])?.[1] ?? '(no id)';
    const all = pageText(m[2]);
    const heads = [...m[2].matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].map((x) => pageText(x[1])).join(' ');
    if (!/<audio\b/.test(m[2]) && wordCount(all) - wordCount(heads) < 5) problems.push(`empty section #${id}: "${all.slice(0, 80)}"`);
  }
  // Headings with nothing under them: no text before the next heading of the same or a
  // higher level (subheadings and their text count as content), or the end of the section.
  const parts = main.split(/(<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>)/g);
  for (let i = 1; i < parts.length; i += 2) {
    const head = pageText(parts[i]);
    const level = Number(parts[i][2]);
    let under = '';
    for (let j = i + 1; j < parts.length; j++) {
      if (j % 2 === 1 && Number(parts[j][2]) <= level) break;
      const chunk = j % 2 === 0 ? parts[j].split(/<\/(?:section|article|main)>/) : [parts[j]];
      under += ' ' + chunk[0];
      if (chunk.length > 1) break;
    }
    if (head && wordCount(pageText(under)) < 3 && !/<audio\b/.test(under)) problems.push(`heading with nothing under it: "${head.slice(0, 70)}"`);
  }
  return problems;
}
