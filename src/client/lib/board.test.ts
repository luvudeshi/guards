import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board } from './board.ts';

const U = { outer: [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]] as [number, number][] };

test('incremental coverage matches a full recount through add / move / remove', () => {
  const b = Board.fromPuzzle(U);
  const a = b.add({ x: 1, y: 1 });
  assert.ok(!b.complete);
  const c = b.add({ x: 5, y: 1 });
  b.move(c.id, { x: 9, y: 1 }, true);
  assert.ok(b.complete, 'one camera per arm lights the U');
  b.remove(a.id);
  assert.ok(!b.complete);
  const fresh = Board.fromPuzzle(U);
  fresh.add({ x: 9, y: 1 });
  assert.equal(b.coverage.covered, fresh.coverage.covered);
});

test('drag without recount keeps coverage until the recount', () => {
  const b = Board.fromPuzzle(U);
  const cam = b.add({ x: 1, y: 1 });
  const before = b.coverage.covered;
  b.move(cam.id, { x: 1, y: 9 }, false);
  assert.equal(b.coverage.covered, before);
  b.recount(b.cameras[0]!);
  assert.notEqual(b.coverage.covered, before);
});

test('hint points at the dark arm', () => {
  const b = Board.fromPuzzle(U);
  b.add({ x: 1, y: 5 }); // lights the left arm and the base, the right arm top stays dark
  const h = b.hiddenDarkSpot();
  assert.ok(h);
  assert.ok(h.p.x > 8, `hint should be in the right arm, got ${JSON.stringify(h.p)}`);
  b.add({ x: 9, y: 5 });
  b.add({ x: 5, y: 1 });
  assert.equal(b.hiddenDarkSpot(), null, 'no hint once everything is lit');
});

test('cameras cannot be placed in walls or pillars', () => {
  const b = Board.fromPuzzle({ outer: [[0, 0], [6, 0], [6, 6], [0, 6]], holes: [[[2, 2], [4, 2], [4, 4], [2, 4]]] });
  assert.equal(b.canPlace({ x: 3, y: 3 }), false);
  assert.equal(b.canPlace({ x: 0.05, y: 3 }), false);
  assert.equal(b.canPlace({ x: 1, y: 1 }), true);
});
