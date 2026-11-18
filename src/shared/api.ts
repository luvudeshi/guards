import type { Difficulty } from './schedule.ts';

export type XY = [number, number];

/** What the client is allowed to see before finishing (no solution). */
export type PuzzlePublic = {
  n: number;
  date: string;
  difficulty: Difficulty;
  par: number;
  outer: XY[];
  holes?: XY[][];
};

export type Medal = 'diamond' | 'gold' | 'silver' | 'bronze';

export const MEDAL_EMOJI: Record<Medal, string> = { diamond: '💎', gold: '🥇', silver: '🥈', bronze: '🥉' };
export const MEDAL_NAME: Record<Medal, string> = { diamond: 'Diamond', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

/** 💎 = par (or better, without a hint), 🥇 = par+1, 🥈 = par+2, 🥉 = solved. A hint caps you at 🥇. */
export function medalFor(cameras: number, par: number, hintUsed: boolean): Medal {
  if (cameras <= par) return hintUsed ? 'gold' : 'diamond';
  if (cameras === par + 1) return 'gold';
  if (cameras === par + 2) return 'silver';
  return 'bronze';
}

export const MAX_LOCKINS = 3;

export type Attempt = {
  cameras: number;
  at: number;
  medal: Medal;
  /** The player's own camera positions for this lock-in (never shown to others). */
  pos?: XY[];
};

/** Positions of the player's best (fewest-camera, earliest) lock-in. */
export function bestAttemptPositions(day: PlayerDay): XY[] | null {
  let best: Attempt | null = null;
  for (const a of day.attempts) if (a.pos && (!best || a.cameras < best.cameras)) best = a;
  return best?.pos ?? null;
}

export type PlayerDay = {
  attempts: Attempt[];
  /** Fewest cameras over locked-in attempts. */
  best: number | null;
  medal: Medal | null;
  /** Revealed the optimum (finished for the day). */
  finished: boolean;
  hintUsed: boolean;
  shared: boolean;
};

export type Streak = { current: number; best: number };

export type DayStats = {
  /** cameras -> number of players whose best was that many cameras */
  histogram: Record<string, number>;
  solved: number;
  players: number;
};

export type LeaderRow = { name: string; value: number };

export type Leaderboards = {
  /** Earliest par solves today (value = ms since the puzzle opened). */
  earliestPar: LeaderRow[];
  /** All-time 💎 count. */
  diamonds: LeaderRow[];
  /** Your rank in each, if any. */
  me?: { earliestPar?: number; diamonds?: number };
};

export type Prefs = { sound: boolean; reducedMotion: boolean };

export type InitResponse = {
  type: 'init';
  puzzle: PuzzlePublic;
  /** True when this post's puzzle is today's puzzle (counts for streaks). */
  isToday: boolean;
  loggedIn: boolean;
  username: string | null;
  day: PlayerDay;
  streak: Streak;
  tutorialSeen: boolean;
  prefs: Prefs;
  now: number;
  nextPuzzleAt: number;
  /** Present once the player has finished (or the puzzle is from a past day and they finished). */
  reveal?: Reveal;
  flairAvailable: boolean;
};

export type Reveal = { optimal: XY[]; stats: DayStats; leaderboards: Leaderboards };

export type LockInRequest = { cameras: XY[]; hintUsed: boolean };

export type LockInResponse =
  | {
      type: 'lock-in';
      ok: true;
      attempt: Attempt;
      day: PlayerDay;
      streak: Streak;
      streakExtended: boolean;
      /** Player beat the stored optimum (fewer cameras than par). */
      belowPar: boolean;
      saved: boolean;
    }
  | { type: 'lock-in'; ok: false; reason: 'incomplete' | 'outside' | 'too-many' | 'bad-input' | 'no-attempts' | 'no-puzzle'; message: string };

export type FinishResponse = { type: 'finish'; day: PlayerDay; reveal: Reveal };

export type ShareResponse = { type: 'share'; ok: boolean; message: string; day?: PlayerDay };

export type FlairResponse = { type: 'flair'; ok: boolean; message: string };

export type ErrorResponse = { status: 'error'; message: string };

export function shareText(p: { n: number; par: number; cameras: number; medal: Medal; attempt: number; streak: number }): string {
  return [
    `Guards #${p.n} ${MEDAL_EMOJI[p.medal]}`,
    `${'📷'.repeat(Math.min(p.cameras, 12))} (par ${p.par})`,
    `Coverage locked in: attempt ${p.attempt}/${MAX_LOCKINS}`,
    ...(p.streak > 0 ? [`🔥 streak ${p.streak}`] : []),
  ].join('\n');
}
