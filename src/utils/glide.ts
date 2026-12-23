type Point = { lat: number; lng: number };

const MAX_GLIDE_MS = 11_000;    // just over the on-screen sync interval
const MAX_GLIDE_SPEED_MS = 100; // m/s: anything faster is a correction or a reconnect

/** How long a pin takes to reach its new position: the time since its last one (0 = jump). */
export function glideMs(sinceLastMs: number, meters: number): number {
  if (meters / (Math.max(sinceLastMs, 1) / 1000) > MAX_GLIDE_SPEED_MS) return 0;
  return Math.min(sinceLastMs, MAX_GLIDE_MS);
}

/** Position at progress `t` (0 to 1) along the way. */
export function pointAt(from: Point, to: Point, t: number): Point {
  if (t >= 1) return to;
  return { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t };
}
