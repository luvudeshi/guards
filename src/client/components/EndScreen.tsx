import { useMemo, useState } from 'react';
import { MAX_LOCKINS, type PlayerDay, type PuzzlePublic, type Reveal, type Streak } from '../../shared/api.ts';
import { Board } from '../lib/board.ts';
import { GameCanvas } from './GameCanvas.tsx';
import { CameraToken, Countdown, FlameGlyph, Histogram, MedalBadge } from './bits.tsx';

type Props = {
  puzzle: PuzzlePublic;
  board: Board;
  day: PlayerDay;
  reveal: Reveal;
  streak: Streak;
  isToday: boolean;
  loggedIn: boolean;
  nextPuzzleAt: number;
  clockOffset: number;
  reducedMotion: boolean;
  flairAvailable: boolean;
  sharing: boolean;
  onShare: () => void;
  onFlair: () => void;
  onLogin: () => void;
  onOthers: () => void;
};

function verdict(day: PlayerDay, par: number): { line: string; sub: string } {
  if (day.best === null) return { line: 'Not solved today', sub: `Par was ${par}. Here is one way to do it.` };
  const d = day.best - par;
  if (d < 0) return { line: `${day.best} cameras. Under par!`, sub: `You beat our solver's ${par}. That's rare.` };
  if (d === 0) return { line: `${day.best} cameras. Right on par.`, sub: day.hintUsed ? 'The hint kept it at gold.' : 'A perfect gallery.' };
  return { line: `${day.best} cameras`, sub: `Par was ${par}. The blue light shows a ${par}-camera answer.` };
}

export function EndScreen(p: Props) {
  const [tab, setTab] = useState<'result' | 'others'>('result');
  const ghost = useMemo(() => ({ cams: p.reveal.optimal.map(([x, y]) => ({ x, y })) }), [p.reveal.optimal]);
  const v = verdict(p.day, p.puzzle.par);
  const lastAttempt = p.day.attempts.length;
  const board = p.board;
  const mineCount = p.day.best;
  const fmtElapsed = (ms: number) => {
    const m = Math.floor(ms / 60000);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  };

  return (
    <div className="end">
      <div className="end-board">
        <GameCanvas
          board={board}
          interactive={false}
          reducedMotion={p.reducedMotion}
          ghost={ghost}
          ownLight={0}
          hatch={false}
          label={`Your cameras in amber and a ${p.puzzle.par}-camera answer in blue`}
        />
        <p className="legend">
          <CameraToken state="placed" size={16} /> Your cameras <span className="swatch moon" /> A {p.puzzle.par}-camera answer in blue light
        </p>
      </div>

      <div className="end-panel">
        <div className="tabs" role="tablist" aria-label="Results">
          <button role="tab" aria-selected={tab === 'result'} className={tab === 'result' ? 'tab on' : 'tab'} onClick={() => setTab('result')}>Your result</button>
          <button role="tab" aria-selected={tab === 'others'} className={tab === 'others' ? 'tab on' : 'tab'} onClick={() => { setTab('others'); p.onOthers(); }}>See how others did</button>
        </div>

        {tab === 'result' ? (
          <div className="result">
            <div className="verdict">
              {p.day.medal ? <MedalBadge medal={p.day.medal} size={64} /> : null}
              <div>
                <h2 className="verdict-line">{v.line}</h2>
                <p className="muted">{v.sub}</p>
              </div>
            </div>
            <div className="facts">
              {p.day.best !== null ? <span>Locked in on attempt {lastAttempt} of {MAX_LOCKINS}</span> : null}
              {p.loggedIn && p.isToday ? (
                <span className="streak"><FlameGlyph /> {p.streak.current}-day streak</span>
              ) : null}
            </div>
            <h3 className="section">Everyone today</h3>
            <Histogram histogram={p.reveal.stats.histogram} par={p.puzzle.par} mine={mineCount} />
            <p className="fine">{p.reveal.stats.solved} solved of {Math.max(p.reveal.stats.players, p.reveal.stats.solved)} who played.</p>
            <div className="actions">
              {p.day.best !== null && p.loggedIn ? (
                <button className="btn primary" disabled={p.day.shared || p.sharing} onClick={p.onShare}>
                  {p.day.shared ? 'Shared' : p.sharing ? 'Sharing…' : 'Share result'}
                </button>
              ) : null}
              {!p.loggedIn ? <button className="btn primary" onClick={p.onLogin}>Log in to keep a streak</button> : null}
              {p.flairAvailable && p.loggedIn && p.streak.current >= 2 ? (
                <button className="btn" onClick={p.onFlair}>Wear streak flair</button>
              ) : null}
            </div>
            {p.day.best !== null && p.loggedIn && !p.day.shared ? (
              <p className="fine">Share result posts a spoiler-free comment from your account. Nothing else is posted.</p>
            ) : null}
            <p className="next"><span>Next gallery opens in</span> <Countdown to={p.nextPuzzleAt} offset={p.clockOffset} /></p>
          </div>
        ) : (
          <div className="others">
            <h3 className="section">First to hit par today</h3>
            {p.reveal.leaderboards.earliestPar.length ? (
              <ol className="board-list">
                {p.reveal.leaderboards.earliestPar.map((r, i) => (
                  <li key={r.name} className={p.reveal.leaderboards.me?.earliestPar === i + 1 ? 'me' : undefined}>
                    <span>u/{r.name}</span><span className="muted">{fmtElapsed(r.value)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">Nobody has matched par yet.</p>}
            <h3 className="section">Most diamonds, all time</h3>
            {p.reveal.leaderboards.diamonds.length ? (
              <ol className="board-list">
                {p.reveal.leaderboards.diamonds.map((r, i) => (
                  <li key={r.name} className={p.reveal.leaderboards.me?.diamonds === i + 1 ? 'me' : undefined}>
                    <span>u/{r.name}</span><span className="muted">{r.value}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">No diamonds yet.</p>}
            {p.reveal.leaderboards.me?.diamonds ? (
              <p className="fine">You're #{p.reveal.leaderboards.me.diamonds} on the diamond board.</p>
            ) : null}
            <p className="fine">Results are in the comments too, under the pinned thread.</p>
          </div>
        )}
      </div>
    </div>
  );
}
