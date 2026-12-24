import { beforeEach, expect, test, vi } from 'vitest';
import type { RideStats } from '../stores/appStore';

// No page in these tests: effects run straight away
vi.mock('react', () => ({ useEffect: (fn: () => void) => { fn(); } }));
const state = {
  activeRoom: { code: 'R' },
  myPosition: { lat: 12, lng: 80, accuracy: 5 },
  groupState: { riderCount: 2, separatedCount: 0 },
  rideStats: null as RideStats | null,
  setRideStats: vi.fn((s: RideStats) => { state.rideStats = s; }),
};
vi.mock('../stores/appStore', () => ({
  useAppStore: Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state }),
}));
const { useRideStats } = await import('./useRideStats');

beforeEach(() => { useRideStats(); state.setRideStats.mockClear(); });

test('nothing new: nothing is saved', () => {
  useRideStats();
  expect(state.setRideStats).not.toHaveBeenCalled();
});

test('a real step is saved once', () => {
  state.myPosition = { ...state.myPosition, lat: state.myPosition.lat + 0.001 };
  useRideStats();
  expect(state.setRideStats).toHaveBeenCalledTimes(1);
  expect(Math.round(state.rideStats!.distanceM)).toBe(111);
});
