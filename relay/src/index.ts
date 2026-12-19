/**
 * GroupTrace relay — Cloudflare Worker + one Durable Object per room.
 *
 *   POST /rooms/:code        create room  {name, context, organizerId} → 201 | 409
 *   GET  /rooms/:code        room info → 200 | 404
 *   POST /rooms/:code/sync   {user, loc?} → {members}   (send my position, get everyone's)
 *
 * Plain request/response, no sockets: a phone makes one request per sync
 * interval, which works with the screen locked and lets the radio sleep.
 */
import { DurableObject } from 'cloudflare:workers';

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

interface RoomMeta {
  code: string;
  name: string;
  context: string;
  organizerId: string;
  createdAt: number;
}

interface Member {
  id: string;
  name: string;
  color: string;
  role: string;
  lat: number;
  lng: number;
  acc: number | null;
  spd: number | null;
  hdg: number | null;
  ts: number; // server receive time (ms)
}

const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
const MEMBER_TTL_MS = 12 * 60 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });

const str = (v: unknown, max: number) =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const [, code] = new URL(req.url).pathname.match(/^\/rooms\/([^/]+)(?:\/(sync))?$/) ?? [];
    if (!code || !CODE_RE.test(code)) return json({ error: 'not found' }, 404);

    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

export class Room extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const isSync = req.url.endsWith('/sync');
    const meta = await this.ctx.storage.get<RoomMeta>('meta');

    if (req.method === 'GET' && !isSync) {
      return meta ? json(meta) : json({ error: 'not found' }, 404);
    }
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'bad json' }, 400);
    }

    if (!isSync) return this.create(meta, body, new URL(req.url).pathname.split('/')[2]);
    if (!meta) return json({ error: 'not found' }, 404);
    return this.sync(body);
  }

  private async create(existing: RoomMeta | undefined, body: Record<string, unknown>, code: string) {
    if (existing) return json({ error: 'exists' }, 409);
    const name = str(body.name, 60);
    const context = str(body.context, 20);
    const organizerId = str(body.organizerId, 64);
    if (!name || !context || !organizerId) return json({ error: 'invalid room' }, 400);

    const meta: RoomMeta = { code, name, context, organizerId, createdAt: Date.now() };
    await this.ctx.storage.put('meta', meta);
    return json(meta, 201);
  }

  private async sync(body: Record<string, unknown>) {
    const u = (body.user ?? {}) as Record<string, unknown>;
    const id = str(u.id, 64);
    if (!id) return json({ error: 'invalid user' }, 400);

    const loc = body.loc as Record<string, unknown> | undefined;
    const lat = num(loc?.lat);
    const lng = num(loc?.lng);
    if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      const member: Member = {
        id,
        name: str(u.name, 30) ?? 'Rider',
        color: str(u.color, 16) ?? '#888888',
        role: str(u.role, 16) ?? 'member',
        lat,
        lng,
        acc: num(loc?.acc),
        spd: num(loc?.spd),
        hdg: num(loc?.hdg),
        ts: Date.now(),
      };
      await this.ctx.storage.put(`m:${id}`, member);
    }

    const now = Date.now();
    const all = await this.ctx.storage.list<Member>({ prefix: 'm:' });
    const members: Member[] = [];
    const stale: string[] = [];
    for (const [key, m] of all) {
      if (now - m.ts > MEMBER_TTL_MS) stale.push(key);
      else members.push(m);
    }
    if (stale.length) await this.ctx.storage.delete(stale);

    return json({ members, now });
  }
}
