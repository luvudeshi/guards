import { Hono } from 'hono';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import { createPuzzlePost, todayNumber } from '../core/post.ts';

export const scheduler = new Hono();

/** Cron 00:00 UTC: post today's gallery. Idempotent, so retries are safe. */
scheduler.post('/daily-post', async (c) => {
  await c.req.json<TaskRequest>().catch(() => null);
  try {
    const n = await todayNumber();
    const p = await createPuzzlePost(n);
    console.log(`[guards] daily post #${n}: ${p.existed ? 'already existed' : 'created'} ${p.postId}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (e) {
    console.error('[guards] daily post failed', e);
    return c.json<TaskResponse>({ status: 'error' } as unknown as TaskResponse, 500);
  }
});
