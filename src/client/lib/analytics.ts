/**
 * Game analytics events. Mapped onto Devvit Journeys (see docs/ANALYTICS.md):
 *   puzzle_started   -> Journey.Start (first committed camera placement)
 *   camera_placed    -> Journey.Interaction
 *   attempt_locked   -> Journey.Progress (attempt / 3)
 *   solved           -> Journey.Interaction (cameras, medal)
 *   shared           -> Journey.Interaction
 *   streak_extended  -> Journey.Interaction
 *   finish           -> Journey.End { complete, game: { win, score } }
 * Until @devvit/analytics is wired in, events are logged to the console.
 */
export type GameEvent =
  | { name: 'app_ready' }
  | { name: 'puzzle_started'; n: number }
  | { name: 'camera_placed'; count: number }
  | { name: 'attempt_locked'; attempt: number; cameras: number }
  | { name: 'solved'; cameras: number; medal: string; par: number }
  | { name: 'shared' }
  | { name: 'streak_extended'; streak: number }
  | { name: 'hint_used' }
  | { name: 'finish'; solved: boolean; cameras: number | null; par: number };

let started = false;

export function track(e: GameEvent): void {
  if (e.name === 'puzzle_started') {
    if (started) return;
    started = true;
  }
  console.debug('[guards:event]', e);
}
