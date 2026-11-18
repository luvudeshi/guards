import './index.css';
import './splash.css';

import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type InitResponse, MAX_LOCKINS, MEDAL_NAME } from '../shared/api.ts';
import { expand, postData } from './lib/devvit.ts';
import { api } from './lib/api.ts';
import { FlameGlyph, MedalBadge } from './components/bits.tsx';
import { type Pt, galleryArea, galleryFromJson, normalizeGallery, pointInGallery, visArea, visibilityPolygon } from '../geometry/index.ts';
import wordmarkUrl from './assets/wordmark.png';
import { track } from './lib/analytics.ts';

type Shape = { outer: [number, number][]; holes?: [number, number][][] };

/** One camera spot that lights about half the floor: enough to show the idea, never a solution. */
function teaserLight(shape: Shape): Pt[] | null {
  const g = normalizeGallery(galleryFromJson(shape));
  const xs = shape.outer.map((p) => p[0]);
  const ys = shape.outer.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const total = galleryArea(g);
  let best: { pts: Pt[]; d: number } | null = null;
  for (let i = 1; i < 6; i++) {
    for (let j = 1; j < 6; j++) {
      const p = { x: x0 + ((x1 - x0) * i) / 6 + 0.13, y: y0 + ((y1 - y0) * j) / 6 + 0.21 };
      if (!pointInGallery(p, g, 0.55)) continue;
      const vp = visibilityPolygon(g, p);
      const d = Math.abs(visArea(vp) / total - 0.5);
      if (!best || d < best.d) best = { pts: [vp.origin, ...vp.pts], d };
    }
  }
  return best ? best.pts : null;
}

/** Inline floor plan in the game's clip-art style: striped dark floor, plaster walls, one pool of light. */
function Thumb({ shape }: { shape: Shape }) {
  const xs = shape.outer.map((p) => p[0]);
  const ys = shape.outer.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const pad = 0.8;
  const tx = (x: number) => +(x - minX + pad).toFixed(3);
  const ty = (y: number) => +(y - minY + pad).toFixed(3);
  const ring = (r: [number, number][]) => 'M' + r.map(([x, y]) => `${tx(x)},${ty(y)}`).join('L') + 'Z';
  const d = [shape.outer, ...(shape.holes ?? [])].map(ring).join('');
  const holes = (shape.holes ?? []).map(ring).join('');
  const light = useMemo(() => teaserLight(shape), [shape]);
  const [o, ...vis] = light ?? [];
  const k = Math.max(w, h);
  const wall = k / 52;
  return (
    <svg className="thumb" viewBox={`0 0 ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label="Today's gallery floor plan">
      <defs>
        <pattern id="stripes" width={k / 40} height={k / 40} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width={k / 40} height={k / 40} fill="#1F2F60" />
          <rect width={k / 40} height={k / 100} fill="#090F26" />
        </pattern>
        {o ? (
          <radialGradient id="lamp" cx={tx(o.x)} cy={ty(o.y)} r={k * 0.7} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#FFF0C4" />
            <stop offset="0.08" stopColor="#FFE080" />
            <stop offset="0.35" stopColor="#FFB846" />
            <stop offset="1" stopColor="#E06C2A" />
          </radialGradient>
        ) : null}
        <clipPath id="floor"><path d={d} clipRule="evenodd" /></clipPath>
      </defs>
      <path d={d} fill="url(#stripes)" fillRule="evenodd" />
      {o ? <path clipPath="url(#floor)" d={'M' + vis.map((p) => `${tx(p.x)},${ty(p.y)}`).join('L') + 'Z'} fill="url(#lamp)" /> : null}
      {holes ? <path d={holes} fill="#16224A" /> : null}
      <g fill="none" strokeLinejoin="round" fillRule="evenodd">
        <path d={d} stroke="#0A1124" strokeWidth={wall * 1.7} transform={`translate(0 ${wall * 0.45})`} />
        <path d={d} stroke="#0A1124" strokeWidth={wall * 1.7} />
        <path d={d} stroke="#D9BC86" strokeWidth={wall} transform={`translate(0 ${wall * 0.45})`} />
        <path d={d} stroke="#FFF4DC" strokeWidth={wall} />
      </g>
      {o ? (
        <g>
          <circle cx={tx(o.x)} cy={ty(o.y)} r={wall * 2} fill="#FFF4DC" stroke="#0A1124" strokeWidth={wall * 0.55} />
          <circle cx={tx(o.x)} cy={ty(o.y)} r={wall * 1.1} fill="#1B2547" />
          <circle cx={tx(o.x)} cy={ty(o.y)} r={wall * 0.55} fill="#FFB53F" />
        </g>
      ) : null}
    </svg>
  );
}

function Splash() {
  const pd = postData();
  const [init, setInit] = useState<InitResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.init()
      .then((r) => { setInit(r); track({ name: 'app_ready' }); })
      .catch(() => setFailed(true));
  }, []);

  const n = init?.puzzle.n ?? pd?.n;
  const par = init?.puzzle.par ?? pd?.par;
  const difficulty = init?.puzzle.difficulty ?? pd?.difficulty;
  const shape: Shape | null = init?.puzzle ?? (pd?.outer ? { outer: pd.outer, ...(pd.holes ? { holes: pd.holes } : {}) } : null);
  const day = init?.day;
  const done = !!day && (day.finished || day.attempts.length >= MAX_LOCKINS);
  const started = !!day && day.attempts.length > 0;
  const title = n ? `Guards #${n}` : 'Guards';

  const cta = done ? 'See results' : started ? 'Keep going' : !init?.tutorialSeen && init ? 'Learn and play' : 'Play';

  return (
    <main className="splash">
      <div className="splash-art">{shape ? <Thumb shape={shape} /> : <div className="thumb placeholder" />}</div>
      <div className="splash-info">
        <h1 className="splash-title">
          <img src={wordmarkUrl} alt="Guards" width={180} height={58} />
          {n ? <span className="splash-no">#{n}</span> : null}
        </h1>
        <p className="splash-sub">
          Light every corner of today's gallery with as few cameras as you can.
          {par ? <> Par is <b>{par}</b>{difficulty ? `, ${difficulty.toLowerCase()}` : ''}.</> : null}
        </p>
        {day?.medal && day.best !== null ? (
          <p className="splash-status">
            <MedalBadge medal={day.medal} size={22} /> {MEDAL_NAME[day.medal]} with {day.best} {day.best === 1 ? 'camera' : 'cameras'}
          </p>
        ) : null}
        {init && init.streak.current > 0 ? (
          <p className="splash-status streak"><FlameGlyph /> {init.streak.current}-day streak</p>
        ) : null}
        {failed ? <p className="muted small">Couldn't reach the gallery. You can still try to play.</p> : null}
        <button className="btn primary splash-play" onClick={(e) => expand(e.nativeEvent, 'game', title)}>
          {cta}
        </button>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>,
);
