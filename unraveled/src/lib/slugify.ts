/** Deterministic slug for entity names — transliterates accented Unicode to ASCII before hyphenating. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’‘`]/g, '') // apostrophes drop out entirely — "can't" -> "cant", not "can-t"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
