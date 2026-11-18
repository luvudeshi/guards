/**
 * Generates the Guards puzzle bank.
 *
 *   node scripts/generate-puzzles.ts [--days 70] [--seed 2026] [--out src/server/data/puzzles.json]
 *
 * For each day N (starting at EPOCH_DATE) it picks the weekday's target par and
 * shape families, then repeatedly:
 *   1. generates a gallery (integer, mostly orthogonal walls),
 *   2. builds a set-cover instance: candidate spots (half-unit grid offset by a
 *      quarter, plus spots inside reflex corners) × floor samples,
 *   3. solves it EXACTLY (branch-and-bound) and keeps it only if the optimum
 *      equals the target par,
 *   4. scores how interesting it is (see INTERESTINGNESS below),
 * keeps the best of the first few matches, re-verifies the optimum against the
 * exact sample set the game uses, and stores the polygon, par and one optimal
 * placement.
 *
 * INTERESTINGNESS (documented in README too)
 *   freedom   = share of candidate spots that belong to SOME optimal placement
 *               (estimated from up to 80 sampled spots). High freedom = you can put
 *               cameras almost anywhere and win = boring. Hard cap per difficulty.
 *   greedyGap = greedy set cover count − optimum. > 0 means the "obvious" approach
 *               (biggest room first) fails, which rewards thinking.
 *   nearMiss  = best coverage reachable with par − 1 cameras. High values make
 *               "can you do it with one fewer?" tantalising (99% with one fewer!).
 *   reflex    = number of reflex corners (shape richness).
 *   score     = 1.6·(1 − freedom) + 0.7·[greedyGap > 0] + 0.6·nearMiss + 0.02·reflex
 *   Variety: families used in the previous 6 days are not generated (while the
 *   attempt budget allows) and lose to any other match.
 *   Par-5 days draw from the XL pillar-hall / room-suite families.
 *   Rejected outright: par mismatch, freedom above the cap (+0.15 for par 5), more than 44 vertices,
 *   floor area outside [40, 190] ([40, 240] and 48 vertices for par 5), or a duplicate shape.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  type Gallery,
  buildSamples,
  galleryArea,
  galleryToJson,
  validatePlacement,
  vertexInfo,
  vertices,
} from '../src/geometry/index.ts';
import { type Difficulty, dateForPuzzle, difficultyForPuzzle, weekdayForPuzzle } from '../src/shared/schedule.ts';
import { buildInstance } from './instance.ts';
import { CoverSolver, bestPartialCover, greedyCover, minCover } from './setcover.ts';
import { type Family, generate, rng } from './shapes.ts';

type Plan = { par: number[]; families: Family[]; chamfer: number; maxFreedom: number };

const PLANS: Record<Difficulty, Plan> = {
  Easy: { par: [2], families: ['rooms', 'lshape', 'ushape', 'alcoves', 'cross', 'ring', 'zigzag'], chamfer: 0, maxFreedom: 0.45 },
  'Easy+': { par: [2], families: ['pillars', 'castle', 'rooms', 'zigzag', 'wings', 'alcoves', 'ushape'], chamfer: 0, maxFreedom: 0.3 },
  Medium: { par: [3], families: ['lshape', 'ushape', 'comb', 'alcoves', 'pillars', 'wings', 'castle', 'zigzag'], chamfer: 0, maxFreedom: 0.3 },
  'Medium+': { par: [3], families: ['pillars', 'rooms', 'comb', 'ring', 'castle', 'wings', 'spiral'], chamfer: 0, maxFreedom: 0.22 },
  Hard: { par: [4], families: ['comb', 'pillars', 'wings', 'spiral', 'rooms', 'castle'], chamfer: 0, maxFreedom: 0.2 },
  Expert: { par: [4, 5], families: ['comb', 'pillars', 'wings', 'spiral', 'alcoves', 'rooms'], chamfer: 0, maxFreedom: 0.2 },
  Showcase: { par: [3, 4], families: ['cross', 'castle', 'spiral', 'ring', 'zigzag'], chamfer: 0.55, maxFreedom: 0.3 },
};

const args = process.argv.slice(2);
const arg = (name: string, dflt: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : dflt;
};
const DAYS = Number(arg('days', '70'));
const SEED = Number(arg('seed', '2026'));
const OUT = arg('out', 'src/server/data/puzzles.json');
const MATCHES_PER_DAY = 6;
const MAX_ATTEMPTS = 900;

export type PuzzleRecord = {
  n: number;
  date: string;
  difficulty: Difficulty;
  family: Family;
  par: number;
  outer: [number, number][];
  holes?: [number, number][][];
  optimal: [number, number][];
  metrics: { freedom: number; greedyGap: number; nearMiss: number; reflex: number; area: number; vertices: number; score: number };
};

const shapeKey = (g: Gallery) => JSON.stringify(galleryToJson(g));
const seen = new Set<string>();

function evaluate(g: Gallery, par: number, plan: Plan, r: ReturnType<typeof rng>) {
  const nV = vertices(g).length;
  const area = galleryArea(g);
  if (nV > (par >= 5 ? 48 : 44) || area < 40 || area > (par >= 5 ? 240 : 190)) return null;
  if (seen.has(shapeKey(g))) return null;
  // Fast screen with a coarser sample set.
  const quick = buildInstance(g, buildSamples(g, { target: 2200 }));
  const solver = new CoverSolver(quick.inst);
  const res = minCover(quick.inst, { solver, maxK: par + 1, timeLimitMs: 15_000 });
  if (!res || res.k !== par) return null;
  // Freedom: sampled spots that can be part of an optimal placement.
  const n = quick.spots.length;
  const picks = Array.from({ length: Math.min(80, n) }, () => Math.floor(r.next() * n));
  let usable = 0;
  let decided = 0;
  for (const c of picks) {
    const ok = solver.canUse(c, par, 2_000);
    if (ok === null) continue;
    decided++;
    if (ok) usable++;
  }
  const freedom = decided ? usable / decided : 1;
  // Five-camera layouts are big; each camera naturally has more room to roam.
  if (freedom > plan.maxFreedom + (par >= 5 ? 0.15 : 0)) return null;
  const greedy = greedyCover(quick.inst)!.length;
  const nearMiss = par > 1 ? bestPartialCover(quick.inst, par - 1).covered / quick.inst.nElems : 0;
  const reflex = vertexInfo(g).filter((v) => v.reflex).length;
  const score = 1.6 * (1 - freedom) + 0.7 * (greedy > par ? 1 : 0) + 0.6 * nearMiss + 0.02 * reflex;
  return { freedom, greedyGap: greedy - par, nearMiss, reflex, area, vertices: nV, score };
}

/** Re-solve on the exact sample set the game validates against. */
function finalize(g: Gallery, par: number) {
  const samples = buildSamples(g);
  const full = buildInstance(g, samples);
  const res = minCover(full.inst, { maxK: par + 1, timeLimitMs: 60_000 });
  if (!res || res.k !== par) return null;
  const optimal = res.solution.map((i) => full.spots[i]!);
  const v = validatePlacement(g, optimal, samples);
  if (!v.ok) throw new Error('solver produced an invalid placement');
  return optimal;
}

function main() {
  const bank: PuzzleRecord[] = [];
  const t0 = Date.now();
  for (let n = 1; n <= DAYS; n++) {
    const difficulty = difficultyForPuzzle(n);
    const plan = PLANS[difficulty];
    const week = Math.floor((n - 1) / 7);
    const par = plan.par[week % plan.par.length]!;
    const r = rng(SEED * 1_000_003 + n * 7919);
    type Cand = { g: Gallery; family: Family; m: NonNullable<ReturnType<typeof evaluate>> };
    const matches: Cand[] = [];
    let attempts = 0;
    const maxAttempts = par >= 5 ? MAX_ATTEMPTS * 2 : MAX_ATTEMPTS;
    while (matches.length < MATCHES_PER_DAY && attempts < maxAttempts) {
      attempts++;
      // Rotate families so a week doesn't repeat the same look.
      // Five-camera days use the big hall families: plain combs/spirals at that size
      // are just "one camera per pocket" (freedom 0.6+), which is dull.
      const base: Family[] = par >= 5 ? ['pillarsXL', 'roomsXL'] : plan.families;
      // Weekly variety: skip families used in the previous 6 days while others remain;
      // after half the attempt budget, allow everything again.
      const usedThisWeek = new Set(bank.slice(-6).map((p) => p.family));
      const fresh = base.filter((f) => !usedThisWeek.has(f));
      const families = fresh.length && attempts < maxAttempts / 2 ? fresh : base;
      const family = families[(attempts + n) % families.length]!;
      const g = generate(family, r, { chamfer: plan.chamfer });
      if (!g) continue;
      const m = evaluate(g, par, plan, r);
      if (m) matches.push({ g, family, m });
    }
    // Variety: a family used in the previous 6 days is only picked if nothing else matched.
    const recent = new Set(bank.slice(-6).map((p) => p.family));
    matches.sort((a, b) => (recent.has(a.family) ? 1 : 0) - (recent.has(b.family) ? 1 : 0) || b.m.score - a.m.score);
    let chosen: (Cand & { optimal: { x: number; y: number }[] }) | null = null;
    for (const c of matches) {
      const optimal = finalize(c.g, par);
      if (optimal) { chosen = { ...c, optimal }; break; }
    }
    if (!chosen) {
      console.error(`#${n} ${difficulty}: no puzzle with par ${par} after ${attempts} attempts`);
      process.exitCode = 1;
      continue;
    }
    seen.add(shapeKey(chosen.g));
    const j = galleryToJson(chosen.g);
    const round = (x: number) => Math.round(x * 1000) / 1000;
    bank.push({
      n,
      date: dateForPuzzle(n),
      difficulty,
      family: chosen.family,
      par,
      outer: j.outer,
      ...(j.holes ? { holes: j.holes } : {}),
      optimal: chosen.optimal.map((p) => [round(p.x), round(p.y)]),
      metrics: {
        freedom: round(chosen.m.freedom),
        greedyGap: chosen.m.greedyGap,
        nearMiss: round(chosen.m.nearMiss),
        reflex: chosen.m.reflex,
        area: chosen.m.area,
        vertices: chosen.m.vertices,
        score: round(chosen.m.score),
      },
    });
    const m = chosen.m;
    console.log(
      `#${String(n).padStart(2)} ${dateForPuzzle(n)} ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekdayForPuzzle(n)]} ` +
      `${difficulty.padEnd(8)} par ${par}  ${chosen.family.padEnd(7)} freedom ${m.freedom.toFixed(2)} ` +
      `greedy+${m.greedyGap} nearMiss ${(m.nearMiss * 100).toFixed(1)}%  (${attempts} tries)`,
    );
  }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ version: 1, seed: SEED, generatedAt: new Date().toISOString(), puzzles: bank }) + '\n');
  console.log(`wrote ${bank.length} puzzles to ${OUT} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main();
