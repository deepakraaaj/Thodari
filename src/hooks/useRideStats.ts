import { useCallback, useEffect } from 'react';
import { useAppStore, type RideStats, type RideSummary } from '../stores/appStore';
import { haversineMeters } from '../utils/math';

const MIN_STEP_M = 8;      // ignore GPS jitter while standing still
const MAX_ACCURACY_M = 35; // only count fixes we trust

/**
 * Measures this ride on the phone: time, distance travelled, group size, separation alerts.
 * Saved in the store so the numbers survive the app being restarted mid-ride.
 */
export function useRideStats() {
  const code = useAppStore((s) => s.activeRoom?.code ?? null);
  const myPosition = useAppStore((s) => s.myPosition);
  const riderCount = useAppStore((s) => s.groupState?.riderCount ?? 0);
  const separatedCount = useAppStore((s) => s.groupState?.separatedCount ?? 0);

  const update = (fn: (s: RideStats) => Partial<RideStats>) => {
    const { rideStats, setRideStats } = useAppStore.getState();
    if (rideStats) setRideStats({ ...rideStats, ...fn(rideStats) });
  };

  // Start fresh for a new ride; keep going if this is the same ride after a restart
  useEffect(() => {
    if (!code) return;
    const { rideStats, setRideStats } = useAppStore.getState();
    if (rideStats?.code !== code) {
      setRideStats({ code, startedAt: Date.now(), distanceM: 0, maxRiders: 1, alerts: 0, separated: false, lastLat: null, lastLng: null });
    }
  }, [code]);

  useEffect(() => {
    if (!myPosition || (myPosition.accuracy ?? 0) > MAX_ACCURACY_M) return;
    update((s) => {
      if (s.lastLat === null || s.lastLng === null) return { lastLat: myPosition.lat, lastLng: myPosition.lng };
      const step = haversineMeters(s.lastLat, s.lastLng, myPosition.lat, myPosition.lng);
      return step >= MIN_STEP_M ? { distanceM: s.distanceM + step, lastLat: myPosition.lat, lastLng: myPosition.lng } : {};
    });
  }, [myPosition]);

  useEffect(() => {
    update((s) => (riderCount > s.maxRiders ? { maxRiders: riderCount } : {}));
  }, [riderCount]);

  // Count each time the group goes from together to someone separated
  useEffect(() => {
    if (!useAppStore.getState().groupState) return; // nothing known yet after a restart
    const now = separatedCount > 0;
    update((s) => (now === s.separated ? {} : { separated: now, alerts: s.alerts + (now ? 1 : 0) }));
  }, [separatedCount]);

  return useCallback((): Omit<RideSummary, 'name' | 'context'> => {
    const s = useAppStore.getState().rideStats;
    return {
      startedAt: s?.startedAt ?? Date.now(),
      endedAt: Date.now(),
      distanceM: s?.distanceM ?? 0,
      maxRiders: s?.maxRiders ?? 1,
      alerts: s?.alerts ?? 0,
    };
  }, []);
}
