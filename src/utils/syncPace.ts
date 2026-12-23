import type { FriendWatch } from '../stores/appStore';
import { STATIONARY_POLL_MULTIPLIER } from './contextDefaults';

const LIVE_SYNC_MS = 10_000;

/** True while any watched friend still has an alert to come. */
export const alertsPending = (watch: FriendWatch | null): boolean =>
  !!watch && watch.friendIds.some((id) => (watch.fired[id] ?? 0) < watch.breakpoints.length);

/**
 * Longest time between syncs. On screen the rider is watching (and the display costs far more
 * than a request). Waiting for a friend must be just as prompt when locked: at 60 km/h they
 * cover 1 km a minute, so a slower pace rings after they've arrived.
 */
export function syncIntervalMs(o: { thresholdSeconds: number; relaxed: boolean; visible: boolean; awaitingFriend: boolean }): number {
  const ms = o.thresholdSeconds * 1000 * (o.relaxed ? STATIONARY_POLL_MULTIPLIER : 1);
  return o.visible || o.awaitingFriend ? Math.min(ms, LIVE_SYNC_MS) : ms;
}

/** With a live connection a position goes out only when it's news: moved enough, or a "still here". */
export function livePositionDue(o: { movedM: number; sinceMs: number; watched: boolean; thresholdMeters: number; idleMs: number }): boolean {
  if (o.sinceMs >= o.idleMs) return true;
  return o.watched
    ? o.movedM >= Math.min(10, o.thresholdMeters) && o.sinceMs >= 3_000
    : o.movedM >= o.thresholdMeters && o.sinceMs >= 10_000;
}
