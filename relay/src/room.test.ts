/** The room itself, with a stand-in for Cloudflare's storage and sockets. */
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} },
}));

const MIN = 60_000, HOUR = 60 * MIN;

class FakeSocket {
  readyState = 1;
  got: any[] = [];
  link: unknown;
  closed: number | null = null;
  send(text: string) { this.got.push(JSON.parse(text)); }
  close(code: number) { this.readyState = 2; this.closed = code; }
  serializeAttachment(v: unknown) { this.link = structuredClone(v); }
  deserializeAttachment() { return structuredClone(this.link); }
  of(t: string) { return this.got.filter((m) => m.t === t); }
}

let kept: Map<string, any>;
let sockets: FakeSocket[];
let alarm: number | null;
let alarmWrites: number;
let pair: FakeSocket;
let room: any;

const RealResponse = Response;
vi.stubGlobal('Response', class extends RealResponse {
  constructor(body?: BodyInit | null, init?: ResponseInit) { super(body, init?.status === 101 ? {} : init); } // Node refuses 101
});
vi.stubGlobal('WebSocket', { OPEN: 1 });
vi.stubGlobal('WebSocketRequestResponsePair', class {});
vi.stubGlobal('WebSocketPair', class { 0 = {}; 1 = (pair = new FakeSocket()); });

const { Room } = await import('./index');

function newRoom() {
  return new (Room as any)({
    storage: {
      get: async (k: string) => structuredClone(kept.get(k)),
      put: async (k: string, v: unknown) => { kept.set(k, structuredClone(v)); },
      delete: async (k: string | string[]) => { for (const key of [k].flat()) kept.delete(key); },
      list: async (o: { prefix?: string } = {}) =>
        new Map([...kept].filter(([k]) => k.startsWith(o.prefix ?? '')).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, structuredClone(v)])),
      deleteAll: async () => kept.clear(),
      getAlarm: async () => alarm,
      setAlarm: async (at: number) => { alarm = at; alarmWrites++; },
    },
    getWebSockets: () => sockets.filter((s) => s.readyState < 3),
    acceptWebSocket: (ws: FakeSocket) => sockets.push(ws),
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: () => null,
  }, {});
}

const user = (id: string, more = {}) => ({ id, name: id, color: '#0FA56E', role: 'member', ...more });
const loc = { lat: 13, lng: 80, acc: 5, spd: 0, hdg: null };
const voice = { mime: 'audio/webm', data: 'AAAA', dur: 2, cid: 'c1' };
const post = (path: string, body: unknown) => room.fetch(new Request(`https://relay/rooms/ABCDEF${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const sync = async (body: unknown) => (await post('/sync', body)).json();
const say = (ws: FakeSocket, body: unknown) => room.webSocketMessage(ws, JSON.stringify(body));
async function connect(id: string): Promise<FakeSocket> {
  await room.fetch(new Request(`https://relay/rooms/ABCDEF/live?id=${id}`, { headers: { Upgrade: 'websocket' } }));
  return pair;
}
async function join(id: string, more = {}): Promise<FakeSocket> {
  const ws = await connect(id);
  await say(ws, { user: user(id), loc: null, since: null, all: true, ...more });
  return ws;
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
  kept = new Map(); sockets = []; alarm = null; alarmWrites = 0;
  room = newRoom();
  await post('', { name: 'Ride', context: 'biker', organizerId: 'org' });
});

// ── 1. Nobody watches unseen ────────────────────────────────

test('a socket that never says who it is hears nothing', async () => {
  const lurker = await connect('x');
  await say(lurker, { all: true });
  await say(lurker, { all: true, user: user('someone-else') });
  const ravi = await join('ravi');
  await say(ravi, { user: user('ravi'), loc, voice, note: { cid: 'n1', kind: 'reached', place: 'Guindy' } });
  expect(lurker.got).toEqual([]);
});

test('0.1.9 joining live is announced and listed, without a made-up sharing state', async () => {
  const ravi = await join('ravi', { st: 'on', rings: {} });
  await join('old');
  expect(ravi.of('person').map((m) => [m.p.id, m.p.st])).toEqual([['old', 'unknown']]);
  await say(ravi, { user: user('ravi'), st: 'on', rings: {}, all: true });
  expect(ravi.of('all').at(-1).people.map((p: any) => p.id)).toEqual(['old', 'ravi']);
});

test('/sync: announced too, and refused without a proper user', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  expect((await post('/sync', {})).status).toBe(400);
  expect((await post('/sync', { user: { id: 'x' } })).status).toBe(400);
  const res = await sync({ user: user('old'), loc: null, since: null });
  expect(res.members.map((m: any) => m.id)).toEqual(['ravi']);
  expect(ravi.of('person').at(-1).p.id).toBe('old');
});

test('what 0.1.9 gets back still has everything it reads', async () => {
  await join('ravi', { st: 'on', loc });
  const old = await join('old', { loc });
  expect(old.of('all')[0]).toMatchObject({ members: [{ id: 'ravi' }, { id: 'old' }].reverse(), voices: [], cursor: Date.now(), now: Date.now() });
  await say(old, { user: user('old'), voice, n: 7 });
  expect(old.of('ok')[0].n).toBe(7);
});

test('once someone says they left, they are sent nothing more', async () => {
  const gone = await join('gone', { st: 'on' });
  const ravi = await join('ravi', { st: 'on' });
  await say(gone, { user: user('gone'), st: 'left', all: true });
  expect(gone.of('all').at(-1).members).toEqual([]);
  gone.got = [];
  await say(ravi, { user: user('ravi'), st: 'on', loc });
  expect(gone.got).toEqual([]);
  expect((await sync({ user: user('gone'), st: 'left' })).members).toEqual([]);
});

test('a socket silent for so long that its name is no longer listed hears nothing', async () => {
  const silent = await join('silent');
  vi.advanceTimersByTime(11.5 * HOUR); // it may still answer pings
  silent.got = [];
  await join('ravi', { st: 'on', loc });
  expect(silent.got).toEqual([]);
  await say(silent, { user: user('silent'), all: true });
  expect(silent.of('all')[0].members.map((m: any) => m.id)).toEqual(['ravi']);
});

test("a reminder isn't called heard when the friend's version can't show it", async () => {
  await join('old');
  const ravi = await join('ravi', { st: 'on' });
  await say(ravi, { user: user('ravi'), st: 'on', n: 1, note: { cid: 'n', kind: 'nudge', to: 'old' } });
  expect(ravi.of('ok')[0].heard).toBe(false);
});

// ── 2. Rooms end ────────────────────────────────────────────

test('a room ends 24 h after the last activity, and its code can be used again', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  ravi.readyState = 3;
  await room.webSocketClose(ravi);
  const last = Date.now();
  expect(alarm).toBe(last + 12 * HOUR); // the position goes first
  vi.setSystemTime(alarm!);
  await room.alarm();
  expect([...kept.keys()]).toEqual(['meta']);
  vi.setSystemTime(last + 20 * HOUR);   // looked at in between: still 24 h from the last activity
  await room.alarm();
  expect(alarm).toBe(last + 24 * HOUR);
  vi.setSystemTime(alarm!);
  await room.alarm();
  expect(kept.size).toBe(0);
  expect((await post('', { name: 'New', context: 'biker', organizerId: 'o' })).status).toBe(201);
  expect(alarm).toBe(Date.now() + 12 * HOUR);
});

test('a ride with a phone connected goes on', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  vi.setSystemTime(alarm! - 5000);
  await say(ravi, { user: user('ravi'), st: 'on', loc });
  vi.setSystemTime(alarm!);
  await room.alarm();
  expect(kept.has('meta')).toBe(true);
  expect(alarm).toBeGreaterThan(Date.now());
});

test('positions and clips do not write the alarm each time', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  const before = alarmWrites;
  for (let i = 0; i < 20; i++) {
    vi.advanceTimersByTime(40_000);
    await say(ravi, { user: user('ravi'), st: 'on', loc, voice: { ...voice, cid: `c${i}` } });
  }
  expect(alarmWrites - before).toBeLessThanOrEqual(1);
});

test('clips are deleted after 30 min though nobody asks for them', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  await say(ravi, { user: user('ravi'), st: 'on', voice });
  expect(alarm).toBe(Date.now() + 30 * MIN);
  vi.setSystemTime(alarm!);
  await room.alarm();
  expect([...kept.keys()]).toEqual(['meta', 'p:ravi', 'm:ravi']);
});

test('a room from before rooms ended: ends when its old code is next used', async () => {
  alarm = null;
  room = newRoom();
  vi.advanceTimersByTime(60 * 24 * HOUR);
  expect((await room.fetch(new Request('https://relay/rooms/ABCDEF'))).status).toBe(404);
  expect(kept.size).toBe(0);
});

test('a late message on a socket of an ended room stores nothing', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  vi.setSystemTime(alarm! + 13 * HOUR); // silent for 25 h: the phone is gone
  await room.alarm();
  expect(ravi.closed).not.toBeNull();
  await say(ravi, { user: user('ravi'), st: 'on', loc });
  await room.webSocketClose(ravi);
  expect(kept.size).toBe(0);
});

// ── 5. Left means gone ──────────────────────────────────────

test('left over /sync, then the old socket closes: the position stays deleted', async () => {
  const gone = await join('gone', { st: 'on', loc });
  const ravi = await join('ravi', { st: 'on' });
  await sync({ user: user('gone'), st: 'left', rings: {} });
  await say(ravi, { user: user('ravi'), st: 'on', all: true });
  expect(ravi.of('all').at(-1).members).toEqual([]);
  gone.readyState = 3;
  await room.webSocketClose(gone);
  expect(kept.has('m:gone')).toBe(false);
});

test('the socket closed before left arrived, but the relay hears of it after: still deleted', async () => {
  const gone = await join('gone', { st: 'on', loc });
  sockets = [];
  await sync({ user: user('gone'), st: 'left', rings: {} });
  await room.webSocketClose(gone);
  expect(kept.has('m:gone')).toBe(false);
});

test('coming back after leaving works', async () => {
  const ravi = await join('ravi', { st: 'on' });
  await sync({ user: user('deepak'), st: 'left', rings: {} });
  await join('deepak', { st: 'on', loc });
  expect(ravi.of('member').at(-1).m.id).toBe('deepak');
  await say(ravi, { user: user('ravi'), st: 'on', loc });
  expect(pair.of('member').at(-1).m.id).toBe('ravi');
});

test('a position from an open socket disappears after 12 h', async () => {
  const quiet = await join('quiet', { st: 'on', loc });
  vi.advanceTimersByTime(13 * HOUR);
  await say(quiet, { user: user('quiet'), st: 'paused', loc: null });
  const ravi = await join('ravi', { st: 'on' });
  expect(ravi.of('all')[0].members).toEqual([]);
});

// ── 7. Backlog ──────────────────────────────────────────────

test('a newcomer never gets talk from before they came, whatever they ask for', async () => {
  const ravi = await join('ravi', { st: 'on', loc });
  await say(ravi, { user: user('ravi'), st: 'on', voice, note: { cid: 'n1', kind: 'reached', place: 'Guindy' } });
  vi.advanceTimersByTime(1000);
  for (let i = 0; i < 2; i++) {
    const res = await sync({ user: user('new'), st: 'on', since: 0 });
    expect([res.voices, res.notes]).toEqual([[], []]);
  }
});

test('a returning member gets what they missed', async () => {
  const back = await join('back', { st: 'on', loc });
  const since = back.of('all')[0].cursor;
  back.readyState = 3;
  await room.webSocketClose(back);
  vi.advanceTimersByTime(MIN);
  await sync({ user: user('ravi'), st: 'on', voice, note: { cid: 'n1', kind: 'reached', place: 'Guindy' } });
  vi.advanceTimersByTime(MIN);
  const again = await join('back', { st: 'on', since });
  expect(again.of('all')[0].voices.map((v: any) => v.cid)).toEqual(['c1']);
  expect(again.of('all')[0].notes.map((n: any) => n.cid)).toEqual(['n1']);
});

test('a clip sent just after a friend lost signal waits for them', async () => {
  const back = await join('back', { st: 'on', loc });
  const ravi = await join('ravi', { st: 'on' });
  const since = back.of('all')[0].cursor;
  vi.advanceTimersByTime(20_000); // the relay can't tell yet that the socket is dead
  await say(ravi, { user: user('ravi'), st: 'on', voice, n: 1 });
  vi.advanceTimersByTime(20_000);
  const again = await join('back', { st: 'on', since });
  expect(again.of('all')[0].voices.map((v: any) => v.cid)).toEqual(['c1']);
});

// ── 8, 13. Limits ───────────────────────────────────────────

test('bodies: too large is refused, nonsense is a 400', async () => {
  expect((await post('/sync', `{"user":"${'x'.repeat(200_000)}"}`)).status).toBe(413);
  expect((await post('/sync', 'null')).status).toBe(400);
  expect((await post('/sync', { user: user('a'), voice: { ...voice, data: 'A'.repeat(90_000) } })).status).toBe(200);
});

test('at most 50 people; whoever is in stays in, and leaving frees a place', async () => {
  for (let i = 0; i < 50; i++) expect((await post('/sync', { user: user(`u${i}`), st: 'on' })).status).toBe(200);
  expect((await post('/sync', { user: user('extra'), st: 'on', loc })).status).toBe(403);
  const ws = await join('extra2', { loc });
  expect([ws.closed, ws.got]).toEqual([4003, []]);
  expect([...kept.keys()].filter((k) => k.startsWith('m:'))).toEqual([]);
  expect((await post('/sync', { user: user('u3'), st: 'left' })).status).toBe(200);
  expect((await post('/sync', { user: user('extra'), st: 'on' })).status).toBe(200);
  expect([...kept.keys()].filter((k) => k.startsWith('p:')).length).toBe(50);
});

test('a room keeps the newest clips only', async () => {
  for (let i = 0; i < 60; i++) {
    vi.advanceTimersByTime(10);
    await sync({ user: user('ravi'), st: 'on', voice: { ...voice, cid: `c${i}` } });
  }
  const cids = [...kept].filter(([k]) => k.startsWith('v:')).map(([, v]) => v.cid);
  expect([cids.length, cids[0], cids.at(-1)]).toEqual([40, 'c20', 'c59']);
});

test('sockets that never introduce themselves are cleared out', async () => {
  const idle = await connect('x');
  vi.advanceTimersByTime(MIN);
  await connect('y');
  expect(idle.closed).not.toBeNull();
});

test('a colour is #RRGGBB or the default', async () => {
  await sync({ user: user('a', { color: 'red;background:u' }), loc, st: 'on' });
  expect([kept.get('p:a').color, kept.get('m:a').color]).toEqual(['#888888', '#888888']);
  await sync({ user: user('b'), loc, st: 'on' });
  expect(kept.get('p:b').color).toBe('#0FA56E');
});
