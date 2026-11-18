/**
 * Tiny synthesized sounds (no audio files). Muted by default; audio only
 * starts after a user gesture and is suspended when the post scrolls away.
 */
let ctx: AudioContext | null = null;
let enabled = false;

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (!on && ctx) void ctx.suspend();
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && ctx) void ctx.suspend();
  });
}

function tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + Math.min(0.012, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Soft mechanical click: placing a camera. */
export const sfxPlace = () => { tone(1250, 0.05, 0.06, 'triangle'); tone(620, 0.08, 0.04, 'sine', 0.01); };
export const sfxRemove = () => tone(420, 0.07, 0.05, 'triangle');
/** Coverage reached 100%: a warm open fifth. */
export const sfxBloom = () => { tone(392, 0.9, 0.05); tone(587.3, 0.9, 0.04, 'sine', 0.06); tone(784, 1.1, 0.03, 'sine', 0.12); };
/** Solve: rising arpeggio. */
export const sfxSolve = () => [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(f, 0.6, 0.045, 'sine', i * 0.09));
export const sfxNope = () => tone(180, 0.12, 0.05, 'square');
