import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { createPuzzlePost, todayNumber } from '../core/post.ts';
import { bankSize } from '../core/bank.ts';

export const menu = new Hono();

/** Moderator: create today's post now (no-op if it already exists). */
menu.post('/post-today', async (c) => {
  try {
    const n = await todayNumber();
    const p = await createPuzzlePost(n);
    return c.json<UiResponse>(p.existed
      ? { showToast: `Guards #${n} is already posted.`, navigateTo: p.url }
      : { showToast: { text: `Posted Guards #${n}.`, appearance: 'success' }, navigateTo: p.url });
  } catch (e) {
    console.error('[guards] post-today', e);
    return c.json<UiResponse>({ showToast: "Couldn't create today's post. Check the logs." });
  }
});

/** Moderator: post any puzzle number (seeding / testing). */
menu.post('/post-number', async (c) => {
  const n = await todayNumber();
  return c.json<UiResponse>({
    showForm: {
      name: 'postNumberForm',
      form: {
        title: 'Post a Guards puzzle',
        description: `Today is #${n}. The bank has ${bankSize()} puzzles and repeats after that.`,
        acceptLabel: 'Post it',
        fields: [
          { name: 'n', label: 'Puzzle number', type: 'number', defaultValue: n, required: true },
          { name: 'force', label: 'Post again even if it already exists', type: 'boolean', defaultValue: false },
        ],
      },
    },
  });
});
