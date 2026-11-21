import { type Gallery, type Pt, normalizeGallery, signedArea, validateGallery } from '../src/geometry/index.ts';

/** Small seeded PRNG (mulberry32) so the bank is reproducible. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    chance: (p: number) => next() < p,
  };
}
export type Rng = ReturnType<typeof rng>;

/** Occupancy grid; cell (x, y) covers [x, x+1] × [y, y+1]. y grows downward on screen. */
export class Grid {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Uint8Array(w * h);
  }
  get(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.cells[y * this.w + x]! : 0;
  }
  set(x: number, y: number, v = 1) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.cells[y * this.w + x] = v;
  }
  rect(x: number, y: number, w: number, h: number, v = 1) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, v);
  }
  count() {
    return this.cells.reduce((s, v) => s + v, 0);
  }
}

/** Floor cells must be one 4-connected region. */
function connected(g: Grid): boolean {
  const total = g.count();
  if (!total) return false;
  const start = g.cells.indexOf(1);
  const seen = new Uint8Array(g.w * g.h);
  const stack = [start];
  seen[start] = 1;
  let n = 0;
  while (stack.length) {
    const c = stack.pop()!;
    n++;
    const x = c % g.w, y = (c / g.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (g.get(nx, ny) && !seen[ny * g.w + nx]) { seen[ny * g.w + nx] = 1; stack.push(ny * g.w + nx); }
    }
  }
  return n === total;
}

/** Two cells touching only at a corner would make walls touch: reject. */
function hasPinch(g: Grid): boolean {
  for (let y = -1; y < g.h; y++) {
    for (let x = -1; x < g.w; x++) {
      const a = g.get(x, y), b = g.get(x + 1, y), c = g.get(x, y + 1), d = g.get(x + 1, y + 1);
      if ((a && d && !b && !c) || (b && c && !a && !d)) return true;
    }
  }
  return false;
}

/**
 * Trace grid boundary into rings. Each floor cell side facing a non-floor cell
 * becomes a directed edge with the floor on its left (in a y-up frame we flip y
 * at the end, so here we just produce consistent loops and let
 * normalizeGallery orient them).
 */
export function traceGrid(g: Grid): Gallery | null {
  if (!connected(g) || hasPinch(g)) return null;
  const key = (x: number, y: number) => `${x},${y}`;
  const next = new Map<string, Pt>();
  const addEdge = (ax: number, ay: number, bx: number, by: number) => next.set(key(ax, ay), { x: bx, y: by });
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (!g.get(x, y)) continue;
      // Walk each cell CCW in (x right, y down) coordinates => consistent orientation.
      if (!g.get(x, y - 1)) addEdge(x + 1, y, x, y);
      if (!g.get(x - 1, y)) addEdge(x, y, x, y + 1);
      if (!g.get(x, y + 1)) addEdge(x, y + 1, x + 1, y + 1);
      if (!g.get(x + 1, y)) addEdge(x + 1, y + 1, x + 1, y);
    }
  }
  const loops: Pt[][] = [];
  const used = new Set<string>();
  for (const [k] of next) {
    if (used.has(k)) continue;
    const loop: Pt[] = [];
    let cur = k;
    while (!used.has(cur)) {
      used.add(cur);
      const [x, y] = cur.split(',').map(Number) as [number, number];
      loop.push({ x, y });
      const n = next.get(cur);
      if (!n) return null;
      cur = key(n.x, n.y);
    }
    loops.push(loop);
  }
  // Largest |area| loop is the outer wall; others are pillars.
  loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
  const gal = normalizeGallery({ outer: loops[0]!, holes: loops.slice(1) });
  return validateGallery(gal).length ? null : gal;
}

/** Cut 45° chamfers (size 1) into some convex outer corners. Keeps integer coordinates. */
export function chamfer(gal: Gallery, r: Rng, prob: number): Gallery {
  const out: Pt[] = [];
  const n = gal.outer.length;
  for (let i = 0; i < n; i++) {
    const prev = gal.outer[(i - 1 + n) % n]!;
    const p = gal.outer[i]!;
    const next = gal.outer[(i + 1) % n]!;
    const inLen = Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
    const outLen = Math.abs(next.x - p.x) + Math.abs(next.y - p.y);
    const convex = (p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x) > 0;
    if (convex && inLen >= 3 && outLen >= 3 && r.chance(prob)) {
      const dIn = { x: Math.sign(p.x - prev.x), y: Math.sign(p.y - prev.y) };
      const dOut = { x: Math.sign(next.x - p.x), y: Math.sign(next.y - p.y) };
      out.push({ x: p.x - dIn.x, y: p.y - dIn.y }, { x: p.x + dOut.x, y: p.y + dOut.y });
    } else {
      out.push(p);
    }
  }
  const g2 = normalizeGallery({ outer: out, holes: gal.holes });
  return validateGallery(g2).length ? gal : g2;
}

// ---------------------------------------------------------------- families

export type Family =
  | 'rooms' | 'lshape' | 'ushape' | 'comb' | 'spiral' | 'alcoves' | 'pillars'
  | 'cross' | 'castle' | 'zigzag' | 'ring' | 'wings' | 'pillarsXL' | 'alcovesXL' | 'roomsXL'
  | 'suites' | 'partitions' | 'hshape' | 'atrium' | 'terrace' | 'suitesXL' | 'partitionsXL';

function rooms(r: Rng): Grid {
  const W = r.int(10, 14), H = r.int(11, 15);
  const g = new Grid(W, H);
  const n = r.int(3, 5);
  const centers: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const w = r.int(3, 5), h = r.int(3, 5);
    const x = r.int(0, W - w), y = r.int(0, H - h);
    g.rect(x, y, w, h);
    centers.push([x + (w >> 1), y + (h >> 1)]);
  }
  for (let i = 1; i < centers.length; i++) {
    const [ax, ay] = centers[i - 1]!;
    const [bx, by] = centers[i]!;
    const cw = r.int(1, 2);
    g.rect(Math.min(ax, bx), ay, Math.abs(bx - ax) + 1, cw);
    g.rect(bx, Math.min(ay, by), cw, Math.abs(by - ay) + 1);
  }
  return g;
}

function lshape(r: Rng): Grid {
  const W = r.int(9, 13), H = r.int(10, 14);
  const g = new Grid(W, H);
  const a = r.int(2, 4), b = r.int(2, 4);
  g.rect(0, 0, a, H);
  g.rect(0, H - b, W, b);
  // A couple of notches to make it less trivial.
  for (let i = 0; i < r.int(1, 3); i++) {
    const side = r.pick(['top', 'right', 'inner'] as const);
    if (side === 'top') g.rect(a, r.int(1, H - b - 3), r.int(1, 3), r.int(1, 2));
    else if (side === 'right') g.rect(r.int(a + 1, W - 3), H - b - r.int(1, 2), r.int(1, 2), 2);
    else g.rect(a, r.int(2, H - b - 2), 1, 1, 0);
  }
  return g;
}

function ushape(r: Rng): Grid {
  const W = r.int(10, 14), H = r.int(10, 14);
  const g = new Grid(W, H);
  const a = r.int(2, 3), b = r.int(2, 3), c = r.int(2, 4);
  g.rect(0, 0, a, H);
  g.rect(W - b, 0, b, H);
  g.rect(0, H - c, W, c);
  if (r.chance(0.6)) { const py = r.int(2, H - c - 3); g.rect(r.int(a + 1, W - b - 3), py, 2, H - c - py); } // peninsula from the base
  if (r.chance(0.5)) g.rect(a, r.int(0, 3), r.int(1, 2), 2); // bump
  return g;
}

function comb(r: Rng): Grid {
  const teeth = r.int(3, 6);
  const tw = r.int(1, 2), gap = r.int(1, 2);
  const W = teeth * tw + (teeth - 1) * gap;
  const H = r.int(9, 13);
  const spine = r.int(2, 3);
  const g = new Grid(W + 2, H);
  g.rect(1, H - spine, W, spine);
  for (let t = 0; t < teeth; t++) {
    const len = r.int(3, H - spine);
    g.rect(1 + t * (tw + gap), H - spine - len, tw, len);
  }
  if (r.chance(0.5)) g.rect(0, H - spine - r.int(1, 2), 1, r.int(1, 2)); // side nook
  return g;
}

function spiral(r: Rng): Grid {
  // Start full, then draw a 1-cell-thick wall spiralling inward from the outer
  // wall (a turtle walk). Corridors between the wall's arms are `cw` wide.
  const S = r.int(10, 13);
  const cw = r.int(1, 2);
  const g = new Grid(S, S);
  g.rect(0, 0, S, S);
  let x = 0, y = cw;
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
  const lens = [S - cw - 1, S - 1 - 2 * cw, S - 1 - 2 * cw];
  while (lens.length < 12) lens.push(lens[lens.length - 1]! - (lens.length % 2 === 1 ? cw + 1 : 0));
  const turns = r.int(3, 7);
  g.set(x, y, 0);
  for (let t = 0; t < turns; t++) {
    const n = lens[t]!;
    if (n < 2) break;
    const [dx, dy] = dirs[t % 4]!;
    for (let k = 0; k < n; k++) { x += dx; y += dy; g.set(x, y, 0); }
  }
  return g;
}

function alcoves(r: Rng): Grid {
  const W = r.int(10, 14), H = r.int(11, 15);
  const g = new Grid(W, H);
  const m = 2;
  g.rect(m, m, W - 2 * m, H - 2 * m);
  const n = r.int(4, 8);
  for (let i = 0; i < n; i++) {
    const side = r.int(0, 3);
    const w = r.int(1, 3), d = r.int(1, 2);
    if (side === 0) g.rect(r.int(m, W - m - w), m - d, w, d);
    if (side === 1) g.rect(r.int(m, W - m - w), H - m, w, d);
    if (side === 2) g.rect(m - d, r.int(m, H - m - w), d, w);
    if (side === 3) g.rect(W - m, r.int(m, H - m - w), d, w);
  }
  if (r.chance(0.5)) g.rect(r.int(m + 2, W - m - 4), r.int(m + 2, H - m - 4), r.int(1, 2), r.int(1, 2), 0); // pillar
  return g;
}

function pillars(r: Rng): Grid {
  const W = r.int(10, 14), H = r.int(10, 14);
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const n = r.int(2, 5);
  for (let i = 0; i < n; i++) {
    const w = r.int(1, 3), h = r.int(1, 3);
    g.rect(r.int(2, W - w - 2), r.int(2, H - h - 2), w, h, 0);
  }
  if (r.chance(0.5)) g.rect(r.int(0, W - 3), 0, r.int(2, 3), r.int(1, 2), 0); // bite out of the wall
  if (r.chance(0.5)) g.rect(0, r.int(2, H - 4), r.int(1, 3), r.int(1, 2), 0);
  return g;
}

function cross(r: Rng): Grid {
  const S = r.int(11, 15);
  const g = new Grid(S, S);
  const a = r.int(3, 5);
  const o = (S - a) >> 1;
  g.rect(o, 0, a, S);
  g.rect(0, o, S, a);
  if (r.chance(0.7)) g.rect(o + (a >> 1), o + (a >> 1), 1, 1, 0); // central pillar
  for (let i = 0; i < r.int(0, 3); i++) g.rect(r.pick([o - 1, o + a]), r.int(1, S - 2), 1, 1); // ear
  return g;
}

function castle(r: Rng): Grid {
  const S = r.int(11, 14);
  const g = new Grid(S, S);
  const t = r.int(3, 4);
  g.rect(1, 1, S - 2, S - 2);
  for (const [x, y] of [[0, 0], [S - t, 0], [0, S - t], [S - t, S - t]] as const) g.rect(x, y, t, t);
  // gatehouse notch + courtyard pillar
  g.rect((S >> 1) - 1, 1, 2, 1, 0);
  if (r.chance(0.7)) g.rect((S >> 1) - 1, (S >> 1) - 1, 2, 2, 0);
  return g;
}

function zigzag(r: Rng): Grid {
  const steps = r.int(4, 6);
  const sw = r.int(2, 3), sh = r.int(2, 3);
  const W = steps * (sw - 1) + 2, H = steps * (sh - 1) + 2;
  const g = new Grid(W + 1, H + 1);
  for (let i = 0; i < steps; i++) g.rect(i * (sw - 1), i * (sh - 1), sw + 1, sh + 1);
  if (r.chance(0.5)) g.rect(0, sh + 1, 2, r.int(2, 4)); // tail hanging off the first step
  return g;
}

function ring(r: Rng): Grid {
  const W = r.int(11, 14), H = r.int(11, 14);
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const cw = r.int(2, 3);
  g.rect(cw, cw, W - 2 * cw, H - 2 * cw, 0); // giant pillar = donut
  if (r.chance(0.6)) g.rect(cw, cw + r.int(1, 3), r.int(1, 2), 2); // something growing off the pillar
  return g;
}

function wings(r: Rng): Grid {
  const W = r.int(12, 15), H = r.int(12, 15);
  const g = new Grid(W, H);
  const hall = r.int(2, 3);
  const hx = (W - hall) >> 1;
  g.rect(hx, 0, hall, H);
  let y = 1;
  while (y < H - 2) {
    const h = r.int(2, 3);
    if (r.chance(0.7)) g.rect(0, y, hx, h);
    if (r.chance(0.7)) g.rect(hx + hall, y, W - hx - hall, h);
    y += h + r.int(1, 2);
  }
  return g;
}

/** Big pillar hall: many overlapping sight lines, the usual source of par-5 days. */
function pillarsXL(r: Rng): Grid {
  const W = r.int(13, 16), H = r.int(14, 17);
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const n = r.int(5, 8);
  for (let i = 0; i < n; i++) {
    const w = r.int(1, 3), h = r.int(1, 3);
    g.rect(r.int(2, W - w - 2), r.int(2, H - h - 2), w, h, 0);
  }
  for (let i = 0; i < r.int(1, 3); i++) {
    const side = r.int(0, 3);
    if (side === 0) g.rect(r.int(0, W - 4), 0, r.int(2, 4), r.int(1, 3), 0);
    if (side === 1) g.rect(r.int(0, W - 4), H - 2, r.int(2, 4), 2, 0);
    if (side === 2) g.rect(0, r.int(0, H - 4), r.int(1, 3), r.int(2, 4), 0);
    if (side === 3) g.rect(W - 2, r.int(0, H - 4), 2, r.int(2, 4), 0);
  }
  return g;
}

function alcovesXL(r: Rng): Grid {
  const W = r.int(13, 15), H = r.int(14, 17);
  const g = new Grid(W, H);
  const m = 2;
  g.rect(m, m, W - 2 * m, H - 2 * m);
  for (let i = 0; i < r.int(9, 14); i++) {
    const side = r.int(0, 3);
    const w = r.int(1, 2), d = r.int(1, 2);
    if (side === 0) g.rect(r.int(m, W - m - w), m - d, w, d);
    if (side === 1) g.rect(r.int(m, W - m - w), H - m, w, d);
    if (side === 2) g.rect(m - d, r.int(m, H - m - w), d, w);
    if (side === 3) g.rect(W - m, r.int(m, H - m - w), d, w);
  }
  for (let i = 0; i < r.int(1, 3); i++) g.rect(r.int(m + 2, W - m - 4), r.int(m + 2, H - m - 4), r.int(1, 2), r.int(1, 3), 0);
  return g;
}

function roomsXL(r: Rng): Grid {
  const W = r.int(13, 16), H = r.int(14, 17);
  const g = new Grid(W, H);
  const centers: [number, number][] = [];
  for (let i = 0; i < r.int(5, 7); i++) {
    const w = r.int(3, 5), h = r.int(3, 5);
    const x = r.int(0, W - w), y = r.int(0, H - h);
    g.rect(x, y, w, h);
    if (r.chance(0.4)) g.rect(x + 1 + r.int(0, Math.max(0, w - 3)), y + 1 + r.int(0, Math.max(0, h - 3)), 1, 1, 0);
    centers.push([x + (w >> 1), y + (h >> 1)]);
  }
  for (let i = 1; i < centers.length; i++) {
    const [ax, ay] = centers[i - 1]!;
    const [bx, by] = centers[i]!;
    g.rect(Math.min(ax, bx), ay, Math.abs(bx - ax) + 1, 1);
    g.rect(bx, Math.min(ay, by), 1, Math.abs(by - ay) + 1);
  }
  return g;
}

/**
 * Enfilade of rooms: a building split by interior walls, with doorways. Sight
 * lines through doors make camera placement a real puzzle (line the doors up).
 */
function suitesOf(r: Rng, W: number, H: number, cuts: [number, number]): Grid {
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const lines = (len: number, n: number) => {
    const out: number[] = [];
    for (let tries = 0; out.length < n && tries < 40; tries++) {
      const v = r.int(3, len - 4);
      if (out.every((o) => Math.abs(o - v) >= 3)) out.push(v);
    }
    return out.sort((a, b) => a - b);
  };
  const xs = lines(W, cuts[0]);
  const ys = lines(H, cuts[1]);
  for (const x of xs) g.rect(x, 0, 1, H, 0);
  for (const y of ys) g.rect(0, y, W, 1, 0);
  // Doorways: rooms form a grid; doors go on a random spanning tree of it (every
  // room reachable) plus the odd extra door. Other walls stay solid.
  const bx = [0, ...xs.map((x) => x + 1)];
  const ex = [...xs, W];
  const by = [0, ...ys.map((y) => y + 1)];
  const ey = [...ys, H];
  const nx = bx.length, ny = by.length;
  type Edge = { a: number; b: number; door: () => void };
  const edges: Edge[] = [];
  for (let i = 0; i + 1 < nx; i++) {
    for (let k = 0; k < ny; k++) {
      const x = xs[i]!, y0 = by[k]!, y1 = ey[k]!;
      edges.push({ a: k * nx + i, b: k * nx + i + 1, door: () => {
        const dw = r.int(1, 2);
        g.rect(x, y1 - y0 >= dw + 2 ? r.int(y0 + 1, y1 - dw - 1) : y0, 1, Math.min(dw, y1 - y0));
      } });
    }
  }
  for (let k = 0; k + 1 < ny; k++) {
    for (let i = 0; i < nx; i++) {
      const y = ys[k]!, x0 = bx[i]!, x1 = ex[i]!;
      edges.push({ a: k * nx + i, b: (k + 1) * nx + i, door: () => {
        const dw = r.int(1, 2);
        g.rect(x1 - x0 >= dw + 2 ? r.int(x0 + 1, x1 - dw - 1) : x0, y, Math.min(dw, x1 - x0), 1);
      } });
    }
  }
  const parent = Array.from({ length: nx * ny }, (_, i) => i);
  const find = (v: number): number => (parent[v] === v ? v : (parent[v] = find(parent[v]!)));
  for (let i = edges.length - 1; i > 0; i--) { const j = r.int(0, i); [edges[i], edges[j]] = [edges[j]!, edges[i]!]; }
  for (const e of edges) {
    const ra = find(e.a), rb = find(e.b);
    if (ra !== rb) { parent[ra] = rb; e.door(); }
    else if (r.chance(0.25)) e.door();
  }
  // Sometimes the building is not a plain rectangle: drop a corner room.
  if (r.chance(0.45) && xs.length && ys.length) {
    const cx = r.chance(0.5) ? [0, xs[0]!] : [xs[xs.length - 1]! + 1, W];
    const cy = r.chance(0.5) ? [0, ys[0]!] : [ys[ys.length - 1]! + 1, H];
    g.rect(cx[0]!, cy[0]!, cx[1]! - cx[0]!, cy[1]! - cy[0]!, 0);
    // Tidy the wall cells left hanging next to the removed room.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!g.get(x, y)) continue;
      const n = [g.get(x + 1, y), g.get(x - 1, y), g.get(x, y + 1), g.get(x, y - 1)].filter(Boolean).length;
      if (n === 0) g.set(x, y, 0);
    }
  }
  return g;
}
const suites = (r: Rng) => suitesOf(r, r.int(11, 14), r.int(12, 15), [r.int(1, 2), r.int(1, 2)]);
const suitesXL = (r: Rng) => suitesOf(r, r.int(14, 16), r.int(15, 18), [2, r.int(2, 3)]);

/**
 * Open hall with free-standing partition walls (thin pillars). Long walls cast
 * long shadows, so the obvious "one camera in the middle" never works.
 */
function partitionsOf(r: Rng, W: number, H: number, n: number): Grid {
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const blocked = new Grid(W, H); // walls plus one cell of clearance
  let placed = 0;
  for (let tries = 0; placed < n && tries < 60; tries++) {
    const horiz = r.chance(0.5);
    const len = r.int(2, Math.min(5, (horiz ? W : H) - 4));
    const w = horiz ? len : 1, h = horiz ? 1 : len;
    const x = r.int(2, W - w - 2), y = r.int(2, H - h - 2);
    let free = true;
    for (let j = y - 1; j <= y + h && free; j++) for (let i = x - 1; i <= x + w; i++) if (blocked.get(i, j)) { free = false; break; }
    if (!free) continue;
    g.rect(x, y, w, h, 0);
    blocked.rect(x - 1, y - 1, w + 2, h + 2);
    placed++;
    // Occasionally an L-shaped screen.
    if (r.chance(0.3)) {
      const ex = horiz ? (r.chance(0.5) ? x : x + w - 1) : x;
      const ey = horiz ? y : (r.chance(0.5) ? y : y + h - 1);
      const dir = r.chance(0.5) ? 1 : -1;
      const ext = r.int(1, 2);
      for (let k = 1; k <= ext; k++) {
        const cx = horiz ? ex : ex + dir * k, cy = horiz ? ey + dir * k : ey;
        if (cx >= 2 && cy >= 2 && cx < W - 2 && cy < H - 2) g.set(cx, cy, 0);
      }
    }
  }
  if (r.chance(0.5)) g.rect(r.chance(0.5) ? 0 : W - r.int(2, 4), r.chance(0.5) ? 0 : H - 2, r.int(2, 4), 2, 0); // corner cut
  return g;
}
const partitions = (r: Rng) => partitionsOf(r, r.int(10, 13), r.int(11, 14), r.int(3, 5));
const partitionsXL = (r: Rng) => partitionsOf(r, r.int(13, 16), r.int(14, 17), r.int(6, 8));

/** Two wings joined by a hall, with bays cut into the outside walls. */
function hshape(r: Rng): Grid {
  const W = r.int(11, 14), H = r.int(11, 15);
  const g = new Grid(W, H);
  const a = r.int(3, 4), b = r.int(3, 4);
  g.rect(0, 0, a, H);
  g.rect(W - b, 0, b, H);
  const bar = r.int(2, 3);
  const by = r.int(2, H - bar - 2);
  g.rect(a, by, W - a - b, bar);
  for (let i = 0; i < r.int(2, 4); i++) {
    const left = r.chance(0.5);
    const y = r.int(1, H - 3);
    g.rect(left ? 0 : W - 1, y, 1, r.int(1, 2), 0);
  }
  if (r.chance(0.5)) g.rect(r.chance(0.5) ? 1 : W - 2, r.int(2, H - 4), 1, 1, 0);
  return g;
}

/** Atrium: a courtyard in the middle and wall stubs reaching in from the outside walls. */
function atrium(r: Rng): Grid {
  const W = r.int(12, 15), H = r.int(12, 15);
  const g = new Grid(W, H);
  g.rect(0, 0, W, H);
  const cw = r.int(4, W - 7), ch = r.int(3, H - 7);
  const cx = r.int(3, W - cw - 3), cy = r.int(3, H - ch - 3);
  g.rect(cx, cy, cw, ch, 0);
  for (let i = 0; i < r.int(2, 4); i++) {
    const side = r.int(0, 3);
    const len = r.int(1, 2);
    if (side === 0) g.rect(r.int(2, W - 3), 0, 1, len, 0);
    if (side === 1) g.rect(r.int(2, W - 3), H - len, 1, len, 0);
    if (side === 2) g.rect(0, r.int(2, H - 3), len, 1, 0);
    if (side === 3) g.rect(W - len, r.int(2, H - 3), len, 1, 0);
  }
  return g;
}

/** Stepped terraces: a staircase silhouette on two sides and a plinth or two. */
function terrace(r: Rng): Grid {
  const W = r.int(11, 14), H = r.int(11, 14);
  const g = new Grid(W, H);
  const step = r.int(2, 3);
  for (let y = 0; y < H; y++) {
    const inset = Math.min(W - 4, Math.floor(y / step));
    const outset = Math.min(W - 4, Math.floor((H - 1 - y) / (step + 1)));
    g.rect(inset, y, Math.max(3, W - inset - outset), 1);
  }
  for (let i = 0; i < r.int(1, 2); i++) g.rect(r.int(3, W - 5), r.int(3, H - 5), r.int(1, 2), r.int(1, 2), 0);
  return g;
}

export const FAMILIES: Record<Family, (r: Rng) => Grid> = {
  rooms, lshape, ushape, comb, spiral, alcoves, pillars, cross, castle, zigzag, ring, wings,
  pillarsXL, alcovesXL, roomsXL, suites, partitions, hshape, atrium, terrace, suitesXL, partitionsXL,
};

/** Generate one gallery of a family. Flips/rotates for variety. Returns null if invalid. */
export function generate(family: Family, r: Rng, opts: { chamfer?: number } = {}): Gallery | null {
  const grid = FAMILIES[family](r);
  // Random flip/transpose of the grid.
  let g = grid;
  if (r.chance(0.5)) {
    const t = new Grid(g.h, g.w);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) t.set(y, x, g.get(x, y));
    g = t;
  }
  if (r.chance(0.5)) {
    const t = new Grid(g.w, g.h);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) t.set(g.w - 1 - x, y, g.get(x, y));
    g = t;
  }
  // Keep things portrait-or-square friendly for phones: transpose wide grids.
  if (g.w > g.h * 1.25) {
    const t = new Grid(g.h, g.w);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) t.set(y, x, g.get(x, y));
    g = t;
  }
  const gal = traceGrid(trim(g));
  if (!gal) return null;
  return opts.chamfer ? chamfer(gal, r, opts.chamfer) : gal;
}

/** Drop empty border rows/cols so coordinates start at 0. */
function trim(g: Grid): Grid {
  let minX = g.w, minY = g.h, maxX = -1, maxY = -1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y)) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  if (maxX < 0) return g;
  const t = new Grid(maxX - minX + 1, maxY - minY + 1);
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) t.set(x - minX, y - minY, g.get(x, y));
  return t;
}
