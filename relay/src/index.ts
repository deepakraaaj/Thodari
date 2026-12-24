/**
 * Thodari relay — Cloudflare Worker + one Durable Object per room.
 *
 *   POST /rooms/:code        create room  {name, context, organizerId} → 201 | 409
 *   GET  /rooms/:code        room info → 200 | 404
 *   POST /rooms/:code/sync   {user, loc?, voice?, since?} → {members, voices, cursor}
 *        send my position (and optionally a push-to-talk clip), get everyone's
 *        positions plus clips newer than `since` (relay clock).
 *
 *   GET  /rooms/:code/live?id=   WebSocket: the same sync messages, passed straight to
 *        everyone else who is connected. Sleeps (hibernates) between messages.
 *
 *   Both also carry `st` + `rings` (am I sharing, and whose approach rings my phone → `people`)
 *   `place` (where the ride is going) and `note` ("I reached …", "turn on location"). Older apps ignore what they don't know.
 *
 *   GET  /j/:code            invite page: opens the app, or offers the APK download
 *   GET  /download           newest Android APK (GitHub release)
 *   GET  /.well-known/assetlinks.json   lets Android open /j/ links straight in the app
 *
 * /sync is the fallback when a phone has no live connection (and what older app versions use).
 *
 * Whoever receives the group's positions, voice or notes is listed in `people`: nobody watches unseen.
 * A room and all it holds is deleted 24 h after its last activity (positions and people after 12 h).
 */
import { DurableObject } from 'cloudflare:workers';
import { MAX_MEMBERS, MEMBER_TTL_MS, ROOM_TTL_MS, VOICE_TTL_MS, ipKey, isUser, makeRoom, overflow, plan, readBody, readColor } from './rules';

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  LOOKUPS: RateLimit; // creating and looking up codes, per IP
  TRAFFIC: RateLimit; // /sync and /live, per IP
}

interface RoomMeta {
  code: string;
  name: string;
  context: string;
  organizerId: string;
  createdAt: number;
  usedAt?: number;      // last activity, once its records are gone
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
  cid?: string; // sender's id for the clip, so a resend isn't played twice
}

/** unknown: from 0.1.9 and older, which don't say. */
type Sharing = 'on' | 'paused' | 'nogps' | 'left' | 'unknown';

/** Someone in the ride, whether or not their position is known. */
interface Person {
  id: string;
  name: string;
  color: string;
  st: Sharing;
  rings: Record<string, { m: number; from: string | null }>; // friend id → my alarm for them
  joined: number; // first seen: nothing said before that is for them
  ts: number;
}

/** Where the whole ride is going. */
interface Place {
  id: string;
  lat: number;
  lng: number;
  name: string | null;
  by: string;
  byName: string;
  reached: string[]; // who has got there
  ts: number;
}

interface Note {
  cid: string;
  kind: 'reached' | 'nudge';
  from: string;
  name: string;
  place: string | null; // reached
  at: string | null;    // reached: the Place's id
  quiet: boolean;       // reached: was already there, so count it but don't announce it
  to: string | null;    // nudge
  ts: number;
}

/** Kept on each live connection; survives hibernation. */
interface Link {
  id: string;
  in: boolean;      // said who they are and haven't left: only then they're sent anything
  eyes: boolean;    // app is on screen
  seenAt: number;
  savedAt: number;  // when `member` was last written to storage
  member?: Member;
}

const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
const PERSON_REFRESH_MS = 60 * 60 * 1000;
const SAVE_EVERY_MS = 30_000;   // live positions reach storage at most this often
const LINK_DEAD_MS = 100_000;   // phones ping every 45 s
const VOICE_MAX_B64 = 90_000; // ~65 KB of audio
const MAX_CLIPS = 40;           // kept per room
const MAX_NOTES = 100;
const MAX_LINKS = 100;
const HELLO_WITHIN_MS = 30_000; // phones say who they are as soon as they're connected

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
  const meetup = meta?.name.startsWith('Meet up with '); // "Meet a friend", see src/utils/meetup.ts in the app
  const sub = meetup
    ? 'You both see each other on one map, and can talk with one tap, until you meet.'
    : meta
    ? `${ACTIVITY[meta.context] ?? 'Ride'} on Thodari. Join to see everyone on one map and get an alert if anyone falls behind.`
    : 'Ask your group for a new invite link.';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${meta ? `Join ${title} on Thodari` : 'Thodari'}</title>
<meta property="og:title" content="${meta ? `Join ${title} on Thodari` : 'Thodari'}">
<meta property="og:description" content="${meetup ? 'See how far I am and talk to me with one tap. Tap to join.' : 'No one gets left behind. Tap to join the ride.'}">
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
<a class="btn s" id="get" href="/download">Get the app for Android</a>
<p class="steps">New to Thodari? Get the app, install it and open it. Your code will be filled in.</p>
<p class="steps ios">Thodari is on Android for now. iPhone is coming soon.</p>
</div>` : ''}
<script>if(/iPhone|iPad/.test(navigator.userAgent))document.querySelector('.ios')&&(document.querySelector('.ios').style.display='block');
// The app reads this link on its first launch, so the code survives the install
var get=document.getElementById('get');get&&get.addEventListener('click',function(e){e.preventDefault();
var link=location.origin+location.pathname,go=function(){location.href=get.href};
var old=function(){var t=document.createElement('textarea');t.value=link;document.body.appendChild(t);t.select();try{document.execCommand('copy')}catch(x){}t.remove();go()};
navigator.clipboard?navigator.clipboard.writeText(link).then(go,old):old()});</script>
</body></html>`;
  return new Response(html, { status: meta ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** If counting itself fails, let people through: a ride matters more. */
async function allowed(limit: RateLimit, req: Request): Promise<boolean> {
  try {
    return (await limit.limit({ key: ipKey(req.headers.get('CF-Connecting-IP')) })).success;
  } catch {
    return true;
  }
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
      if (!(await allowed(env.LOOKUPS, req))) return new Response('Too many tries. Wait a minute, then open the link again.', { status: 429 });
      const res = await env.ROOMS.get(env.ROOMS.idFromName(c)).fetch(`https://relay/rooms/${c}`);
      return invitePage(c, res.ok ? ((await res.json()) as RoomMeta) : null);
    }

    const [, code, action] = path.match(/^\/rooms\/([^/]+)(?:\/(sync|live))?$/) ?? [];
    if (!code || !CODE_RE.test(code)) return json({ error: 'not found' }, 404);
    if (!(await allowed(action ? env.TRAFFIC : env.LOOKUPS, req))) return json({ error: 'too many requests' }, 429);

    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

export class Room extends DurableObject<Env> {
  private armed = false; // the alarm that ends the room is known to be set

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking the room
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const action = url.pathname.split('/')[3];
    let meta = await this.ctx.storage.get<RoomMeta>('meta');
    if (meta && !this.armed) {
      // Rooms made before rooms ended have no alarm yet
      if ((await this.ctx.storage.getAlarm()) === null && !(await this.tidy())) meta = undefined;
      else this.armed = true;
    }

    if (action === 'live') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket only' }, 426);
      if (!meta) return json({ error: 'not found' }, 404);
      const id = str(url.searchParams.get('id'), 64);
      if (!id) return json({ error: 'invalid user' }, 400);
      return this.openLink(id);
    }
    if (req.method === 'GET' && !action) {
      return meta ? json(meta) : json({ error: 'not found' }, 404);
    }
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

    const text = await readBody(req);
    if (text === null) return json({ error: 'too large' }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'bad json' }, 400);
    }
    if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);

    if (!action) return this.create(meta, body, url.pathname.split('/')[2]);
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
    await this.ctx.storage.setAlarm(meta.createdAt + MEMBER_TTL_MS); // the first position may be this old by then
    this.armed = true;
    return json(meta, 201);
  }

  // ── Ending ────────────────────────────────────────────────

  async alarm(): Promise<void> {
    await this.tidy();
  }

  /**
   * Deletes what's too old and sets the next alarm; false if the room ended. Activity doesn't move
   * the alarm (each move is a write): the alarm looks how long ago the last activity was.
   */
  private async tidy(): Promise<boolean> {
    const now = Date.now();
    const connected = this.links().some(([ws, link]) => this.isAlive(ws, link, now));
    const { end, stale, next, last } = plan(await this.ctx.storage.list<{ ts?: number; createdAt?: number; usedAt?: number }>(), now, connected);
    if (end) {
      for (const ws of this.ctx.getWebSockets()) { this.forget(ws); ws.close(4004, 'ended'); }
      await this.ctx.storage.deleteAll();
      this.armed = false;
      return false;
    }
    if (stale.length) { // the records that show when the room was last used go: remember it
      const meta = await this.ctx.storage.get<RoomMeta>('meta');
      if (meta) await this.ctx.storage.put('meta', { ...meta, usedAt: last });
    }
    await this.drop(stale);
    await this.ctx.storage.setAlarm(next);
    return true;
  }

  /** A clip or note was kept: have the alarm come in time to delete it. */
  private async alarmBy(at: number): Promise<void> {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }

  private async drop(keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
  }

  /** Nothing more goes to this connection, and its last position isn't saved when it closes. */
  private forget(ws: WebSocket): void {
    ws.serializeAttachment({ ...(ws.deserializeAttachment() as Link), in: false, member: undefined } satisfies Link);
  }

  private async sync(body: Record<string, unknown>) {
    if (!isUser(body.user)) return json({ error: 'invalid user' }, 400);
    const { id } = body.user as { id: string };

    const person = await this.updatePerson(id, body);
    if (!person) return json({ error: 'full' }, 403);
    const member = person.st === 'left' ? null : readMember(id, body);
    if (member) {
      await this.ctx.storage.put(`m:${id}`, member);
      this.send({ t: 'member', m: member, now: member.ts }, id);
    }
    const clip = readVoice(id, body);
    if (clip) await this.passVoice(clip);
    if (body.place !== undefined) await this.setPlace(id, body);
    const note = readNote(id, body);
    const heard = note ? await this.passNote(note) : true;
    return json({ ...(await this.snapshot(person, num(body.since))), heard });
  }

  // ── Live connections ──────────────────────────────────────

  private openLink(id: string): Response {
    const now = Date.now();
    let open = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const link = ws.deserializeAttachment() as Link;
      if (link.id === id) ws.close(4000, 'replaced'); // a phone that reconnects replaces its old connection
      else if (!link.in && now - link.seenAt > HELLO_WITHIN_MS) ws.close(4001, 'no hello');
      else open++;
    }
    if (open >= MAX_LINKS) return json({ error: 'full' }, 429);
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id, in: false, eyes: false, seenAt: now, savedAt: 0 } satisfies Link);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > VOICE_MAX_B64 + 4000) return;
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return;
    }
    if (!body || typeof body !== 'object') return;
    const link = ws.deserializeAttachment() as Link;
    if (!isUser(body.user, link.id)) return;
    if (!link.in && !(await this.ctx.storage.get('meta'))) return ws.close(4004, 'ended');
    const now = Date.now();
    link.seenAt = now;

    const eyesChanged = typeof body.eyes === 'boolean' && body.eyes !== link.eyes;
    if (eyesChanged) link.eyes = body.eyes as boolean;

    const person = await this.updatePerson(link.id, body);
    if (!person) return ws.close(4003, 'full');
    const left = person.st === 'left';
    link.in = !left;
    if (left) link.member = undefined;
    const member = left ? null : readMember(link.id, body);
    const save = member && now - link.savedAt > SAVE_EVERY_MS;
    if (member) link.member = member;
    if (save) link.savedAt = now;
    ws.serializeAttachment(link);
    if (member) this.send({ t: 'member', m: member, now }, link.id);
    if (save) await this.ctx.storage.put(`m:${link.id}`, member);

    const clip = readVoice(link.id, body);
    if (clip) await this.passVoice(clip);
    if (body.place !== undefined) await this.setPlace(link.id, body);
    const note = readNote(link.id, body);
    const heard = note ? await this.passNote(note) : true;

    if (eyesChanged || body.all === true) this.sendEyes();
    if (body.all === true) ws.send(JSON.stringify({ t: 'all', ...(await this.snapshot(person, num(body.since))) }));
    const n = num(body.n);
    if (n !== null) ws.send(JSON.stringify({ t: 'ok', n, heard }));
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const link = ws.deserializeAttachment() as Link;
    this.sendEyes(ws);
    if (!link.member || Date.now() - link.member.ts > MEMBER_TTL_MS) return;
    if ((await this.ctx.storage.get<Person>(`p:${link.id}`))?.st === 'left') return;
    const saved = await this.ctx.storage.get<Member>(`m:${link.id}`);
    if (!saved || saved.ts < link.member.ts) await this.ctx.storage.put(`m:${link.id}`, link.member);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  /** Connections of people in the ride. Silent so long that `people` may no longer list them: not counted. */
  private links(): [WebSocket, Link][] {
    const since = Date.now() - (MEMBER_TTL_MS - PERSON_REFRESH_MS);
    return this.ctx.getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN)
      .map((ws): [WebSocket, Link] => [ws, ws.deserializeAttachment() as Link])
      .filter(([, link]) => link.in && link.seenAt > since);
  }

  private send(message: unknown, exceptId?: string): void {
    const text = JSON.stringify(message);
    for (const [ws, link] of this.links()) {
      if (link.id === exceptId) continue;
      try { ws.send(text); } catch { /* closing; its phone will reconnect */ }
    }
  }

  /** Who has the map on screen: phones send small, frequent steps only while someone is looking. */
  private sendEyes(gone?: WebSocket): void {
    this.send({ t: 'eyes', ids: this.links().filter(([ws, l]) => ws !== gone && l.eyes).map(([, l]) => l.id) });
  }

  /** Saves and announces who someone is and whether they share, when it's news. Null: the room is full. */
  private async updatePerson(id: string, body: Record<string, unknown>): Promise<Person | null> {
    const next = readPerson(id, body);
    const old = await this.ctx.storage.get<Person>(`p:${id}`);
    if (old) next.joined = old.joined ?? 0;
    else {
      const spare = makeRoom(await this.ctx.storage.list<Person>({ prefix: 'p:' }), next.ts);
      if (!spare) return null;
      await this.drop(spare);
      next.joined = (await this.ctx.storage.get(`m:${id}`)) ? 0 : next.ts; // 0: in the ride since before `people` was kept
    }
    if (next.st === 'left') {
      for (const ws of this.ctx.getWebSockets()) if ((ws.deserializeAttachment() as Link).id === id) this.forget(ws);
    }
    const same = old && JSON.stringify({ ...old, ts: 0 }) === JSON.stringify({ ...next, ts: 0 });
    if (same && next.ts - old.ts < PERSON_REFRESH_MS) return next;
    await this.ctx.storage.put(`p:${id}`, next);
    if (next.st === 'left') await this.ctx.storage.delete(`m:${id}`); // their position goes with them
    if (!same) this.send({ t: 'person', p: next }, id);
    return next;
  }

  /** `place`: null removes it. Goes to everyone, the one who picked it included. */
  private async setPlace(id: string, body: Record<string, unknown>): Promise<void> {
    const place = body.place === null ? null : readPlace(id, body);
    if (body.place !== null && !place) return;
    if (place && (await this.ctx.storage.get<Place>('place'))?.id === place.id) return; // sent twice
    if (place) await this.ctx.storage.put('place', place);
    else await this.ctx.storage.delete('place');
    this.send({ t: 'place', p: place });
  }

  /**
   * "I reached …" is kept (30 min) for phones without signal; a reminder only matters now.
   * False: the phone being reminded isn't connected, or its version is too old to show it.
   */
  private async passNote(note: Note): Promise<boolean> {
    if (note.kind === 'nudge') {
      const text = JSON.stringify({ t: 'note', n: note });
      let heard = false;
      for (const [ws, link] of this.links()) {
        if (link.id !== note.to) continue;
        try { ws.send(text); heard ||= this.isAlive(ws, link, note.ts); } catch { /* closing */ }
      }
      return heard && (await this.ctx.storage.get<Person>(`p:${note.to}`))?.st !== 'unknown';
    }
    const place = await this.ctx.storage.get<Place>('place');
    if (place && place.id === note.at && !place.reached.includes(note.from) && place.reached.length < MAX_MEMBERS) {
      place.reached.push(note.from);
      await this.ctx.storage.put('place', place);
      this.send({ t: 'place', p: place }); // before the note, so phones know who's still missing
    }
    if (note.quiet) return true;
    await this.ctx.storage.put(`n:${note.from}:${note.cid}`, note); // same key when resent
    await this.drop(overflow(await this.ctx.storage.list<Note>({ prefix: 'n:' }), MAX_NOTES));
    await this.alarmBy(note.ts + VOICE_TTL_MS);
    this.send({ t: 'note', n: note }, note.from);
    return true;
  }

  private isAlive(ws: WebSocket, link: Link, now: number): boolean {
    return now - Math.max(link.seenAt, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < LINK_DEAD_MS;
  }

  /** Straight to connected phones, and kept (30 min): a connection can be dead without us knowing yet. */
  private async passVoice(clip: Voice): Promise<void> {
    this.send({ t: 'voice', v: clip }, clip.from);
    await this.ctx.storage.put(`v:${String(clip.ts).padStart(15, '0')}:${clip.from}`, clip);
    await this.drop(overflow(await this.ctx.storage.list<Voice>({ prefix: 'v:' }), MAX_CLIPS));
    await this.alarmBy(clip.ts + VOICE_TTL_MS);
  }

  /** Everyone's latest position, plus kept clips newer than `since` (no backlog for a fresh joiner). */
  private async snapshot({ id, st, joined }: Person, sinceOrNull: number | null) {
    const now = Date.now();
    if (st === 'left') return { members: [], people: [], notes: [], place: null, now, voices: [], cursor: now };
    const since = Math.max(sinceOrNull ?? now, joined);
    const stale: string[] = [];

    const voices: Voice[] = [];
    for (const [key, c] of await this.ctx.storage.list<Voice>({ prefix: 'v:' })) {
      if (now - c.ts > VOICE_TTL_MS) stale.push(key);
      else if (c.ts > since && c.from !== id) voices.push(c);
    }

    const members = new Map<string, Member>();
    for (const [key, m] of await this.ctx.storage.list<Member>({ prefix: 'm:' })) {
      if (now - m.ts > MEMBER_TTL_MS) stale.push(key);
      else members.set(m.id, m);
    }
    for (const [, { member }] of this.links()) {
      if (member && now - member.ts <= MEMBER_TTL_MS && member.ts > (members.get(member.id)?.ts ?? 0)) members.set(member.id, member);
    }

    const people: Person[] = [];
    for (const [key, p] of await this.ctx.storage.list<Person>({ prefix: 'p:' })) {
      if (now - p.ts > MEMBER_TTL_MS) stale.push(key);
      else people.push(p);
      if (p.st === 'left') members.delete(p.id);
    }
    const notes: Note[] = [];
    for (const [key, n] of await this.ctx.storage.list<Note>({ prefix: 'n:' })) {
      if (now - n.ts > VOICE_TTL_MS) stale.push(key);
      else if (n.ts > since && n.from !== id) notes.push(n);
    }
    const saved = await this.ctx.storage.get<Place>('place');
    const place = saved && now - saved.ts < MEMBER_TTL_MS ? saved : null;
    await this.drop(stale);

    return { members: [...members.values()], people, notes, place, now, voices, cursor: Math.max(since, now) };
  }
}

function readMember(id: string, body: Record<string, unknown>): Member | null {
  const u = (body.user ?? {}) as Record<string, unknown>;
  const loc = body.loc as Record<string, unknown> | undefined;
  const lat = num(loc?.lat);
  const lng = num(loc?.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return {
    id,
    name: str(u.name, 30) ?? 'Rider',
    color: readColor(u.color),
    role: str(u.role, 16) ?? 'member',
    lat,
    lng,
    acc: num(loc?.acc),
    spd: num(loc?.spd),
    hdg: num(loc?.hdg),
    ts: Date.now(),
  };
}

/** Push-to-talk clip */
function readVoice(id: string, body: Record<string, unknown>): Voice | null {
  const u = (body.user ?? {}) as Record<string, unknown>;
  const v = body.voice as Record<string, unknown> | undefined;
  const mime = str(v?.mime, 40);
  const data = str(v?.data, VOICE_MAX_B64);
  const dur = num(v?.dur);
  if (!mime?.startsWith('audio/') || !data || dur === null || dur <= 0 || dur > 15) return null;
  return {
    from: id, name: str(u.name, 30) ?? 'Rider', color: readColor(u.color),
    mime, data, dur, ts: Date.now(), cid: str(v?.cid, 40) ?? undefined,
  };
}

const SHARING = ['on', 'paused', 'nogps', 'left'];

function readPerson(id: string, body: Record<string, unknown>): Person {
  const u = (body.user ?? {}) as Record<string, unknown>;
  const rings: Person['rings'] = {};
  const given = body.rings && typeof body.rings === 'object' ? Object.entries(body.rings as Record<string, unknown>) : [];
  for (const [to, v] of given.slice(0, 50)) {
    const ring = v as Record<string, unknown> | null;
    const m = num(ring?.m);
    if (to.length <= 64 && m !== null && m >= 0 && m <= 100_000) rings[to] = { m, from: str(ring?.from, 80) };
  }
  return { id, name: str(u.name, 30) ?? 'Rider', color: readColor(u.color), st: SHARING.includes(body.st as string) ? (body.st as Sharing) : 'unknown', rings, joined: 0, ts: Date.now() };
}

function readPlace(id: string, body: Record<string, unknown>): Place | null {
  const u = (body.user ?? {}) as Record<string, unknown>;
  const p = body.place as Record<string, unknown> | null;
  const pid = str(p?.id, 40), lat = num(p?.lat), lng = num(p?.lng);
  if (!pid || lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { id: pid, lat, lng, name: str(p?.name, 80), by: id, byName: str(u.name, 30) ?? 'Rider', reached: [], ts: Date.now() };
}

function readNote(id: string, body: Record<string, unknown>): Note | null {
  const u = (body.user ?? {}) as Record<string, unknown>;
  const n = body.note as Record<string, unknown> | undefined;
  const cid = str(n?.cid, 40);
  const to = str(n?.to, 64);
  if (!cid || (n?.kind !== 'reached' && n?.kind !== 'nudge') || (n.kind === 'nudge' && !to)) return null;
  return { cid, kind: n.kind, from: id, name: str(u.name, 30) ?? 'Rider', place: str(n.place, 80), at: str(n.at, 40), quiet: n.quiet === true, to, ts: Date.now() };
}
