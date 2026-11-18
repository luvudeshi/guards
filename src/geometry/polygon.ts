import {
  EPS,
  type Pt,
  add,
  cross,
  dist2,
  dot,
  leftNormal,
  norm,
  orientSign,
  scale,
  sub,
} from './vec.ts';

/**
 * A gallery floor plan: one outer wall ring plus optional pillars (holes).
 * After `normalizeGallery`, the outer ring is counter-clockwise and holes are
 * clockwise, so the floor is always on the LEFT of every directed wall edge.
 */
export type Gallery = { outer: Pt[]; holes: Pt[][] };

export type Segment = { a: Pt; b: Pt };

/** Serialized form used in JSON (puzzle bank, API). */
export type GalleryJson = { outer: [number, number][]; holes?: [number, number][][] };

export const galleryFromJson = (j: GalleryJson): Gallery =>
  normalizeGallery({
    outer: j.outer.map(([x, y]) => ({ x, y })),
    holes: (j.holes ?? []).map((h) => h.map(([x, y]) => ({ x, y }))),
  });

export const galleryToJson = (g: Gallery): GalleryJson => ({
  outer: g.outer.map((p) => [p.x, p.y]),
  ...(g.holes.length ? { holes: g.holes.map((h) => h.map((p): [number, number] => [p.x, p.y])) } : {}),
});

/** Signed area (positive for counter-clockwise in a y-up frame). */
export function signedArea(ring: Pt[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Remove repeated and collinear vertices; they add nothing but degeneracies. */
export function simplifyRing(ring: Pt[]): Pt[] {
  let pts = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return !(Math.abs(p.x - q.x) < EPS && Math.abs(p.y - q.y) < EPS);
  });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]!;
      const cur = pts[i]!;
      const next = pts[(i + 1) % pts.length]!;
      if (orientSign(prev, cur, next) === 0) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

export function normalizeGallery(g: Gallery): Gallery {
  let outer = simplifyRing(g.outer);
  if (signedArea(outer) < 0) outer = [...outer].reverse();
  const holes = g.holes.map((h) => {
    const s = simplifyRing(h);
    return signedArea(s) > 0 ? [...s].reverse() : s;
  });
  return { outer, holes };
}

export const rings = (g: Gallery): Pt[][] => [g.outer, ...g.holes];

export function edges(g: Gallery): Segment[] {
  const out: Segment[] = [];
  for (const r of rings(g)) {
    for (let i = 0; i < r.length; i++) out.push({ a: r[i]!, b: r[(i + 1) % r.length]! });
  }
  return out;
}

export function vertices(g: Gallery): Pt[] {
  return rings(g).flat();
}

/** Floor area (outer area minus pillars). */
export function galleryArea(g: Gallery): number {
  return Math.abs(signedArea(g.outer)) - g.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
}

export function bbox(g: Gallery): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of g.outer) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** Even-odd point in ring. Points exactly on the boundary are unspecified; use distToBoundary. */
export function pointInRing(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

export function distPointSegment(p: Pt, s: Segment): number {
  const d = sub(s.b, s.a);
  const l2 = dot(d, d);
  if (l2 === 0) return Math.sqrt(dist2(p, s.a));
  const t = Math.max(0, Math.min(1, dot(sub(p, s.a), d) / l2));
  return Math.sqrt(dist2(p, add(s.a, scale(d, t))));
}

export function distToBoundary(p: Pt, g: Gallery): number {
  let m = Infinity;
  for (const e of edges(g)) m = Math.min(m, distPointSegment(p, e));
  return m;
}

/** True if p is on the floor and at least `margin` away from every wall. */
export function pointInGallery(p: Pt, g: Gallery, margin = 0): boolean {
  if (!pointInRing(p, g.outer)) return false;
  for (const h of g.holes) if (pointInRing(p, h)) return false;
  return margin <= 0 || distToBoundary(p, g) >= margin;
}

/** Segments cross at a single interior point of both (touching at endpoints does not count). */
export function segmentsProperlyIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orientSign(a, b, c);
  const o2 = orientSign(a, b, d);
  const o3 = orientSign(c, d, a);
  const o4 = orientSign(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** Point p lies on segment [a, b] (within tolerance). */
export function onSegment(p: Pt, a: Pt, b: Pt, eps = 1e-9): boolean {
  if (orientSign(a, b, p) !== 0) return false;
  return (
    p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps &&
    p.y >= Math.min(a.y, b.y) - eps && p.y <= Math.max(a.y, b.y) + eps
  );
}

/** Closed segments share at least one point. */
export function segmentsTouch(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  if (segmentsProperlyIntersect(a, b, c, d)) return true;
  return onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d);
}

/**
 * Validates a gallery: rings have ≥ 3 vertices, no zero-length edges, no
 * self-intersections, pillars strictly inside the outer wall and not touching
 * each other. Returns a list of problems (empty when valid).
 */
export function validateGallery(g: Gallery): string[] {
  const errs: string[] = [];
  const rs = rings(g);
  rs.forEach((r, i) => { if (r.length < 3) errs.push(`ring ${i} has < 3 vertices`); });
  if (errs.length) return errs;
  type E = { a: Pt; b: Pt; ring: number; idx: number; n: number };
  const es: E[] = [];
  rs.forEach((r, ri) => r.forEach((p, i) => es.push({ a: p, b: r[(i + 1) % r.length]!, ring: ri, idx: i, n: r.length })));
  for (const e of es) if (dist2(e.a, e.b) < EPS) errs.push(`zero-length edge in ring ${e.ring}`);
  for (let i = 0; i < es.length; i++) {
    for (let j = i + 1; j < es.length; j++) {
      const e = es[i]!;
      const f = es[j]!;
      const adjacent =
        e.ring === f.ring && ((e.idx + 1) % e.n === f.idx || (f.idx + 1) % f.n === e.idx);
      if (adjacent) {
        // Adjacent edges may only share their common endpoint (no fold-back overlap).
        const shared = (e.idx + 1) % e.n === f.idx ? e.b : f.b;
        const other1 = shared === e.b ? e.a : e.b;
        const other2 = shared === f.a ? f.b : f.a;
        if (orientSign(shared, other1, other2) === 0 && dot(sub(other1, shared), sub(other2, shared)) > 0) {
          errs.push(`ring ${e.ring} folds back on itself at vertex ${f.idx}`);
        }
        continue;
      }
      if (segmentsTouch(e.a, e.b, f.a, f.b)) errs.push(`edges intersect (ring ${e.ring}#${e.idx} × ring ${f.ring}#${f.idx})`);
    }
  }
  g.holes.forEach((h, i) => {
    if (!h.every((p) => pointInRing(p, g.outer))) errs.push(`pillar ${i} is not inside the outer wall`);
    g.holes.forEach((h2, j) => {
      if (i !== j && h.some((p) => pointInRing(p, h2))) errs.push(`pillar ${i} overlaps pillar ${j}`);
    });
  });
  return errs;
}

/** Vertex info with floor-facing directions. Requires a normalized gallery. */
export type VertexInfo = {
  p: Pt;
  reflex: boolean;
  /** Unit direction of the incoming edge (prev -> p). */
  inDir: Pt;
  /** Unit direction of the outgoing edge (p -> next). */
  outDir: Pt;
  /** Unit left normals (pointing into the floor) of the incoming and outgoing edges. */
  inN: Pt;
  outN: Pt;
};

export function vertexInfo(g: Gallery): VertexInfo[] {
  const out: VertexInfo[] = [];
  for (const r of rings(g)) {
    for (let i = 0; i < r.length; i++) {
      const prev = r[(i - 1 + r.length) % r.length]!;
      const p = r[i]!;
      const next = r[(i + 1) % r.length]!;
      const inDir = norm(sub(p, prev));
      const outDir = norm(sub(next, p));
      // Floor is on the left of every edge, so a right turn (cross < 0) is a reflex corner.
      out.push({ p, reflex: cross(inDir, outDir) < -EPS, inDir, outDir, inN: leftNormal(inDir), outN: leftNormal(outDir) });
    }
  }
  return out;
}
