/**
 * The subset of Devvit's Redis client the game uses. `redis` from
 * `@devvit/web/server` satisfies this structurally; MemoryStore implements it
 * for unit tests and the local preview server.
 */
export type ZMember = { member: string; score: number };
export type ZRangeOpts = { by: 'score' | 'lex' | 'rank'; reverse?: boolean; limit?: { offset: number; count: number } };

export type Store = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: { nx?: boolean; expiration?: Date }): Promise<string>;
  del(...keys: string[]): Promise<void>;
  incrBy(key: string, value: number): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(key: string, ...members: ZMember[]): Promise<number>;
  zRange(key: string, start: number | string, stop: number | string, options?: ZRangeOpts): Promise<ZMember[]>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zIncrBy(key: string, member: string, value: number): Promise<number>;
  zCard(key: string): Promise<number>;
};

export class MemoryStore implements Store {
  private s = new Map<string, string>();
  private h = new Map<string, Map<string, string>>();
  private z = new Map<string, Map<string, number>>();

  async get(k: string) { return this.s.get(k); }
  async set(k: string, v: string, o?: { nx?: boolean }) {
    if (o?.nx && this.s.has(k)) return '';
    this.s.set(k, v);
    return 'OK';
  }
  async del(...keys: string[]) { for (const k of keys) { this.s.delete(k); this.h.delete(k); this.z.delete(k); } }
  async incrBy(k: string, v: number) {
    const n = Number(this.s.get(k) ?? '0') + v;
    this.s.set(k, String(n));
    return n;
  }
  private hash(k: string) {
    let m = this.h.get(k);
    if (!m) { m = new Map(); this.h.set(k, m); }
    return m;
  }
  async hGet(k: string, f: string) { return this.h.get(k)?.get(f); }
  async hSet(k: string, fv: Record<string, string>) {
    const m = this.hash(k);
    let added = 0;
    for (const [f, v] of Object.entries(fv)) { if (!m.has(f)) added++; m.set(f, v); }
    return added;
  }
  async hSetNX(k: string, f: string, v: string) {
    const m = this.hash(k);
    if (m.has(f)) return 0;
    m.set(f, v);
    return 1;
  }
  async hGetAll(k: string) { return Object.fromEntries(this.h.get(k) ?? []); }
  async hIncrBy(k: string, f: string, v: number) {
    const m = this.hash(k);
    const n = Number(m.get(f) ?? '0') + v;
    m.set(f, String(n));
    return n;
  }
  private zset(k: string) {
    let m = this.z.get(k);
    if (!m) { m = new Map(); this.z.set(k, m); }
    return m;
  }
  async zAdd(k: string, ...members: ZMember[]) {
    const m = this.zset(k);
    let added = 0;
    for (const { member, score } of members) { if (!m.has(member)) added++; m.set(member, score); }
    return added;
  }
  private sorted(k: string) {
    return [...(this.z.get(k) ?? new Map<string, number>())]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
  }
  async zRange(k: string, start: number | string, stop: number | string, o?: ZRangeOpts) {
    let arr = this.sorted(k);
    if (o?.reverse) arr = arr.reverse();
    if (!o || o.by === 'rank') {
      const n = arr.length;
      const s = Number(start) < 0 ? n + Number(start) : Number(start);
      const e = Number(stop) < 0 ? n + Number(stop) : Number(stop);
      return arr.slice(s, e + 1);
    }
    if (o.by === 'score') {
      const lo = Number(start), hi = Number(stop);
      const res = arr.filter((x) => x.score >= Math.min(lo, hi) && x.score <= Math.max(lo, hi));
      return o.limit ? res.slice(o.limit.offset, o.limit.offset + o.limit.count) : res;
    }
    throw new Error('lex ranges not supported in MemoryStore');
  }
  async zScore(k: string, m: string) { return this.z.get(k)?.get(m); }
  async zRank(k: string, m: string) {
    const i = this.sorted(k).findIndex((x) => x.member === m);
    return i < 0 ? undefined : i;
  }
  async zIncrBy(k: string, m: string, v: number) {
    const z = this.zset(k);
    const n = (z.get(m) ?? 0) + v;
    z.set(m, n);
    return n;
  }
  async zCard(k: string) { return this.z.get(k)?.size ?? 0; }
}
