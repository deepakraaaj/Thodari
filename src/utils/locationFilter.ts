/**
 * Cleans raw GPS fixes before they reach the UI, alerts or the relay:
 *  1. drops fixes with poor accuracy (unless nothing better has arrived lately)
 *  2. drops impossible jumps (GPS spikes)
 *  3. smooths with a simple Kalman filter weighted by each fix's accuracy
 */
import { haversineMeters } from './math';
import type { RawPosition } from '../types';

const MAX_ACCURACY_M      = 50;      // ignore fixes worse than this…
const POOR_FIX_GRACE_MS   = 60_000;  // …unless we've had no good fix for this long
const MAX_SPEED_MS        = 70;      // ~250 km/h: anything faster is a spike
const MIN_PROCESS_NOISE   = 3;       // m/s: how far we assume the device can drift

export interface FilterState {
  last: RawPosition | null;
  variance: number; // m², uncertainty of `last`
}

export const newFilterState = (): FilterState => ({ last: null, variance: -1 });

/** Returns the cleaned position, or null to drop this fix. */
export function filterFix(state: FilterState, fix: RawPosition): RawPosition | null {
  const acc = Math.max(fix.accuracy ?? MAX_ACCURACY_M, 1);
  const prev = state.last;

  if (!prev || state.variance < 0) {
    state.last = fix;
    state.variance = acc * acc;
    return fix;
  }

  const dtMs = fix.timestamp - prev.timestamp;
  if (dtMs <= 0) return null; // out-of-order or duplicate

  if (acc > MAX_ACCURACY_M && dtMs < POOR_FIX_GRACE_MS) return null;

  const jump = haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
  if (jump / (dtMs / 1000) > MAX_SPEED_MS) return null;

  // Kalman step: uncertainty grows with time and speed, shrinks with each fix.
  const q = Math.max(MIN_PROCESS_NOISE, fix.speed ?? 0);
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
