import {
  type Attempt,
  type DayStats,
  type LeaderRow,
  type Leaderboards,
  type LockInResponse,
  MAX_LOCKINS,
  type Medal,
  type PlayerDay,
  type Prefs,
  type Reveal,
  type Streak,
  type XY,
  medalFor,
} from '../../shared/api.ts';
import { validatePlacement } from '../../geometry/index.ts';
import { type PuzzleRecord, geometryFor } from './bank.ts';
import type { Store } from './store.ts';

/** Redis key layout (kept short: unpublished apps get 100 MB). */
export const K = {
  user: (uid: string) => `u:${uid}`,
  day: (n: number, uid: string) => `d:${n}:${uid}`,
  hist: (n: number) => `h:${n}`,
  stats: (n: number) => `s:${n}`,
  lbPar: (n: number) => `lb:par:${n}`,
  lbDiamonds: () => 'lb:dia',
  belowPar: (n: number) => `bp:${n}`,
  post: (postId: string) => `post:${postId}`,
  daily: (n: number) => `daily:${n}`,
};

const MEDAL_RANK: Record<Medal, number> = { diamond: 3, gold: 2, silver: 1, bronze: 0 };

export function emptyDay(): PlayerDay {
  return { attempts: [], best: null, medal: null, finished: false, hintUsed: false, shared: false };
}

export async function loadDay(store: Store, n: number, uid: string): Promise<PlayerDay> {
  const h = await store.hGetAll(K.day(n, uid));
  const attempts: Attempt[] = [];
  for (let i = 1; i <= MAX_LOCKINS; i++) {
    const raw = h[`a${i}`];
    if (raw) attempts.push(JSON.parse(raw) as Attempt);
  }
  return {
    attempts,
    best: h.best ? Number(h.best) : null,
    medal: (h.medal as Medal | undefined) ?? null,
    finished: h.fin === '1',
    hintUsed: h.hint === '1',
    shared: h.shared === '1',
  };
}

/** Counts the player once per puzzle. */
export async function markStarted(store: Store, n: number, uid: string, now: number): Promise<void> {
  const added = await store.hSetNX(K.day(n, uid), 'start', String(now));
  if (added) await store.hIncrBy(K.stats(n), 'players', 1);
}

export async function markHint(store: Store, n: number, uid: string): Promise<void> {
  await store.hSet(K.day(n, uid), { hint: '1' });
}

export async function getStreak(store: Store, uid: string, todayN: number): Promise<Streak> {
  const h = await store.hGetAll(K.user(uid));
  const last = Number(h.last ?? '0');
  const cur = Number(h.streak ?? '0');
  // A streak survives until the end of the day after the last solved puzzle.
  return { current: last >= todayN - 1 ? cur : 0, best: Number(h.bestStreak ?? '0') };
}

export async function getPrefs(store: Store, uid: string): Promise<{ prefs: Prefs; tutorialSeen: boolean }> {
  const h = await store.hGetAll(K.user(uid));
  return { prefs: { sound: h.snd === '1', reducedMotion: h.rm === '1' }, tutorialSeen: h.tut === '1' };
}

export async function setPrefs(store: Store, uid: string, p: Partial<Prefs> & { tutorialSeen?: boolean }): Promise<void> {
  const fv: Record<string, string> = {};
  if (p.sound !== undefined) fv.snd = p.sound ? '1' : '0';
  if (p.reducedMotion !== undefined) fv.rm = p.reducedMotion ? '1' : '0';
  if (p.tutorialSeen !== undefined) fv.tut = p.tutorialSeen ? '1' : '0';
  if (Object.keys(fv).length) await store.hSet(K.user(uid), fv);
}

export type LockInArgs = {
  store: Store;
  puzzle: PuzzleRecord;
  uid: string | null;
  username: string | null;
  cameras: XY[];
  hintUsed: boolean;
  now: number;
  /** Puzzle number of "today" (streaks and the daily leaderboard only count today's puzzle). */
  todayN: number;
  /** When the puzzle opened (UTC midnight of its date). */
  openedAt: number;
};

function parseCams(raw: unknown): { x: number; y: number }[] | null {
  if (!Array.isArray(raw) || raw.length > 64) return null;
  const out: { x: number; y: number }[] = [];
  for (const c of raw) {
    if (!Array.isArray(c) || c.length !== 2) return null;
    const [x, y] = c as unknown[];
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    out.push({ x, y });
  }
  return out;
}

/**
 * Server-authoritative lock-in: validates coverage with the shared geometry
 * module, enforces 3 lock-ins per player per puzzle, and updates histogram,
 * streak and leaderboards.
 */
export async function lockIn(a: LockInArgs): Promise<LockInResponse> {
  const { store, puzzle, uid, username } = a;
  const cams = parseCams(a.cameras);
  if (!cams) return { type: 'lock-in', ok: false, reason: 'bad-input', message: 'Camera list is malformed.' };
  const { gallery, samples } = geometryFor(puzzle);
  const v = validatePlacement(gallery, cams, samples);
  if (!v.ok) {
    const message =
      v.reason === 'incomplete' ? 'Some of the floor is still dark.'
        : v.reason === 'outside' ? 'A camera is outside the gallery.'
          : v.reason === 'too-many' ? 'Too many cameras.'
            : 'Camera list is malformed.';
    return { type: 'lock-in', ok: false, reason: v.reason, message };
  }
  const count = cams.length;
  const belowPar = count < puzzle.par;
  if (belowPar) {
    // The stored optimum is exact over the solver's candidate grid; a player can
    // still beat it with a continuous placement. Celebrate and keep a record.
    console.log(`[guards] BELOW PAR: puzzle #${puzzle.n} solved with ${count} < par ${puzzle.par} by ${username ?? 'anon'}`, JSON.stringify(a.cameras));
    await store.hSet(K.belowPar(puzzle.n), { [username ?? `anon-${a.now}`]: JSON.stringify(a.cameras) });
  }

  // Logged-out players can play and validate, but nothing is saved.
  if (!uid) {
    const medal = medalFor(count, puzzle.par, a.hintUsed);
    const attempt = { cameras: count, at: a.now, medal };
    return {
      type: 'lock-in', ok: true, attempt, saved: false, belowPar, streakExtended: false,
      streak: { current: 0, best: 0 },
      day: { ...emptyDay(), attempts: [attempt], best: count, medal, hintUsed: a.hintUsed },
    };
  }

  const dayKey = K.day(puzzle.n, uid);
  // Atomic slot claim: no transaction needed to enforce the 3-attempt limit.
  const slot = await store.hIncrBy(dayKey, 'c', 1);
  if (slot > MAX_LOCKINS) {
    await store.hIncrBy(dayKey, 'c', -1);
    return { type: 'lock-in', ok: false, reason: 'no-attempts', message: 'No lock-ins left today.' };
  }
  const prev = await loadDay(store, puzzle.n, uid);
  if (prev.finished) {
    await store.hIncrBy(dayKey, 'c', -1);
    return { type: 'lock-in', ok: false, reason: 'no-attempts', message: 'You already revealed the answer.' };
  }
  const hintUsed = prev.hintUsed || a.hintUsed;
  const medal = medalFor(count, puzzle.par, hintUsed);
  const attempt: Attempt = { cameras: count, at: a.now, medal, pos: cams.map((c): XY => [c.x, c.y]) };
  const improved = prev.best === null || count < prev.best;
  const bestMedal: Medal =
    prev.medal && MEDAL_RANK[prev.medal] >= MEDAL_RANK[medal] && !improved ? prev.medal : medal;
  const fv: Record<string, string> = { [`a${slot}`]: JSON.stringify(attempt) };
  if (improved) fv.best = String(count);
  if (improved || !prev.medal) fv.medal = bestMedal;
  if (hintUsed) fv.hint = '1';
  await store.hSet(dayKey, fv);

  // Histogram of players by best camera count.
  if (improved) {
    if (prev.best !== null) await store.hIncrBy(K.hist(puzzle.n), String(prev.best), -1);
    else await store.hIncrBy(K.stats(puzzle.n), 'solved', 1);
    await store.hIncrBy(K.hist(puzzle.n), String(count), 1);
  }

  // Streak: only solving today's puzzle (on its day) extends it.
  let streakExtended = false;
  const userKey = K.user(uid);
  if (prev.best === null && puzzle.n === a.todayN) {
    const u = await store.hGetAll(userKey);
    const last = Number(u.last ?? '0');
    const cur = Number(u.streak ?? '0');
    const next = last === puzzle.n - 1 ? cur + 1 : last === puzzle.n ? cur : 1;
    streakExtended = next > cur || last !== puzzle.n;
    await store.hSet(userKey, {
      last: String(puzzle.n),
      streak: String(next),
      bestStreak: String(Math.max(next, Number(u.bestStreak ?? '0'))),
      ...(username ? { name: username } : {}),
    });
  }

  // Leaderboards: first 💎 of the day.
  const name = username ?? uid;
  if (medal === 'diamond' && prev.medal !== 'diamond') {
    await store.zIncrBy(K.lbDiamonds(), name, 1);
    if (puzzle.n === a.todayN) await store.zAdd(K.lbPar(puzzle.n), { member: name, score: Math.max(0, a.now - a.openedAt) });
  }

  const day = await loadDay(store, puzzle.n, uid);
  const streak = await getStreak(store, uid, a.todayN);
  return { type: 'lock-in', ok: true, attempt, day, streak, streakExtended, belowPar, saved: true };
}

export async function getStats(store: Store, n: number): Promise<DayStats> {
  const [hist, s] = await Promise.all([store.hGetAll(K.hist(n)), store.hGetAll(K.stats(n))]);
  const histogram: Record<string, number> = {};
  for (const [k, v] of Object.entries(hist)) if (Number(v) > 0) histogram[k] = Number(v);
  return { histogram, solved: Number(s.solved ?? '0'), players: Number(s.players ?? '0') };
}

export async function getLeaderboards(store: Store, n: number, me: string | null): Promise<Leaderboards> {
  const [par, dia] = await Promise.all([
    store.zRange(K.lbPar(n), 0, 9, { by: 'rank' }),
    store.zRange(K.lbDiamonds(), 0, 9, { by: 'rank', reverse: true }),
  ]);
  const rows = (xs: { member: string; score: number }[]): LeaderRow[] => xs.map((x) => ({ name: x.member, value: x.score }));
  const out: Leaderboards = { earliestPar: rows(par), diamonds: rows(dia) };
  if (me) {
    const [rp, rd, card] = await Promise.all([
      store.zRank(K.lbPar(n), me),
      store.zRank(K.lbDiamonds(), me),
      store.zCard(K.lbDiamonds()),
    ]);
    out.me = {
      ...(rp !== undefined ? { earliestPar: rp + 1 } : {}),
      ...(rd !== undefined ? { diamonds: card - rd } : {}),
    };
  }
  return out;
}

export async function buildReveal(store: Store, puzzle: PuzzleRecord, me: string | null): Promise<Reveal> {
  const [stats, leaderboards] = await Promise.all([getStats(store, puzzle.n), getLeaderboards(store, puzzle.n, me)]);
  return { optimal: puzzle.optimal, stats, leaderboards };
}

/** Ends the day for the player and reveals the optimum. */
export async function finish(store: Store, puzzle: PuzzleRecord, uid: string | null, me: string | null) {
  if (uid) await store.hSet(K.day(puzzle.n, uid), { fin: '1' });
  return buildReveal(store, puzzle, me);
}
