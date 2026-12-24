import { beforeEach, expect, test, vi } from 'vitest';

const native = vi.hoisted(() => ({ notifyAlert: vi.fn(async () => {}), stopAlarm: vi.fn(async () => {}) }));
const stopTracking = vi.hoisted(() => vi.fn(async () => {}));
const sendLeft = vi.hoisted(() => vi.fn());
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }, registerPlugin: () => native }));
vi.mock('./geoSync', () => ({ stopTracking }));
vi.mock('./locationBroadcast', () => ({ sendLeft }));
vi.stubGlobal('document', { visibilityState: 'hidden' });
const { checkMeetup } = await import('./meetup');
const { useAppStore } = await import('../stores/appStore');

const T = 1_800_000_000_000;
const me = { userId: 'me', displayName: 'Me' } as never;
const person = (id: string, st: string, ts = T) => ({ id, name: `${id} K`, color: '', st, rings: {}, ts });
const ride = (people: unknown[], name = 'Meet up with Ravi', startedAt = T - 60_000) => useAppStore.setState({
  activeRoom: { id: 'R', code: 'R', name, myRole: 'member' } as never, user: { id: 'me' } as never,
  people: people as never, rideStats: { code: 'R', startedAt } as never, friendWatch: null, myPosition: null,
});
const ended = () => useAppStore.getState().activeRoom === null;

beforeEach(() => { vi.clearAllMocks(); });

test('my only friend ended it: so do I, and I am told', () => {
  ride([person('me', 'on'), person('Ravi', 'left')]);
  checkMeetup([me]);
  expect(ended()).toBe(true);
  expect(sendLeft).toHaveBeenCalledTimes(1);
  expect(stopTracking).toHaveBeenCalled();
  expect(native.notifyAlert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ravi stopped sharing' }));
});

test.each([
  ['a friend without signal', () => ride([person('me', 'on'), person('Ravi', 'on')])],
  ['a group ride', () => ride([person('me', 'on'), person('Ravi', 'left')], 'Sunday ride')],
  ['one of two friends', () => ride([person('Ravi', 'left'), person('Kumar', 'on')])],
  ['nobody there yet', () => ride([person('me', 'on')])],
  ['a friend who left before I came back', () => ride([person('Ravi', 'left', T - 120_000)])],
])('%s does not end it', (_, set) => {
  set(); checkMeetup([me]);
  expect(ended()).toBe(false);
  expect(stopTracking).not.toHaveBeenCalled();
});

test('a ringing "Kelambu" alarm is heard out first', () => {
  ride([person('Ravi', 'left')]);
  useAppStore.setState({ friendWatch: { roomId: 'R', friendIds: ['Ravi'], breakpoints: [{ m: 500 }], fired: {}, ringing: { name: 'Ravi', text: '' } } });
  checkMeetup([me]); expect(ended()).toBe(false);
  useAppStore.setState({ friendWatch: null });
  checkMeetup([me]); expect(ended()).toBe(true);
});
