/**
 * Friend approach alert: as a watched friend gets within each breakpoint of the
 * meeting point, ring a different tone (single chime, double chime, full alarm).
 */
import { Capacitor } from '@capacitor/core';
import { haversineMeters } from '../utils/math';
import { RidePermissions } from './ridePermissions';
import { startAlarm } from './arrival';
import { useAppStore } from '../stores/appStore';
import type { MemberLocation } from '../types';

// Same rule as the wake-up alarm: rough cell-tower fixes don't count
const MAX_ACCURACY_M = 150;

export type FriendTone = 'chime1' | 'chime2' | 'alarm';

/** Tone for breakpoint `index` of `count` (outermost first): last one is the alarm. */
export function toneFor(index: number, count: number): FriendTone {
  if (index === count - 1) return 'alarm';
  return index === 0 ? 'chime1' : 'chime2';
}

/**
 * breakpointsM descending. prevFired undefined = friend not seen yet: whatever they're
 * already inside counts as passed, silently. Fired never goes down, so GPS jitter at an
 * edge can't re-ring, and a jump past several breakpoints rings only the innermost.
 */
export function stepFriend(distanceM: number, breakpointsM: number[], prevFired: number | undefined):
  { fired: number; tone: FriendTone | null; breakpointM: number | null } {
  const inside = breakpointsM.filter((bp) => distanceM <= bp).length;
  if (prevFired === undefined) return { fired: inside, tone: null, breakpointM: null };
  if (inside <= prevFired) return { fired: prevFired, tone: null, breakpointM: null };
  return { fired: inside, tone: toneFor(inside - 1, breakpointsM.length), breakpointM: breakpointsM[inside - 1] };
}

/** Breakpoint label: round numbers as people say them ("5 km", "500 m"). */
export const bpLabel = (m: number) => (m < 1000 ? `${m} m` : `${m / 1000} km`);

const notifyId = (friendId: string) =>
  7400 + [...friendId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 100;

/** The sound for each tone. An object so tests can replace it. */
export const sound = {
  play(tone: FriendTone, body: string, friendId: string): void {
    if (tone === 'alarm') {
      startAlarm('Time to go', body, 'Leaving now');
      return;
    }
    const level = tone === 'chime1' ? 1 : 2;
    if (Capacitor.isNativePlatform()) {
      RidePermissions.friendChime({ level, title: 'Thodari', body, id: notifyId(friendId) }).catch(() => {});
    } else {
      navigator.vibrate?.(level === 1 ? [200] : [200, 150, 200]);
    }
  },
};

/** Starts (or restarts) watching: nothing has rung yet for anyone. */
export function startFriendWatch(friendIds: string[], breakpointsM: number[]): void {
  useAppStore.getState().setFriendWatch({
    friendIds,
    breakpointsM: [...breakpointsM].sort((a, b) => b - a),
    fired: {},
    ringing: null,
  });
}

/** Runs on every member list from the relay. */
export function checkFriends(members: MemberLocation[]): void {
  const { friendWatch: watch, meetPoint, myPosition, setFriendWatch } = useAppStore.getState();
  if (!watch) return;
  const target = meetPoint ?? myPosition;
  if (!target) return;

  const fired = { ...watch.fired };
  let ringing = watch.ringing;
  let changed = false;
  for (const m of members) {
    if (!watch.friendIds.includes(m.userId)) continue;
    if ((m.accuracy ?? 0) > MAX_ACCURACY_M) continue;
    const d = haversineMeters(m.lat, m.lng, target.lat, target.lng);
    const step = stepFriend(d, watch.breakpointsM, fired[m.userId]);
    if (step.fired !== fired[m.userId]) { fired[m.userId] = step.fired; changed = true; }
    if (!step.tone || step.breakpointM === null) continue;
    const body = `${m.displayName} is ${bpLabel(step.breakpointM)} from ${meetPoint?.name ?? 'you'}`;
    if (step.tone === 'alarm') ringing = { name: m.displayName, breakpointM: step.breakpointM };
    sound.play(step.tone, body, m.userId);
  }
  if (changed) setFriendWatch({ ...watch, fired, ringing });
}
