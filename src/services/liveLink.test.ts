import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { RelayMember } from './relayClient';
import type { SocketEvents } from './liveSocket';

let events: SocketEvents;
const sent: string[] = [];
const on: Record<string, () => void> = {};
const listen = { addEventListener: (name: string, fn: () => void) => { on[name] = fn; } };
const page = { ...listen, visibilityState: 'visible' };
vi.stubGlobal('window', listen);
vi.stubGlobal('document', page);
vi.mock('./liveSocket', () => ({
  openSocket: (_url: string, e: SocketEvents) => { events = e; return { send: (t: string) => sent.push(t), close: () => {} }; },
  endSocket: () => {},
}));
vi.mock('./relayClient', () => ({ RELAY_URL: 'https://relay' }));
const { closeLive, isLive, isWatched, openLive, sendLive, sendPosition, tickLive } = await import('./liveLink');

const rider = (id: string, lat: number): RelayMember =>
  ({ id, name: id, color: '#000', role: 'member', lat, lng: 80, acc: 5, spd: 0, hdg: null, ts: Date.now() });
let members: RelayMember[] = [];
let people: string[] = [];
const notes: string[] = [];
const say = (m: object) => events.message(JSON.stringify(m));
const start = () => {
  openLive('ROOM', 'me', { hello: () => ({}), onMembers: (m) => { members = m; }, onVoices: () => {}, onPeople: (p) => { people = p.map((x) => `${x.id}:${x.st}`); }, onPlace: () => {}, onNotes: (n) => { notes.push(...n.map((x) => x.cid)); } });
  events.open();
  say({ t: 'all', members: [rider('ravi', 13)], now: Date.now(), voices: [], cursor: 1 });
};

beforeEach(() => { vi.useRealTimers(); closeLive(); members = []; people = []; notes.length = 0; sent.length = 0; page.visibilityState = 'visible'; });

test('my own position joins the group list: the relay never echoes it, and separation needs it', () => {
  start();
  expect(sendPosition(rider('me', 12), {})).toBe(true);
  expect(members.map((m) => [m.id, m.lat])).toEqual([['ravi', 13], ['me', 12]]);
});

test('watched only when someone else is looking', () => {
  start();
  say({ t: 'eyes', ids: ['me'] });
  expect(isWatched()).toBe(false);
  say({ t: 'eyes', ids: ['me', 'ravi'] });
  expect(isWatched()).toBe(true);
});

test('after a drop: not live, then reconnects on a later tick', () => {
  vi.useFakeTimers();
  start();
  events.close();
  expect(isLive()).toBe(false);
  expect(sendLive({})).toBe(false);
  const old = events;
  tickLive();
  expect(events).toBe(old); // waits before retrying
  vi.advanceTimersByTime(2_000);
  tickLive();
  expect(events).not.toBe(old);
});

test('someone leaving takes their position with them', () => {
  start();
  say({ t: 'person', p: { id: 'ravi', st: 'left' } });
  expect(people).toEqual(['ravi:left']);
  expect(members).toEqual([]);
});

test('notes arrive live, and an older relay without people or notes still works', () => {
  start();
  expect(people).toEqual([]);
  say({ t: 'note', n: { cid: 'x', ts: 1 } });
  expect(notes).toEqual(['x']);
});

describe('a connection that died without saying so', () => {
  test.each(['online', 'visibilitychange'])('%s: pinged, and dropped if nothing comes back', (event) => {
    vi.useFakeTimers();
    start();
    on[event]();
    expect(sent[sent.length - 1]).toBe('ping');
    vi.advanceTimersByTime(7_000);
    expect(isLive()).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(isLive()).toBe(false);
    expect(sendPosition(rider('me', 12), {})).toBe(false); // so it goes as a plain request
  });

  test('an answer keeps it', () => {
    vi.useFakeTimers();
    start();
    on.online();
    events.message('pong');
    vi.advanceTimersByTime(20_000);
    expect(isLive()).toBe(true);
  });

  test('asking again does not give a dead one more time', () => {
    vi.useFakeTimers();
    start();
    on.online();
    vi.advanceTimersByTime(5_000);
    on.visibilitychange();
    vi.advanceTimersByTime(3_000);
    expect(isLive()).toBe(false);
  });

  test('leaving the screen checks nothing', () => {
    start();
    sent.length = 0;
    page.visibilityState = 'hidden';
    on.visibilitychange();
    expect(sent).toEqual([]);
  });

  test("the check on one connection can't drop the next", () => {
    vi.useFakeTimers();
    start();
    on.online();
    start();
    vi.advanceTimersByTime(8_000);
    expect(isLive()).toBe(true);
  });
});

test('the list is repeated so "last seen" ages, with the times it came with; never while disconnected', () => {
  vi.useFakeTimers();
  start();
  const { ts } = members[0];
  members = [];
  vi.advanceTimersByTime(30_000);
  tickLive();
  expect(members.map((m) => m.ts)).toEqual([ts]);
  // Down: plain requests bring newer lists, and this old one must not overwrite them
  events.close();
  members = [];
  vi.advanceTimersByTime(60_000);
  tickLive();
  tickLive();
  expect(members).toEqual([]);
});
