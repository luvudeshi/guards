/**
 * Generates the Guards puzzle bank.
 *
 *   node scripts/generate-puzzles.ts [--days 70] [--seed 2026] [--out src/server/data/puzzles.json]
 *                                    [--regen 4-70] [--workers 8]
 *
 * --regen A-B regenerates only days A..B and keeps every other day from the
 * existing --out file (days already played keep their floor plan).
 *
 * 1. SCHEDULE. Before generating anything, every day is assigned a shape family
 *    (plus two alternates) so that each week uses seven different families, no
 *    family lands on the same weekday two weeks running, and corridor families
 *    (spiral, comb, zigzag: "one camera per bend" puzzles) are capped and kept
 *    to the easier days. Because the schedule is fixed up front, days are
 *    independent and are generated in parallel worker processes.
 * 2. For each day, repeatedly: generate a gallery of the assigned family, solve
 *    minimum set cover EXACTLY (candidate spots on a half-unit grid offset by a
 *    quarter, plus spots in reflex corners), keep it if the optimum is the day's
 *    par, and measure how interesting it is.
 * 3. Keep the best of the first few matches, re-verify the optimum against the
 *    exact sample set the game validates against, and store polygon, par and one
 *    optimal placement.
 *
 * INTERESTINGNESS (documented in README too)
 *   depth     = share of natural attempts that do NOT reach par: biggest-first and
 *               nooks-first placements, then dragging cameras to nearby spots
 *               whenever that lights more floor (scripts/depth.ts). Each weekday
 *               has a target depth, rising from Monday to Saturday.
 *   corridor  = share of floor within ~1 unit of a wall. Corridor plans (spirals,
 *               combs) are solved by pattern ("one per bend"); above 0.8 they are
 *               only allowed Monday to Wednesday.
 *   freedom   = share of candidate spots that belong to SOME optimal placement.
 *               High freedom = cameras can go almost anywhere. Capped per day.
 *   greedyGap = greedy set cover count − optimum (> 0: "biggest room first" fails).
 *   nearMiss  = best coverage reachable with par − 1 cameras.
 *   score     = 2·(1 − |depth − target|) + 0.8·(1 − freedom) + 0.3·[greedyGap > 0]
 *               + 0.4·nearMiss + 0.01·reflex corners
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  type Gallery,
  buildSamples,
  distToBoundary,
  galleryArea,
  galleryToJson,
  validatePlacement,
  vertexInfo,
  vertices,
} from '../src/geometry/index.ts';
import { type Difficulty, dateForPuzzle, difficultyForPuzzle, weekdayForPuzzle } from '../src/shared/schedule.ts';
import { puzzleDepth } from './depth.ts';
import { buildInstance } from './instance.ts';
import { CoverSolver, bestPartialCover, greedyCover, minCover } from './setcover.ts';
import { type Family, generate, rng } from './shapes.ts';

type Plan = {
  par: number[];
  families: Family[];
  chamfer: number;
  maxFreedom: number;
  /** target depth (see header); candidates below target − 0.25 are rejected */
  depth: number;
  /** corridor plans allowed on this day */
  corridors: boolean;
};

const PLANS: Record<Difficulty, Plan> = {
  Easy: { par: [2], families: ['lshape', 'ushape', 'alcoves', 'hshape', 'suites', 'partitions', 'cross', 'zigzag', 'rooms'], chamfer: 0, maxFreedom: 0.5, depth: 0.3, corridors: true },
  'Easy+': { par: [2], families: ['castle', 'pillars', 'wings', 'rooms', 'suites', 'partitions', 'atrium', 'terrace', 'spiral', 'ring'], chamfer: 0, maxFreedom: 0.4, depth: 0.45, corridors: true },
  Medium: { par: [3], families: ['suites', 'partitions', 'hshape', 'atrium', 'terrace', 'pillars', 'ushape', 'castle', 'comb', 'alcoves'], chamfer: 0, maxFreedom: 0.35, depth: 0.55, corridors: true },
  'Medium+': { par: [3], families: ['suites', 'partitions', 'rooms', 'pillars', 'atrium', 'wings', 'terrace', 'castle', 'ring', 'hshape'], chamfer: 0.2, maxFreedom: 0.3, depth: 0.65, corridors: false },
  Hard: { par: [4], families: ['suites', 'partitions', 'pillars', 'atrium', 'wings', 'rooms', 'terrace', 'alcovesXL', 'castle'], chamfer: 0, maxFreedom: 0.3, depth: 0.75, corridors: false },
  Expert: { par: [4, 5], families: ['suites', 'partitions', 'pillars', 'rooms', 'atrium', 'alcovesXL', 'wings'], chamfer: 0, maxFreedom: 0.3, depth: 0.85, corridors: false },
  Showcase: { par: [3, 4], families: ['cross', 'castle', 'atrium', 'hshape', 'suites', 'partitions', 'ring', 'terrace'], chamfer: 0.55, maxFreedom: 0.35, depth: 0.6, corridors: false },
};
/** Par-5 days use the big families. */
const PAR5_FAMILIES: Family[] = ['pillarsXL', 'roomsXL', 'suitesXL', 'partitionsXL'];
/** Most days a corridor family may appear in the whole bank. */
const CAPS: Partial<Record<Family, number>> = { spiral: 2, comb: 3, zigzag: 4 };

const args = process.argv.slice(2);
const arg = (name: string, dflt: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : dflt;
};
const DAYS = Number(arg('days', '70'));
const SEED = Number(arg('seed', '2026'));
const OUT = arg('out', 'src/server/data/puzzles.json');
const MATCHES_PER_DAY = 6;
const MAX_ATTEMPTS = 700;

export type PuzzleRecord = {
  n: number;
  date: string;
  difficulty: Difficulty;
  family: Family;
  par: number;
  outer: [number, number][];
  holes?: [number, number][][];
  optimal: [number, number][];
  metrics: {
    freedom: number; greedyGap: number; nearMiss: number; reflex: number; area: number; vertices: number; score: number;
    depth?: number; corridor?: number;
  };
};

const parFor = (n: number) => {
  const plan = PLANS[difficultyForPuzzle(n)];
  return plan.par[Math.floor((n - 1) / 7) % plan.par.length]!;
};

// ---------------------------------------------------------------- schedule

/** families: primary + alternates. rescue: other families unused that week, tried with a looser depth floor. */
type Slot = { n: number; families: Family[]; rescue: Family[] };
const RESCUE: Family[] = ['suites', 'partitions', 'pillars', 'hshape', 'alcovesXL', 'rooms', 'atrium', 'castle', 'wings', 'alcoves'];

/** Assigns [primary, alternate, alternate] families to every day. Deterministic. */
function schedule(days: number, seed: number): Slot[] {
  const r = rng(seed * 7 + 1);
  const used = new Map<Family, number>();
  const lastOnWeekday = new Map<string, Family>();
  const slots: Slot[] = [];
  for (let w = 0; w * 7 < days; w++) {
    const week = Array.from({ length: 7 }, (_, i) => w * 7 + i + 1).filter((n) => n <= days);
    const taken = new Set<Family>();
    // Most constrained days first (smallest pools).
    const pools = week.map((n) => ({ n, pool: parFor(n) >= 5 ? PAR5_FAMILIES : PLANS[difficultyForPuzzle(n)].families }));
    pools.sort((a, b) => a.pool.length - b.pool.length);
    const primary = new Map<number, Family>();
    for (const { n, pool } of pools) {
      const wd = String(weekdayForPuzzle(n));
      const ok = pool.filter((f) => !taken.has(f) && (used.get(f) ?? 0) < (CAPS[f] ?? Infinity) && lastOnWeekday.get(wd) !== f);
      const choices = ok.length ? ok : pool.filter((f) => !taken.has(f));
      const least = Math.min(...choices.map((f) => used.get(f) ?? 0));
      const f = r.pick(choices.filter((x) => (used.get(x) ?? 0) <= least + 1));
      primary.set(n, f);
      taken.add(f);
      used.set(f, (used.get(f) ?? 0) + 1);
      lastOnWeekday.set(wd, f);
    }
    for (const n of week) {
      const pool = parFor(n) >= 5 ? PAR5_FAMILIES : PLANS[difficultyForPuzzle(n)].families;
      const alts = pool.filter((f) => !taken.has(f) && !(CAPS[f] !== undefined));
      for (let i = alts.length - 1; i > 0; i--) { const j = r.int(0, i); [alts[i], alts[j]] = [alts[j]!, alts[i]!]; }
      const families = [primary.get(n)!, ...alts.slice(0, 2)];
      const rescue = [...new Set([...pool, ...(parFor(n) >= 5 ? PAR5_FAMILIES : RESCUE)])]
        .filter((f) => !taken.has(f) && !families.includes(f) && CAPS[f] === undefined);
      slots.push({ n, families, rescue });
    }
  }
  return slots.sort((a, b) => a.n - b.n);
}

// ---------------------------------------------------------------- one day

const shapeKey = (g: Gallery) => JSON.stringify(galleryToJson(g));

type Metrics = PuzzleRecord['metrics'] & { depth: number; corridor: number };

function evaluate(g: Gallery, par: number, plan: Plan, r: ReturnType<typeof rng>, seen: Set<string>, slack = 0.25): Metrics | null {
  const nV = vertices(g).length;
  const area = galleryArea(g);
  if (nV > (par >= 5 ? 64 : 56) || area < 40 || area > (par >= 5 ? 240 : 190)) return null;
  if (seen.has(shapeKey(g))) return null;
  const samples = buildSamples(g, { target: 2200 });
  // Corridor share: floor within ~1 unit of a wall.
  let near = 0;
  for (let i = 0; i < samples.count; i++) {
    if (distToBoundary({ x: samples.xs[i]!, y: samples.ys[i]! }, g) < 1.05) near++;
  }
  const corridor = near / samples.count;
  if (!plan.corridors && corridor > 0.8) return null;
  const quick = buildInstance(g, samples);
  const solver = new CoverSolver(quick.inst);
  const res = minCover(quick.inst, { solver, maxK: par + 1, timeLimitMs: 15_000 });
  if (!res || res.k !== par) return null;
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
  if (freedom > plan.maxFreedom + (par >= 5 ? 0.15 : 0)) return null;
  const { depth } = puzzleDepth(quick.inst, quick.spots, par, r, 40);
  if (depth < plan.depth - slack) return null;
  const greedy = greedyCover(quick.inst)!.length;
  const nearMiss = par > 1 ? bestPartialCover(quick.inst, par - 1).covered / quick.inst.nElems : 0;
  const reflex = vertexInfo(g).filter((v) => v.reflex).length;
  const score = 2 * (1 - Math.abs(depth - plan.depth)) + 0.8 * (1 - freedom) + 0.3 * (greedy > par ? 1 : 0) + 0.4 * nearMiss + 0.01 * reflex;
  return { freedom, greedyGap: greedy - par, nearMiss, reflex, area, vertices: nV, score, depth, corridor };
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

const round = (x: number) => Math.round(x * 1000) / 1000;

function generateDay(slot: Slot, seen: Set<string>, exclude: Family[] = []): PuzzleRecord | null {
  const { n } = slot;
  const difficulty = difficultyForPuzzle(n);
  const plan = PLANS[difficulty];
  const par = parFor(n);
  const r = rng(SEED * 1_000_003 + n * 7919);
  type Cand = { g: Gallery; family: Family; m: Metrics };
  let chosen: (Cand & { optimal: { x: number; y: number }[] }) | null = null;
  let tries = 0;
  const ok = (f: Family) => !exclude.includes(f);
  // When repairing, everything suitable for the day is fair game (minus exclusions).
  const extra = exclude.length
    ? [...new Set([...(par >= 5 ? PAR5_FAMILIES : PLANS[difficulty].families), ...(par >= 5 ? [] : RESCUE)])].filter((f) => CAPS[f] === undefined)
    : [];
  const primary = slot.families.filter(ok);
  const rescue = [...new Set([...slot.rescue, ...extra])].filter((f) => ok(f) && !primary.includes(f));
  const passes: { family: Family; slack: number; budget: number }[] = [
    ...primary.map((family) => ({ family, slack: 0.25, budget: par >= 5 ? MAX_ATTEMPTS * 2 : MAX_ATTEMPTS })),
    ...rescue.map((family) => ({ family, slack: exclude.length ? 0.25 : 0.35, budget: exclude.length ? 450 : 300 })),
  ];
  for (const { family, slack, budget } of passes) {
    const matches: Cand[] = [];
    for (let a = 0; a < budget && matches.length < MATCHES_PER_DAY; a++) {
      tries++;
      const g = generate(family, r, { chamfer: plan.chamfer });
      if (!g) continue;
      const m = evaluate(g, par, plan, r, seen, slack);
      if (m) matches.push({ g, family, m });
    }
    matches.sort((a, b) => b.m.score - a.m.score);
    for (const c of matches) {
      const optimal = finalize(c.g, par);
      if (optimal) { chosen = { ...c, optimal }; break; }
    }
    if (chosen) break;
  }
  if (!chosen) {
    console.error(`#${n} ${difficulty}: nothing matched (${[...slot.families, ...slot.rescue].join(', ')}) after ${tries} tries`);
    return null;
  }
  seen.add(shapeKey(chosen.g));
  const j = galleryToJson(chosen.g);
  const m = chosen.m;
  console.log(
    `#${String(n).padStart(2)} ${dateForPuzzle(n)} ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekdayForPuzzle(n)]} ` +
    `${difficulty.padEnd(8)} par ${par}  ${chosen.family.padEnd(12)} depth ${m.depth.toFixed(2)} corridor ${m.corridor.toFixed(2)} ` +
    `freedom ${m.freedom.toFixed(2)} greedy+${m.greedyGap} nearMiss ${(m.nearMiss * 100).toFixed(1)}%  (${tries} tries)`,
  );
  return {
    n,
    date: dateForPuzzle(n),
    difficulty,
    family: chosen.family,
    par,
    outer: j.outer,
    ...(j.holes ? { holes: j.holes } : {}),
    optimal: chosen.optimal.map((p) => [round(p.x), round(p.y)]),
    metrics: {
      freedom: round(m.freedom), greedyGap: m.greedyGap, nearMiss: round(m.nearMiss), reflex: m.reflex,
      area: m.area, vertices: m.vertices, score: round(m.score), depth: round(m.depth), corridor: round(m.corridor),
    },
  };
}

// ---------------------------------------------------------------- driver

/** Most days any one family may fill in the whole bank. */
const MAX_PER_FAMILY = 6;

/**
 * Days that break the variety rules: a family twice in one week, on the same
 * weekday two weeks running, or more than MAX_PER_FAMILY times overall. The later
 * day of each clash is listed with the families it must avoid.
 */
function varietyViolations(bank: PuzzleRecord[], frozen: number): Record<string, Family[]> {
  const byN = new Map(bank.map((p) => [p.n, p]));
  const fam = (n: number) => byN.get(n)?.family;
  const out: Record<string, Family[]> = {};
  const counts = new Map<Family, number>();
  for (const p of [...bank].sort((a, b) => a.n - b.n)) {
    const weekStart = Math.floor((p.n - 1) / 7) * 7 + 1;
    const sameWeek = Array.from({ length: p.n - weekStart }, (_, i) => fam(weekStart + i));
    const c = (counts.get(p.family) ?? 0) + 1;
    counts.set(p.family, c);
    const bad = sameWeek.includes(p.family) || fam(p.n - 7) === p.family || c > MAX_PER_FAMILY;
    if (bad && p.n > frozen) {
      counts.set(p.family, c - 1);
      const avoid = new Set<Family>();
      for (let k = weekStart; k < weekStart + 7; k++) { const f = fam(k); if (f && k !== p.n) avoid.add(f); }
      for (const k of [p.n - 7, p.n + 7]) { const f = fam(k); if (f) avoid.add(f); }
      for (const [f, k] of counts) if (k >= MAX_PER_FAMILY) avoid.add(f);
      out[String(p.n)] = [...avoid];
    }
  }
  return out;
}

/** "4-70" or "28,50,56-58" → day numbers. */
function parseDays(s: string): number[] {
  const out: number[] = [];
  for (const part of s.split(',').filter(Boolean)) {
    const [a, b] = part.split('-').map(Number);
    for (let n = a!; n <= (b ?? a!); n++) out.push(n);
  }
  return out;
}

/** Floor plans of the days we keep, so workers never produce a duplicate. */
function keptShapes(todo: number[]): string[] {
  if (!existsSync(OUT)) return [];
  const bank = (JSON.parse(readFileSync(OUT, 'utf8')) as { puzzles: PuzzleRecord[] }).puzzles;
  return bank.filter((p) => !todo.includes(p.n)).map((p) => JSON.stringify(galleryToJson({ outer: p.outer.map(([x, y]) => ({ x, y })), holes: (p.holes ?? []).map((h) => h.map(([x, y]) => ({ x, y }))) })));
}

async function main() {
  const slots = schedule(DAYS, SEED);

  // Worker mode: generate the listed days and write them to --part.
  if (args.includes('--worker')) {
    const only = new Set(arg('only', '').split(',').filter(Boolean).map(Number));
    const seen = new Set<string>(keptShapes(parseDays(arg('regen', ''))));
    const ex = arg('exclude-file', '') ? (JSON.parse(readFileSync(arg('exclude-file', ''), 'utf8')) as Record<string, Family[]>) : {};
    const out = slots.filter((s) => only.has(s.n)).map((s) => generateDay(s, seen, ex[String(s.n)] ?? [])).filter((x): x is PuzzleRecord => !!x);
    writeFileSync(arg('part', ''), JSON.stringify(out));
    return;
  }

  const t0 = Date.now();
  let regen = arg('regen', `1-${DAYS}`);
  let excludeFile = arg('exclude-file', '');
  if (args.includes('--repair')) {
    const frozen = Number(arg('freeze', '3')); // days already played keep their plan
    const v = varietyViolations((JSON.parse(readFileSync(OUT, 'utf8')) as { puzzles: PuzzleRecord[] }).puzzles, frozen);
    if (!Object.keys(v).length) { console.log('No variety problems.'); return; }
    for (const [n, ex] of Object.entries(v)) console.log(`repair #${n}: avoid ${ex.join(', ')}`);
    regen = Object.keys(v).join(',');
    excludeFile = join(tmpdir(), `guards-exclude-${process.pid}.json`);
    writeFileSync(excludeFile, JSON.stringify(v));
  }
  const todo = parseDays(regen).filter((n) => n >= 1 && n <= DAYS);
  const keep: PuzzleRecord[] =
    todo.length < DAYS && existsSync(OUT)
      ? (JSON.parse(readFileSync(OUT, 'utf8')) as { puzzles: PuzzleRecord[] }).puzzles.filter((p) => !todo.includes(p.n))
      : [];
  console.log('Schedule:');
  for (let w = 0; w * 7 < DAYS; w++) {
    console.log(`  week ${w + 1}: ` + slots.slice(w * 7, w * 7 + 7).map((s) => s.families[0]).join(', '));
  }

  const workers = Math.max(1, Math.min(Number(arg('workers', '1')), todo.length));
  const dir = join(tmpdir(), `guards-gen-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const chunks = Array.from({ length: workers }, (_, w) => todo.filter((_, i) => i % workers === w));
  const fresh: PuzzleRecord[] = [];
  await Promise.all(chunks.map((chunk, w) => new Promise<void>((resolve, reject) => {
    const part = join(dir, `part-${w}.json`);
    const child = spawn(process.execPath, [process.argv[1]!, '--worker', '--only', chunk.join(','), '--part', part, '--days', String(DAYS), '--seed', String(SEED), '--out', OUT, '--regen', regen, ...(excludeFile ? ['--exclude-file', excludeFile] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('exit', (code) => {
      if (code !== 0 || !existsSync(part)) return reject(new Error(`worker ${w} failed (${code})`));
      fresh.push(...(JSON.parse(readFileSync(part, 'utf8')) as PuzzleRecord[]));
      resolve();
    });
  })));
  rmSync(dir, { recursive: true, force: true });

  const bank = [...keep, ...fresh].sort((a, b) => a.n - b.n);
  const keys = new Set<string>();
  for (const p of bank) {
    const k = JSON.stringify([p.outer, p.holes ?? []]);
    if (keys.has(k)) console.error(`warning: #${p.n} duplicates an earlier floor plan`);
    keys.add(k);
  }
  const missing = todo.filter((n) => !bank.some((p) => p.n === n));
  if (missing.length) { console.error(`missing days: ${missing.join(', ')}`); process.exitCode = 1; }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ version: 2, seed: SEED, generatedAt: new Date().toISOString(), puzzles: bank }) + '\n');
  console.log(`wrote ${bank.length} puzzles to ${OUT} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

void main();
