/**
 * Local preview backend: runs the real request handlers against an in-memory
 * store, so the client can be played in a normal browser without Reddit.
 * Page query params (read from the Referer):
 *   ?n=12        play puzzle #12 (default: today's)
 *   ?anon=1      act as a logged-out player
 *   ?reset=1     wipe all in-memory state
 *   ?day=+1      shift the clock (simulate tomorrow for streaks)
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MemoryStore } from '../../src/server/core/store.ts';
import {
  type Ctx,
  handleFinish,
  handleFlair,
  handleHint,
  handleInit,
  handleLockIn,
  handlePrefs,
  handleShare,
  handleStart,
} from '../../src/server/core/handlers.ts';
import { K } from '../../src/server/core/game.ts';
import { getPuzzle } from '../../src/server/core/bank.ts';
import { puzzleNumberFor } from '../../src/shared/schedule.ts';

let store = new MemoryStore();
const comments: string[] = [];
const seeded = new Set<number>();

/** Fake community results so the histogram and leaderboards have something in them. */
async function seed(n: number) {
  if (seeded.has(n)) return;
  seeded.add(n);
  const p = getPuzzle(n);
  if (!p) return;
  const dist = [0.12, 0.31, 0.27, 0.16, 0.09, 0.05];
  const players = 240 + ((n * 37) % 160);
  for (let i = 0; i < dist.length; i++) await store.hIncrBy(K.hist(n), String(p.par + i), Math.round(players * dist[i]!));
  await store.hSet(K.stats(n), { solved: String(players), players: String(Math.round(players * 1.18)) });
  const names = ['quietcurator', 'nightwatch_ana', 'lumen_bee', 'gallery_rat', 'vantablack_tea', 'corner_case'];
  for (const [i, name] of names.entries()) {
    await store.zAdd(K.lbPar(n), { member: name, score: (i + 1) * 7 * 60_000 + i * 13_000 });
    await store.zAdd(K.lbDiamonds(), { member: name, score: 30 - i * 4 });
  }
}

function query(req: IncomingMessage): URLSearchParams {
  try {
    return new URL(req.headers.referer ?? 'http://x/').searchParams;
  } catch {
    return new URLSearchParams();
  }
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const q = query(req);
  if (q.get('reset') === '1' && url.pathname === '/api/init') {
    store = new MemoryStore();
    seeded.clear();
    comments.length = 0;
  }
  const shift = Number(q.get('day') ?? '0') || 0;
  const now = Date.now() + shift * 86_400_000;
  const todayN = puzzleNumberFor(now);
  const n = Number(q.get('n') ?? '') || todayN;
  await seed(n);
  const anon = q.get('anon') === '1';
  const ctx: Ctx = {
    store,
    uid: anon ? null : 't2_preview',
    username: anon ? null : 'preview_player',
    n,
    now,
    todayN,
    flairAvailable: true,
    postComment: async (text) => { comments.push(text); console.log(`[mock] comment posted:\n${text}`); },
    setFlair: async (text) => { console.log(`[mock] flair set: ${text}`); },
  };
  const send = (status: number, data: unknown) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(data));
  };
  try {
    const b = req.method === 'POST' ? await body(req) : {};
    switch (url.pathname) {
      case '/api/init': return send(200, await handleInit(ctx));
      case '/api/start': return send(200, await handleStart(ctx));
      case '/api/lock-in': return send(200, await handleLockIn(ctx, b));
      case '/api/hint': return send(200, await handleHint(ctx));
      case '/api/finish': return send(200, await handleFinish(ctx));
      case '/api/share': return send(200, await handleShare(ctx));
      case '/api/flair': return send(200, await handleFlair(ctx));
      case '/api/prefs': return send(200, await handlePrefs(ctx, b));
      case '/api/_comments': return send(200, comments);
      default: return send(404, { status: 'error', message: 'not found' });
    }
  } catch (e) {
    console.error(e);
    return send(500, { status: 'error', message: e instanceof Error ? e.message : 'error' });
  }
}
