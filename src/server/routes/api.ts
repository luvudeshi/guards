import { Hono } from 'hono';
import { context, reddit, redis, settings } from '@devvit/web/server';
import type { T1, T3 } from '@devvit/web/shared';
import type { ErrorResponse } from '../../shared/api.ts';
import {
  type Ctx,
  handleFinish,
  handleFlair,
  handleHint,
  handleInit,
  handleLockIn,
  handlePrefs,
  handleShare,
  handleStart,
} from '../core/handlers.ts';
import { gameNow, puzzleNumberForPost, resultsThreadFor } from '../core/post.ts';
import { puzzleNumberFor } from '../../shared/schedule.ts';

export const api = new Hono();

async function buildCtx(): Promise<Ctx> {
  const now = await gameNow();
  const uid = context.userId ?? null;
  const [username, n, flairSetting] = await Promise.all([
    uid ? reddit.getCurrentUsername().then((u) => u ?? null) : Promise.resolve(null),
    puzzleNumberForPost(context.postId),
    settings.get<boolean>('flairEnabled').catch(() => false),
  ]);
  const postId = context.postId;
  const subredditName = context.subredditName;
  return {
    store: redis,
    uid,
    username,
    n,
    now,
    todayN: puzzleNumberFor(now),
    flairAvailable: flairSetting === true,
    postComment: async (text: string) => {
      if (!postId) throw new Error('no post');
      const thread = await resultsThreadFor(postId);
      // Reply to the pinned results thread (falls back to a top-level comment).
      await reddit.submitComment({ id: (thread ?? postId) as T1 | T3, text, runAs: 'USER' });
    },
    setFlair: async (text: string) => {
      if (!subredditName || !username) throw new Error('no user');
      await reddit.setUserFlair({ subredditName, username, text, textColor: 'light', backgroundColor: '#14223D' });
    },
  };
}

const fail = (message: string) => ({ status: 'error', message }) satisfies ErrorResponse;

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return {};
  }
}

api.get('/init', async (c) => {
  try {
    return c.json(await handleInit(await buildCtx()));
  } catch (e) {
    console.error('[guards] init', e);
    return c.json(fail(e instanceof Error ? e.message : 'init failed'), 500);
  }
});

api.post('/start', async (c) => c.json(await handleStart(await buildCtx())));

api.post('/lock-in', async (c) => {
  try {
    return c.json(await handleLockIn(await buildCtx(), await readJson(c)));
  } catch (e) {
    console.error('[guards] lock-in', e);
    return c.json(fail('Lock-in failed. Try again.'), 500);
  }
});

api.post('/hint', async (c) => c.json(await handleHint(await buildCtx())));

api.post('/finish', async (c) => {
  try {
    return c.json(await handleFinish(await buildCtx()));
  } catch (e) {
    console.error('[guards] finish', e);
    return c.json(fail('Could not reveal the answer.'), 500);
  }
});

api.post('/share', async (c) => c.json(await handleShare(await buildCtx())));
api.post('/flair', async (c) => c.json(await handleFlair(await buildCtx())));
api.post('/prefs', async (c) => c.json(await handlePrefs(await buildCtx(), await readJson(c))));
