/**
 * Friend approach alert: as a watched friend gets within each breakpoint of the
 * meeting point, ring a different tone (single chime, double chime, full alarm).
 */
import { Capacitor } from '@capacitor/core';
import { OFFLINE_LABEL_THRESHOLD_MS } from '../utils/contextDefaults';
import { haversineMeters } from '../utils/math';
import { RidePermissions } from './ridePermissions';
import { startAlarm } from './arrival';
import { useAppStore } from '../stores/appStore';
import type { Breakpoint, FriendDraft, FriendWatch, MeetPoint } from '../stores/appStore';
import type { MemberLocation } from '../types';
import type { Ring } from './relayClient';
import type { LatLng } from './roadRoute';

export type { Breakpoint };

// Same rule as the wake-up alarm: rough cell-tower fixes don't count
const MAX_ACCURACY_M = 150;

/** Most alerts one watch can have, the final alarm included. */
export const MAX_STOPS = 8;

/** Used unless the rider picks their own. */
export const DEFAULT_BREAKPOINTS: Breakpoint[] = [{ m: 5000 }, { m: 2000 }, { m: 500 }];

export type FriendTone = 'chime1' | 'chime2' | 'alarm';

/** Tone for breakpoint `index` of `count` (outermost first): last one is the alarm. */
export function toneFor(index: number, count: number): FriendTone {
  if (index === count - 1) return 'alarm';
  return index === 0 ? 'chime1' : 'chime2';
}

/** A pinned stop's fence unless they size it (a passing fix is rarely right on it). */
export const PLACE_RADIUS_M = 300;
export const MIN_FENCE_M = 100, MAX_FENCE_M = 2000;

/** How close to a pinned stop its alert rings. Nothing set (or a watch saved before sizes): the default. */
export const fenceOf = (b: { m: number | string; at?: unknown }): number =>
  Math.min(MAX_FENCE_M, Math.max(MIN_FENCE_M, Number(b.m) || PLACE_RADIUS_M));

type Point = { lat: number; lng: number };

/**
 * Which breakpoints the friend is at right now, in route order: a distance (`m` from the
 * meeting point) or a pinned place on their way (`at`). Distance ones need a meeting point.
 * A big fence can start before the previous stop: it waits while that stop (not yet among the
 * `fired`) is the nearer one, or the previous stop would never ring.
 */
export function reachedList(friend: Point, target: Point | null, breakpoints: Breakpoint[], fired = 0): boolean[] {
  const to = (p: Point) => haversineMeters(friend.lat, friend.lng, p.lat, p.lng);
  return breakpoints.map((bp, i) =>
    bp.at ? to(bp.at) <= fenceOf(bp) && !breakpoints.slice(fired, i).some((b) => b.at && to(b.at) < to(bp.at!))
      : target !== null && to(target) <= bp.m);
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

/** What an alert says: "Ravi reached Guindy" / "Ravi is 2000 m from Perungudi bus stop". */
export function alertText(name: string, bp: Breakpoint, meetPoint: MeetPoint | null): string {
  if (bp.at) return `${name} ${fenceOf(bp) > PLACE_RADIUS_M ? 'is near' : 'reached'} ${bp.at.name ?? 'your pinned spot'}`;
  return `${name} is ${bp.m} m from ${meetPoint ? meetPoint.name ?? 'the meeting point' : 'you'}`;
}

/** The same alert as the voice says it. */
export function spokenText(name: string, bp: Breakpoint, meetPoint: MeetPoint | null): string {
  if (bp.at) return alertText(name, bp, meetPoint);
  return `${name} is ${bp.m} metres ${meetPoint ? `from ${meetPoint.name ?? 'the meeting point'}` : 'away'}`;
}

/** Whose approach still rings my phone (the alarm, not the chimes before it), to show to them. */
export function ringsOf(watch: FriendWatch, meetPoint: MeetPoint | null): Record<string, Ring> {
  const last = watch.breakpoints[watch.breakpoints.length - 1];
  const ring: Ring = last.at
    ? { m: fenceOf(last) > PLACE_RADIUS_M ? fenceOf(last) : 0, from: last.at.name ?? 'a pinned place' }
    : { m: last.m, from: meetPoint ? meetPoint.name ?? 'the meeting point' : null };
  return Object.fromEntries(watch.friendIds
    .filter((id) => (watch.fired[id] ?? 0) < watch.breakpoints.length)
    .map((id) => [id, ring]));
}

const notifyId = (friendId: string) =>
  7400 + [...friendId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 100;

/** The sound for each tone. An object so tests can replace it. */
export const sound = {
  play(tone: FriendTone, body: string, friendId: string, speech: string): void {
    if (tone === 'alarm') {
      startAlarm(body, 'Kelambu! Time to leave', 'Leaving now', 'kelambu', speech);
      return;
    }
    const level = tone === 'chime1' ? 1 : 2;
    if (Capacitor.isNativePlatform()) {
      RidePermissions.friendChime({ level, title: 'Thodari', body, speech, id: notifyId(friendId), style: useAppStore.getState().toneStyle }).catch(() => {});
    } else {
      navigator.vibrate?.(level === 1 ? [200] : [200, 150, 200]);
    }
  },
};

/** Starts (or restarts) watching: nothing has rung yet for anyone. */
export function startFriendWatch(friendIds: string[], breakpoints: Breakpoint[],
  roomId = useAppStore.getState().activeRoom?.id ?? '', line?: LatLng[]): void {
  useAppStore.getState().setFriendWatch({
    roomId,
    friendIds,
    breakpoints,
    fired: {},
    ringing: null,
    line,
  });
}

let _myLast: { roomId: string; at: LatLng } | null = null; // my last good position in this ride

/** Runs on every member list from the relay. */
export function checkFriends(members: MemberLocation[]): void {
  const { friendWatch: watch, meetPoint, myPosition, setFriendWatch } = useAppStore.getState();
  if (!watch) return;
  // A rough fix of mine must not make a friend look close
  // (waiting indoors, say): keep measuring from where I last really was, or their alarm would never ring
  if (myPosition && (myPosition.accuracy ?? 0) <= MAX_ACCURACY_M) _myLast = { roomId: watch.roomId, at: myPosition };
  const target = meetPoint ?? (_myLast?.roomId === watch.roomId ? _myLast.at : null);

  const fired = { ...watch.fired };
  let ringing = watch.ringing;
  let changed = false;
  for (const m of members) {
    if (!watch.friendIds.includes(m.userId)) continue;
    if ((m.accuracy ?? 0) > MAX_ACCURACY_M) continue;
    // Where they were a while ago is neither an arrival nor a stop already passed
    if (m.status === 'offline' || Date.now() - m.timestamp > OFFLINE_LABEL_THRESHOLD_MS) {
      // Out of signal when the alerts started: wherever they turn up next is news
      if (fired[m.userId] === undefined) { fired[m.userId] = 0; changed = true; }
      continue;
    }
    // First sighting without knowing how far they are from me: wait, or it all rings when my position arrives
    if (!target && fired[m.userId] === undefined && watch.breakpoints.some((bp) => !bp.at)) continue;
    const step = stepFriend(reachedList(m, target, watch.breakpoints, fired[m.userId]), fired[m.userId]);
    if (step.fired !== fired[m.userId]) { fired[m.userId] = step.fired; changed = true; }
    if (!step.tone || step.index === null) continue;
    const body = alertText(m.displayName, watch.breakpoints[step.index], meetPoint);
    if (step.tone === 'alarm') ringing = { name: m.displayName, text: body };
    sound.play(step.tone, body, m.userId, spokenText(m.displayName, watch.breakpoints[step.index], meetPoint));
  }
  if (changed) setFriendWatch({ ...watch, fired, ringing });
}

/** The sheet's rows as breakpoints, or null if there are none, any is incomplete or distances don't shrink. */
export function rowsToBreakpoints(rows: FriendDraft['rows']): Breakpoint[] | null {
  if (rows.length === 0) return null;
  const out: Breakpoint[] = [];
  let lastM = Infinity;
  for (const r of rows) {
    if (r.at) { out.push({ m: Number(r.m) || 0, at: r.at }); continue; }
    const m = parseInt(r.m, 10);
    if (!(m >= 100 && m <= 100000) || m >= lastM) return null;
    lastM = m;
    out.push({ m });
  }
  return out;
}

/** Where the distance sliders stop, in metres. */
export const STOPS = [100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 100000];

/** The slider position nearest to a distance. */
export const stopOf = (m: number): number =>
  STOPS.reduce((best, s, i) => (Math.abs(s - m) < Math.abs(STOPS[best] - m) ? i : best), 0);

/** Sets row `i`'s distance, pushing the other distances along so they keep getting smaller. */
export function setRowDistance(rows: FriendDraft['rows'], i: number, metres: number): FriendDraft['rows'] {
  const out = [...rows];
  const dist = rows.flatMap((r, j) => (r.at && j !== i ? [] : [j]));   // pinned rows have no distance
  const pos = dist.indexOf(i);
  // Leave a stop free for each distance before and after this one
  const m = Math.min(Math.max(metres, STOPS[dist.length - 1 - pos]), STOPS[STOPS.length - 1 - pos]);
  out[i] = { m: String(m) };
  let edge = m;
  for (const j of dist.slice(0, pos).reverse()) {
    if (!(Number(out[j].m) > edge)) out[j] = { m: String(STOPS.find((s) => s > edge) ?? edge) };
    edge = Number(out[j].m);
  }
  edge = m;
  for (const j of dist.slice(pos + 1)) {
    if (!(out[j].m && Number(out[j].m) < edge)) out[j] = { m: String(STOPS.filter((s) => s < edge).pop() ?? edge) };
    edge = Number(out[j].m);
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
  startFriendWatch(draft.friendIds, breakpoints, roomId, draft.line);
  return true;
}
