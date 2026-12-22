import { pagePlacement, type SlotImage } from '@/lib/topic-image-slots';
import { duplicatePairs, type Profile } from '@/app/admin/library/relationships/model';
import { blockers } from '@/app/admin/studio/blockers';
type Session = { id: string; topic: string; created_at: string; status: string };
type Job = {
  id?: string;
  run_after_job_ids?: string[];
  last_error?: string;
  param_agent?: string;
  param_section?: string;
  param_reviewer?: string;
  session_id: string;
  job_type: string;
  status: string;
  agent_id: string;
  section_key: string;
  reviewer_agent_id: string;
  updated_at: string;
};
type Article = {
  topic: string;
  title: string;
  slug: string;
  published: boolean;
  quality: string;
  stage: string;
  updated_at: string;
};
type Citation = { session_id: string; resolution_status: string; citation_type: string };
type Post = { topic: string; status: string; scheduled_at: string; problem: string };
export type Input = {
  sessions: Session[];
  jobs: Job[];
  articles: Article[];
  issues: Citation[];
  posts: Post[];
  images: (SlotImage & { topic: string })[];
  profiles: Profile[];
  logs: { session_id: string; estimated_cost_usd: number | null }[];
};
export const areas = ['Editorial', 'Research', 'Knowledge', 'Distribution'] as const;
export type Item = {
  area: (typeof areas)[number];
  title: string;
  note: string;
  href: string;
  priority: number;
  count: number;
};
export function audit(d: Input, now: number) {
  const items: Item[] = [];
  const add = (area: Item['area'], title: string, note: string, href: string, priority: number, count = 1) =>
    items.push({ area, title, note, href, priority, count });
  const hours = (date: string) => Math.floor((now - Date.parse(date)) / 3600000);
  const sessions = new Map(d.sessions.map((s) => [s.id, s]));
  const latest = new Map<string, string>();
  for (const s of [...d.sessions].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (s.status === 'complete') latest.set(s.topic, s.id);
  const drafts = new Set(d.articles.filter((a) => !a.published).map((a) => a.topic));
  const groups = new Map<string, { row: Citation; n: number }>();
  for (const row of d.issues) {
    const k = JSON.stringify([row.session_id, row.resolution_status, row.citation_type]);
    groups.set(k, { row, n: (groups.get(k)?.n ?? 0) + 1 });
  }
  for (const { row: r, n } of groups.values()) {
    const topic = sessions.get(r.session_id)?.topic;
    const draft = topic && drafts.has(topic) && latest.get(topic) === r.session_id;
    const q = new URLSearchParams();
    if (r.session_id) q.set('session', r.session_id);
    if (r.resolution_status) q.set('resolution', r.resolution_status);
    if (r.citation_type) q.set('type', r.citation_type);
    add(
      'Editorial',
      topic || 'Unlinked evidence',
      [draft ? 'Current draft' : 'Evidence', n + ' open', r.resolution_status, r.citation_type]
        .filter(Boolean)
        .join(' · '),
      '/admin/editorial/citations?' + q,
      draft ? 2 : 5,
      n,
    );
  }
  let affected = 0,
    failedRoots = 0,
    approvalRoots = 0;
  let stale = 0,
    overlap = 0;
  for (const s of d.sessions) {
    const jobs = d.jobs.filter((j) => j.session_id === s.id);
    const active = jobs.filter((j) => ['pending', 'running', 'queued'].includes(j.status));
    const old = active.filter((j) => hours(j.updated_at) >= 24);
    const waiting = jobs.filter((j) => j.status === 'awaiting_approval');
    const dependencies = blockers(jobs);
    const extra = dependencies.overlap;
    affected += dependencies.affected;
    failedRoots += dependencies.failures;
    approvalRoots += dependencies.approvals;
    stale += old.length;
    overlap += extra;
    const logs = d.logs.filter((l) => l.session_id === s.id);
    const cost = logs.reduce((v, l) => v + Number(l.estimated_cost_usd || 0), 0);
    const notes = [
      dependencies.summary,
      old.length && old.length + ' unchanged for 24h',
      extra && extra + ' possible overlapping steps',
      waiting.length > dependencies.approvals && waiting.length + ' awaiting approval',
      s.status,
      s.created_at.slice(0, 10),
      logs.some((l) => l.estimated_cost_usd != null)
        ? '$' + cost.toFixed(2) + ' estimated'
        : 'No recorded cost',
    ];
    add(
      'Research',
      s.topic,
      notes.filter(Boolean).join(' · '),
      '/admin/research/projects?session=' + s.id,
      dependencies.affected || old.length || waiting.length ? 0 : extra || s.status === 'failed' ? 2 : 6,
      cost,
    );
  }
  let gaps = 0,
    blocked = 0,
    overdue = 0;
  for (const a of d.articles) {
    const topic = encodeURIComponent(a.topic);
    const edit = '/admin/editorial/articles/' + topic;
    if (!a.published) {
      const reasons = [
        !a.slug?.trim() && 'Missing URL',
        a.quality !== 'passed' &&
          'Quality check ' +
            (a.quality === 'pending_review'
              ? 'awaiting review'
              : a.quality === 'running'
                ? 'in progress'
                : a.quality || 'not started'),
        a.stage !== 'approved' && 'Needs approval',
      ].filter(Boolean);
      const run = latest.get(a.topic);
      const open = run ? d.issues.filter((i) => i.session_id === run).length : undefined;
      if (reasons.length) blocked++;
      add(
        'Editorial',
        a.title || a.topic,
        [
          ...reasons,
          open !== undefined && open + ' open citations in latest completed run',
          reasons.length ? '' : 'Check remaining publication requirements',
          hours(a.updated_at) >= 168 && 'Unchanged for 7+ days',
        ]
          .filter(Boolean)
          .join(' · '),
        edit,
        a.quality !== 'passed' || !a.slug?.trim() ? 0 : reasons.length ? 1 : 3,
        open ?? 0,
      );
      continue;
    }
    const posts = d.posts.filter((p) => p.topic === a.topic && p.status !== 'rejected');
    const late = posts.filter((p) => p.status === 'scheduled' && hours(p.scheduled_at) >= 1);
    overdue += late.length;
    const hero = pagePlacement(d.images.filter((i) => i.topic === a.topic)).hero;
    const failed = posts.some((p) => p.problem && p.status !== 'published');
    const future = posts.some(
      (p) => p.status === 'scheduled' && !p.problem && Date.parse(p.scheduled_at) > now,
    );
    const reasons = [
      !hero && 'No hero image',
      !posts.length ? 'No campaign' : !future && 'No upcoming promotion',
      late.length && late.length + ' scheduled over an hour ago',
      failed && 'Delivery error',
    ].filter(Boolean);
    if (reasons.length) {
      gaps++;
      add(
        'Distribution',
        a.title || a.topic,
        reasons.join(' · '),
        !hero && !late.length && !failed ? edit : '/admin/distribution/content?topic=' + topic,
        late.length || failed ? 0 : !posts.length || !hero ? 2 : 4,
      );
    }
  }
  const pairs = duplicatePairs(d.profiles);
  for (const p of pairs)
    add(
      'Knowledge',
      p.left.name + ' / ' + p.right.name,
      p.reason + ' · Check review history',
      '/admin/library/relationships?kind=identity&q=' + encodeURIComponent(p.left.name),
      3,
    );
  let incomplete = 0;
  for (const p of d.profiles) {
    if (p.status === 'archived') continue;
    const missing = [!p.short_bio?.trim() && 'biography', !p.slug?.trim() && 'URL'].filter(Boolean);
    if (!missing.length) continue;
    incomplete++;
    add(
      'Knowledge',
      p.name,
      p.kind + ' · ' + p.status + ' · Missing ' + missing.join(' and '),
      '/admin/knowledge?name=' + encodeURIComponent(p.name),
      p.status === 'published' ? 2 : 5,
    );
  }
  items.sort((a, b) => a.priority - b.priority || b.count - a.count || a.title.localeCompare(b.title));
  return {
    items,
    at: now,
    stale,
    affected,
    failedRoots,
    approvalRoots,
    overlap,
    blocked,
    gaps,
    overdue,
    incomplete,
    pairs: pairs.length,
    issues: d.issues.length,
    cost: d.logs.reduce((v, l) => v + Number(l.estimated_cost_usd || 0), 0),
    unpriced: d.logs.filter((l) => l.estimated_cost_usd == null).length,
  };
}
