/**
 * "Where is that rider?": everything a separation alert says about a person:
 * how far and which way from me, whether they're stopped or moving, the place
 * name, and a navigation link.
 */
import { CapacitorHttp } from '@capacitor/core';
import { bearing, bearingDelta, formatDistance, haversineMeters, msToKmh } from '../utils/math';
import { BESIDE_M } from '../utils/rideStatus';
import type { MemberLocation, RawPosition } from '../types';

export interface Whereabouts {
  distanceText: string;     // "640 m behind you"
  motionText: string | null; // "stopped 3 min" | "moving 12 km/h"
  place: string | null;      // "Indian Oil, Hosur Road"
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Distance + direction from me. Uses "behind/ahead/left/right" while I'm moving. */
export function relativeTo(me: RawPosition | null, them: MemberLocation): string {
  if (!me) return '';
  const meters = haversineMeters(me.lat, me.lng, them.lat, them.lng);
  if (meters < BESIDE_M) return 'with you';
  const toThem = bearing(me.lat, me.lng, them.lat, them.lng);
  const moving = me.heading !== null && (me.speed ?? 0) > 1;

  let where: string;
  if (moving) {
    const d = bearingDelta(me.heading!, toThem);
    if (Math.abs(d) <= 45) where = 'ahead of you';
    else if (Math.abs(d) >= 135) where = 'behind you';
    else where = d > 0 ? 'to your right' : 'to your left';
  } else {
    where = `${COMPASS[Math.round(toThem / 45) % 8]} of you`;
  }
  return `${formatDistance(meters)} ${where}`;
}

export function motionOf(m: MemberLocation, now = Date.now()): string | null {
  if (m.stoppedSince !== null) {
    const mins = Math.floor((now - m.stoppedSince) / 60_000);
    return mins < 1 ? 'just stopped' : `stopped ${mins} min`;
  }
  if (m.speed !== null) return `moving ${Math.round(msToKmh(m.speed))} km/h`;
  return null;
}

// Place names: OpenStreetMap's free lookup. Only called when someone separates,
// cached per ~100 m so a stopped rider is looked up once.
const placeCache = new Map<string, string | null>();

export async function placeName(lat: number, lng: number): Promise<string | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (placeCache.has(key)) return placeCache.get(key)!;
  try {
    const res = await CapacitorHttp.get({
      url: 'https://nominatim.openstreetmap.org/reverse',
      // ~11 m is enough to name a place; the exact spot stays on the phone
      params: { format: 'jsonv2', lat: lat.toFixed(4), lon: lng.toFixed(4), zoom: '17' },
      headers: { 'User-Agent': 'Thodari/1.0 (group ride safety app)', 'Accept-Language': 'en' },
      connectTimeout: 4000,
      readTimeout: 4000,
    });
    const a = res.data?.address ?? {};
    const area = a.suburb ?? a.neighbourhood ?? a.village ?? a.town ?? a.city ?? null;
    // "Indian Oil, Hosur Road" or, when the name is just the road, "Hosur Road, Koramangala"
    const parts = [res.data?.name || null, a.road ?? null, area]
      .filter((p, i, all): p is string => !!p && all.indexOf(p) === i)
      .slice(0, 2);
    const name = parts.length ? parts.join(', ') : null;
    placeCache.set(key, name);
    return name;
  } catch {
    return null; // offline or rate-limited: the alert still has distance and direction
  }
}

export async function whereabouts(me: RawPosition | null, them: MemberLocation): Promise<Whereabouts> {
  return {
    distanceText: relativeTo(me, them),
    motionText: motionOf(them),
    place: await placeName(them.lat, them.lng),
  };
}

/** Opens turn-by-turn directions to the rider in the phone's maps app. */
export function navigateTo(m: MemberLocation, walking: boolean): void {
  const mode = walking ? 'walking' : 'driving';
  window.location.href =
    `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}&travelmode=${mode}`;
}
