/**
 * Wake-up alarm: checked on every GPS fix (solo trip or group ride). GPS and the
 * alarm both work with no mobile data, so this keeps working offline.
 */
import { Capacitor } from '@capacitor/core';
import { haversineMeters, formatDistance } from '../utils/math';
import { RidePermissions } from './ridePermissions';
import { useAppStore } from '../stores/appStore';
import type { RawPosition } from '../types';

// Ignore very rough fixes (cell-tower guesses) so the alarm doesn't ring early
const MAX_ACCURACY_M = 150;

export function checkArrival(pos: RawPosition): void {
  const { destination, setDestination } = useAppStore.getState();
  if (!destination || destination.rang) return;

  const left = haversineMeters(pos.lat, pos.lng, destination.lat, destination.lng);
  if (destination.startM === null) {
    // First fix of the trip. Already inside the circle (a saved "Home" started from home):
    // don't ring now; the trip screen says so.
    setDestination({ ...destination, startM: left });
    return;
  }
  if (destination.startM <= destination.alertM) return; // started inside the circle: nothing to wake for
  if (left > destination.alertM || (pos.accuracy ?? 0) > MAX_ACCURACY_M) return;

  setDestination({ ...useAppStore.getState().destination!, rang: true });
  const where = destination.name ?? 'your stop';
  startAlarm('Wake up, you\u2019re almost there', `${formatDistance(left)} to ${where}`);
}

export function startAlarm(title: string, body: string, action?: string, tone: 'wake' | 'kelambu' = 'wake'): void {
  if (Capacitor.isNativePlatform()) {
    RidePermissions.startAlarm({ title, body, action, tone, style: useAppStore.getState().toneStyle }).catch(() => {});
  } else {
    navigator.vibrate?.([800, 600, 800, 600, 800]);
  }
}

export function stopAlarm(): void {
  if (Capacitor.isNativePlatform()) RidePermissions.stopAlarm().catch(() => {});
  else navigator.vibrate?.(0);
}
