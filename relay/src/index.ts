/**
 * Thodari relay — Cloudflare Worker + one Durable Object per room.
 *
 *   POST /rooms/:code        create room  {name, context, organizerId} → 201 | 409
 *   GET  /rooms/:code        room info → 200 | 404
 *   POST /rooms/:code/sync   {user, loc?, voice?, since?} → {members, voices, cursor}
 *        send my position (and optionally a push-to-talk clip), get everyone's
 *        positions plus clips newer than `since` (relay clock).
 *
 *   GET  /j/:code            invite page: opens the app, or offers the APK download
 *   GET  /download           newest Android APK (GitHub release)
 *   GET  /.well-known/assetlinks.json   lets Android open /j/ links straight in the app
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

interface Voice {
  from: string;
  name: string;
  color: string;
  mime: string;
  data: string; // base64 audio, ≤ ~10 s of Opus
  dur: number;  // seconds
  ts: number;   // relay clock (ms)
}

const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
const MEMBER_TTL_MS = 12 * 60 * 60 * 1000;
const VOICE_TTL_MS = 30 * 60 * 1000;
const VOICE_MAX_B64 = 90_000; // ~65 KB of audio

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

const APK_URL = 'https://github.com/deepakraaaj/Thodari/releases/latest/download/Thodari.apk';
const ANDROID_PACKAGE = 'com.thodari.app';
// SHA-256 of the certificate the APK is signed with (add the release key's here too)
const APP_CERTS = ['74:4E:41:15:63:2F:93:9E:98:EC:30:58:67:A6:67:AC:D0:35:1B:0B:7B:32:E4:DC:62:7E:32:68:E8:87:CB:AC'];

const ACTIVITY: Record<string, string> = {
  biker: 'Bike ride', trekking: 'Trek', convoy: 'Road trip', family: 'Family outing',
  pilgrimage: 'Pilgrimage', tour_guide: 'Tour group', delivery: 'Team on the move',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function invitePage(code: string, meta: RoomMeta | null): Response {
  const open = `intent://join/${code}#Intent;scheme=thodari;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(APK_URL)};end`;
  const title = meta ? esc(meta.name) : 'This ride has ended';
  const sub = meta
    ? `${ACTIVITY[meta.context] ?? 'Ride'} on Thodari. Join to see everyone on one map and get an alert if anyone falls behind.`
    : 'Ask your group for a new invite link.';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${meta ? `Join ${title} on Thodari` : 'Thodari'}</title>
<meta property="og:title" content="${meta ? `Join ${title} on Thodari` : 'Thodari'}">
<meta property="og:description" content="No one gets left behind. Tap to join the ride.">
<meta name="theme-color" content="#FAFAF7">
<style>
*{box-sizing:border-box;margin:0}body{font-family:ui-rounded,"SF Pro Rounded","Nunito",system-ui,sans-serif;background:#FAFAF7;color:#11201A;
min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:48px 22px 28px;text-align:center}
.logo{width:76px;height:76px;border-radius:20px;background:#0FA56E;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 24px rgba(11,125,83,.28)}
.brand{font-weight:900;font-size:15px;letter-spacing:.14em;text-transform:uppercase;color:#7C8A84;margin-top:14px}
h1{font-size:27px;font-weight:900;letter-spacing:-.02em;margin-top:26px;line-height:1.2}
p{font-weight:700;color:#7C8A84;margin-top:10px;max-width:340px;line-height:1.45}
.code{display:flex;gap:6px;margin-top:22px}.code span{width:40px;height:52px;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;
font-size:24px;font-weight:900;box-shadow:inset 0 0 0 2px #ECEFEA,0 4px 0 #ECEFEA}
.btns{width:100%;max-width:380px;display:flex;flex-direction:column;gap:14px;margin-top:auto;padding-top:34px}
a.btn{display:flex;align-items:center;justify-content:center;min-height:56px;border-radius:18px;font-weight:900;font-size:15px;letter-spacing:.06em;
text-transform:uppercase;text-decoration:none}
.p{background:#0FA56E;color:#fff;box-shadow:0 5px 0 #0B7D53}.s{background:#fff;color:#0B7D53;box-shadow:inset 0 0 0 2px #ECEFEA,0 4px 0 #ECEFEA}
a.btn:active{transform:translateY(4px);box-shadow:none}
.steps{font-size:13.5px;margin-top:4px}.ios{display:none}
</style></head><body>
<div class="logo"><svg width="54" height="54" viewBox="0 0 100 100"><path d="M42 22V60c0 12 7 18 19 18h3" stroke="#fff" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M28 41h30" stroke="#fff" stroke-width="13" stroke-linecap="round"/><circle cx="82" cy="78" r="7.5" fill="#fff" opacity=".6"/></svg></div>
<div class="brand">Thodari</div>
<h1>${meta ? `You're invited to<br>${title}` : title}</h1>
<p>${sub}</p>
${meta ? `<div class="code">${code.split('').map((c) => `<span>${c}</span>`).join('')}</div>` : ''}
${meta ? `<div class="btns">
<a class="btn p" href="${open}">Open in Thodari</a>
<a class="btn s" href="/download">Get the app for Android</a>
<p class="steps">New to Thodari? Install it, then tap <b>Open in Thodari</b> again, or enter the code above.</p>
<p class="steps ios">Thodari is on Android for now. iPhone is coming soon.</p>
</div>` : ''}
<script>if(/iPhone|iPad/.test(navigator.userAgent))document.querySelector('.ios')&&(document.querySelector('.ios').style.display='block');</script>
</body></html>`;
  return new Response(html, { status: meta ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const path = new URL(req.url).pathname;

    if (path === '/.well-known/assetlinks.json') {
      return json([{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: APP_CERTS },
      }]);
    }
    if (path === '/download') return Response.redirect(APK_URL, 302);

    const invite = path.match(/^\/j\/([A-Za-z0-9]{6})\/?$/);
    if (invite && req.method === 'GET') {
      const c = invite[1].toUpperCase();
      if (!CODE_RE.test(c)) return invitePage(c, null);
      const res = await env.ROOMS.get(env.ROOMS.idFromName(c)).fetch(`https://relay/rooms/${c}`);
      return invitePage(c, res.ok ? ((await res.json()) as RoomMeta) : null);
    }

    const [, code] = path.match(/^\/rooms\/([^/]+)(?:\/(sync))?$/) ?? [];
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

    // Push-to-talk clip
    const v = body.voice as Record<string, unknown> | undefined;
    const mime = str(v?.mime, 40);
    const data = str(v?.data, VOICE_MAX_B64);
    const dur = num(v?.dur);
    if (v && mime?.startsWith('audio/') && data && dur !== null && dur > 0 && dur <= 15) {
      const clip: Voice = {
        from: id, name: str(u.name, 30) ?? 'Rider', color: str(u.color, 16) ?? '#888888',
        mime, data, dur, ts: now,
      };
      await this.ctx.storage.put(`v:${String(now).padStart(15, '0')}:${id}`, clip);
    }

    // Clips newer than the caller's cursor (no backlog for a fresh joiner), never their own
    const since = num(body.since) ?? now;
    const voices: Voice[] = [];
    const oldVoices: string[] = [];
    for (const [key, c] of await this.ctx.storage.list<Voice>({ prefix: 'v:' })) {
      if (now - c.ts > VOICE_TTL_MS) oldVoices.push(key);
      else if (c.ts > since && c.from !== id) voices.push(c);
    }
    if (oldVoices.length) await this.ctx.storage.delete(oldVoices);

    const all = await this.ctx.storage.list<Member>({ prefix: 'm:' });
    const members: Member[] = [];
    const stale: string[] = [];
    for (const [key, m] of all) {
      if (now - m.ts > MEMBER_TTL_MS) stale.push(key);
      else members.push(m);
    }
    if (stale.length) await this.ctx.storage.delete(stale);

    return json({ members, now, voices, cursor: Math.max(since, now) });
  }
}
