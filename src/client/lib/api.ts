import type {
  FinishResponse,
  FlairResponse,
  InitResponse,
  LockInRequest,
  LockInResponse,
  Prefs,
  ShareResponse,
} from '../../shared/api.ts';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as T | { status: 'error'; message: string };
  if (!res.ok || (data && typeof data === 'object' && 'status' in data && data.status === 'error')) {
    throw new Error((data as { message?: string }).message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  init: () => call<InitResponse>('init'),
  start: () => call<{ ok: true }>('start', {}),
  lockIn: (req: LockInRequest) => call<LockInResponse>('lock-in', req),
  hint: () => call<{ ok: true }>('hint', {}),
  finish: () => call<FinishResponse>('finish', {}),
  share: () => call<ShareResponse>('share', {}),
  flair: () => call<FlairResponse>('flair', {}),
  prefs: (p: Partial<Prefs> & { tutorialSeen?: boolean }) => call<{ ok: true }>('prefs', p),
};
