import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { createPuzzlePost } from '../core/post.ts';

export const forms = new Hono();

forms.post('/post-number-submit', async (c) => {
  const { n, force } = await c.req.json<{ n?: number; force?: boolean }>();
  const num = Math.floor(Number(n));
  if (!Number.isFinite(num) || num < 1) return c.json<UiResponse>({ showToast: 'Enter a puzzle number of 1 or more.' });
  try {
    const p = await createPuzzlePost(num, { force: force === true });
    return c.json<UiResponse>({
      showToast: p.existed ? `Guards #${num} already exists.` : { text: `Posted Guards #${num}.`, appearance: 'success' },
      navigateTo: p.url,
    });
  } catch (e) {
    console.error('[guards] post-number', e);
    return c.json<UiResponse>({ showToast: `Couldn't post #${num}. Check the logs.` });
  }
});
