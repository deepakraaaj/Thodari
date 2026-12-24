/**
 * Wake-up alarm: checked on every GPS fix (solo trip or group ride). GPS and the
 * alarm both work with no mobile data, so this keeps working offline.
 */
import { Capacitor } from '@capacitor/core';
import { haversineMeters, formatDistance } from '../utils/math';
import { RidePermissions } from './ridePermissions';
import { locationIsOff } from './locationGate';
import { useAppStore, type Destination } from '../stores/appStore';
import type { RawPosition } from '../types';

// Rougher fixes (cell-tower guesses) could ring early; a big circle can take a rougher one
const MAX_ACCURACY_M = 150;
const usable = (pos: RawPosition, alertM: number) => (pos.accuracy ?? 0) <= Math.max(MAX_ACCURACY_M, alertM / 2);
const EDGE_M = 100;               // GPS jitter at the circle's edge isn't leaving it
const SOUND_STARTS_MS = 5_000;
const LOST_AFTER_MS = 3 * 60_000;
const LOST_NOTIFICATION_ID = 7308; // the same as Watchdog.java's LOST_ID: whichever notices first, there's one notice

type Point = { lat: number; lng: number };

let _last: { pos: Point; to: Point } | null = null; // the last usable fix on the way to this stop
let _rangAt = 0;
let _seenAt = Date.now();
let _warned = false;

const startedInside = (d: Destination) => d.startM !== null && d.startM <= d.alertM;

/** A stop is set that can still ring. */
export const isGuarded = (d: Destination | null): boolean => !!d && !d.rang && !startedInside(d);

export function checkArrival(pos: RawPosition): void {
  const { destination, setDestination } = useAppStore.getState();
  if (!destination || destination.rang) {
    _last = null;
    if (destination) endIfStopped();
    return;
  }
  if (!usable(pos, destination.alertM)) return;
  seen();

  const from = _last && _last.to.lat === destination.lat && _last.to.lng === destination.lng ? _last.pos : null;
  _last = { pos, to: destination };
  const left = haversineMeters(pos.lat, pos.lng, destination.lat, destination.lng);
  if (destination.startM === null) {
    // First fix of the trip. Already inside the circle (a saved "Home" started from home):
    // don't ring now; the trip screen says so. Only a good fix can tell.
    if (left > destination.alertM || (pos.accuracy ?? 0) <= MAX_ACCURACY_M) setDestination({ ...destination, startM: left });
    return;
  }
  if (startedInside(destination)) { // nothing to wake for until I've clearly left the circle
    if (left > destination.alertM + Math.max(EDGE_M, pos.accuracy ?? 0)) setDestination({ ...destination, startM: left });
    return;
  }
  // No fix inside it (a tunnel), but the way here went through
  const through = left > destination.alertM && from !== null && metresFromLine(destination, from, pos) <= destination.alertM;
  if (left > destination.alertM && !through) return;

  _rangAt = Date.now();
  setDestination({ ...useAppStore.getState().destination!, rang: true });
  const where = destination.name ?? 'your stop';
  if (through) startAlarm('Wake up, you may have passed your stop', `${formatDistance(left)} from ${where}`);
  else startAlarm('Wake up, you\u2019re almost there', `${formatDistance(left)} to ${where}`);
}

/** Straight-line distance from `p` to the line between two fixes (flat is close enough here). */
function metresFromLine(p: Point, a: Point, b: Point): number {
  const M = 111_195, kx = Math.cos((p.lat * Math.PI) / 180) * M;
  const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * M;
  const dx = (b.lng - a.lng) * kx, dy = (b.lat - a.lat) * M;
  const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Stopped from the notification with the app closed: the trip is over. (On screen, WakeOverlay sees to it.) */
function endIfStopped(): void {
  if (!Capacitor.isNativePlatform() || document.visibilityState === 'visible' || Date.now() - _rangAt < SOUND_STARTS_MS) return;
  RidePermissions.isAlarmRinging().then(({ ringing }) => {
    const { destination, setDestination } = useAppStore.getState();
    if (!ringing && destination?.rang) setDestination(null);
  }).catch(() => {});
}

/** Call every few seconds: someone may be asleep relying on an alarm that can't see where they are. */
export function checkLost(): void {
  // Location off has its own reminder
  if (!isGuarded(useAppStore.getState().destination) || locationIsOff()) { seen(); return; }
  if (_warned || Date.now() - _seenAt < LOST_AFTER_MS) return;
  _warned = true;
  if (Capacitor.getPlatform() === 'android') {
    // Not notifyAlert: they may be asleep, and this one sounds at alarm volume and says it aloud
    const title = "Can't find you", body = 'The alarm may not ring.';
    RidePermissions.friendChime({ level: 2, id: LOST_NOTIFICATION_ID, title, body, speech: `${title}. ${body}`, style: useAppStore.getState().toneStyle }).catch(() => {});
  }
}

function seen(): void {
  _seenAt = Date.now();
  if (_warned && Capacitor.getPlatform() === 'android') RidePermissions.cancelNotification({ id: LOST_NOTIFICATION_ID }).catch(() => {});
  _warned = false;
}

/** Tracking starts afresh or ends: where I was before says nothing about this trip. */
export function resetArrival(): void {
  _last = null;
  seen();
}

export function startAlarm(title: string, body: string, action?: string, tone: 'wake' | 'kelambu' = 'wake', speech?: string): void {
  if (Capacitor.isNativePlatform()) {
    RidePermissions.startAlarm({ title, body, action, tone, speech, style: useAppStore.getState().toneStyle }).catch(() => {});
  } else {
    navigator.vibrate?.([800, 600, 800, 600, 800]);
  }
}

export function stopAlarm(): void {
  if (Capacitor.isNativePlatform()) RidePermissions.stopAlarm().catch(() => {});
  else navigator.vibrate?.(0);
}
