import { type Gallery, type Pt, type VisPoly, bbox, rings, visContains, visibilityPolygon } from '../../geometry/index.ts';

/** The clip-art museum palette (matches the thumbnail and wordmark). */
export const COLORS = {
  ink: '#0A1124',
  floor: '#1F2F60',
  hatch: 'rgba(9, 15, 38, 0.92)',
  plaster: '#FFF4DC',
  plasterFront: '#D9BC86',
  lens: '#1B2547',
  amber: '#FFB53F',
  amberHi: '#FFE485',
  frame: '#E2A93B',
  court: '#16224A',
  moon: '#9DB8FF',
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

const PAINT_COLORS = ['#E2483D', '#2FA39A', '#4C6FE0', '#9B59B6', '#58B368', '#F07B2C'];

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
        const inset = 0.2;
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
    // Below: the floor (the page background shows around it).
    const lb = this.below.getContext('2d')!;
    lb.setTransform(dpr, 0, 0, dpr, 0, 0);
    lb.clearRect(0, 0, this.cssW, this.cssH);
    this.pathRings(lb, rings(g));
    lb.fillStyle = COLORS.floor;
    lb.fill('evenodd');

    // Hatch pattern for unlit floor (diagonal stripes: readable without color).
    const pc = document.createElement('canvas');
    const ps = Math.round(10 * dpr);
    pc.width = ps;
    pc.height = ps;
    const pctx = pc.getContext('2d')!;
    pctx.strokeStyle = COLORS.hatch;
    pctx.lineWidth = 3.4 * dpr;
    pctx.beginPath();
    pctx.moveTo(-1, ps + 1);
    pctx.lineTo(ps + 1, -1);
    pctx.moveTo(-1, 1);
    pctx.lineTo(1, -1);
    pctx.moveTo(ps - 1, ps + 1);
    pctx.lineTo(ps + 1, ps - 1);
    pctx.stroke();
    this.hatchPattern = lb.createPattern(pc, 'repeat');

    // Above: walls as raised plaster with an ink outline. Pillars are solid plinths.
    const la = this.above.getContext('2d')!;
    la.setTransform(dpr, 0, 0, dpr, 0, 0);
    la.clearRect(0, 0, this.cssW, this.cssH);
    const wall = Math.min(9, Math.max(4, this.scale * 0.15));
    const ink = Math.max(1.6, wall * 0.3);
    const lip = Math.max(2, wall * 0.45);
    la.lineJoin = 'round';
    la.lineCap = 'round';
    const strokeAll = (dy: number, width: number, color: string) => {
      la.save();
      la.translate(0, dy);
      this.pathRings(la, rings(g));
      la.strokeStyle = color;
      la.lineWidth = width;
      la.stroke();
      la.restore();
    };
    const fillHoles = (dy: number, color: string) => {
      la.save();
      la.translate(0, dy);
      for (const h of g.holes) {
        this.pathPoly(la, h);
        la.fillStyle = color;
        la.fill();
      }
      la.restore();
    };
    // Pillars read as open courtyards: night inside, ringed by the same wall.
    fillHoles(0, COLORS.court);
    strokeAll(lip, wall + ink * 2, COLORS.ink);
    strokeAll(0, wall + ink * 2, COLORS.ink);
    strokeAll(lip, wall, COLORS.plasterFront);
    strokeAll(0, wall, COLORS.plaster);
  }

  draw(st: DrawState): void {
    const ctx = this.ctx;
    const g = this.gallery;
    if (!g) return;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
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
        this.drawLight(vp, 1, 'cool');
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
        ctx.fillStyle = `rgba(255, 228, 133, ${0.32 * (1 - t) * (1 - t)})`;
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
      ctx.strokeStyle = `rgba(255, 244, 220, ${0.4 + 0.5 * k})`;
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * (0.85 + 0.15 * k), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const c of st.cams) this.drawCamera(c.p, c.id === st.activeId, false);
    if (st.ghost) for (const p of st.ghost.cams) this.drawCamera(p, false, true);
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
      grad.addColorStop(0, `rgba(200, 218, 255, ${0.62 * k})`);
      grad.addColorStop(0.35, `rgba(150, 180, 255, ${0.42 * k})`);
      grad.addColorStop(1, `rgba(96, 126, 220, ${0.3 * k})`);
    } else if (kind === 'base') {
      grad.addColorStop(0, `rgba(255, 240, 196, ${k})`);
      grad.addColorStop(0.07, `rgba(255, 224, 128, ${k})`);
      grad.addColorStop(0.32, `rgba(255, 184, 70, ${k})`);
      grad.addColorStop(0.72, `rgba(245, 140, 54, ${k})`);
      grad.addColorStop(1, `rgba(224, 108, 42, ${k})`);
    } else {
      grad.addColorStop(0, `rgba(255, 200, 110, ${0.09 * k})`);
      grad.addColorStop(1, `rgba(255, 150, 70, ${0.05 * k})`);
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
      const th = Math.max(3.5, this.scale * 0.17);
      const nx = p.n.x * th;
      const ny = p.n.y * th;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + nx, b.y + ny);
      ctx.lineTo(a.x + nx, a.y + ny);
      ctx.closePath();
      ctx.fillStyle = lit ? p.color : '#2A3768';
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  private drawCamera(p: Pt, active: boolean, ghost: boolean) {
    const ctx = this.ctx;
    const s = this.toScreen(p);
    const r = Math.min(13, Math.max(8.5, this.scale * 0.3)) * (active ? 1.25 : 1);
    ctx.save();
    if (ghost) {
      ctx.setLineDash([3.5, 3]);
      ctx.strokeStyle = COLORS.moon;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 1.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.moon;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    if (active) {
      ctx.strokeStyle = COLORS.plaster;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Shadow, body, lens, glint.
    ctx.fillStyle = 'rgba(10, 17, 36, 0.45)';
    ctx.beginPath();
    ctx.ellipse(s.x, s.y + r * 0.35, r * 1.05, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    ctx.fillStyle = COLORS.plaster;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.lens;
    ctx.beginPath();
    ctx.arc(s.x + r * 0.08, s.y - r * 0.05, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.amber;
    ctx.beginPath();
    ctx.arc(s.x + r * 0.08, s.y - r * 0.05, r * 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(s.x - r * 0.08, s.y - r * 0.22, r * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Visibility polygons for ghost cameras. */
  ghostPolys(g: Gallery, cams: Pt[]): VisPoly[] {
    return cams.map((c) => visibilityPolygon(g, c));
  }
}
