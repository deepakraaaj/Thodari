import { beforeEach, expect, test, vi } from 'vitest';
import type { RelayMember } from '../services/relayClient';
import type { GroupState } from '../types';
import { getContextDefaults } from '../utils/contextDefaults';

// No page in these tests: effects run straight away
vi.mock('react', () => ({ useEffect: (fn: () => void) => { fn(); }, useRef: (current: unknown) => ({ current }) }));
let receive: (members: RelayMember[]) => void = () => {};
vi.mock('../services/locationBroadcast', () => ({ broadcastLocation: () => {}, onMembers: (fn: typeof receive) => { receive = fn; return () => {}; } }));
vi.mock('../services/meetup', () => ({ checkMeetup: () => {} }));
vi.mock('../services/friendWatch', () => ({ checkFriends: () => {} }));
vi.mock('../services/locationGate', () => ({ locationIsOff: () => state.locationState === 'off' }));

const state = {
  activeRoom: { id: '', name: 'Ride', myRole: 'member', context: 'biker', settings: getContextDefaults('biker') },
  user: { id: 'me', display_name: 'Me', avatar_color: '#000' },
  people: [],
  locationState: 'on',
  myPosition: { lat: 12, lng: 80, accuracy: 5, speed: 0, heading: null, timestamp: 0 },
  groupState: null as GroupState | null,
  setGroupState: (g: GroupState) => { state.groupState = g; },
};
vi.mock('../stores/appStore', () => ({
  useAppStore: Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state }),
}));
const { useGroupRealtime } = await import('./useGroupRealtime');

let ride = 0;
const ravi = (lat: number): RelayMember => ({ id: 'ravi', name: 'Ravi', color: '#000', role: 'member', lat, lng: 80, acc: 5, spd: 0, hdg: null, ts: Date.now() });
const member = (id: string) => state.groupState!.members.find((m) => m.userId === id)!;

beforeEach(() => {
  state.activeRoom.id = `R${++ride}`;
  state.locationState = 'on';
  state.myPosition = { ...state.myPosition, timestamp: Date.now() };
  useGroupRealtime(true);
  receive([ravi(12)]);
});

test('my position carries the time of its fix, not of the list', () => {
  const fixedAt = Date.now() - 40_000;
  state.myPosition = { ...state.myPosition, timestamp: fixedAt };
  receive([ravi(12.02)]); // 2 km on, but I may have moved too
  expect(member('me').timestamp).toBe(fixedAt);
  expect(state.groupState!.separatedCount).toBe(0);
});

test('with a fresh fix of mine the same distance is a separation', () => {
  receive([ravi(12.02)]);
  expect(member('ravi').status).toBe('separated');
});

test('location off: nobody is measured from where I last was', () => {
  state.locationState = 'off';
  receive([ravi(12.02)]);
  expect(member('me').status).toBe('offline');
  expect(member('ravi').nearestMeters).toBeNull();
});

test('a new ride starts without the last one\'s separations', () => {
  receive([ravi(12.02)]);
  state.activeRoom.id = `R${++ride}`;
  useGroupRealtime(true);
  receive([ravi(12.02)]);
  expect(member('ravi').status).toBe('coming');
});
