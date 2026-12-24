/**
 * Cleans raw GPS fixes before they reach the UI, alerts or the relay:
 *  1. drops fixes with poor accuracy (unless nothing better has arrived lately: then the poor
 *     one is taken as it is, never blended, or a wake-up alarm would be kilometres behind)
 *  2. drops impossible jumps (GPS spikes)
 *  3. smooths with a simple Kalman filter weighted by each fix's accuracy
 */
import { haversineMeters } from './math';
import type { RawPosition } from '../types';

const MAX_ACCURACY_M      = 50;      // ignore fixes worse than this…
const POOR_FIX_GRACE_MS   = 60_000;  // …unless we've had no good fix for this long
const POOR_AFTER_POOR_MS  = 10_000;  // …or for this long when the last one was poor too
const MAX_SPEED_MS        = 70;      // ~250 km/h: anything faster is a spike
const MIN_PROCESS_NOISE   = 3;       // m/s: how far we assume the device can drift

export interface FilterState {
  last: RawPosition | null;
  variance: number; // m², uncertainty of `last`
}

export const newFilterState = (): FilterState => ({ last: null, variance: -1 });

function restart(state: FilterState, fix: RawPosition, acc: number): RawPosition {
  state.last = fix;
  state.variance = acc * acc;
  return fix;
}

/** Returns the cleaned position, or null to drop this fix. */
export function filterFix(state: FilterState, fix: RawPosition): RawPosition | null {
  const acc = Math.max(fix.accuracy ?? MAX_ACCURACY_M, 1);
  const prev = state.last;

  if (!prev || state.variance < 0) return restart(state, fix, acc);

  const dtMs = fix.timestamp - prev.timestamp;
  if (dtMs <= 0) return null; // out-of-order or duplicate

  const poor = acc > MAX_ACCURACY_M;
  const wasPoor = state.variance > MAX_ACCURACY_M ** 2;
  if (poor && dtMs < (wasPoor ? POOR_AFTER_POOR_MS : POOR_FIX_GRACE_MS)) return null;
  // The old position was a rough guess: a good one simply replaces it, however far away
  if (wasPoor && !poor) return restart(state, fix, acc);

  const jump = haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
  if (jump / (dtMs / 1000) > MAX_SPEED_MS) return null;
  if (poor) return restart(state, fix, acc);

  // Kalman step: uncertainty grows with time and speed, shrinks with each fix.
  // No speed from this phone: go by how far it moved beyond GPS wobble, or we'd fall far behind on a train.
  const speed = fix.speed ?? Math.max(0, jump - acc) / (dtMs / 1000);
  const q = Math.max(MIN_PROCESS_NOISE, speed);
  const variance = state.variance + (dtMs / 1000) * q * q;
  const k = variance / (variance + acc * acc);

  const smoothed: RawPosition = {
    ...fix,
    lat: prev.lat + k * (fix.lat - prev.lat),
    lng: prev.lng + k * (fix.lng - prev.lng),
    accuracy: Math.sqrt((1 - k) * variance),
  };
  state.last = smoothed;
  state.variance = (1 - k) * variance;
  return smoothed;
}
