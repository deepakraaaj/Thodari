import { beforeEach, expect, test, vi } from 'vitest';
import type { RelayMember } from './relayClient';
import type { SocketEvents } from './liveSocket';

let events: SocketEvents;
const sent: string[] = [];
vi.mock('./liveSocket', () => ({
  openSocket: (_url: string, e: SocketEvents) => { events = e; return { send: (t: string) => sent.push(t), close: () => {} }; },
  endSocket: () => {},
}));
vi.mock('./relayClient', () => ({ RELAY_URL: 'https://relay' }));
const { closeLive, isLive, isWatched, openLive, sendLive, sendPosition, tickLive } = await import('./liveLink');

const rider = (id: string, lat: number): RelayMember =>
  ({ id, name: id, color: '#000', role: 'member', lat, lng: 80, acc: 5, spd: 0, hdg: null, ts: Date.now() });
let members: RelayMember[] = [];
const say = (m: object) => events.message(JSON.stringify(m));
const start = () => {
  openLive('ROOM', 'me', { hello: () => ({}), onMembers: (m) => { members = m; }, onVoices: () => {} });
  events.open();
  say({ t: 'all', members: [rider('ravi', 13)], now: Date.now(), voices: [], cursor: 1 });
};

beforeEach(() => { vi.useRealTimers(); closeLive(); members = []; sent.length = 0; });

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
