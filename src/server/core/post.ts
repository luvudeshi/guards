import { context, reddit, redis, settings } from '@devvit/web/server';
import { dateForPuzzle, puzzleNumberFor } from '../../shared/schedule.ts';
import { getPuzzle } from './bank.ts';
import { K } from './game.ts';

const DAY_MS = 86_400_000;

/**
 * "Now" for game logic. Moderators can set the `timeTravelDays` subreddit
 * setting during playtests to simulate later days (streaks, daily rollover).
 */
export async function gameNow(): Promise<number> {
  const raw = await settings.get<number>('timeTravelDays').catch(() => 0);
  const shift = Number(raw ?? 0) || 0;
  return Date.now() + shift * DAY_MS;
}

export async function todayNumber(): Promise<number> {
  return puzzleNumberFor(await gameNow());
}

/** Which puzzle a post shows: post data first, then the Redis mapping, then today. */
export async function puzzleNumberForPost(postId: string | undefined): Promise<number> {
  const pd = context.postData as { n?: unknown } | undefined;
  if (pd && typeof pd.n === 'number') return pd.n;
  if (postId) {
    const n = await redis.hGet(K.post(postId), 'n');
    if (n) return Number(n);
  }
  return todayNumber();
}

export type CreatedPost = { postId: string; n: number; url: string; existed: boolean };

/**
 * Creates the post for puzzle #n (idempotent per puzzle unless `force`), with
 * a pinned results thread that share comments reply to.
 */
export async function createPuzzlePost(n: number, opts: { force?: boolean } = {}): Promise<CreatedPost> {
  const subredditName = context.subredditName;
  if (!subredditName) throw new Error('subredditName missing from context');
  const puzzle = getPuzzle(n);
  if (!puzzle) throw new Error(`No puzzle #${n}`);

  if (!opts.force) {
    const existing = await redis.get(K.daily(n));
    if (existing) return { postId: existing, n, url: `https://www.reddit.com/r/${subredditName}/comments/${existing.replace('t3_', '')}`, existed: true };
  }
  // Claim the slot so concurrent scheduler/menu calls don't double-post.
  const lockKey = `lock:daily:${n}`;
  const got = await redis.set(lockKey, '1', { nx: true, expiration: new Date(Date.now() + 60_000) });
  if (!got && !opts.force) throw new Error(`Puzzle #${n} is already being posted`);

  const post = await reddit.submitCustomPost({
    subredditName,
    title: `Guards #${n}: ${puzzle.difficulty}`,
    entry: 'default',
    postData: {
      n,
      par: puzzle.par,
      difficulty: puzzle.difficulty,
      date: dateForPuzzle(n),
      outer: puzzle.outer,
      ...(puzzle.holes ? { holes: puzzle.holes } : {}),
    },
    textFallback: {
      text:
        `Guards #${n} (${puzzle.difficulty}, par ${puzzle.par}). Place cameras in a museum floor plan so every corner is lit, ` +
        'using as few cameras as you can. Open this post in the Reddit app or on reddit.com to play.',
    },
  });
  await redis.hSet(K.post(post.id), { n: String(n) });
  await redis.set(K.daily(n), post.id);

  // Pinned results thread: spoiler-free share comments go here as replies.
  try {
    const thread = await reddit.submitComment({
      id: post.id,
      text:
        `Results for Guards #${n}. Tap "Share result" after you lock in to post your score here. ` +
        'Please keep camera positions out of the comments until tomorrow.',
    });
    await thread.distinguish(true);
    await redis.hSet(K.post(post.id), { thread: thread.id });
  } catch (e) {
    console.error('[guards] could not create the results thread', e);
  }
  return { postId: post.id, n, url: post.url, existed: false };
}

export async function resultsThreadFor(postId: string): Promise<string | null> {
  return (await redis.hGet(K.post(postId), 'thread')) ?? null;
}
