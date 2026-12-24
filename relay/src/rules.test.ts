import { expect, test } from 'vitest';
import { MAX_MEMBERS, ipKey, isUser, makeRoom, overflow, plan, readBody, readColor } from './rules';

const H = 3_600_000, NOW = 100 * H;

test('plan: a room ends 24 h after its newest record, not its creation', () => {
  const at = (p: number) => new Map([['meta', { createdAt: NOW - 50 * H }], ['p:a', { ts: NOW - p }]]);
  expect(plan(at(24 * H), NOW, false).end).toBe(true);
  expect(plan(at(23 * H), NOW, false)).toEqual({ end: false, stale: ['p:a'], next: NOW + H, last: NOW - 23 * H });
  expect(plan(at(11 * H), NOW, false)).toEqual({ end: false, stale: [], next: NOW + H, last: NOW - 11 * H });
  expect(plan(at(20 * H), NOW, true)).toEqual({ end: false, stale: ['p:a'], next: NOW + 24 * H, last: NOW });
});

test('plan: next look is always later than now, at the first thing to expire', () => {
  const p = plan(new Map([['m:a', { ts: NOW }], ['v:1', { ts: NOW - H / 2 }], ['v:2', { ts: NOW - H / 4 }], ['n:a:1', { ts: NOW - 1 }]]), NOW, true);
  expect(p).toEqual({ end: false, stale: ['v:1'], next: NOW + H / 4, last: NOW });
});

test('makeRoom: only those who left or went silent give up their place', () => {
  const people = new Map(Array.from({ length: MAX_MEMBERS }, (_, i) => [`p:${i}`, { st: 'on', ts: NOW - i }]));
  expect(makeRoom(people, NOW)).toBeNull();
  people.set('p:7', { st: 'left', ts: NOW });
  people.set('p:9', { st: 'left', ts: NOW - H });
  expect(makeRoom(people, NOW)).toEqual(['p:9']);
  people.delete('p:1');
  expect(makeRoom(people, NOW)).toEqual([]);
});

test('overflow: the oldest go', () => {
  expect(overflow(new Map([['a', { ts: 3 }], ['b', { ts: 1 }], ['c', { ts: 2 }]]), 2)).toEqual(['b']);
});

test('isUser', () => {
  expect(isUser({ id: 'a', name: 'A name longer than thirty characters is fine' }, 'a')).toBe(true);
  for (const u of [undefined, null, 'a', {}, { id: 'a' }, { id: 'a', name: ' ' }, { id: 'b', name: 'B' }, { id: 1, name: 'B' }]) expect(isUser(u, 'a')).toBe(false);
});

test('readColor', () => {
  expect(['#0FA56E', '#0fa56e', '#000', 'red', '#0FA56E;', null].map(readColor)).toEqual(['#0FA56E', '#0fa56e', ...Array(4).fill('#888888')]);
});

test('ipKey: IPv4 as it is, IPv6 by its /64', () => {
  expect(ipKey('49.37.1.2')).toBe('49.37.1.2');
  expect(ipKey('2409:4072:1:2:aaaa::1')).toBe('2409:4072:1:2');
  expect(ipKey('2409:4072:1:2:bbbb:1:2:3')).toBe('2409:4072:1:2');
  expect(ipKey('2409:4072::1')).toBe('2409:4072:0:0');
});

test('readBody: counts bytes, also without a Content-Length', async () => {
  const req = (body: string) => new Request('https://relay', { method: 'POST', body });
  expect(await readBody(req('தொடரி'), 15)).toBe('தொடரி');
  expect(await readBody(req('தொடரி'), 14)).toBeNull();
  expect(await readBody(new Request('https://relay', { method: 'POST' }))).toBe('');
});
