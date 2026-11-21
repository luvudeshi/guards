/**
 * How much real thinking a gallery needs.
 *
 * We simulate the two ways people naturally play, many times with a little
 * randomness, and count how often each reaches par:
 *
 *   biggest first  place each camera where it lights the most dark floor
 *                  (randomised among near-best spots);
 *   nooks first    find the hardest-to-see dark spot (fewest spots that see it),
 *                  then place the camera that covers it and lights the most.
 *
 * depth = 1 − (best success rate of the two). A spiral or comb ("one camera per
 * nook") scores near 0: nook-first solves it every time. A gallery where both
 * instincts usually fall one camera short scores near 1.
 */
import { type Bits, type Instance, getBit, popcount, words } from './setcover.ts';
import type { Rng } from './shapes.ts';

const andCount = (a: Bits, b: Bits) => {
  let c = 0;
  for (let i = 0; i < a.length; i++) {
    let v = a[i]! & b[i]!;
    if (!v) continue;
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    c += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  return c;
};

type Prepared = { inst: Instance; coverable: Bits; elemCount: Int32Array; elemCands: number[][] };

function prepare(inst: Instance): Prepared {
  const coverable = new Uint32Array(words(inst.nElems));
  for (const s of inst.sets) for (let w = 0; w < s.length; w++) coverable[w]! |= s[w]!;
  const elemCount = new Int32Array(inst.nElems);
  const elemCands: number[][] = Array.from({ length: inst.nElems }, () => []);
  inst.sets.forEach((s, c) => {
    for (let e = 0; e < inst.nElems; e++) if (getBit(s, e)) { elemCount[e]!++; elemCands[e]!.push(c); }
  });
  return { inst, coverable, elemCount, elemCands };
}

/** Pick uniformly among candidates whose gain is within `slack` of the best. */
function pickNearBest(cands: Iterable<number>, gain: (c: number) => number, r: Rng, slack: number): number {
  let best = 0;
  const scored: [number, number][] = [];
  for (const c of cands) {
    const g = gain(c);
    if (g <= 0) continue;
    scored.push([c, g]);
    if (g > best) best = g;
  }
  const near = scored.filter(([, g]) => g >= best * slack);
  return near.length ? r.pick(near)[0] : -1;
}

/** A natural first attempt: `par` cameras placed biggest-first or nooks-first. */
function start(p: Prepared, par: number, r: Rng, nookFirst: boolean): number[] {
  const unc = Uint32Array.from(p.coverable);
  const all = p.inst.sets.map((_, i) => i);
  const cams: number[] = [];
  while (cams.length < par && popcount(unc) > 0) {
    let pick: number;
    if (nookFirst) {
      let min = Infinity;
      const hardest: number[] = [];
      for (let e = 0; e < p.inst.nElems; e++) {
        if (!getBit(unc, e)) continue;
        const k = p.elemCount[e]!;
        if (k < min) { min = k; hardest.length = 0; }
        if (k === min) hardest.push(e);
      }
      pick = pickNearBest(p.elemCands[r.pick(hardest)]!, (c) => andCount(p.inst.sets[c]!, unc), r, 0.92);
    } else {
      pick = pickNearBest(all, (c) => andCount(p.inst.sets[c]!, unc), r, 0.9);
    }
    if (pick < 0) break;
    cams.push(pick);
    const s = p.inst.sets[pick]!;
    for (let w = 0; w < unc.length; w++) unc[w]! &= ~s[w]!;
  }
  while (cams.length < par) cams.push(r.int(0, p.inst.sets.length - 1));
  return cams;
}

function covered(p: Prepared, cams: number[]): number {
  const u = new Uint32Array(p.coverable.length);
  for (const c of cams) { const s = p.inst.sets[c]!; for (let w = 0; w < u.length; w++) u[w]! |= s[w]!; }
  return popcount(u);
}

/**
 * Then do what players do: drag one camera at a time to a nearby spot whenever
 * that lights more floor, until nothing helps. Success = everything lit.
 */
function dragToSolve(p: Prepared, nbrs: number[][], cams: number[]): boolean {
  const target = popcount(p.coverable);
  let cur = covered(p, cams);
  for (let sweep = 0; sweep < 40 && cur < target; sweep++) {
    let improved = false;
    for (let i = 0; i < cams.length; i++) {
      let best = cur;
      let bestC = cams[i]!;
      const keep = cams[i]!;
      for (const c of nbrs[keep]!) {
        cams[i] = c;
        const v = covered(p, cams);
        if (v > best) { best = v; bestC = c; }
      }
      cams[i] = bestC;
      if (best > cur) { cur = best; improved = true; }
      if (cur >= target) return true;
    }
    if (!improved) break;
  }
  return cur >= target;
}

function run(p: Prepared, par: number, r: Rng, nookFirst: boolean): boolean {
  const unc = Uint32Array.from(p.coverable);
  const all = p.inst.sets.map((_, i) => i);
  for (let placed = 0; placed <= par; placed++) {
    if (popcount(unc) === 0) return placed <= par;
    if (placed === par) return false;
    let pick: number;
    if (nookFirst) {
      let min = Infinity;
      const hardest: number[] = [];
      for (let e = 0; e < p.inst.nElems; e++) {
        if (!getBit(unc, e)) continue;
        const k = p.elemCount[e]!;
        if (k < min) { min = k; hardest.length = 0; }
        if (k === min) hardest.push(e);
      }
      const e = r.pick(hardest);
      pick = pickNearBest(p.elemCands[e]!, (c) => andCount(p.inst.sets[c]!, unc), r, 0.92);
    } else {
      pick = pickNearBest(all, (c) => andCount(p.inst.sets[c]!, unc), r, 0.9);
    }
    if (pick < 0) return false;
    const s = p.inst.sets[pick]!;
    for (let w = 0; w < unc.length; w++) unc[w]! &= ~s[w]!;
  }
  return popcount(unc) === 0;
}

export type Depth = { depth: number; greedyRate: number; nookRate: number; dragRate: number };

/**
 * depth = 1 − (share of natural attempts that reach par after dragging cameras
 * around). `spots` are the candidate positions (same order as inst.sets).
 */
export function puzzleDepth(inst: Instance, spots: { x: number; y: number }[], par: number, r: Rng, runs = 30, reach = 1.6): Depth {
  const p = prepare(inst);
  let g = 0;
  let k = 0;
  for (let i = 0; i < runs; i++) {
    if (run(p, par, r, false)) g++;
    if (run(p, par, r, true)) k++;
  }
  // Neighbour spots within `reach` units: one drag.
  const nbrs = spots.map((a, i) => {
    const out: number[] = [];
    spots.forEach((b, j) => { if (j !== i && Math.hypot(a.x - b.x, a.y - b.y) <= reach) out.push(j); });
    return out;
  });
  let d = 0;
  for (let i = 0; i < runs; i++) if (dragToSolve(p, nbrs, start(p, par, r, i % 2 === 1))) d++;
  const greedyRate = g / runs;
  const nookRate = k / runs;
  const dragRate = d / runs;
  return { depth: 1 - Math.max(greedyRate, nookRate, dragRate), greedyRate, nookRate, dragRate };
}
