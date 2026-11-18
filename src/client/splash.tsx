import './index.css';
import './splash.css';

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type InitResponse, MAX_LOCKINS, MEDAL_NAME } from '../shared/api.ts';
import { expand, postData } from './lib/devvit.ts';
import { api } from './lib/api.ts';
import { FlameGlyph, MedalBadge } from './components/bits.tsx';
import { track } from './lib/analytics.ts';

type Shape = { outer: [number, number][]; holes?: [number, number][][] };

/** Static floor-plan thumbnail: dark floor, plaster walls, one warm glow. */
function Thumb({ shape }: { shape: Shape }) {
  const all = shape.outer;
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const pad = 0.6;
  const d = [shape.outer, ...(shape.holes ?? [])]
    .map((r) => 'M' + r.map(([x, y]) => `${x - minX + pad},${y - minY + pad}`).join('L') + 'Z')
    .join('');
  return (
    <svg className="thumb" viewBox={`0 0 ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label="Today's gallery floor plan">
      <defs>
        <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffc47e" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#d98a48" stopOpacity="0.28" />
          <stop offset="1" stopColor="#8a5530" stopOpacity="0" />
        </radialGradient>
        <clipPath id="floor"><path d={d} clipRule="evenodd" /></clipPath>
      </defs>
      <path d={d} fill="#14223d" fillRule="evenodd" />
      <g clipPath="url(#floor)">
        <circle cx={(w + 2 * pad) * 0.3} cy={(h + 2 * pad) * 0.35} r={Math.max(w, h) * 0.45} fill="url(#glow)" />
      </g>
      <path d={d} fill="none" stroke="#efe4cc" strokeWidth={Math.max(w, h) / 90} strokeLinejoin="round" fillRule="evenodd" />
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
        <h1 className="splash-title">{title}</h1>
        <p className="splash-sub">
          {difficulty ? `${difficulty}. ` : ''}Light every corner of the gallery with as few cameras as you can.
          {par ? ` Par is ${par}.` : ''}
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
