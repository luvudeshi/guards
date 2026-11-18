import { test } from 'node:test';
import assert from 'node:assert/strict';
import { galleryFromJson, validatePlacement } from '../src/geometry/index.ts';
import { buildInstance } from './instance.ts';
import { type Instance, bestPartialCover, coverWithForced, getBit, greedyCover, minCover, newBits, setBit } from './setcover.ts';

function rng(seed: number) {
  return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
}

function randomInstance(r: () => number, nSets: number, nElems: number, density: number): Instance {
  const sets = Array.from({ length: nSets }, () => {
    const b = newBits(nElems);
    for (let e = 0; e < nElems; e++) if (r() < density) setBit(b, e);
    return b;
  });
  // Make sure it's feasible: every element covered by at least one set.
  for (let e = 0; e < nElems; e++) if (!sets.some((s) => getBit(s, e))) setBit(sets[Math.floor(r() * nSets)]!, e);
  return { nElems, sets };
}

function bruteForceMin(inst: Instance): number {
  const n = inst.sets.length;
  let best = Infinity;
  for (let mask = 1; mask < 1 << n; mask++) {
    let bits = 0;
    for (let m = mask; m; m &= m - 1) bits++;
    if (bits >= best) continue;
    let ok = true;
    for (let e = 0; e < inst.nElems && ok; e++) {
      let hit = false;
      for (let i = 0; i < n && !hit; i++) if (mask & (1 << i) && getBit(inst.sets[i]!, e)) hit = true;
      ok = hit;
    }
    if (ok) best = bits;
  }
  return best;
}

const covers = (inst: Instance, sol: number[]) => {
  for (let e = 0; e < inst.nElems; e++) if (!sol.some((c) => getBit(inst.sets[c]!, e))) return false;
  return true;
};

test('minCover matches brute force on random instances', () => {
  const r = rng(7);
  for (let t = 0; t < 120; t++) {
    const inst = randomInstance(r, 6 + Math.floor(r() * 10), 10 + Math.floor(r() * 50), 0.08 + r() * 0.25);
    const res = minCover(inst);
    assert.ok(res, 'feasible instance');
    assert.equal(res.k, bruteForceMin(inst), `instance ${t}`);
    assert.equal(res.solution.length, res.k);
    assert.ok(covers(inst, res.solution));
  }
});

test('greedy is never better than exact, and can be worse', () => {
  // Classic greedy trap: two halves (A, B) vs. a big set that grabs the middle.
  const n = 14;
  const A = newBits(n), B = newBits(n), big = newBits(n), s1 = newBits(n), s2 = newBits(n);
  for (let e = 0; e < 7; e++) setBit(A, e);
  for (let e = 7; e < 14; e++) setBit(B, e);
  for (const e of [0, 1, 2, 7, 8, 9, 3, 10]) setBit(big, e); // 8 elements (bigger than A or B)
  for (const e of [4, 5]) setBit(s1, e);
  for (const e of [6, 11, 12, 13]) setBit(s2, e);
  const inst = { nElems: n, sets: [A, B, big, s1, s2] };
  assert.equal(minCover(inst)!.k, 2);
  assert.ok(greedyCover(inst)!.length > 2);
});

test('infeasible instance returns null', () => {
  const inst = { nElems: 3, sets: [newBits(3)] };
  setBit(inst.sets[0]!, 0);
  assert.equal(minCover(inst), null);
});

test('coverWithForced and bestPartialCover', () => {
  const r = rng(99);
  const inst = randomInstance(r, 12, 40, 0.2);
  const res = minCover(inst)!;
  assert.equal(coverWithForced(inst, res.k, res.solution[0]!), true);
  const partial = bestPartialCover(inst, res.k);
  assert.equal(partial.covered, 40, 'k sets can cover everything');
  if (res.k > 1) assert.ok(bestPartialCover(inst, res.k - 1).covered < 40);
});

test('geometry: L needs 1 camera, U needs 2, 3-tooth comb needs 3', () => {
  const cases: [string, [number, number][], number][] = [
    ['L', [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]], 1],
    ['U', [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]], 2],
    // Comb with a thin spine and tall teeth: each tooth's top needs its own camera.
    ['comb', [[0, 0], [10, 0], [10, 8], [8, 8], [8, 1], [6, 1], [6, 8], [4, 8], [4, 1], [2, 1], [2, 8], [0, 8]], 3],
  ];
  for (const [name, outer, expected] of cases) {
    const g = galleryFromJson({ outer });
    const { inst, spots, samples } = buildInstance(g);
    const res = minCover(inst);
    assert.ok(res, name);
    assert.equal(res.k, expected, `${name} optimum`);
    // The solver's answer passes the same validation the server uses.
    const v = validatePlacement(g, res.solution.map((i) => spots[i]!), samples);
    assert.equal(v.ok, true, `${name} optimal placement validates`);
  }
});
