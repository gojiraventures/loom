import { z } from 'zod';

const count = z.number().int().nonnegative();

const healthCount = count.nullable().catch(null);

async function read<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const response = await fetch('/api/admin/' + path, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return null;
    return schema.parse(await response.json());
  } catch {
    // Transport, timeout and schema failures must never produce an empty queue.
    return null;
  }
}

export async function loadDashboard() {
  const [sessions, health, editorial, citations, replies, social, queue, approvals] = await Promise.all([
    read('sessions', z.object({ sessions: z.array(z.object({
      id: z.string(), status: z.string(), title: z.string().nullish(), topic: z.string(),
      created_at: z.string(), error_log: z.array(z.string()).nullish(),
    })) })),
    read('health/stats', z.object({
      people: z.object({ needs_review: healthCount, missing_born: healthCount }),
      institutions: z.object({ needs_review: healthCount }),
      dossiers: z.object({ total_published: healthCount, not_entity_scanned: healthCount }),
    })),
    read('editorial/list', z.array(z.object({
      id: z.string(), title: z.string().nullable(),
      editorial_review: z.object({
        flags: z.array(z.object({ severity: z.string(), status: z.string().nullish() })).nullish().transform(flags =>
          flags?.filter(flag => flag.status !== 'dismissed' && flag.status !== 'resolved') ?? []),
      }).nullable(),
    }))),
    read('health/citations', z.object({ total: count })),
    read('social/replies?status=pending&priority=respond', z.object({ total: count })),
    read('social/pieces?status=approved', z.object({ pieces: z.array(z.object({
      id: z.string(), topic: z.string(), platform: z.string(), content_type: z.string(),
      text_content: z.string().nullable(),
    })) })),
    read('research-queue', z.object({ items: z.array(z.object({ status: z.string() })) })),
    read('jobs?status=awaiting_approval', z.object({ jobs: z.array(z.object({ session_id: z.string() })) })),
  ]);

  const completeHealth = health && Object.values(health).every(group =>
    Object.values(group).every(value => value !== null));
  const checks = {
    'Research sessions': sessions, 'Content health': completeHealth ? health : null, Editorial: editorial,
    Citations: citations, Replies: replies, 'Social queue': social, 'Research queue': queue, Approvals: approvals,
  };
  return {
    unavailable: Object.entries(checks).filter(([, value]) => value === null).map(([label]) => label),
    sessions: sessions?.sessions, health, editorial, citationCount: citations?.total,
    replyCount: replies?.total, approvedPieces: social?.pieces, queueItems: queue?.items,
    awaitingSessionIds: approvals?.jobs.map(job => job.session_id),
  };
}
