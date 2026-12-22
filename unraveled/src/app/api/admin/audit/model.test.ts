import { it, expect } from 'vitest';
import { audit, type Input } from './model';
const empty: Input = {
  sessions: [],
  jobs: [],
  posts: [],
  articles: [],
  profiles: [],
  images: [],
  issues: [],
  logs: [],
};
const now = Date.parse('2026-12-18T12:00Z');
const topic = 'River & Sky';
const date = new Date(now - 86400000).toISOString();
const article = {
  topic,
  title: topic,
  slug: 'river',
  published: false,
  quality: 'passed',
  stage: 'approved',
  updated_at: date,
};
const session = { id: 'a', topic, status: 'complete', created_at: date };
const issue = { session_id: 'a', resolution_status: 'needs_human', citation_type: 'book' };
it('groups by run and prioritizes the latest completed draft without inventing a gate', () => {
  const d = audit(
    {
      ...empty,
      articles: [article],
      sessions: [session, { ...session, id: 'b', created_at: '2025-01-01' }],
      issues: [issue, issue, { ...issue, session_id: 'b' }],
    },
    now,
  );
  expect(d.blocked).toBe(0);
  expect(d.items[0]).toMatchObject({ area: 'Editorial', count: 2, priority: 2 });
  expect(d.items[0].href).toContain('session=a&resolution=needs_human&type=book');
  expect(d.items.filter((i) => i.href.includes('citations'))).toHaveLength(2);
});
it('flags stale active jobs and separates agent assignments and completed attempts', () => {
  const job = {
    session_id: 'a',
    job_type: 'step',
    agent_id: 'x',
    section_key: 'q',
    reviewer_agent_id: '',
    status: 'running',
    updated_at: date,
  };
  expect(
    audit(
      {
        ...empty,
        sessions: [session],
        jobs: [job, job, { ...job, agent_id: 'y' }, { ...job, status: 'complete' }],
        logs: [
          { session_id: 'a', estimated_cost_usd: 2 },
          { session_id: 'a', estimated_cost_usd: null },
        ],
      },
      now,
    ),
  ).toMatchObject({ stale: 3, overlap: 1, cost: 2, unpriced: 1 });
});
it('excludes drafts and completed posts from overdue delivery', () => {
  const post = { topic, status: 'scheduled', scheduled_at: date, problem: '' };
  expect(audit({ ...empty, articles: [article], posts: [post] }, now).overdue).toBe(0);
  const d = audit(
    {
      ...empty,
      articles: [{ ...article, published: true }],
      posts: [post, { ...post, status: 'published' }],
    },
    now,
  );
  expect(d.overdue).toBe(1);
  expect(d.items[0].href).toContain('River%20%26%20Sky');
});
it('checks approved page imagery and future scheduling together', () => {
  const images = [{ topic, id: 'a', status: 'approved', featured: true, source: 'manual' }];
  const posts = [
    { topic, status: 'scheduled', scheduled_at: new Date(now + 3600000).toISOString(), problem: '' },
  ];
  expect(audit({ ...empty, articles: [{ ...article, published: true }], images, posts }, now).gaps).toBe(0);
});
it('keeps distinct papal names separate and skips archived profile gaps', () => {
  const profiles = ['Pope Gregory I', 'Pope Gelasius I', 'Other'].map((name, i) => ({
    name,
    id: String(i),
    kind: 'person' as const,
    status: i === 2 ? 'archived' : 'published',
    slug: null,
    short_bio: null,
  }));
  expect(audit({ ...empty, profiles }, now)).toMatchObject({ incomplete: 2, pairs: 0 });
});
