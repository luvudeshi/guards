/** 2D point / vector. Gallery vertices are integers; camera positions are not. */
export type Pt = { x: number; y: number };

/** Tolerance for "is this zero" checks on cross products and parameters. */
export const EPS = 1e-9;

export const pt = (x: number, y: number): Pt => ({ x, y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const cross = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
export const len = (a: Pt): number => Math.hypot(a.x, a.y);
export const dist2 = (a: Pt, b: Pt): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export const norm = (a: Pt): Pt => {
  const l = len(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};

/** Left-hand normal (rotate +90° in a y-up frame). */
export const leftNormal = (a: Pt): Pt => ({ x: -a.y, y: a.x });

/** Twice the signed area of triangle (o, a, b). > 0 means a counter-clockwise turn. */
export const orient2 = (o: Pt, a: Pt, b: Pt): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Sign of orient2 with a scale-aware tolerance. Returns -1, 0 or 1. */
export const orientSign = (o: Pt, a: Pt, b: Pt, eps = EPS): -1 | 0 | 1 => {
  const v = orient2(o, a, b);
  const s = Math.max(1, Math.abs(a.x - o.x) + Math.abs(a.y - o.y)) *
    Math.max(1, Math.abs(b.x - o.x) + Math.abs(b.y - o.y));
  if (v > eps * s) return 1;
  if (v < -eps * s) return -1;
  return 0;
};

export const samePt = (a: Pt, b: Pt, eps = 1e-7): boolean =>
  Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
