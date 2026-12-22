export const sections = ['Needs my action', 'Running', 'Blocked', 'Recently completed'] as const;
export const queues = {
  leads: [0, 'Topic leads', 'Pending briefs', 'Review brief'],
  evidence: [0, 'Evidence review', 'Investigations awaiting review', 'Inspect evidence'],
  approvals: [0, 'Research approvals', 'Steps awaiting a decision', 'Review step'],
  citations: [0, 'Citation issues', 'Unresolved claims and sources', 'Review source'],
  people: [0, 'People', 'Drafts and profiles needing review', 'Review profile'],
  institutions: [0, 'Institutions', 'Drafts and profiles needing review', 'Review profile'],
  articles: [0, 'Articles', 'Unpublished packages', 'Open workspace'],
  posts: [0, 'Social content', 'Drafts, revisions and approved posts', 'Preview post'],
  jobs: [1, 'Jobs', 'Queued and running research steps', 'Inspect run'],
  failures: [2, 'Failed jobs', 'Failed attempts, including earlier retries', 'Inspect history'],
  delivery: [2, 'Delivery issues', 'Reported platform errors', 'Check delivery'],
  releases: [3, 'Published articles', 'Last seven days', 'View article'],
  decisions: [3, 'Citation history', 'Reviewed in the last seven days', 'View decision'],
  completed: [3, 'Completed jobs', 'Research steps finished in the last seven days', 'Inspect result'],
} as const;
export type Queue = keyof typeof queues;
export function isQueue(key: string): key is Queue {
  return Object.hasOwn(queues, key);
}
export function workUrl(key: Queue, page = 1) {
  const base =
    key === 'citations'
      ? '/admin/editorial/citations?status=open'
      : key === 'people' || key === 'institutions'
        ? '/admin/editorial/entities?queue=' + key
        : '/admin/work?queue=' + key;
  return base + '&page=' + page;
}
export function citationState(row: Record<string, string>) {
  if (row.reviewed)
    return row.reviewer_note?.startsWith('ignored-with-reason')
      ? 'ignored-with-reason'
      : row.reviewer_note?.startsWith('resolved ·')
        ? 'resolved'
        : 'Reviewed · legacy decision';
  if (row.flag_type?.includes('duplicate')) return 'possible duplicate';
  switch (row.resolution_status) {
    case 'failed':
    case 'check-unavailable':
      return 'check-unavailable';
    case 'paywall_suspected':
      return 'source unavailable';
    case 'resolved':
    case 'needs_human':
      return 'needs claim review';
    case 'unresolvable':
    case 'unresolved':
      return 'needs source lookup';
    default:
      return 'Needs triage';
  }
}
export function editorialLabel(status: string) {
  return (
    (
      {
        draft: 'Draft',
        pending_review: 'In review',
        in_review: 'In review',
        rejected: 'Changes needed',
        changes_needed: 'Changes needed',
        approved: 'Approved',
        scheduled: 'Scheduled',
        published: 'Published',
      } as Record<string, string>
    )[status] ?? status
  );
}

export function canDecide(current: string, next: string, note: string, passed: boolean) {
  if (next === 'in_review') return current === 'draft' || current === 'changes_needed';
  if (current !== 'in_review') return false;
  if (next === 'changes_needed') return Boolean(note.trim());
  return next === 'approved' && passed;
}
