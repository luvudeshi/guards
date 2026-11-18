import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { createPuzzlePost, todayNumber } from '../core/post.ts';

export const triggers = new Hono();

/** On install, post today's puzzle so the community has something to play right away. */
triggers.post('/on-app-install', async (c) => {
  const input = await c.req.json<OnAppInstallRequest>();
  try {
    const n = await todayNumber();
    const p = await createPuzzlePost(n);
    return c.json<TriggerResponse>({ status: 'success', message: `Guards #${n} ${p.existed ? 'already posted' : 'posted'} (${input.type})` });
  } catch (e) {
    console.error('[guards] install post failed', e);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create the first post' }, 400);
  }
});
