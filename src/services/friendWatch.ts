/**
 * Friend approach alert: as a watched friend gets within each breakpoint of the
 * meeting point, ring a different tone (single chime, double chime, full alarm).
 */
import { Capacitor } from '@capacitor/core';
import { haversineMeters } from '../utils/math';
import { RidePermissions } from './ridePermissions';
import { startAlarm } from './arrival';
import { useAppStore } from '../stores/appStore';
import type { Breakpoint, FriendDraft, MeetPoint } from '../stores/appStore';
import type { MemberLocation } from '../types';

export type { Breakpoint };

// Same rule as the wake-up alarm: rough cell-tower fixes don't count
const MAX_ACCURACY_M = 150;

/** Used unless the rider picks their own. */
export const DEFAULT_BREAKPOINTS: Breakpoint[] = [{ m: 5000 }, { m: 2000 }, { m: 500 }];

export type FriendTone = 'chime1' | 'chime2' | 'alarm';

/** Tone for breakpoint `index` of `count` (outermost first): last one is the alarm. */
export function toneFor(index: number, count: number): FriendTone {
  if (index === count - 1) return 'alarm';
  return index === 0 ? 'chime1' : 'chime2';
}

/** Pinned places count as reached within this distance (a passing fix is rarely right on it). */
export const PLACE_RADIUS_M = 300;

type Point = { lat: number; lng: number };

/**
 * Which breakpoints the friend is at right now, in route order: a distance (`m` from the
 * meeting point) or a pinned place on their way (`at`). Distance ones need a meeting point.
 */
export function reachedList(friend: Point, target: Point | null, breakpoints: Breakpoint[]): boolean[] {
  return breakpoints.map((bp) =>
    bp.at ? haversineMeters(friend.lat, friend.lng, bp.at.lat, bp.at.lng) <= PLACE_RADIUS_M
      : target !== null && haversineMeters(friend.lat, friend.lng, target.lat, target.lng) <= bp.m);
}

/**
 * Breakpoints are in route order, so reaching one means the earlier ones were passed.
 * prevFired undefined = friend not seen yet: whatever they're already past counts, silently.
 * Fired never goes down, so GPS jitter at an edge can't re-ring, and a jump past several
 * breakpoints rings only the furthest.
 */
export function stepFriend(reached: boolean[], prevFired: number | undefined):
  { fired: number; tone: FriendTone | null; index: number | null } {
  const passed = reached.lastIndexOf(true) + 1;
  if (prevFired === undefined) return { fired: passed, tone: null, index: null };
  if (passed <= prevFired) return { fired: prevFired, tone: null, index: null };
  return { fired: passed, tone: toneFor(passed - 1, reached.length), index: passed - 1 };
}

/** Distance label: round numbers as people say them ("5 km", "500 m"). */
export const bpLabel = (m: number) => (m < 1000 ? `${m} m` : `${m / 1000} km`);

/** What an alert says: "Ravi reached Guindy" / "Ravi is 2 km from Perungudi bus stop". */
export function alertText(name: string, bp: Breakpoint, meetPoint: MeetPoint | null): string {
  if (bp.at) return `${name} reached ${bp.at.name ?? 'your pinned spot'}`;
  return `${name} is ${bpLabel(bp.m)} from ${meetPoint ? meetPoint.name ?? 'the meeting point' : 'you'}`;
}

const notifyId = (friendId: string) =>
  7400 + [...friendId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 100;

/** The sound for each tone. An object so tests can replace it. */
export const sound = {
  play(tone: FriendTone, body: string, friendId: string): void {
    if (tone === 'alarm') {
      startAlarm('Kelambu!', body, 'Leaving now', 'kelambu');
      return;
    }
    const level = tone === 'chime1' ? 1 : 2;
    if (Capacitor.isNativePlatform()) {
      RidePermissions.friendChime({ level, title: 'Thodari', body, id: notifyId(friendId), style: useAppStore.getState().toneStyle }).catch(() => {});
    } else {
      navigator.vibrate?.(level === 1 ? [200] : [200, 150, 200]);
    }
  },
};

/** Starts (or restarts) watching: nothing has rung yet for anyone. */
export function startFriendWatch(friendIds: string[], breakpoints: Breakpoint[],
  roomId = useAppStore.getState().activeRoom?.id ?? ''): void {
  useAppStore.getState().setFriendWatch({
    roomId,
    friendIds,
    breakpoints,
    fired: {},
    ringing: null,
  });
}

/** Runs on every member list from the relay. */
export function checkFriends(members: MemberLocation[]): void {
  const { friendWatch: watch, meetPoint, myPosition, setFriendWatch } = useAppStore.getState();
  if (!watch) return;
  const target = meetPoint ?? myPosition;

  const fired = { ...watch.fired };
  let ringing = watch.ringing;
  let changed = false;
  for (const m of members) {
    if (!watch.friendIds.includes(m.userId)) continue;
    if ((m.accuracy ?? 0) > MAX_ACCURACY_M) continue;
    const step = stepFriend(reachedList(m, target, watch.breakpoints), fired[m.userId]);
    if (step.fired !== fired[m.userId]) { fired[m.userId] = step.fired; changed = true; }
    if (!step.tone || step.index === null) continue;
    const body = alertText(m.displayName, watch.breakpoints[step.index], meetPoint);
    if (step.tone === 'alarm') ringing = { name: m.displayName, text: body };
    sound.play(step.tone, body, m.userId);
  }
  if (changed) setFriendWatch({ ...watch, fired, ringing });
}

/** The sheet's rows as breakpoints, or null if any is incomplete or distances don't shrink. */
export function rowsToBreakpoints(rows: FriendDraft['rows']): Breakpoint[] | null {
  const out: Breakpoint[] = [];
  let lastM = Infinity;
  for (const r of rows) {
    if (r.at) { out.push({ m: 0, at: r.at }); continue; }
    const m = Math.round(parseFloat(r.km) * 1000);
    if (!(m >= 100 && m <= 100000) || m >= lastM) return null;
    lastM = m;
    out.push({ m });
  }
  return out;
}

/**
 * Start/Update from the sheet: the only place the meeting point and breakpoints change while
 * watching, so progress always restarts with them. Returns false (and changes nothing) if invalid.
 */
export function applyFriendDraft(draft: FriendDraft, roomId: string): boolean {
  const breakpoints = rowsToBreakpoints(draft.rows);
  if (!breakpoints || draft.friendIds.length === 0) return false;
  useAppStore.getState().setMeetPoint(draft.meet);
  startFriendWatch(draft.friendIds, breakpoints, roomId);
  return true;
}
