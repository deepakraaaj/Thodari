import { useAppStore, type RideSummary } from '../stores/appStore';

/** This ride's numbers for the summary screen. */
export function rideTotals(): Omit<RideSummary, 'name' | 'context'> {
  const s = useAppStore.getState().rideStats;
  return {
    startedAt: s?.startedAt ?? Date.now(),
    endedAt: Date.now(),
    distanceM: s?.distanceM ?? 0,
    maxRiders: s?.maxRiders ?? 1,
    alerts: s?.alerts ?? 0,
  };
}
