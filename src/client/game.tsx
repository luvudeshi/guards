import './index.css';

import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  type InitResponse,
  bestAttemptPositions,
  type LockInResponse,
  MAX_LOCKINS,
  MEDAL_NAME,
  type PlayerDay,
  type Reveal,
} from '../shared/api.ts';
import { Board } from './lib/board.ts';
import { api } from './lib/api.ts';
import { loginPrompt, toast } from './lib/devvit.ts';
import { setSoundEnabled, sfxBloom, sfxNope, sfxPlace, sfxRemove, sfxSolve } from './lib/sound.ts';
import { track } from './lib/analytics.ts';
import { GameCanvas } from './components/GameCanvas.tsx';
import { CameraGlyph, MedalBadge, Pips, Placard, Toggle } from './components/bits.tsx';
import { Tutorial } from './components/Tutorial.tsx';
import { EndScreen } from './components/EndScreen.tsx';

const HINT_AFTER_MS = 60_000;

type LockSheet = Extract<LockInResponse, { ok: true }>;

function App() {
  const [init, setInit] = useState<InitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'loading' | 'tutorial' | 'play' | 'end'>('loading');
  const [day, setDay] = useState<PlayerDay | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [streak, setStreak] = useState({ current: 0, best: 0 });
  const [, setTick] = useState(0);
  const [bloom, setBloom] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<LockSheet | null>(null);
  const [hint, setHint] = useState<{ p: { x: number; y: number }; r: number; start: number } | null>(null);
  const [hintOffered, setHintOffered] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sound, setSound] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [sharing, setSharing] = useState(false);
  const wasComplete = useRef(false);
  const playStart = useRef(0);
  const [clockOffset, setClockOffset] = useState(0);

  const board = useMemo(() => {
    if (!init) return null;
    const b = Board.fromPuzzle(init.puzzle);
    // Returning after finishing: show the layout you locked in.
    const pos = init.day.finished || init.day.attempts.length >= MAX_LOCKINS ? bestAttemptPositions(init.day) : null;
    if (pos) b.setCameras(pos.map(([x, y]) => ({ x, y })));
    return b;
  }, [init]);

  useEffect(() => {
    api.init().then((r) => {
      setClockOffset(r.now - Date.now());
      setInit(r);
      setDay(r.day);
      setStreak(r.streak);
      setSound(r.prefs.sound);
      setSoundEnabled(r.prefs.sound);
      if (r.prefs.reducedMotion) setReducedMotion(true);
      if (r.reveal) setReveal(r.reveal);
      const finished = r.day.finished || r.day.attempts.length >= MAX_LOCKINS;
      setMode(finished ? 'end' : r.tutorialSeen ? 'play' : 'tutorial');
      track({ name: 'app_ready' });
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load the gallery.'));
  }, []);

  useEffect(() => {
    if (mode !== 'play') return;
    playStart.current = Date.now();
    const t = setInterval(() => {
      if (!hintOffered && board && !board.complete && !day?.hintUsed && Date.now() - playStart.current > HINT_AFTER_MS) {
        setHintOffered(true);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [mode, board, hintOffered, day?.hintUsed]);

  const onChange = useCallback((b: Board) => {
    setTick((t) => t + 1);
    if (b.complete && !wasComplete.current) {
      track({ name: 'lit_100', cameras: b.cameras.length });
      setBloom((x) => x + 1);
      sfxBloom();
      setHint(null);
    }
    wasComplete.current = b.complete;
  }, []);

  const finish = useCallback(async () => {
    setBusy(true);
    try {
      const r = await api.finish();
      setDay(r.day);
      setReveal(r.reveal);
      setSheet(null);
      const pos = bestAttemptPositions(r.day);
      if (pos && board) board.setCameras(pos.map(([x, y]) => ({ x, y })));
      setMode('end');
      track({ name: 'finish', solved: r.day.best !== null, cameras: r.day.best, par: init?.puzzle.par ?? 0 });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not reveal the answer.');
    } finally {
      setBusy(false);
    }
  }, [init, board]);

  const lockIn = async () => {
    if (!board || !init || busy) return;
    setBusy(true);
    try {
      const r = await api.lockIn({ cameras: board.toXY(), hintUsed: !!day?.hintUsed });
      if (!r.ok) {
        sfxNope();
        toast(r.message);
        return;
      }
      sfxSolve();
      setDay(r.day);
      setStreak(r.streak);
      track({ name: 'attempt_locked', attempt: r.day.attempts.length, cameras: r.attempt.cameras });
      track({ name: 'solved', cameras: r.attempt.cameras, medal: r.attempt.medal, par: init.puzzle.par });
      if (r.streakExtended) track({ name: 'streak_extended', streak: r.streak.current });
      if (r.day.attempts.length >= MAX_LOCKINS || !r.saved) {
        if (r.saved) await finish();
        else setSheet(r);
      } else {
        setSheet(r);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Lock-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const showHint = async () => {
    if (!board) return;
    const spot = board.hiddenDarkSpot();
    if (!spot) return;
    setHint({ ...spot, start: performance.now() });
    setHintOffered(false);
    setDay((d) => (d ? { ...d, hintUsed: true } : d));
    track({ name: 'hint_used' });
    try { await api.hint(); } catch { /* the client flag still caps the medal */ }
  };

  const share = async () => {
    setSharing(true);
    try {
      const r = await api.share();
      toast(r.message);
      if (r.ok && r.day) { setDay(r.day); track({ name: 'shared' }); }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not post your result.');
    } finally {
      setSharing(false);
    }
  };

  const flair = async () => {
    try { toast((await api.flair()).message); } catch (e) { toast(e instanceof Error ? e.message : 'Flair failed.'); }
  };

  const savePrefs = (p: { sound?: boolean; reducedMotion?: boolean }) => {
    if (p.sound !== undefined) { setSound(p.sound); setSoundEnabled(p.sound); }
    if (p.reducedMotion !== undefined) setReducedMotion(p.reducedMotion);
    if (init?.loggedIn) void api.prefs(p).catch(() => undefined);
  };

  if (error) {
    return (
      <main className="app center">
        <p>{error}</p>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
  if (!init || !board || !day || mode === 'loading') {
    return <main className="app center"><p className="muted">Unlocking the gallery…</p></main>;
  }

  if (mode === 'tutorial') {
    return (
      <main className="app">
        <Tutorial
          reducedMotion={reducedMotion}
          onDone={() => {
            setMode('play');
            if (init.loggedIn) void api.prefs({ tutorialSeen: true }).catch(() => undefined);
          }}
        />
      </main>
    );
  }

  if (mode === 'end' && reveal) {
    return (
      <main className="app">
        <header className="top">
          <Placard n={init.puzzle.n} par={init.puzzle.par} difficulty={init.puzzle.difficulty} />
        </header>
        <EndScreen
          puzzle={init.puzzle}
          board={board}
          day={day}
          reveal={reveal}
          streak={streak}
          isToday={init.isToday}
          loggedIn={init.loggedIn}
          nextPuzzleAt={init.nextPuzzleAt}
          clockOffset={clockOffset}
          reducedMotion={reducedMotion}
          flairAvailable={init.flairAvailable}
          sharing={sharing}
          onShare={share}
          onFlair={flair}
          onLogin={loginPrompt}
          onOthers={() => undefined}
        />
      </main>
    );
  }

  const left = MAX_LOCKINS - day.attempts.length;
  const cov = board.coverage;
  const n = board.cameras.length;

  return (
    <main className="app">
      <header className="top">
        <Placard n={init.puzzle.n} par={init.puzzle.par} difficulty={init.puzzle.difficulty} />
        <button className="icon-btn" aria-label="Settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1.8" fill="currentColor" /><circle cx="10" cy="10" r="1.8" fill="currentColor" /><circle cx="16" cy="10" r="1.8" fill="currentColor" /></svg>
        </button>
      </header>
      {settingsOpen ? (
        <div className="settings" role="dialog" aria-label="Settings">
          <Toggle label="Sound" checked={sound} onChange={(v) => savePrefs({ sound: v })} />
          <Toggle label="Reduce motion" checked={reducedMotion} onChange={(v) => savePrefs({ reducedMotion: v })} />
          <button className="link-btn" onClick={() => { setSettingsOpen(false); setMode('tutorial'); }}>Replay the tutorial</button>
        </div>
      ) : null}

      <GameCanvas
        board={board}
        interactive={!sheet && !busy}
        reducedMotion={reducedMotion}
        bloomKey={bloom}
        hint={hint}
        label={`Gallery floor plan, ${cov.percent}% lit by ${n} cameras`}
        onChange={onChange}
        onPlace={(b) => { sfxPlace(); track({ name: 'puzzle_started', n: init.puzzle.n }); track({ name: 'camera_placed', count: b.cameras.length }); if (init.loggedIn && b.cameras.length === 1) void api.start().catch(() => undefined); }}
        onRemove={() => sfxRemove()}
        onReject={() => sfxNope()}
      />

      {hintOffered && !hint ? (
        <div className="hint-offer">
          <span>Stuck? A hint shows the hardest dark corner.</span>
          <button className="btn small" onClick={showHint}>Show a hint</button>
          <span className="muted small">Caps today's medal at gold</span>
        </div>
      ) : null}

      <footer className="hud">
        <div className="status">
          <span className={cov.percent === 100 ? 'lit full' : 'lit'} aria-live="polite">
            <span className="lit-num">{cov.percent}%</span> lit
          </span>
          <span className="cams"><CameraGlyph /> {n} {n === 1 ? 'camera' : 'cameras'}</span>
          <Pips left={left} total={MAX_LOCKINS} />
        </div>
        <div className="buttons">
          <button className="btn" disabled={!n || busy} onClick={() => { board.clear(); onChange(board); setHint(null); }}>Clear</button>
          <button className="btn primary grow" disabled={!board.complete || busy} onClick={lockIn}>
            {busy ? 'Checking…' : board.complete ? `Lock in ${n}` : 'Light 100% to lock in'}
          </button>
        </div>
        <p className="muted small hud-note">{left} of {MAX_LOCKINS} lock-ins left today. Your fewest cameras counts.</p>
      </footer>

      {sheet ? (
        <div className="sheet" role="dialog" aria-label="Locked in">
          <div className="sheet-body">
            <MedalBadge medal={sheet.attempt.medal} size={48} />
            <div>
              <h2>{MEDAL_NAME[sheet.attempt.medal]}: {sheet.attempt.cameras} {sheet.attempt.cameras === 1 ? 'camera' : 'cameras'}</h2>
              <p className="muted">
                {sheet.belowPar ? `Under par! Our solver needed ${init.puzzle.par}.`
                  : sheet.attempt.cameras === init.puzzle.par ? 'Right on par.'
                    : `Par is ${init.puzzle.par}. Can you do it with one fewer?`}
                {!sheet.saved ? ' Log in to save it.' : ''}
              </p>
            </div>
          </div>
          <div className="buttons">
            {sheet.saved && left > 0 ? (
              <button className="btn" onClick={() => { setSheet(null); playStart.current = Date.now(); }}>
                Try again ({left} left)
              </button>
            ) : null}
            <button className="btn primary grow" disabled={busy} onClick={finish}>Reveal answer</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
