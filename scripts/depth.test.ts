import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSamples, galleryFromJson, normalizeGallery } from '../src/geometry/index.ts';
import { puzzleDepth } from './depth.ts';
import { buildInstance } from './instance.ts';
import { generate, rng } from './shapes.ts';

const instFor = (outer: [number, number][], holes: [number, number][][] = []) => {
  const g = normalizeGallery(galleryFromJson({ outer, holes }));
  return buildInstance(g, buildSamples(g, { target: 1500 }));
};

test('a convex room needs no thought: depth 0', () => {
  const { inst, spots } = instFor([[0, 0], [8, 0], [8, 6], [0, 6]]);
  assert.equal(puzzleDepth(inst, spots, 1, rng(1), 20).depth, 0);
});

test('an L-shaped room is solved by dragging one camera into the corner', () => {
  const { inst, spots } = instFor([[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]]);
  assert.ok(puzzleDepth(inst, spots, 1, rng(2), 20).depth <= 0.2);
});

test('depth is a share between 0 and 1 and deterministic for a seed', () => {
  const { inst, spots } = instFor([[0, 0], [10, 0], [10, 10], [0, 10]], [[[3, 3], [7, 3], [7, 4], [3, 4]], [[3, 6], [7, 6], [7, 7], [3, 7]]]);
  const a = puzzleDepth(inst, spots, 2, rng(3), 20);
  const b = puzzleDepth(inst, spots, 2, rng(3), 20);
  assert.deepEqual(a, b);
  assert.ok(a.depth >= 0 && a.depth <= 1);
});

test('new families produce valid galleries', () => {
  const r = rng(5);
  for (const f of ['suites', 'partitions', 'hshape', 'atrium', 'terrace', 'suitesXL', 'partitionsXL'] as const) {
    let ok = 0;
    for (let i = 0; i < 30; i++) if (generate(f, r)) ok++;
    assert.ok(ok >= 20, `${f}: only ${ok}/30 valid`);
  }
});
