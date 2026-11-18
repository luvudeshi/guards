/**
 * Exact minimum set cover for small instances (hundreds–thousands of
 * candidate camera spots × thousands of floor samples, optimum ≤ ~6).
 *
 * Pipeline:
 *  1. Reduce: drop empty / duplicate / dominated candidate sets; collapse floor
 *     samples with identical "who-sees-me" signatures and drop samples that are
 *     implied by a harder one (if every spot seeing f also sees e, covering f
 *     covers e).
 *  2. Iterative deepening k = lowerBound .. greedy: depth-first search that always
 *     branches on the uncovered sample with the fewest candidate spots, pruned
 *     by a disjoint-sample lower bound.
 */

export type Bits = Uint32Array;

export const words = (n: number) => (n + 31) >>> 5;
export const newBits = (n: number): Bits => new Uint32Array(words(n));
export const setBit = (b: Bits, i: number) => { b[i >>> 5]! |= 1 << (i & 31); };
export const getBit = (b: Bits, i: number) => (b[i >>> 5]! >>> (i & 31)) & 1;

export function popcount(b: Bits): number {
  let c = 0;
  for (let i = 0; i < b.length; i++) {
    let v = b[i]!;
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    c += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  return c;
}

const isSubset = (a: Bits, b: Bits) => {
  for (let i = 0; i < a.length; i++) if ((a[i]! & ~b[i]!) !== 0) return false;
  return true;
};
const equalBits = (a: Bits, b: Bits) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const hashBits = (b: Bits) => {
  let h = 2166136261;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i]!, 16777619);
  return h >>> 0;
};

/** sets[c] = elements (samples) candidate c covers. */
export type Instance = { nElems: number; sets: Bits[] };

type Reduced = {
  /** reduced element sets per reduced candidate (over reduced elements) */
  sets: Bits[];
  /** for each reduced element, bitset of reduced candidates covering it (sorted by count asc) */
  elemCands: Bits[];
  elemCandCount: number[];
  nElems: number;
  nCands: number;
};

/**
 * Reusable reduction of one instance. Candidates are deduplicated and
 * dominance-pruned once; samples are grouped by signature (which kept
 * candidates see them). Any sub-problem "cover these samples with kept
 * candidates" is then built cheaply from the minimal signatures it contains.
 */
export class CoverSolver {
  readonly inst: Instance;
  /** original candidate index of each kept candidate */
  readonly candIdx: number[];
  readonly nCands: number;
  private readonly uniq: Bits[];
  private readonly uniqCount: number[];
  /** per original sample: unique-signature id, or -1 if no candidate sees it */
  private readonly sampleSig: Int32Array;
  readonly uncoverable: number;

  constructor(inst: Instance, keepCands: number[] = []) {
    this.inst = inst;
    const order = inst.sets
      .map((s, i) => ({ i, s, n: popcount(s) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
    const kept: { i: number; s: Bits }[] = [];
    const seen = new Map<number, Bits[]>();
    for (const x of order) {
      const h = hashBits(x.s);
      const bucket = seen.get(h);
      if (bucket?.some((s) => equalBits(s, x.s))) continue;
      if (kept.some((k) => isSubset(x.s, k.s))) continue;
      kept.push({ i: x.i, s: x.s });
      seen.set(h, [...(bucket ?? []), x.s]);
    }
    for (const c of keepCands) if (!kept.some((k) => k.i === c)) kept.push({ i: c, s: inst.sets[c]! });
    this.candIdx = kept.map((k) => k.i);
    this.nCands = kept.length;
    const nC = kept.length;
    this.sampleSig = new Int32Array(inst.nElems).fill(-1);
    this.uniq = [];
    const byHash = new Map<number, number[]>();
    let uncoverable = 0;
    for (let e = 0; e < inst.nElems; e++) {
      const b = newBits(nC);
      for (let c = 0; c < nC; c++) if (getBit(kept[c]!.s, e)) setBit(b, c);
      if (popcount(b) === 0) { uncoverable++; continue; }
      const h = hashBits(b);
      const bucket = byHash.get(h) ?? [];
      let id = bucket.find((u) => equalBits(this.uniq[u]!, b));
      if (id === undefined) {
        id = this.uniq.length;
        this.uniq.push(b);
        bucket.push(id);
        byHash.set(h, bucket);
      }
      this.sampleSig[e] = id;
    }
    this.uncoverable = uncoverable;
    this.uniqCount = this.uniq.map(popcount);
  }

  /** Build the reduced search problem for the given set of original samples. */
  private view(samples: Bits | null): Reduced {
    const present = new Uint8Array(this.uniq.length);
    for (let e = 0; e < this.inst.nElems; e++) {
      if (samples && !getBit(samples, e)) continue;
      const id = this.sampleSig[e]!;
      if (id >= 0) present[id] = 1;
    }
    const ids: number[] = [];
    present.forEach((v, i) => { if (v) ids.push(i); });
    ids.sort((a, b) => this.uniqCount[a]! - this.uniqCount[b]!);
    const elems: number[] = [];
    for (const id of ids) {
      const s = this.uniq[id]!;
      if (elems.some((f) => isSubset(this.uniq[f]!, s))) continue;
      elems.push(id);
    }
    const nE = elems.length;
    const sets = Array.from({ length: this.nCands }, () => newBits(nE));
    elems.forEach((id, e) => {
      const s = this.uniq[id]!;
      for (let c = 0; c < this.nCands; c++) if (getBit(s, c)) setBit(sets[c]!, e);
    });
    return {
      sets,
      elemCands: elems.map((id) => this.uniq[id]!),
      elemCandCount: elems.map((id) => this.uniqCount[id]!),
      nElems: nE,
      nCands: this.nCands,
    };
  }

  /** Cover `samples` (null = all) with ≤ budget kept candidates. Returns original indices. */
  solve(samples: Bits | null, budget: number, timeLimitMs = 60_000): { solution: number[] | null; timedOut: boolean; nodes: number } {
    const r = this.view(samples);
    const st: SearchStats = { nodes: 0, deadline: Date.now() + timeLimitMs, timedOut: false };
    const sol = dfs(r, fullBits(r.nElems), budget, [], st);
    return { solution: sol ? sol.map((c) => this.candIdx[c]!) : null, timedOut: st.timedOut, nodes: st.nodes };
  }

  /** Can an optimal-size cover (size k) include original candidate `c`? */
  canUse(c: number, k: number, timeLimitMs = 5_000): boolean | null {
    const s = this.inst.sets[c]!;
    const rest = fullBits(this.inst.nElems);
    for (let w = 0; w < rest.length; w++) rest[w] = rest[w]! & ~s[w]!;
    const res = this.solve(rest, k - 1, timeLimitMs);
    if (res.timedOut) return null;
    return res.solution !== null;
  }
}

type SearchStats = { nodes: number; deadline: number; timedOut: boolean };

/** DFS: can `uncovered` be covered with ≤ budget more candidates? */
function dfs(r: Reduced, uncovered: Bits, budget: number, chosen: number[], st: SearchStats): number[] | null {
  st.nodes++;
  if ((st.nodes & 1023) === 0 && Date.now() > st.deadline) { st.timedOut = true; return null; }
  // Pick the uncovered element with fewest candidates.
  let best = -1;
  let bestCount = Infinity;
  let any = false;
  for (let e = 0; e < r.nElems; e++) {
    if (!getBit(uncovered, e)) continue;
    any = true;
    const c = r.elemCandCount[e]!;
    if (c < bestCount) { bestCount = c; best = e; }
  }
  if (!any) return chosen.slice();
  if (budget === 0) return null;
  // Lower bound: greedily collect uncovered elements with pairwise-disjoint candidate sets.
  if (budget < 8) {
    const used = newBits(r.nCands);
    let lb = 0;
    // Elements are pre-sorted by candidate count ascending (from reduce()).
    for (let e = 0; e < r.nElems && lb <= budget; e++) {
      if (!getBit(uncovered, e)) continue;
      const ec = r.elemCands[e]!;
      let disjoint = true;
      for (let w = 0; w < ec.length; w++) if ((ec[w]! & used[w]!) !== 0) { disjoint = false; break; }
      if (disjoint) {
        lb++;
        for (let w = 0; w < ec.length; w++) used[w]! |= ec[w]!;
      }
    }
    if (lb > budget) return null;
  }
  // Branch on candidates covering `best`, most newly-covered first.
  const ec = r.elemCands[best]!;
  const opts: { c: number; gain: number }[] = [];
  for (let c = 0; c < r.nCands; c++) {
    if (!getBit(ec, c)) continue;
    const s = r.sets[c]!;
    let gain = 0;
    for (let w = 0; w < s.length; w++) {
      let v = s[w]! & uncovered[w]!;
      v = v - ((v >>> 1) & 0x55555555);
      v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
      gain += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    }
    opts.push({ c, gain });
  }
  opts.sort((a, b) => b.gain - a.gain);
  const next = new Uint32Array(uncovered.length);
  for (const { c } of opts) {
    const s = r.sets[c]!;
    for (let w = 0; w < next.length; w++) next[w] = uncovered[w]! & ~s[w]!;
    chosen.push(c);
    const res = dfs(r, next, budget - 1, chosen, st);
    chosen.pop();
    if (res) return res;
    if (st.timedOut) return null;
  }
  return null;
}

function fullBits(n: number): Bits {
  const b = newBits(n);
  for (let i = 0; i < n; i++) setBit(b, i);
  return b;
}

/** Greedy set cover (original indices). Returns null if infeasible. */
export function greedyCover(inst: Instance): number[] | null {
  const un = fullBits(inst.nElems);
  const sol: number[] = [];
  for (;;) {
    if (popcount(un) === 0) return sol;
    let best = -1;
    let bestGain = 0;
    inst.sets.forEach((s, i) => {
      let g = 0;
      for (let w = 0; w < s.length; w++) {
        let v = s[w]! & un[w]!;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        g += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
      }
      if (g > bestGain) { bestGain = g; best = i; }
    });
    if (best < 0) return null;
    sol.push(best);
    const s = inst.sets[best]!;
    for (let w = 0; w < un.length; w++) un[w] = un[w]! & ~s[w]!;
  }
}

export type MinCoverResult = { k: number; solution: number[]; nodes: number; reducedCands: number };

/**
 * Exact minimum cover. Returns null if infeasible or if the time limit is hit
 * before optimality is proven.
 */
export function minCover(
  inst: Instance,
  opts: { maxK?: number; timeLimitMs?: number; solver?: CoverSolver } = {},
): MinCoverResult | null {
  const solver = opts.solver ?? new CoverSolver(inst);
  if (solver.uncoverable > 0) return null;
  const deadline = Date.now() + (opts.timeLimitMs ?? 60_000);
  const greedy = greedyCover(inst);
  const maxK = Math.min(opts.maxK ?? Infinity, greedy ? greedy.length : Infinity);
  let nodes = 0;
  for (let k = 1; k <= maxK; k++) {
    const res = solver.solve(null, k, Math.max(1, deadline - Date.now()));
    nodes += res.nodes;
    if (res.timedOut) return null;
    if (res.solution) return { k, solution: res.solution, nodes, reducedCands: solver.nCands };
  }
  return null;
}

/** Is there a cover of size ≤ k that uses candidate `forced`? */
export function coverWithForced(inst: Instance, k: number, forced: number, timeLimitMs = 5_000): boolean | null {
  return new CoverSolver(inst, [forced]).canUse(forced, k, timeLimitMs);
}

/**
 * Largest number of elements coverable with k candidates, approximately
 * (greedy + 1-swap local search). Used for the "near miss" metric.
 */
export function bestPartialCover(inst: Instance, k: number): { covered: number; solution: number[] } {
  const n = inst.sets.length;
  const coverOf = (sol: number[]) => {
    const b = newBits(inst.nElems);
    for (const c of sol) { const s = inst.sets[c]!; for (let w = 0; w < b.length; w++) b[w]! |= s[w]!; }
    return popcount(b);
  };
  // Greedy start.
  const sol: number[] = [];
  const un = fullBits(inst.nElems);
  for (let step = 0; step < k; step++) {
    let best = -1;
    let bestGain = -1;
    for (let i = 0; i < n; i++) {
      const s = inst.sets[i]!;
      let g = 0;
      for (let w = 0; w < s.length; w++) {
        let v = s[w]! & un[w]!;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        g += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
      }
      if (g > bestGain) { bestGain = g; best = i; }
    }
    sol.push(best);
    const s = inst.sets[best]!;
    for (let w = 0; w < un.length; w++) un[w] = un[w]! & ~s[w]!;
  }
  let cur = coverOf(sol);
  let improved = true;
  let rounds = 0;
  while (improved && rounds++ < 4) {
    improved = false;
    for (let j = 0; j < sol.length; j++) {
      for (let i = 0; i < n; i++) {
        if (sol.includes(i)) continue;
        const trial = sol.slice();
        trial[j] = i;
        const c = coverOf(trial);
        if (c > cur) { cur = c; sol[j] = i; improved = true; }
      }
    }
  }
  return { covered: cur, solution: sol };
}
