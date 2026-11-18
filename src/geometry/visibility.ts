import { type Gallery, type Segment, edges, pointInGallery, segmentsProperlyIntersect, vertices } from './polygon.ts';
import { type Pt, cross, orient2, samePt, sub } from './vec.ts';

/**
 * Visibility polygon of a camera: the region it sees, as a star-shaped polygon
 * around `origin`. `pts[i]` sits at polar angle `angles[i]` (sorted ascending in
 * (-π, π]). Between two consecutive points the boundary is a straight segment,
 * so every wedge (origin, pts[i], pts[i+1]) is an exact visible triangle.
 */
export type VisPoly = { origin: Pt; pts: Pt[]; angles: number[] };

/** Angular offset for the two "grazing" rays cast beside every vertex. */
export const RAY_EPS = 1e-7;
const PARAM_EPS = 1e-10;

/** Distance along the ray (unit-free, in multiples of |dir|) to the nearest wall, or Infinity. */
function castRay(o: Pt, dir: Pt, segs: Segment[]): number {
  let best = Infinity;
  for (const s of segs) {
    const e = sub(s.b, s.a);
    const denom = cross(dir, e);
    // Parallel (or collinear) walls never stop a ray on their own: the walls
    // meeting their endpoints do, which keeps grazing rays consistent.
    if (Math.abs(denom) < 1e-14) continue;
    const ao = sub(s.a, o);
    const t = cross(ao, e) / denom;
    if (t <= PARAM_EPS || t >= best) continue;
    const u = cross(ao, dir) / denom;
    if (u < -PARAM_EPS || u > 1 + PARAM_EPS) continue;
    best = t;
  }
  return best;
}

/**
 * Angular sweep: for every wall vertex cast three rays (exactly at it and
 * ±RAY_EPS beside it), keep the nearest wall hit, then sort by angle. The
 * ±ε rays slip past reflex corners to light the wall behind them; the exact ray
 * pins the corner itself.
 *
 * `segs` / `verts` can be passed in to avoid recomputing them per frame.
 * The origin must be strictly inside the floor.
 */
export function visibilityPolygon(
  g: Gallery,
  origin: Pt,
  segs: Segment[] = edges(g),
  verts: Pt[] = vertices(g),
): VisPoly {
  const hits: { a: number; p: Pt }[] = [];
  for (const v of verts) {
    const base = Math.atan2(v.y - origin.y, v.x - origin.x);
    for (const da of [-RAY_EPS, 0, RAY_EPS]) {
      let a = base + da;
      if (a > Math.PI) a -= 2 * Math.PI;
      if (a <= -Math.PI) a += 2 * Math.PI;
      const dir = { x: Math.cos(a), y: Math.sin(a) };
      const t = castRay(origin, dir, segs);
      if (!Number.isFinite(t)) continue; // origin outside the floor; ignore stray ray
      hits.push({ a, p: { x: origin.x + dir.x * t, y: origin.y + dir.y * t } });
    }
  }
  hits.sort((h1, h2) => h1.a - h2.a);
  const pts: Pt[] = [];
  const angles: number[] = [];
  for (const h of hits) {
    const last = pts[pts.length - 1];
    if (last && samePt(last, h.p, 1e-9)) continue;
    pts.push(h.p);
    angles.push(h.a);
  }
  if (pts.length > 1 && samePt(pts[0]!, pts[pts.length - 1]!, 1e-9)) {
    pts.pop();
    angles.pop();
  }
  return { origin, pts, angles };
}

/**
 * Is sample `s` inside the (star-shaped) visibility polygon? Binary search the
 * wedge by angle, then a single orientation test against that wedge's far edge.
 * `tol` is in world units: points within `tol` outside the edge still count.
 */
export function visContains(vp: VisPoly, s: Pt, tol = 1e-7): boolean {
  const { origin: o, pts, angles } = vp;
  const n = pts.length;
  if (n < 3) return false;
  const dx = s.x - o.x;
  const dy = s.y - o.y;
  if (dx * dx + dy * dy < 1e-18) return true;
  const a = Math.atan2(dy, dx);
  // Find i with angles[i] <= a < angles[i+1] (cyclically).
  let lo = 0;
  let hi = n - 1;
  let i: number;
  if (a < angles[0]! || a >= angles[n - 1]!) {
    i = n - 1;
  } else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (angles[mid]! <= a) lo = mid;
      else hi = mid;
    }
    i = lo;
  }
  const p = pts[i]!;
  const q = pts[(i + 1) % n]!;
  // s must be on the origin's side of edge p->q (wedges are CCW: origin, p, q).
  const ex = q.x - p.x;
  const ey = q.y - p.y;
  const el = Math.hypot(ex, ey);
  if (el < 1e-12) {
    // Degenerate wedge: compare distance along the ray.
    return Math.hypot(dx, dy) <= Math.hypot(p.x - o.x, p.y - o.y) + tol;
  }
  const side = orient2(p, q, s) / el; // signed distance, > 0 = left of p->q = origin side
  return side >= -tol;
}

/**
 * Reference line-of-sight test, independent of the sweep: the segment o→s must
 * not cross any wall, and must stay on the floor (checked at several points so
 * a segment slipping through a vertex into a wall is caught). Slower; used to
 * cross-check the sweep in tests and as a belt-and-braces server check.
 */
export function lineOfSight(g: Gallery, o: Pt, s: Pt, segs: Segment[] = edges(g)): boolean {
  for (const e of segs) if (segmentsProperlyIntersect(o, s, e.a, e.b)) return false;
  const steps = 24;
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    const m = { x: o.x + (s.x - o.x) * t, y: o.y + (s.y - o.y) * t };
    if (!pointInGallery(m, g)) {
      // Allow points sitting exactly on a wall (grazing along it).
      let onWall = false;
      for (const e of segs) {
        if (Math.abs(orient2(e.a, e.b, m)) < 1e-9 &&
          m.x >= Math.min(e.a.x, e.b.x) - 1e-9 && m.x <= Math.max(e.a.x, e.b.x) + 1e-9 &&
          m.y >= Math.min(e.a.y, e.b.y) - 1e-9 && m.y <= Math.max(e.a.y, e.b.y) + 1e-9) { onWall = true; break; }
      }
      if (!onWall) return false;
    }
  }
  return true;
}

/** Area of a visibility polygon (fan of triangles from origin). */
export function visArea(vp: VisPoly): number {
  let s = 0;
  const n = vp.pts.length;
  for (let i = 0; i < n; i++) s += orient2(vp.origin, vp.pts[i]!, vp.pts[(i + 1) % n]!);
  return s / 2;
}
