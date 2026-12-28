/** Source numbers a page links to (#source-n) that have no matching entry (id="source-n") on the same page (R58). */
export function danglingSourceLinks(html: string): number[] {
  const ids = new Set([...html.matchAll(/id="source-(\d+)"/g)].map((m) => Number(m[1])));
  return [...new Set([...html.matchAll(/href="#source-(\d+)"/g)].map((m) => Number(m[1])))].filter((n) => !ids.has(n)).sort((a, b) => a - b);
}
