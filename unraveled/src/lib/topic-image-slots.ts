/**
 * Which approved image goes where on a topic page. Shared by the public page
 * and the admin Media tab so the admin shows exactly what readers see.
 *
 *   hero     — top of the page, and the link preview (og:image) when shared
 *   inline1  — after the Evidence section
 *   inline2  — after the Summary section
 *   inline3  — after the Debate section
 *   gallery  — any further approved images, in the "Primary Sources" grid
 *
 * Everything except the hero renders only in the Deep Dive view (?view=deep);
 * the default Overview view shows the hero alone.
 *
 * Order: featured first, then sort_order (set by the admin's placement), then
 * curator quality score. Social design variants are post graphics and never
 * placed on the page.
 */

export interface SlotImage {
  id: string;
  status: string;
  featured: boolean;
  source: string;
  sort_order?: number | null;
  quality_score?: number | null;
}

export const SLOTS = ['hero', 'inline1', 'inline2', 'inline3'] as const;
export type Slot = typeof SLOTS[number];

export const SLOT_INFO: Record<Slot, { label: string; where: string }> = {
  hero:    { label: 'Hero',     where: 'Top of the page in both views, and the preview image when the link is shared' },
  inline1: { label: 'Inline 1', where: 'Deep Dive view only, after the Evidence section' },
  inline2: { label: 'Inline 2', where: 'Deep Dive view only, after the Summary section' },
  inline3: { label: 'Inline 3', where: 'Deep Dive view only, after the Debate section' },
};

export function isPageCandidate(img: Pick<SlotImage, 'source'>): boolean {
  return img.source !== 'social_design_variant';
}

export function sortForPage<T extends SlotImage>(images: T[]): T[] {
  return [...images].sort((a, b) =>
    Number(b.featured) - Number(a.featured)
    || (a.sort_order ?? 0) - (b.sort_order ?? 0)
    || (b.quality_score ?? 0) - (a.quality_score ?? 0));
}

/** Max approved images the topic page renders (hero + 3 inline + gallery). */
export const MAX_PAGE_IMAGES = 12;

export function pagePlacement<T extends SlotImage>(images: T[]): Record<Slot, T | null> & { gallery: T[] } {
  const onPage = sortForPage(images.filter((i) => i.status === 'approved' && isPageCandidate(i)))
    .slice(0, MAX_PAGE_IMAGES);
  const hero = onPage.find((i) => i.featured) ?? onPage[0] ?? null;
  const rest = onPage.filter((i) => i !== hero);
  return { hero, inline1: rest[0] ?? null, inline2: rest[1] ?? null, inline3: rest[2] ?? null, gallery: rest.slice(3) };
}
