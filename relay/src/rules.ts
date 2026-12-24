/** The relay's decisions, apart from storage and sockets so they can be tested. */

const HOUR = 60 * 60 * 1000;
export const ROOM_TTL_MS = 24 * HOUR;   // after the last activity
export const MEMBER_TTL_MS = 12 * HOUR;
export const VOICE_TTL_MS = 30 * 60 * 1000;
export const MAX_MEMBERS = 50;
export const MAX_BODY_BYTES = 100 * 1024; // the longest voice clip is 90,000 characters

type Entries = Map<string, { ts?: number; createdAt?: number; usedAt?: number }>;

const ttl = (key: string) => (/^[vn]:/.test(key) ? VOICE_TTL_MS : MEMBER_TTL_MS);

/**
 * What to do with everything a room has stored: end the room, or delete what's too old and look
 * again at `next`. `last`: when it was last used. `connected`: a phone in the ride is on the line, so the room is in use now.
 */
export function plan(entries: Entries, now: number, connected: boolean): { end: boolean; stale: string[]; next: number; last: number } {
  const stale: string[] = [];
  let last = connected ? now : 0;
  let next = Infinity;
  for (const [key, e] of entries) {
    last = Math.max(last, e.ts ?? e.usedAt ?? e.createdAt ?? 0);
    if (e.ts === undefined) continue; // the room itself
    const until = e.ts + ttl(key);
    if (until <= now) stale.push(key);
    else next = Math.min(next, until);
  }
  return { end: now - last >= ROOM_TTL_MS, stale, next: Math.min(next, last + ROOM_TTL_MS), last };
}

/**
 * Room for one more? Null: full. Otherwise the records to drop for them: only of people who
 * left (longest ago first) or haven't been heard for 12 h.
 */
export function makeRoom(people: Map<string, { st: string; ts: number }>, now: number): string[] | null {
  const over = people.size - MAX_MEMBERS + 1;
  if (over <= 0) return [];
  const gone = [...people].filter(([, p]) => p.st === 'left' || now - p.ts > MEMBER_TTL_MS).sort(([, a], [, b]) => a.ts - b.ts);
  return gone.length < over ? null : gone.slice(0, over).map(([key]) => key);
}

/** The oldest keys beyond the `max` newest. */
export function overflow(entries: Map<string, { ts: number }>, max: number): string[] {
  return [...entries].sort(([, a], [, b]) => b.ts - a.ts).slice(max).map(([key]) => key);
}

/** Every app version says who it is in every message; `id` is the one its connection was opened with. */
export function isUser(u: unknown, id?: string): boolean {
  const { id: uid, name } = (u ?? {}) as Record<string, unknown>;
  return typeof uid === 'string' && uid.length > 0 && uid.length <= 64 && (id === undefined || uid === id)
    && typeof name === 'string' && name.trim() !== '';
}

export const readColor = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#888888');

/** Who to count a request against. A home or phone gets a whole IPv6 /64, so that counts as one. */
export function ipKey(ip: string | null): string {
  if (!ip) return 'unknown';
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(Math.max(0, zeros)).fill('0'), ...right].slice(0, 4).join(':');
}

/** The body as text, or null as soon as it's over `max` bytes. */
export async function readBody(req: Request, max = MAX_BODY_BYTES): Promise<string | null> {
  if (Number(req.headers.get('Content-Length')) > max) return null;
  if (!req.body) return '';
  const reader = req.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
}
