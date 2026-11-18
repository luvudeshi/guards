import bankJson from '../data/puzzles.json' with { type: 'json' };
import type { PuzzlePublic, XY } from '../../shared/api.ts';
import type { Difficulty } from '../../shared/schedule.ts';
import { dateForPuzzle } from '../../shared/schedule.ts';
import { type Gallery, type Samples, buildSamples, galleryFromJson } from '../../geometry/index.ts';

export type PuzzleRecord = PuzzlePublic & {
  family: string;
  optimal: XY[];
  metrics: Record<string, number>;
};

// JSON imports widen tuples to number[][]; the generator guarantees the shape.
const BANK = (bankJson as unknown as { puzzles: PuzzleRecord[] }).puzzles;

export const bankSize = () => BANK.length;

/**
 * Puzzle #n. Past the end of the bank it cycles (the bank length is a multiple
 * of 7, so weekday difficulty stays aligned) but keeps its own number and date.
 */
export function getPuzzle(n: number): PuzzleRecord | null {
  if (!Number.isInteger(n) || n < 1 || BANK.length === 0) return null;
  const rec = BANK[(n - 1) % BANK.length]!;
  return { ...rec, n, date: dateForPuzzle(n), difficulty: rec.difficulty as Difficulty };
}

export function toPublic(p: PuzzleRecord): PuzzlePublic {
  return { n: p.n, date: p.date, difficulty: p.difficulty, par: p.par, outer: p.outer, ...(p.holes ? { holes: p.holes } : {}) };
}

const cache = new Map<number, { gallery: Gallery; samples: Samples }>();

/** Gallery + the exact sample set used for validation (cached per warm instance). */
export function geometryFor(p: PuzzleRecord): { gallery: Gallery; samples: Samples } {
  const hit = cache.get(p.n);
  if (hit) return hit;
  const gallery = galleryFromJson({ outer: p.outer, ...(p.holes ? { holes: p.holes } : {}) });
  const entry = { gallery, samples: buildSamples(gallery) };
  if (cache.size > 16) cache.clear();
  cache.set(p.n, entry);
  return entry;
}
