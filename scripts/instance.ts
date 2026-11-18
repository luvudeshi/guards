import {
  CAMERA_WALL_MARGIN,
  type Gallery,
  type Pt,
  type Samples,
  bbox,
  buildSamples,
  edges,
  pointInGallery,
  vertexInfo,
  vertices,
  visibilityPolygon,
  visibleMask,
} from '../src/geometry/index.ts';
import { type Bits, type Instance, newBits, setBit } from './setcover.ts';

/**
 * Candidate camera spots: a half-unit grid offset by a quarter unit (so no
 * candidate sits exactly on the extension of an integer wall — the optimum the
 * solver finds always has a little slack a player can actually hit), plus spots
 * tucked just inside every reflex corner, where guards classically belong.
 */
export function candidateSpots(g: Gallery, spacing = 0.5): Pt[] {
  const { minX, minY, maxX, maxY } = bbox(g);
  const out: Pt[] = [];
  for (let y = minY + spacing / 2; y < maxY; y += spacing) {
    for (let x = minX + spacing / 2; x < maxX; x += spacing) {
      const p = { x, y };
      if (pointInGallery(p, g, CAMERA_WALL_MARGIN)) out.push(p);
    }
  }
  for (const v of vertexInfo(g)) {
    if (!v.reflex) continue;
    for (const d of [0.2, 0.35]) {
      const p = { x: v.p.x + (v.inN.x + v.outN.x) * d, y: v.p.y + (v.inN.y + v.outN.y) * d };
      if (pointInGallery(p, g, CAMERA_WALL_MARGIN)) out.push(p);
    }
  }
  return out;
}

export type BuiltInstance = { inst: Instance; spots: Pt[]; samples: Samples };

export function buildInstance(g: Gallery, samples: Samples = buildSamples(g), spots: Pt[] = candidateSpots(g)): BuiltInstance {
  const segs = edges(g);
  const verts = vertices(g);
  const mask = new Uint8Array(samples.count);
  const sets: Bits[] = spots.map((p) => {
    visibleMask(visibilityPolygon(g, p, segs, verts), samples, mask);
    const b = newBits(samples.count);
    for (let i = 0; i < samples.count; i++) if (mask[i]) setBit(b, i);
    return b;
  });
  return { inst: { nElems: samples.count, sets }, spots, samples };
}
