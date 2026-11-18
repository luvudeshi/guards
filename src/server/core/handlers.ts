import {
  type FinishResponse,
  type FlairResponse,
  type InitResponse,
  type LockInResponse,
  MAX_LOCKINS,
  type ShareResponse,
  shareText,
} from '../../shared/api.ts';
import { dayIndex, msUntilNextPuzzle } from '../../shared/schedule.ts';
import { getPuzzle, toPublic } from './bank.ts';
import {
  K,
  buildReveal,
  emptyDay,
  finish,
  getPrefs,
  getStreak,
  loadDay,
  lockIn,
  markHint,
  markStarted,
  setPrefs,
} from './game.ts';
import type { Store } from './store.ts';

const DAY_MS = 86_400_000;

export type Ctx = {
  store: Store;
  uid: string | null;
  username: string | null;
  /** Puzzle number of the post being played. */
  n: number;
  now: number;
  todayN: number;
  flairAvailable: boolean;
  /** Posts the share text as the user (reply to the pinned results thread). */
  postComment?: (text: string) => Promise<void>;
  /** Sets the user's flair text in this subreddit. */
  setFlair?: (text: string) => Promise<void>;
};

const openedAt = (n: number, todayN: number, now: number) => (dayIndex(now) - (todayN - n)) * DAY_MS;

export async function handleInit(ctx: Ctx): Promise<InitResponse> {
  const puzzle = getPuzzle(ctx.n);
  if (!puzzle) throw new Error(`Puzzle #${ctx.n} not found`);
  const [day, streak, prefs] = ctx.uid
    ? await Promise.all([loadDay(ctx.store, ctx.n, ctx.uid), getStreak(ctx.store, ctx.uid, ctx.todayN), getPrefs(ctx.store, ctx.uid)])
    : [emptyDay(), { current: 0, best: 0 }, { prefs: { sound: false, reducedMotion: false }, tutorialSeen: false }];
  const finished = day.finished || day.attempts.length >= MAX_LOCKINS;
  return {
    type: 'init',
    puzzle: toPublic(puzzle),
    isToday: ctx.n === ctx.todayN,
    loggedIn: !!ctx.uid,
    username: ctx.username,
    day,
    streak,
    tutorialSeen: prefs.tutorialSeen,
    prefs: prefs.prefs,
    now: ctx.now,
    nextPuzzleAt: ctx.now + msUntilNextPuzzle(ctx.now),
    ...(finished ? { reveal: await buildReveal(ctx.store, puzzle, ctx.username) } : {}),
    flairAvailable: ctx.flairAvailable && !!ctx.uid,
  };
}

export async function handleStart(ctx: Ctx) {
  if (ctx.uid) await markStarted(ctx.store, ctx.n, ctx.uid, ctx.now);
  return { ok: true as const };
}

export async function handleLockIn(ctx: Ctx, body: unknown): Promise<LockInResponse> {
  const puzzle = getPuzzle(ctx.n);
  if (!puzzle) return { type: 'lock-in', ok: false, reason: 'no-puzzle', message: 'This post has no puzzle.' };
  const b = (body ?? {}) as { cameras?: unknown; hintUsed?: unknown };
  if (ctx.uid) await markStarted(ctx.store, ctx.n, ctx.uid, ctx.now);
  return lockIn({
    store: ctx.store,
    puzzle,
    uid: ctx.uid,
    username: ctx.username,
    cameras: b.cameras as never,
    hintUsed: b.hintUsed === true,
    now: ctx.now,
    todayN: ctx.todayN,
    openedAt: openedAt(ctx.n, ctx.todayN, ctx.now),
  });
}

export async function handleHint(ctx: Ctx) {
  if (ctx.uid) await markHint(ctx.store, ctx.n, ctx.uid);
  return { ok: true as const };
}

export async function handleFinish(ctx: Ctx): Promise<FinishResponse> {
  const puzzle = getPuzzle(ctx.n);
  if (!puzzle) throw new Error('This post has no puzzle.');
  const reveal = await finish(ctx.store, puzzle, ctx.uid, ctx.username);
  const day = ctx.uid ? await loadDay(ctx.store, ctx.n, ctx.uid) : { ...emptyDay(), finished: true };
  return { type: 'finish', day, reveal };
}

export async function handleShare(ctx: Ctx): Promise<ShareResponse> {
  const puzzle = getPuzzle(ctx.n);
  if (!puzzle || !ctx.uid) return { type: 'share', ok: false, message: 'Log in to share your result.' };
  const day = await loadDay(ctx.store, ctx.n, ctx.uid);
  if (day.best === null || !day.medal) return { type: 'share', ok: false, message: 'Lock in a solution first.' };
  if (day.shared) return { type: 'share', ok: false, message: 'You already shared today.', day };
  if (!ctx.postComment) return { type: 'share', ok: false, message: 'Sharing is not available here.' };
  // Attempt number of the best (fewest-camera) lock-in.
  const bestIdx = day.attempts.findIndex((a) => a.cameras === day.best);
  const streak = await getStreak(ctx.store, ctx.uid, ctx.todayN);
  const text = shareText({
    n: puzzle.n,
    par: puzzle.par,
    cameras: day.best,
    medal: day.medal,
    attempt: bestIdx + 1,
    streak: ctx.n === ctx.todayN ? streak.current : 0,
  });
  // Claim first so a double tap can't post twice.
  const claimed = await ctx.store.hSetNX(K.day(ctx.n, ctx.uid), 'shared', '1');
  if (!claimed) return { type: 'share', ok: false, message: 'You already shared today.', day };
  try {
    await ctx.postComment(text);
  } catch (e) {
    await ctx.store.hSet(K.day(ctx.n, ctx.uid), { shared: '0' });
    console.error('[guards] share failed', e);
    return { type: 'share', ok: false, message: 'Could not post the comment. Try again in a moment.' };
  }
  return { type: 'share', ok: true, message: 'Posted to the results thread.', day: { ...day, shared: true } };
}

export async function handleFlair(ctx: Ctx): Promise<FlairResponse> {
  if (!ctx.uid || !ctx.setFlair || !ctx.flairAvailable) return { type: 'flair', ok: false, message: 'Flair is not enabled in this community.' };
  const streak = await getStreak(ctx.store, ctx.uid, ctx.todayN);
  if (streak.current < 2) return { type: 'flair', ok: false, message: 'Solve two days in a row to earn streak flair.' };
  try {
    await ctx.setFlair(`📷 Guard · ${streak.current}-day streak`);
    return { type: 'flair', ok: true, message: `Flair set: ${streak.current}-day streak.` };
  } catch (e) {
    console.error('[guards] flair failed', e);
    return { type: 'flair', ok: false, message: 'Could not set flair here.' };
  }
}

export async function handlePrefs(ctx: Ctx, body: unknown) {
  if (!ctx.uid) return { ok: true as const };
  const b = (body ?? {}) as Record<string, unknown>;
  await setPrefs(ctx.store, ctx.uid, {
    ...(typeof b.sound === 'boolean' ? { sound: b.sound } : {}),
    ...(typeof b.reducedMotion === 'boolean' ? { reducedMotion: b.reducedMotion } : {}),
    ...(typeof b.tutorialSeen === 'boolean' ? { tutorialSeen: b.tutorialSeen } : {}),
  });
  return { ok: true as const };
}
