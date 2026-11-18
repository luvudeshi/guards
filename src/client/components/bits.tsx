import { useEffect, useState } from 'react';
import { MEDAL_NAME, type Medal } from '../../shared/api.ts';

/** Brass wall label: the game's title card. */
export function Placard(props: { n: number; par: number; difficulty?: string }) {
  return (
    <div className="placard">
      <div className="placard-title">Guards #{props.n} · Par: {props.par} {props.par === 1 ? 'camera' : 'cameras'}</div>
      {props.difficulty ? <div className="placard-sub">{props.difficulty}</div> : null}
    </div>
  );
}

const MEDAL_FILL: Record<Medal, [string, string]> = {
  diamond: ['#DDEBFF', '#8FB3E8'],
  gold: ['#F3D27A', '#B88A2E'],
  silver: ['#E3E6EC', '#9AA2B1'],
  bronze: ['#E2A675', '#99623A'],
};

/** Medal badge drawn as SVG (the gem is faceted, the rest are struck discs). */
export function MedalBadge(props: { medal: Medal; size?: number }) {
  const s = props.size ?? 56;
  const [hi, lo] = MEDAL_FILL[props.medal];
  return (
    <svg width={s} height={s} viewBox="0 0 56 56" role="img" aria-label={`${MEDAL_NAME[props.medal]} medal`} className="medal">
      {props.medal === 'diamond' ? (
        <g stroke={lo} strokeWidth="1.5" strokeLinejoin="round">
          <path d="M14 20 L22 11 H34 L42 20 L28 45 Z" fill={hi} />
          <path d="M14 20 H42 M22 11 L25 20 L28 45 L31 20 L34 11 M25 20 L28 11 L31 20" fill="none" />
        </g>
      ) : (
        <g>
          <circle cx="28" cy="28" r="20" fill={hi} stroke={lo} strokeWidth="2.5" />
          <circle cx="28" cy="28" r="14" fill="none" stroke={lo} strokeWidth="1" strokeDasharray="2 2.6" />
          <text x="28" y="33" textAnchor="middle" fontSize="15" fontFamily="var(--serif)" fill={lo}>
            {props.medal === 'gold' ? 'I' : props.medal === 'silver' ? 'II' : 'III'}
          </text>
        </g>
      )}
    </svg>
  );
}

export function Pips(props: { left: number; total: number }) {
  return (
    <span className="pips" aria-label={`${props.left} of ${props.total} lock-ins left`}>
      {Array.from({ length: props.total }, (_, i) => (
        <span key={i} className={i < props.left ? 'pip on' : 'pip'} />
      ))}
    </span>
  );
}

export function CameraGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="glyph">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="7" cy="7" r="2" fill="currentColor" />
    </svg>
  );
}

export function FlameGlyph() {
  return (
    <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true" className="glyph">
      <path d="M7 1 C9 5 12 6 12 10 A5 5 0 0 1 2 10 C2 7 4 6 5 3 C6 5 6 6 7 7 C8 5 8 3 7 1 Z" fill="currentColor" />
    </svg>
  );
}

/** Histogram of players by camera count. Your bar is lit; the rest are brass outlines. */
export function Histogram(props: { histogram: Record<string, number>; par: number; mine: number | null }) {
  const entries = Object.entries(props.histogram).map(([k, v]) => [Number(k), v] as const);
  if (props.mine !== null && !entries.some(([k]) => k === props.mine)) entries.push([props.mine, 1]);
  if (!entries.length) return <p className="muted">No one has locked in yet. You could be first.</p>;
  const lo = Math.min(props.par, ...entries.map(([k]) => k));
  const hi = Math.max(props.par + 3, ...entries.map(([k]) => k));
  const max = Math.max(...entries.map(([, v]) => v));
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const rows: [number, number][] = [];
  for (let k = lo; k <= hi; k++) rows.push([k, entries.find(([x]) => x === k)?.[1] ?? 0]);
  return (
    <div className="histogram" role="table" aria-label="Players by number of cameras">
      {rows.map(([k, v]) => (
        <div key={k} className={k === props.mine ? 'hrow mine' : 'hrow'} role="row">
          <span className="hlabel" role="rowheader">
            {k}
            {k === props.par ? <span className="hpar"> par</span> : null}
          </span>
          <span className="hbar-track" role="cell">
            <span className="hbar" style={{ width: `${v ? Math.max(4, (v / max) * 100) : 0}%` }} />
          </span>
          <span className="hcount" role="cell">{v ? `${Math.round((v / total) * 100)}%` : ''}</span>
        </div>
      ))}
    </div>
  );
}

export function Countdown(props: { to: number; offset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(0, props.to - (now + props.offset));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (x: number) => String(x).padStart(2, '0');
  return <span className="countdown">{ms === 0 ? 'any moment now' : `${pad(h)}:${pad(m)}:${pad(s)}`}</span>;
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{props.label}</span>
    </label>
  );
}
