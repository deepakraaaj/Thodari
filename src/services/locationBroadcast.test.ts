import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LiveHandlers } from './liveLink';

const syncRoom = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({ on: false, handlers: null as unknown, sent: [] as unknown[] }));
vi.mock('./relayClient', () => ({ syncRoom }));
vi.mock('./liveLink', () => ({
  isLive: () => live.on,
  openLive: (_r: string, _u: string, h: unknown) => { live.handlers = h; },
  closeLive: () => {},
  sendLive: (m: unknown) => { if (live.on) live.sent.push(m); return live.on; },
  sendPosition: () => live.on,
  sendLiveConfirmed: async () => false,
}));
vi.stubGlobal('document', { visibilityState: 'visible' });
const { broadcastLocation, flushLeft, onMembers, onVoices, sendLeft, startLive } = await import('./locationBroadcast');
const { useAppStore } = await import('../stores/appStore');

const handlers = () => live.handlers as LiveHandlers;
const answer = (over = {}) => ({ members: [], people: [], notes: [], place: null, heard: true, voices: [], cursor: 0, ...over });
const ravi = { id: 'ravi', lat: 13, lng: 80, ts: 1 } as never;
const pos = { lat: 13, lng: 80, accuracy: 5, speed: 0, heading: null, timestamp: 0 };
const ride = (id: string) => useAppStore.setState({ activeRoom: { id } as never });
let lists: unknown[][];

beforeEach(() => {
  vi.useFakeTimers();
  live.on = false; live.sent = [];
  syncRoom.mockReset().mockResolvedValue(answer());
  useAppStore.setState({ user: { id: 'me', display_name: 'Me' } as never, pendingLeft: [], voiceCursor: null, place: null, people: [], locationState: 'on' });
  ride('R1'); startLive('R1', () => null);
  lists = []; onMembers((m) => lists.push(m));
});
afterEach(() => { vi.useRealTimers(); });

test('no internet: the last list is shown again, so "last seen" ages', async () => {
  handlers().onMembers([ravi]);
  syncRoom.mockRejectedValue(new Error('offline'));
  await broadcastLocation('R1', null);
  expect(lists).toEqual([[ravi], [ravi]]);
});

test('an answer for the ride I have left changes nothing in the next one', async () => {
  let reply!: (r: unknown) => void;
  syncRoom.mockReturnValue(new Promise((r) => { reply = r; }));
  const done = broadcastLocation('R1', null);
  ride('R2'); startLive('R2', () => null);
  useAppStore.setState({ place: { id: 'p2', roomId: 'R2' } as never });
  reply(answer({ members: [ravi], people: [{ id: 'ravi' }] })); await done;
  expect(lists).toEqual([]);
  expect(useAppStore.getState()).toMatchObject({ people: [], place: { id: 'p2' } });
});

test('an answer overtaken by the live connection only brings voices', async () => {
  const heard = vi.fn(); onVoices(heard);
  let reply!: (r: unknown) => void;
  syncRoom.mockReturnValue(new Promise((r) => { reply = r; }));
  const done = broadcastLocation('R1', null);
  live.on = true;
  useAppStore.setState({ place: { id: 'p1', roomId: 'R1' } as never });
  reply(answer({ members: [ravi], voices: [{ from: 'ravi', ts: 5, cid: 'c' }], cursor: 9 })); await done;
  expect(lists).toEqual([]);
  expect(useAppStore.getState().place).toMatchObject({ id: 'p1' });
  expect(heard).toHaveBeenCalledTimes(1);
});

test('the older of two answers is ignored', async () => {
  const replies: ((r: unknown) => void)[] = [];
  syncRoom.mockImplementation(() => new Promise((r) => { replies.push(r); }));
  const both = [broadcastLocation('R1', null), broadcastLocation('R1', null)];
  replies[1](answer({ members: [ravi] })); replies[0](answer()); await Promise.all(both);
  expect(lists).toEqual([[ravi]]);
});

test('each (re)connect says where I am, if that may be shared', () => {
  startLive('R1', () => pos);
  expect(handlers().hello()).toMatchObject({ loc: { lat: 13, lng: 80 } });
  startLive('R1', () => null);
  expect(handlers().hello()).toMatchObject({ loc: null });
});

test('after a restart, clips are asked for from where this ride got to', () => {
  handlers().onVoices([], 500);
  startLive('R1', () => null);
  expect(handlers().hello()).toMatchObject({ since: 500 });
  startLive('R2', () => null);
  expect(handlers().hello()).toMatchObject({ since: null });
});

test('leaving is repeated until the relay confirms, even if the socket seemed to take it', async () => {
  live.on = true;
  syncRoom.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer());
  sendLeft();
  useAppStore.setState({ activeRoom: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(useAppStore.getState().pendingLeft.map((p) => p.roomId)).toEqual(['R1']);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(syncRoom).toHaveBeenCalledTimes(2);
  expect(syncRoom.mock.calls[1][4]).toMatchObject({ st: 'left' });
  expect(useAppStore.getState().pendingLeft).toEqual([]);
});

test('rejoining drops the old goodbye; half a day later it is given up', async () => {
  syncRoom.mockRejectedValue(new Error('offline'));
  sendLeft(); await vi.advanceTimersByTimeAsync(0);
  startLive('R1', () => null);
  expect(useAppStore.getState().pendingLeft).toEqual([]);
  useAppStore.setState({ pendingLeft: [{ roomId: 'R0', user: {} as never, at: Date.now() - 13 * 3600_000 }] });
  await flushLeft();
  expect(useAppStore.getState().pendingLeft).toEqual([]);
});

test('the goodbye waits for a position still on its way, which would undo it', async () => {
  let reply!: (r: unknown) => void;
  syncRoom.mockReturnValueOnce(new Promise((r) => { reply = r; }));
  const slow = broadcastLocation('R1', pos);
  sendLeft(); await vi.advanceTimersByTimeAsync(5_000);
  expect(syncRoom).toHaveBeenCalledTimes(1);
  reply(answer()); await slow; await vi.advanceTimersByTimeAsync(0);
  expect(syncRoom.mock.calls[1][4]).toMatchObject({ st: 'left' });
  expect(useAppStore.getState().pendingLeft).toEqual([]);
});
