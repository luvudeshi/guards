import {
  CAMERA_WALL_MARGIN,
  type Gallery,
  type Pt,
  type Samples,
  type Segment,
  type VisPoly,
  buildSamples,
  displayPercent,
  edges,
  galleryFromJson,
  pointInGallery,
  vertices,
  visContains,
  visibilityPolygon,
  visibleMask,
} from '../../geometry/index.ts';
import type { PuzzlePublic, XY } from '../../shared/api.ts';

export type Camera = { id: number; p: Pt; vp: VisPoly; mask: Uint8Array };

/**
 * Game board: cameras, their visibility polygons and incremental coverage.
 * Coverage is kept as a per-sample counter so adding/moving/removing one
 * camera only touches that camera's mask.
 */
export class Board {
  readonly gallery: Gallery;
  readonly samples: Samples;
  readonly segs: Segment[];
  readonly verts: Pt[];
  cameras: Camera[] = [];
  private counts: Uint16Array;
  private covered = 0;
  private nextId = 1;

  constructor(gallery: Gallery, samples?: Samples) {
    this.gallery = gallery;
    this.samples = samples ?? buildSamples(gallery);
    this.segs = edges(gallery);
    this.verts = vertices(gallery);
    this.counts = new Uint16Array(this.samples.count);
  }

  static fromPuzzle(p: Pick<PuzzlePublic, 'outer' | 'holes'>): Board {
    return new Board(galleryFromJson({ outer: p.outer, ...(p.holes ? { holes: p.holes } : {}) }));
  }

  canPlace(p: Pt): boolean {
    return pointInGallery(p, this.gallery, CAMERA_WALL_MARGIN);
  }

  visibility(p: Pt): VisPoly {
    return visibilityPolygon(this.gallery, p, this.segs, this.verts);
  }

  private apply(mask: Uint8Array, sign: 1 | -1) {
    const c = this.counts;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const before = c[i]!;
      c[i] = before + sign;
      if (sign === 1 && before === 0) this.covered++;
      else if (sign === -1 && before === 1) this.covered--;
    }
  }

  add(p: Pt): Camera {
    const vp = this.visibility(p);
    const mask = visibleMask(vp, this.samples);
    const cam = { id: this.nextId++, p, vp, mask };
    this.cameras.push(cam);
    this.apply(mask, 1);
    return cam;
  }

  /** Move camera: polygon updates immediately; coverage only when `recount`. */
  move(id: number, p: Pt, recount: boolean): void {
    const cam = this.cameras.find((c) => c.id === id);
    if (!cam) return;
    cam.p = p;
    cam.vp = this.visibility(p);
    if (recount) this.recount(cam);
  }

  recount(cam: Camera): void {
    this.apply(cam.mask, -1);
    cam.mask = visibleMask(cam.vp, this.samples, new Uint8Array(this.samples.count));
    this.apply(cam.mask, 1);
  }

  remove(id: number): void {
    const i = this.cameras.findIndex((c) => c.id === id);
    if (i < 0) return;
    this.apply(this.cameras[i]!.mask, -1);
    this.cameras.splice(i, 1);
  }

  clear(): void {
    this.cameras = [];
    this.counts.fill(0);
    this.covered = 0;
  }

  setCameras(ps: Pt[]): void {
    this.clear();
    for (const p of ps) this.add(p);
  }

  get coverage() {
    return { covered: this.covered, total: this.samples.count, percent: displayPercent({ covered: this.covered, total: this.samples.count }) };
  }

  get complete(): boolean {
    return this.covered === this.samples.count && this.samples.count > 0;
  }

  toXY(): XY[] {
    return this.cameras.map((c) => [Math.round(c.p.x * 1000) / 1000, Math.round(c.p.y * 1000) / 1000]);
  }

  /**
   * Hint: the dark sample that the fewest spots on the floor can see — the
   * "most hidden corner". Returns its location and a radius for the pulse.
   */
  hiddenDarkSpot(): { p: Pt; r: number } | null {
    const dark: number[] = [];
    for (let i = 0; i < this.samples.count; i++) if (this.counts[i] === 0) dark.push(i);
    if (!dark.length) return null;
    // Probe spots on a coarse grid.
    const { xs, ys } = this.samples;
    const probes: VisPoly[] = [];
    const step = Math.max(1, Math.floor(this.samples.gridCount / 140));
    for (let i = 0; i < this.samples.gridCount; i += step) {
      const p = { x: xs[i]!, y: ys[i]! };
      if (this.canPlace(p)) probes.push(this.visibility(p));
    }
    const pick = dark.length > 400 ? dark.filter((_, k) => k % Math.ceil(dark.length / 400) === 0) : dark;
    let best = pick[0]!;
    let bestSeen = Infinity;
    const q = { x: 0, y: 0 };
    for (const i of pick) {
      q.x = xs[i]!;
      q.y = ys[i]!;
      let seen = 0;
      for (const vp of probes) if (visContains(vp, q)) seen++;
      if (seen < bestSeen) { bestSeen = seen; best = i; }
    }
    // Radius: spread of dark samples near the chosen one.
    const p = { x: xs[best]!, y: ys[best]! };
    let r = 0.6;
    for (const i of dark) {
      const d = Math.hypot(xs[i]! - p.x, ys[i]! - p.y);
      if (d < 2.5) r = Math.max(r, d);
    }
    return { p, r: Math.min(r + 0.3, 2.5) };
  }

  /** Per-sample coverage counts (for rendering heatmaps / tests). */
  get sampleCounts(): Uint16Array {
    return this.counts;
  }
}
