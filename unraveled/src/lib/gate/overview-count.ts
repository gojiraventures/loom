import type { ReportRow } from './types';

/** How many findings the short view shows: three, or four when a reader plan has added a finding (Mike, 28 Dec). */
export function overviewFindingCount(r: Pick<ReportRow, 'added_finding_ids'>): number {
  return (r.added_finding_ids?.length ?? 0) > 0 ? 4 : 3;
}
