import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type Gallery,
  buildSamples,
  coverageFromMasks,
  displayPercent,
  edges,
  galleryArea,
  galleryFromJson,
  lineOfSight,
  pointInGallery,
  signedArea,
  validateGallery,
  validatePlacement,
  vertexInfo,
  visArea,
  visContains,
  visibilityPolygon,
  visibleMask,
} from './index.ts';

const G = (outer: [number, number][], holes: [number, number][][] = []): Gallery =>
  galleryFromJson({ outer, holes });

const square = G([[0, 0], [10, 0], [10, 10], [0, 10]]);
const L = G([[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]);
// Comb: corridor y∈[0,2], teeth x∈[0,2],[4,6],[8,10] rising to y=6.
// Its four reflex vertices are all collinear on y = 2.
const comb = G([[0, 0], [10, 0], [10, 6], [8, 6], [8, 2], [6, 2], [6, 6], [4, 6], [4, 2], [2, 2], [2, 6], [0, 6]]);
const pillarRoom = G([[0, 0], [10, 0], [10, 10], [0, 10]], [[[4, 4], [6, 4], [6, 6], [4, 6]]]);
// Clockwise input with collinear and duplicate vertices, to exercise normalization.
const messy = G([[0, 0], [0, 5], [0, 10], [10, 10], [10, 10], [10, 0], [5, 0]]);

const close = (a: number, b: number, eps = 1e-4) =>
  assert.ok(Math.abs(a - b) < eps, `expected ${a} ≈ ${b}`);

test('normalization: outer CCW, holes CW, collinear/duplicate vertices removed', () => {
  assert.ok(signedArea(messy.outer) > 0);
  assert.equal(messy.outer.length, 4);
  assert.ok(signedArea(pillarRoom.holes[0]!) < 0);
  close(galleryArea(pillarRoom), 96);
});

test('validateGallery accepts good shapes and rejects broken ones', () => {
  for (const g of [square, L, comb, pillarRoom]) assert.deepEqual(validateGallery(g), []);
  const bowtie: Gallery = { outer: [{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 4, y: 0 }, { x: 0, y: 4 }], holes: [] };
  assert.ok(validateGallery(bowtie).length > 0, 'self-intersection');
  const outsidePillar = G([[0, 0], [4, 0], [4, 4], [0, 4]], [[[5, 5], [6, 5], [6, 6], [5, 6]]]);
  assert.ok(validateGallery(outsidePillar).some((e) => e.includes('not inside')));
  const touchingPillar = G([[0, 0], [4, 0], [4, 4], [0, 4]], [[[0, 1], [1, 1], [1, 2], [0, 2]]]);
  assert.ok(validateGallery(touchingPillar).length > 0, 'pillar touching the wall');
});

test('reflex detection', () => {
  const reflex = vertexInfo(L).filter((v) => v.reflex).map((v) => v.p);
  assert.deepEqual(reflex, [{ x: 4, y: 4 }]);
  assert.equal(vertexInfo(comb).filter((v) => v.reflex).length, 4);
  // Every corner of a pillar is a reflex corner of the floor.
  assert.equal(vertexInfo(pillarRoom).filter((v) => v.reflex).length, 4);
});

test('square: camera sees the whole room', () => {
  const vp = visibilityPolygon(square, { x: 3, y: 7 });
  close(visArea(vp), 100);
});

test('L: kernel camera sees everything, arm camera is shadowed by the reflex corner', () => {
  close(visArea(visibilityPolygon(L, { x: 2, y: 2 })), 64);
  // From (8,2) the corner (4,4) casts a shadow; visible = y≤4 band (40) + triangle (0,4),(4,4),(0,6) (4).
  const vp = visibilityPolygon(L, { x: 8, y: 2 });
  close(visArea(vp), 44);
  // Shadow line through (8,2) and (4,4): y = 2 + (8 − x)/2, so y = 5.5 at x = 1.
  assert.equal(visContains(vp, { x: 1, y: 5.45 }), true);
  assert.equal(visContains(vp, { x: 1, y: 5.55 }), false);
  assert.equal(visContains(vp, { x: 3, y: 9 }), false);
});

test('degenerate: camera collinear with a wall, ray grazing the reflex vertex', () => {
  // (2,4) lies on the extension of wall (4,4)–(10,4). It still sees the whole L.
  const vp = visibilityPolygon(L, { x: 2, y: 4 });
  close(visArea(vp), 64);
  assert.equal(visContains(vp, { x: 9.9, y: 3.99 }), true);
  assert.equal(visContains(vp, { x: 3.9, y: 9.9 }), true);
});

test('degenerate: camera collinear with a whole row of reflex vertices (comb)', () => {
  // (1,2) is on the line y=2 through all four reflex corners.
  const vp = visibilityPolygon(comb, { x: 1, y: 2 });
  close(visArea(vp), 28); // tooth 0 (12) + corridor beyond it (16)
  assert.equal(visContains(vp, { x: 9.5, y: 1.99 }), true);
  assert.equal(visContains(vp, { x: 5, y: 2.01 }), false);
  assert.equal(visContains(vp, { x: 9, y: 5 }), false);
  // From inside the corridor at the same height as a tooth wall vertex.
  // From (5,1): corridor (20) + middle tooth (8) + a 2×⅔ sliver into each side tooth.
  close(visArea(visibilityPolygon(comb, { x: 5, y: 1 })), 20 + 8 + 4 / 3);
});

test('degenerate: camera on a diagonal through two vertices', () => {
  const stair = G([[0, 0], [6, 0], [6, 2], [4, 2], [4, 4], [2, 4], [2, 6], [0, 6]]);
  // From (1,1) the diagonal y = x runs exactly into the convex corner (4,4).
  const vp = visibilityPolygon(stair, { x: 1, y: 1 });
  close(visArea(vp), galleryArea(stair)); // staircase is star-shaped from (1,1)
  // (3,3) lies on rays through BOTH reflex corners (4,2) and (2,4). Each corner hides a
  // triangle of area 2 in the arm behind it: (4,2),(6,0),(6,2) and (2,4),(0,6),(2,6).
  const vp2 = visibilityPolygon(stair, { x: 3, y: 3 });
  close(visArea(vp2), galleryArea(stair) - 4);
  assert.equal(visContains(vp2, { x: 5.9, y: 0.05 }), true);
  assert.equal(visContains(vp2, { x: 5.9, y: 1.8 }), false);
});

test('pillar casts the expected shadow', () => {
  const vp = visibilityPolygon(pillarRoom, { x: 1, y: 5 });
  close(visArea(vp), 76); // 96 floor − 20 shadow
  assert.equal(visContains(vp, { x: 9, y: 5 }), false);
  assert.equal(visContains(vp, { x: 9, y: 1 }), true);
  assert.equal(visContains(vp, { x: 9, y: 8.5 }), true);
  assert.equal(visContains(vp, { x: 9, y: 7.5 }), false);
});

test('sweep agrees with an independent line-of-sight check on random points', () => {
  // Deterministic PRNG.
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const spiral = G([[0, 0], [12, 0], [12, 12], [0, 12], [0, 3], [9, 3], [9, 9], [3, 9], [3, 6], [6, 6], [6, 7], [4, 7], [4, 8], [8, 8], [8, 4], [1, 4], [1, 11], [11, 11], [11, 1], [0, 1]]);
  assert.deepEqual(validateGallery(spiral), []);
  let mismatches = 0;
  let checks = 0;
  for (const g of [L, comb, pillarRoom, spiral]) {
    const segs = edges(g);
    const box = g.outer.reduce((b, p) => ({ x: Math.max(b.x, p.x), y: Math.max(b.y, p.y) }), { x: 0, y: 0 });
    const randIn = () => {
      for (;;) {
        const p = { x: rnd() * box.x, y: rnd() * box.y };
        if (pointInGallery(p, g, 0.01)) return p;
      }
    };
    for (let c = 0; c < 25; c++) {
      const cam = randIn();
      const vp = visibilityPolygon(g, cam);
      for (let k = 0; k < 120; k++) {
        const s = randIn();
        checks++;
        if (visContains(vp, s) !== lineOfSight(g, cam, s, segs)) mismatches++;
      }
    }
  }
  assert.equal(mismatches, 0, `${mismatches}/${checks} disagreements`);
});

test('samples: grid plus corner samples, none on walls', () => {
  const s = buildSamples(comb, { target: 4000 });
  assert.ok(s.gridCount > 3000 && s.gridCount < 5000, `gridCount ${s.gridCount}`);
  assert.ok(s.count > s.gridCount);
  for (let i = 0; i < s.count; i++) assert.ok(pointInGallery({ x: s.xs[i]!, y: s.ys[i]! }, comb, 0.01));
});

test('coverage: one kernel camera lights the L, an arm camera does not', () => {
  const s = buildSamples(L);
  const all = coverageFromMasks([visibleMask(visibilityPolygon(L, { x: 2, y: 2 }), s)], s);
  assert.equal(all.covered, all.total);
  const part = coverageFromMasks([visibleMask(visibilityPolygon(L, { x: 8, y: 2 }), s)], s);
  assert.ok(part.fraction > 0.6 && part.fraction < 0.75, `fraction ${part.fraction}`);
  assert.equal(displayPercent(part) < 100, true);
});

test('coverage: a tiny nook is caught by corner samples even with a coarse grid', () => {
  // 20×20 room with a 0.5-wide, 1-deep nook in the top wall at x∈[19.2,19.7].
  const nook = G([[0, 0], [20, 0], [20, 20], [19.7, 20], [19.7, 21], [19.2, 21], [19.2, 20], [0, 20]]);
  const coarse = buildSamples(nook, { target: 300 }); // cell ≈ 1.15 > nook width
  // Camera far left, low: sees the room but not the back of the nook.
  const cam = { x: 1, y: 1 };
  const vp = visibilityPolygon(nook, cam);
  assert.equal(visContains(vp, { x: 19.45, y: 20.9 }), false);
  const r = coverageFromMasks([visibleMask(vp, coarse)], coarse);
  assert.ok(r.covered < r.total, 'nook must register as dark');
  assert.equal(displayPercent(r) < 100, true);
});

test('displayPercent never shows 100 for an incomplete cover', () => {
  assert.equal(displayPercent({ covered: 9999, total: 10000 }), 99);
  assert.equal(displayPercent({ covered: 10000, total: 10000 }), 100);
});

test('validatePlacement: server-side rules', () => {
  const twoNeeded = G([[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]]); // U shape
  const ok = validatePlacement(twoNeeded, [{ x: 1, y: 1 }, { x: 9, y: 1 }]);
  assert.equal(ok.ok, true);
  const one = validatePlacement(twoNeeded, [{ x: 1, y: 1 }]);
  assert.equal(one.ok, false);
  assert.equal(!one.ok && one.reason, 'incomplete');
  const outside = validatePlacement(twoNeeded, [{ x: 5, y: 5 }]);
  assert.equal(!outside.ok && outside.reason, 'outside');
  const inPillar = validatePlacement(pillarRoom, [{ x: 5, y: 5 }]);
  assert.equal(!inPillar.ok && inPillar.reason, 'outside');
  const onWall = validatePlacement(square, [{ x: 0.01, y: 5 }]);
  assert.equal(!onWall.ok && onWall.reason, 'outside');
  const junk = validatePlacement(square, [{ x: Number.NaN, y: 1 }]);
  assert.equal(!junk.ok && junk.reason, 'bad-input');
  const many = validatePlacement(square, Array.from({ length: 13 }, (_, i) => ({ x: 1 + i * 0.5, y: 5 })));
  assert.equal(!many.ok && many.reason, 'too-many');
});
