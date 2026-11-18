import { telemetry } from '@devvit/analytics/client/reddit';
import { inReddit } from './devvit.ts';

/**
 * Game events mapped onto Devvit Journeys (server: /api/telemetry, the official
 * router). Rules from the docs: Journey.Start only on an explicit, committed user
 * action (here: the first camera placed, on pointer-up), progress is monotonic,
 * no PII in action / actionDetails.
 *
 *   app_ready        -> App.Ready
 *   puzzle_started   -> Journey.Start (first committed camera placement)
 *   camera_placed    -> Journey.Interaction (throttled)
 *   lit_100          -> Journey.Progress 0.4 (first time the floor is fully lit)
 *   attempt_locked   -> Journey.Progress 0.6 / 0.75 / 0.9 for lock-in 1 / 2 / 3
 *   solved           -> Journey.Interaction (cameras, par, medal)
 *   shared, streak_extended, hint_used -> Journey.Interaction
 *   finish           -> Journey.End { complete: true, game: { win, score = best camera count } }
 */
export type GameEvent =
  | { name: 'app_ready' }
  | { name: 'puzzle_started'; n: number }
  | { name: 'camera_placed'; count: number }
  | { name: 'lit_100'; cameras: number }
  | { name: 'attempt_locked'; attempt: number; cameras: number }
  | { name: 'solved'; cameras: number; medal: string; par: number }
  | { name: 'shared' }
  | { name: 'streak_extended'; streak: number }
  | { name: 'hint_used' }
  | { name: 'finish'; solved: boolean; cameras: number | null; par: number };

let started = false;
let readySent = false;
let lit100Sent = false;
let progress = 0;
let lastPlaced = 0;
let queue: Promise<void> = Promise.resolve();

type Receipt = { receipt?: { status: string; message: string } };

function log(e: GameEvent, r?: Receipt | void) {
  console.debug('[guards:journey]', e.name, r && 'receipt' in r ? r.receipt?.status : '');
}

async function send(e: GameEvent): Promise<Receipt | void> {
  switch (e.name) {
    case 'app_ready':
      return telemetry.appReady();
    case 'puzzle_started':
      return telemetry.startJourney();
    case 'camera_placed':
      return telemetry.interaction({ action: 'camera_placed', actionDetails: `count:${e.count}` });
    case 'lit_100':
      return bump(0.4, 'lit_100', `cameras:${e.cameras}`);
    case 'attempt_locked':
      return bump([0.6, 0.75, 0.9][Math.min(2, e.attempt - 1)]!, 'attempt_locked', `attempt:${e.attempt};cameras:${e.cameras}`);
    case 'solved':
      return telemetry.interaction({ action: 'solved', actionDetails: `cameras:${e.cameras};par:${e.par};medal:${e.medal}` });
    case 'shared':
      return telemetry.interaction({ action: 'shared' });
    case 'streak_extended':
      return telemetry.interaction({ action: 'streak_extended', actionDetails: `streak:${e.streak}` });
    case 'hint_used':
      return telemetry.interaction({ action: 'hint_used' });
    case 'finish':
      return telemetry.endJourney({
        complete: true,
        game: { win: e.solved, score: e.cameras ?? 0 },
      });
  }
}

function bump(p: number, action: string, actionDetails: string) {
  if (p <= progress) return Promise.resolve();
  progress = p;
  return telemetry.progress({ progress: p, action, actionDetails });
}

export function track(e: GameEvent): void {
  if (e.name === 'app_ready') {
    if (readySent) return;
    readySent = true;
  }
  if (e.name === 'puzzle_started') {
    if (started) return;
    started = true;
  }
  if (e.name === 'lit_100') {
    if (lit100Sent) return;
    lit100Sent = true;
  }
  if (e.name === 'camera_placed') {
    const now = Date.now();
    if (now - lastPlaced < 1500) return;
    lastPlaced = now;
  }
  // Interactions/progress before Journey.Start would auto-start a journey; keep
  // Start tied to the player's first committed action instead.
  if (!started && e.name !== 'app_ready' && e.name !== 'puzzle_started') return;
  if (!inReddit()) {
    log(e);
    return;
  }
  // Send in order so nothing races Journey.Start.
  queue = queue
    .then(() => send(e))
    .then((r) => log(e, r))
    .catch((err: unknown) => console.debug('[guards:journey] failed', e.name, err));
}
