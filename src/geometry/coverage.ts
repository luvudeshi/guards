import {
  type Gallery,
  bbox,
  edges,
  galleryArea,
  pointInGallery,
  vertexInfo,
  vertices,
} from './polygon.ts';
import { type Pt, add, scale } from './vec.ts';
import { type VisPoly, visContains, visibilityPolygon } from './visibility.ts';

/**
 * The floor is judged by a fixed set of sample points. "100% lit" means every
 * sample is visible to at least one camera.
 *
 * - A regular grid at cell centres, shifted by an irrational-ish offset so that
 *   samples never line up exactly with integer wall vertices.
 * - Corner samples just inside EVERY vertex (along the floor bisector), and for
 *   reflex vertices two extra samples tucked "around the corner" along each wall.
 *   These make sure tiny nooks can't slip between grid points.
 */
export type Samples = {
  xs: Float64Array;
  ys: Float64Array;
  count: number;
  /** Number of grid samples; samples [gridCount, count) are corner samples. */
  gridCount: number;
  cell: number;
};

export type SampleOptions = { target?: number; cornerInset?: number };

const GRID_JITTER_X = 0.4142135; // √2 − 1
const GRID_JITTER_Y = 0.7320508; // √3 − 1

export function buildSamples(g: Gallery, opts: SampleOptions = {}): Samples {
  const target = opts.target ?? 6000;
  const inset = opts.cornerInset ?? 0.08;
  const area = galleryArea(g);
  const cell = Math.sqrt(area / target);
  const { minX, minY, maxX, maxY } = bbox(g);
  const xs: number[] = [];
  const ys: number[] = [];
  const margin = Math.min(0.02, cell * 0.1);
  for (let y = minY + cell * GRID_JITTER_Y; y < maxY; y += cell) {
    for (let x = minX + cell * GRID_JITTER_X; x < maxX; x += cell) {
      if (pointInGallery({ x, y }, g, margin)) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  const gridCount = xs.length;
  const pushIf = (p: Pt) => {
    if (pointInGallery(p, g, inset * 0.5)) {
      xs.push(p.x);
      ys.push(p.y);
    }
  };
  for (const v of vertexInfo(g)) {
    // Just inside the corner, along the floor-side bisector.
    pushIf(add(v.p, scale(add(v.inN, v.outN), inset)));
    if (v.reflex) {
      // Around the corner: continue each wall a little past the vertex.
      pushIf(add(add(v.p, scale(v.inN, inset)), scale(v.inDir, inset)));
      pushIf(add(add(v.p, scale(v.outN, inset)), scale(v.outDir, -inset)));
    }
  }
  return { xs: Float64Array.from(xs), ys: Float64Array.from(ys), count: xs.length, gridCount, cell };
}

/** Bitmask (one byte per sample) of samples a camera sees. */
export function visibleMask(vp: VisPoly, s: Samples, out?: Uint8Array): Uint8Array {
  const m = out ?? new Uint8Array(s.count);
  const p = { x: 0, y: 0 };
  for (let i = 0; i < s.count; i++) {
    p.x = s.xs[i]!;
    p.y = s.ys[i]!;
    m[i] = visContains(vp, p) ? 1 : 0;
  }
  return m;
}

export type CoverageReport = {
  covered: number;
  total: number;
  /** 0..1. Exactly 1 only when every sample is lit. */
  fraction: number;
  /** Per-sample number of cameras that see it. */
  counts: Uint8Array;
};

export function coverageFromMasks(masks: Uint8Array[], s: Samples): CoverageReport {
  const counts = new Uint8Array(s.count);
  for (const m of masks) for (let i = 0; i < s.count; i++) counts[i] = counts[i]! + m[i]!;
  let covered = 0;
  for (let i = 0; i < s.count; i++) if (counts[i]! > 0) covered++;
  return { covered, total: s.count, fraction: s.count ? covered / s.count : 0, counts };
}

/** Rounds coverage for display without ever showing 100% for an incomplete cover. */
export function displayPercent(r: Pick<CoverageReport, 'covered' | 'total'>): number {
  if (r.covered >= r.total) return 100;
  return Math.min(99, Math.floor((r.covered / r.total) * 100));
}

/** Minimum distance a camera must keep from walls. */
export const CAMERA_WALL_MARGIN = 0.12;
export const MAX_CAMERAS = 12;

export type Validation =
  | { ok: true; cameras: number; report: CoverageReport }
  | { ok: false; reason: 'bad-input' | 'too-many' | 'outside' | 'incomplete'; detail: string; report?: CoverageReport };

/**
 * Authoritative check used by the server: every camera must be on the floor
 * (away from walls) and together they must light every sample.
 */
export function validatePlacement(g: Gallery, cams: Pt[], s: Samples = buildSamples(g)): Validation {
  if (!Array.isArray(cams) || cams.some((c) => !Number.isFinite(c?.x) || !Number.isFinite(c?.y))) {
    return { ok: false, reason: 'bad-input', detail: 'cameras must be finite points' };
  }
  if (cams.length === 0) return { ok: false, reason: 'bad-input', detail: 'no cameras' };
  if (cams.length > MAX_CAMERAS) return { ok: false, reason: 'too-many', detail: `max ${MAX_CAMERAS} cameras` };
  const bad = cams.findIndex((c) => !pointInGallery(c, g, CAMERA_WALL_MARGIN * 0.5));
  if (bad >= 0) return { ok: false, reason: 'outside', detail: `camera ${bad + 1} is not on the floor` };
  const segs = edges(g);
  const verts = vertices(g);
  const masks = cams.map((c) => visibleMask(visibilityPolygon(g, c, segs, verts), s));
  const report = coverageFromMasks(masks, s);
  if (report.covered < report.total) {
    return { ok: false, reason: 'incomplete', detail: `${report.total - report.covered} dark samples`, report };
  }
  return { ok: true, cameras: cams.length, report };
}
