import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from './store.ts';
import { getLeaderboards, getStats, getStreak, finish, lockIn, markHint, markStarted } from './game.ts';
import { type PuzzleRecord, bankSize, getPuzzle } from './bank.ts';
import type { XY } from '../../shared/api.ts';

// A hand-made U-shaped gallery: par 2 (one camera per arm).
const U: PuzzleRecord = {
  n: 5,
  date: '2026-11-20',
  difficulty: 'Hard',
  family: 'test',
  par: 2,
  outer: [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]],
  optimal: [[1, 1], [9, 1]],
  metrics: {},
};
const two: XY[] = [[1, 1], [9, 1]];
const three: XY[] = [[1, 1], [9, 1], [5, 1]];
const four: XY[] = [[1, 1], [9, 1], [5, 1], [1, 5]];

const base = (store: MemoryStore, over: Partial<Parameters<typeof lockIn>[0]> = {}) => ({
  store, puzzle: U, uid: 't2_alice', username: 'alice', cameras: two, hintUsed: false,
  now: Date.UTC(2026, 10, 20, 0, 5), todayN: 5, openedAt: Date.UTC(2026, 10, 20), ...over,
});

test('rejects incomplete, outside and malformed placements without using an attempt', async () => {
  const store = new MemoryStore();
  const r1 = await lockIn(base(store, { cameras: [[1, 1]] }));
  assert.equal(r1.ok, false);
  assert.equal(!r1.ok && r1.reason, 'incomplete');
  const r2 = await lockIn(base(store, { cameras: [[5, 5], [1, 1]] }));
  assert.equal(!r2.ok && r2.reason, 'outside');
  const r3 = await lockIn(base(store, { cameras: [['x', 1]] as unknown as XY[] }));
  assert.equal(!r3.ok && r3.reason, 'bad-input');
  const ok = await lockIn(base(store));
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.day.attempts.length, 1);
});

test('enforces 3 lock-ins and tracks best + histogram', async () => {
  const store = new MemoryStore();
  await markStarted(store, 5, 't2_alice', 0);
  await markStarted(store, 5, 't2_alice', 1); // counted once
  const a = await lockIn(base(store, { cameras: four }));
  assert.ok(a.ok && a.attempt.medal === 'silver');
  const b = await lockIn(base(store, { cameras: three }));
  assert.ok(b.ok && b.attempt.medal === 'gold' && b.day.best === 3);
  const c = await lockIn(base(store, { cameras: two }));
  assert.ok(c.ok && c.attempt.medal === 'diamond' && c.day.best === 2 && c.day.medal === 'diamond');
  const d = await lockIn(base(store, { cameras: two }));
  assert.equal(!d.ok && d.reason, 'no-attempts');
  const stats = await getStats(store, 5);
  assert.deepEqual(stats.histogram, { '2': 1 });
  assert.equal(stats.solved, 1);
  assert.equal(stats.players, 1);
});

test('streak extends on consecutive days and resets after a gap', async () => {
  const store = new MemoryStore();
  const day = (n: number) => ({ ...U, n });
  for (const n of [5, 6, 7]) {
    const r = await lockIn(base(store, { puzzle: day(n), todayN: n }));
    assert.ok(r.ok && r.streakExtended);
  }
  assert.deepEqual(await getStreak(store, 't2_alice', 7), { current: 3, best: 3 });
  assert.deepEqual(await getStreak(store, 't2_alice', 8), { current: 3, best: 3 }, 'still alive the next day');
  assert.deepEqual(await getStreak(store, 't2_alice', 9), { current: 0, best: 3 }, 'broken after a missed day');
  const r = await lockIn(base(store, { puzzle: day(9), todayN: 9 }));
  assert.ok(r.ok && r.streak.current === 1);
  // Solving an old puzzle does not touch the streak.
  const old = await lockIn(base(store, { puzzle: day(2), todayN: 9 }));
  assert.ok(old.ok && !old.streakExtended && old.streak.current === 1);
});

test('hint caps the medal at gold; leaderboards record diamonds', async () => {
  const store = new MemoryStore();
  await markHint(store, 5, 't2_bob');
  const r = await lockIn(base(store, { uid: 't2_bob', username: 'bob' }));
  assert.ok(r.ok && r.attempt.medal === 'gold');
  await lockIn(base(store));
  const lb = await getLeaderboards(store, 5, 'alice');
  assert.deepEqual(lb.diamonds, [{ name: 'alice', value: 1 }]);
  assert.equal(lb.earliestPar[0]!.name, 'alice');
  assert.equal(lb.earliestPar[0]!.value, 5 * 60_000);
  assert.deepEqual(lb.me, { earliestPar: 1, diamonds: 1 });
});

test('finish reveals the optimum and blocks further lock-ins', async () => {
  const store = new MemoryStore();
  const rev = await finish(store, U, 't2_alice', 'alice');
  assert.deepEqual(rev.optimal, U.optimal);
  const r = await lockIn(base(store));
  assert.equal(r.ok, false);
});

test('logged-out players validate but nothing is saved', async () => {
  const store = new MemoryStore();
  const r = await lockIn(base(store, { uid: null, username: null }));
  assert.ok(r.ok && !r.saved);
  assert.deepEqual((await getStats(store, 5)).histogram, {});
});

test('bank: puzzle numbers map onto the bank and its optimal placements validate', async () => {
  const { validatePlacement, galleryFromJson } = await import('../../geometry/index.ts');
  assert.ok(bankSize() >= 60, 'at least 60 puzzles');
  for (let n = 1; n <= bankSize(); n++) {
    const p = getPuzzle(n)!;
    assert.equal(p.n, n);
    const g = galleryFromJson({ outer: p.outer, ...(p.holes ? { holes: p.holes } : {}) });
    const v = validatePlacement(g, p.optimal.map(([x, y]) => ({ x, y })));
    assert.equal(v.ok, true, `puzzle #${n} optimal placement must validate`);
    assert.equal(p.optimal.length, p.par);
  }
  const wrapped = getPuzzle(bankSize() + 1)!;
  assert.equal(wrapped.n, bankSize() + 1);
  assert.deepEqual(wrapped.outer, getPuzzle(1)!.outer);
});
