/**
 * Daily schedule. Puzzle #1 is EPOCH_DATE (a Monday); puzzle #N is N−1 days
 * later, all in UTC. The bank is generated so puzzle N's difficulty matches its
 * weekday.
 */
export const EPOCH_DATE = '2026-11-16';
const EPOCH_MS = Date.UTC(2026, 10, 16);
const DAY_MS = 86_400_000;

export type Difficulty = 'Easy' | 'Easy+' | 'Medium' | 'Medium+' | 'Hard' | 'Expert' | 'Showcase';

/** Index 0 = Sunday, matching Date#getUTCDay. */
export const WEEKDAY_DIFFICULTY: readonly Difficulty[] = [
  'Showcase', 'Easy', 'Easy+', 'Medium', 'Medium+', 'Hard', 'Expert',
];

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** UTC day index since the Unix epoch. */
export const dayIndex = (ms: number): number => Math.floor(ms / DAY_MS);

export const puzzleNumberFor = (ms: number): number => dayIndex(ms) - dayIndex(EPOCH_MS) + 1;

export const dateForPuzzle = (n: number): string =>
  new Date(EPOCH_MS + (n - 1) * DAY_MS).toISOString().slice(0, 10);

export const weekdayForPuzzle = (n: number): number => new Date(EPOCH_MS + (n - 1) * DAY_MS).getUTCDay();

export const difficultyForPuzzle = (n: number): Difficulty => WEEKDAY_DIFFICULTY[weekdayForPuzzle(n)]!;

/** Milliseconds until the next UTC midnight. */
export const msUntilNextPuzzle = (ms: number): number => (dayIndex(ms) + 1) * DAY_MS - ms;
