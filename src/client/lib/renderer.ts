import { type Gallery, type Pt, type VisPoly, bbox, rings, visContains, visibilityPolygon } from '../../geometry/index.ts';

export const COLORS = {
  void: '#0C1426',
  floor: '#14223D',
  board: 'rgba(120, 150, 200, 0.07)',
  wall: '#EFE4CC',
  pillar: '#0F1A30',
  hatch: 'rgba(4, 8, 18, 0.85)',
  amber: '#FFB65C',
  amberCore: '#FFDDA6',
  brass: '#C9A76A',
  moon: '#BFD4FF',
};

export type Ghost = { cams: Pt[]; vps: VisPoly[]; progress: number };

export type DrawState = {
  cams: { id: number; p: Pt; vp: VisPoly }[];
  activeId: number | null;
  time: number;
  /** Uncovered-floor hatch opacity multiplier (0 hides it). */
  hatch: number;
  reducedMotion: boolean;
  hint: { p: Pt; r: number; start: number } | null;
  bloomStart: number | null;
  ghost: Ghost | null;
  /** Dim player's own light (end screen while the optimum sweeps in). */
  ownLight: number;
};

type Painting = { a: Pt; b: Pt; n: Pt; color: string; probe: Pt };

const PAINT_COLORS = ['#8A3A34', '#B8914A', '#3E7A72', '#3A568F', '#7C8F5C', '#94627E'];

/** Deterministic noise for the hand-drawn wall wobble. */
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private below = document.createElement('canvas');
  private above = document.createElement('canvas');
  private hatchCanvas = document.createElement('canvas');
  private hatchPattern: CanvasPattern | null = null;
  private gallery: Gallery | null = null;
  private paintings: Painting[] = [];
  scale = 1;
  ox = 0;
  oy = 0;
  private dpr = 1;
  cssW = 0;
  cssH = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
  }

  toScreen = (p: Pt): Pt => ({ x: this.ox + p.x * this.scale, y: this.oy + p.y * this.scale });
  toWorld = (x: number, y: number): Pt => ({ x: (x - this.ox) / this.scale, y: (y - this.oy) / this.scale });

  layout(gallery: Gallery, cssW: number, cssH: number, pad = 18): void {
    this.gallery = gallery;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.cssW = cssW;
    this.cssH = cssH;
    for (const c of [this.canvas, this.below, this.above, this.hatchCanvas]) {
      c.width = Math.round(cssW * this.dpr);
      c.height = Math.round(cssH * this.dpr);
    }
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    const b = bbox(gallery);
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    this.scale = Math.max(1, Math.min((cssW - 2 * pad) / w, (cssH - 2 * pad) / h));
    this.ox = (cssW - w * this.scale) / 2 - b.minX * this.scale;
    this.oy = (cssH - h * this.scale) / 2 - b.minY * this.scale;
    this.placePaintings();
    this.buildStatic();
  }

  private pathRings(ctx: CanvasRenderingContext2D, rs: Pt[][]) {
    ctx.beginPath();
    for (const r of rs) {
      r.forEach((p, i) => {
        const s = this.toScreen(p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
    }
  }

  private pathPoly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = this.toScreen(p);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
  }

  private placePaintings() {
    const g = this.gallery!;
    this.paintings = [];
    let k = 0;
    for (const r of [g.outer]) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        k++;
        if (len < 3 || hash(k) < 0.35) continue;
        const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
        const n = { x: -d.y, y: d.x }; // left normal points into the floor
        const pl = Math.min(1.5, len * 0.35);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const inset = 0.09;
        this.paintings.push({
          a: { x: mid.x - (d.x * pl) / 2 + n.x * inset, y: mid.y - (d.y * pl) / 2 + n.y * inset },
          b: { x: mid.x + (d.x * pl) / 2 + n.x * inset, y: mid.y + (d.y * pl) / 2 + n.y * inset },
          n,
          color: PAINT_COLORS[Math.floor(hash(k * 7.3) * PAINT_COLORS.length)]!,
          probe: { x: mid.x + n.x * 0.25, y: mid.y + n.y * 0.25 },
        });
      }
    }
  }

  private buildStatic() {
    const g = this.gallery!;
    const dpr = this.dpr;
    // Below: void, floor, floorboards.
    const lb = this.below.getContext('2d')!;
    lb.setTransform(dpr, 0, 0, dpr, 0, 0);
    lb.fillStyle = COLORS.void;
    lb.fillRect(0, 0, this.cssW, this.cssH);
    this.pathRings(lb, rings(g));
    lb.fillStyle = COLORS.floor;
    lb.fill('evenodd');
    lb.save();
    this.pathRings(lb, rings(g));
    lb.clip('evenodd');
    lb.strokeStyle = COLORS.board;
    lb.lineWidth = 1;
    const b = bbox(g);
    for (let x = Math.ceil(b.minX); x <= b.maxX; x++) {
      const s = this.toScreen({ x, y: 0 });
      lb.beginPath();
      lb.moveTo(Math.round(s.x) + 0.5, 0);
      lb.lineTo(Math.round(s.x) + 0.5, this.cssH);
      lb.stroke();
    }
    for (let y = Math.ceil(b.minY); y <= b.maxY; y++) {
      const s = this.toScreen({ x: 0, y });
      lb.beginPath();
      lb.moveTo(0, Math.round(s.y) + 0.5);
      lb.lineTo(this.cssW, Math.round(s.y) + 0.5);
      lb.stroke();
    }
    lb.restore();

    // Hatch pattern for unlit floor (diagonal lines: readable without color).
    const pc = document.createElement('canvas');
    const ps = Math.round(9 * dpr);
    pc.width = ps;
    pc.height = ps;
    const pctx = pc.getContext('2d')!;
    pctx.strokeStyle = COLORS.hatch;
    pctx.lineWidth = 2.2 * dpr;
    pctx.beginPath();
    pctx.moveTo(-1, ps + 1);
    pctx.lineTo(ps + 1, -1);
    pctx.moveTo(-1, 1);
    pctx.lineTo(1, -1);
    pctx.moveTo(ps - 1, ps + 1);
    pctx.lineTo(ps + 1, ps - 1);
    pctx.stroke();
    this.hatchPattern = lb.createPattern(pc, 'repeat');

    // Above: pillars and hand-drawn walls.
    const la = this.above.getContext('2d')!;
    la.setTransform(dpr, 0, 0, dpr, 0, 0);
    la.clearRect(0, 0, this.cssW, this.cssH);
    for (const h of g.holes) {
      this.pathPoly(la, h);
      la.fillStyle = COLORS.pillar;
      la.fill();
    }
    la.lineJoin = 'round';
    la.lineCap = 'round';
    let seed = 1;
    for (const r of rings(g)) {
      for (const pass of [0, 1]) {
        la.beginPath();
        for (let i = 0; i <= r.length; i++) {
          const a = this.toScreen(r[i % r.length]!);
          const bb = this.toScreen(r[(i + 1) % r.length]!);
          if (i === r.length) break;
          const len = Math.hypot(bb.x - a.x, bb.y - a.y);
          const steps = Math.max(1, Math.round(len / 14));
          const nx = -(bb.y - a.y) / (len || 1);
          const ny = (bb.x - a.x) / (len || 1);
          if (i === 0) la.moveTo(a.x, a.y);
          for (let k = 1; k <= steps; k++) {
            const t = k / steps;
            const w = k === steps ? 0 : (hash(seed++ + pass * 1000) - 0.5) * (pass ? 1.6 : 0.9);
            la.lineTo(a.x + (bb.x - a.x) * t + nx * w, a.y + (bb.y - a.y) * t + ny * w);
          }
        }
        la.closePath();
        la.strokeStyle = pass ? 'rgba(239, 228, 204, 0.35)' : COLORS.wall;
        la.lineWidth = pass ? 1 : Math.max(2, this.scale * 0.11);
        la.stroke();
      }
    }
  }

  draw(st: DrawState): void {
    const ctx = this.ctx;
    const g = this.gallery;
    if (!g) return;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.below, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Dark hatch over unlit floor: hatch the floor, then erase every lit region.
    if (st.hatch > 0 && this.hatchPattern) {
      const hc = this.hatchCanvas.getContext('2d')!;
      hc.setTransform(1, 0, 0, 1, 0, 0);
      hc.clearRect(0, 0, this.hatchCanvas.width, this.hatchCanvas.height);
      hc.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.pathRings(hc, rings(g));
      hc.globalCompositeOperation = 'source-over';
      hc.fillStyle = this.hatchPattern;
      hc.fill('evenodd');
      hc.globalCompositeOperation = 'destination-out';
      hc.fillStyle = '#000';
      for (const c of st.cams) {
        this.pathPoly(hc, c.vp.pts);
        hc.fill();
      }
      hc.globalCompositeOperation = 'source-over';
      const pulse = st.reducedMotion ? 0.85 : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(st.time / 520));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = st.hatch * pulse;
      ctx.drawImage(this.hatchCanvas, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Warm light: an opaque-ish warm base so the floor reads as lamplit wood,
    // then a faint additive pass so overlapping cameras glow a little brighter.
    if (st.ownLight > 0) {
      ctx.save();
      // 'lighten' keeps the brighter of overlapping pools instead of stacking alpha.
      ctx.globalCompositeOperation = 'lighten';
      for (const c of st.cams) this.drawLight(c.vp, st.ownLight, 'base');
      ctx.globalCompositeOperation = 'lighter';
      for (const c of st.cams) this.drawLight(c.vp, st.ownLight, 'add');
      ctx.restore();
    }

    // Ghost optimum: cool moonlight swept in angularly.
    if (st.ghost) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sweep = st.ghost.progress * Math.PI * 2;
      st.ghost.vps.forEach((vp) => {
        ctx.save();
        if (sweep < Math.PI * 2) {
          const o = this.toScreen(vp.origin);
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.arc(o.x, o.y, Math.max(this.cssW, this.cssH) * 2, -Math.PI / 2, -Math.PI / 2 + sweep);
          ctx.closePath();
          ctx.clip();
        }
        this.drawLight(vp, 0.75, 'cool');
        ctx.restore();
      });
      ctx.restore();
    }

    // Completion bloom.
    if (st.bloomStart !== null) {
      const t = (st.time - st.bloomStart) / 1100;
      if (t >= 0 && t < 1) {
        ctx.save();
        this.pathRings(ctx, rings(g));
        ctx.clip('evenodd');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255, 190, 110, ${0.28 * (1 - t) * (1 - t)})`;
        ctx.fillRect(0, 0, this.cssW, this.cssH);
        ctx.restore();
      }
    }

    ctx.drawImage(this.above, 0, 0, this.cssW, this.cssH);
    this.drawPaintings(st);

    // Hint pulse.
    if (st.hint) {
      const t = (st.time - st.hint.start) / 1000;
      const s = this.toScreen(st.hint.p);
      const r = st.hint.r * this.scale;
      const k = st.reducedMotion ? 1 : 0.5 + 0.5 * Math.sin(t * 4);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 221, 166, ${0.35 + 0.5 * k})`;
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * (0.85 + 0.15 * k), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (st.ghost) for (const p of st.ghost.cams) this.drawCamera(p, false, true);
    for (const c of st.cams) this.drawCamera(c.p, c.id === st.activeId, false, st.ownLight);
  }

  private drawLight(vp: VisPoly, strength: number, kind: 'base' | 'add' | 'cool') {
    const ctx = this.ctx;
    const o = this.toScreen(vp.origin);
    let rad = 0;
    for (const p of vp.pts) {
      const s = this.toScreen(p);
      rad = Math.max(rad, Math.hypot(s.x - o.x, s.y - o.y));
    }
    rad = Math.max(rad, 10);
    const grad = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, rad);
    const k = strength;
    if (kind === 'cool') {
      grad.addColorStop(0, `rgba(170, 196, 255, ${0.26 * k})`);
      grad.addColorStop(1, `rgba(110, 140, 220, ${0.08 * k})`);
    } else if (kind === 'base') {
      grad.addColorStop(0, `rgba(255, 200, 128, ${0.78 * k})`);
      grad.addColorStop(0.3, `rgba(214, 140, 72, ${0.6 * k})`);
      grad.addColorStop(1, `rgba(112, 68, 46, ${0.6 * k})`);
    } else {
      grad.addColorStop(0, `rgba(255, 170, 80, ${0.12 * k})`);
      grad.addColorStop(1, `rgba(255, 140, 60, ${0.05 * k})`);
    }
    this.pathPoly(ctx, vp.pts);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  private drawPaintings(st: DrawState) {
    const ctx = this.ctx;
    for (const p of this.paintings) {
      const lit = st.cams.some((c) => visContains(c.vp, p.probe));
      const a = this.toScreen(p.a);
      const b = this.toScreen(p.b);
      const th = Math.max(3, this.scale * 0.16);
      const nx = p.n.x * th;
      const ny = p.n.y * th;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + nx, b.y + ny);
      ctx.lineTo(a.x + nx, a.y + ny);
      ctx.closePath();
      ctx.fillStyle = lit ? p.color : '#26324A';
      ctx.fill();
      ctx.strokeStyle = lit ? COLORS.brass : 'rgba(201, 167, 106, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  private drawCamera(p: Pt, active: boolean, ghost: boolean, alpha = 1) {
    const ctx = this.ctx;
    const s = this.toScreen(p);
    const r = active ? 10 : 7.5;
    ctx.save();
    ctx.globalAlpha = ghost ? 0.9 : Math.max(0.35, alpha);
    if (ghost) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = COLORS.moon;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (active) {
      ctx.strokeStyle = 'rgba(255, 221, 166, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = COLORS.wall;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1A2540';
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.amber;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Visibility polygons for ghost cameras. */
  ghostPolys(g: Gallery, cams: Pt[]): VisPoly[] {
    return cams.map((c) => visibilityPolygon(g, c));
  }
}
