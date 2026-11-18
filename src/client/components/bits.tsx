import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { MEDAL_NAME, type Medal } from '../../shared/api.ts';
import wordmarkUrl from '../assets/wordmark.png';

const INK = '#0A1124';

/** Wordmark plus today's number and difficulty. */
export function Masthead(props: { n: number; difficulty?: string; children?: ReactNode }) {
  return (
    <header className="top">
      <img className="wordmark" src={wordmarkUrl} alt="Guards" width={142} height={46} />
      <div className="issue">
        <span className="issue-no">#{props.n}</span>
        {props.difficulty ? <span className="issue-day">{props.difficulty}</span> : null}
      </div>
      {props.children}
    </header>
  );
}

/** Coverage as a big number and a bar of light. */
export function LightMeter(props: { percent: number }) {
  const full = props.percent >= 100;
  return (
    <div className={full ? 'lit full' : 'lit'}>
      <span className="lit-num" aria-live="polite">{props.percent}<small>%</small></span>
      <span className="meter" role="meter" aria-label="Floor lit" aria-valuemin={0} aria-valuemax={100} aria-valuenow={props.percent}>
        <span className="meter-fill" style={{ width: `${props.percent}%` }} />
      </span>
    </div>
  );
}

/** One camera token: a lit dome, or a dashed slot. Over-par cameras get an ember rim. */
export function CameraToken(props: { state: 'placed' | 'slot' | 'over'; size?: number }) {
  const s = props.size ?? 22;
  if (props.state === 'slot') {
    return (
      <svg className="token" width={s} height={s} viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="8.5" fill="none" stroke="#AEBBE0" strokeWidth="2" strokeDasharray="3.2 2.6" opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg className="token" width={s} height={s} viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9" fill={props.state === 'over' ? '#D9682A' : '#FFF4DC'} stroke={INK} strokeWidth="2" />
      <circle cx="11.6" cy="10.6" r="5" fill="#1B2547" />
      <circle cx="11.6" cy="10.6" r="2.4" fill="#FFB53F" />
      <circle cx="10.1" cy="8.9" r="1" fill="#FFFFFF" />
    </svg>
  );
}

/** Cameras placed against par: par slots fill up; extra cameras show past them. */
export function CameraTray(props: { count: number; par: number }) {
  const total = Math.max(props.count, props.par);
  return (
    <div className="tray" aria-label={`${props.count} ${props.count === 1 ? 'camera' : 'cameras'} placed, par ${props.par}`}>
      <span className="tokens">
        {Array.from({ length: total }, (_, i) => (
          <CameraToken key={i} state={i >= props.count ? 'slot' : i >= props.par ? 'over' : 'placed'} />
        ))}
      </span>
      <span className="par-tag">par <b>{props.par}</b></span>
    </div>
  );
}

const MEDAL_FILL: Record<Medal, [string, string]> = {
  diamond: ['#D6E7FF', '#7FA6E8'],
  gold: ['#FFE07A', '#D99A1E'],
  silver: ['#EEF1F6', '#A7AFBF'],
  bronze: ['#F0B07A', '#B5652E'],
};

/** Medal badge drawn as SVG (the gem is faceted, the rest are struck discs). */
export function MedalBadge(props: { medal: Medal; size?: number }) {
  const s = props.size ?? 56;
  const [hi, lo] = MEDAL_FILL[props.medal];
  return (
    <svg width={s} height={s} viewBox="0 0 56 56" role="img" aria-label={`${MEDAL_NAME[props.medal]} medal`} className="medal">
      {props.medal === 'diamond' ? (
        <g strokeLinejoin="round">
          <path d="M14 23 L22 14 H34 L42 23 L28 48 Z" fill={INK} />
          <path d="M14 20 L22 11 H34 L42 20 L28 45 Z" fill={hi} stroke={INK} strokeWidth="2.5" />
          <path d="M14 20 H42 M22 11 L25 20 L28 45 L31 20 L34 11 M25 20 L28 11 L31 20" fill="none" stroke={lo} strokeWidth="1.6" />
          <path d="M19 18 L23 13.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      ) : (
        <g>
          <circle cx="28" cy="31" r="20" fill={INK} />
          <circle cx="28" cy="28" r="20" fill={hi} stroke={INK} strokeWidth="2.5" />
          <circle cx="28" cy="28" r="14" fill="none" stroke={lo} strokeWidth="2" />
          <text x="28" y="33.5" textAnchor="middle" fontSize="15" fontWeight="800" fontFamily="var(--round)" fill={INK}>
            {props.medal === 'gold' ? '1' : props.medal === 'silver' ? '2' : '3'}
          </text>
        </g>
      )}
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

/** Histogram of players by camera count. Your bar is lit; the rest stay dark. */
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
            {k === props.par ? <span className="hpar">par</span> : null}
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
