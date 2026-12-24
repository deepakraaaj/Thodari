/**
 * Client-side group state computation.
 * Runs on every realtime location update; uses memoised inputs
 * to avoid unnecessary recomputation.
 */

import { haversineMeters, centerPoint, msToKmh } from '../utils/math';
import { TOGETHER_M } from './meetupLogic';
import { OFFLINE_LABEL_THRESHOLD_MS } from '../utils/contextDefaults';
import type {
  MemberLocation,
  GroupState,
  GroupSettings,
  GroupContext,
  MemberRole,
  MemberStatus,
  DbRoomLocation,
  DbUser,
} from '../types';

/**
 * A separation starts only from positions newer than this. Older, and it may just be no signal: at
 * 60 km/h a 40 s gap looks like 670 m. Moving riders send every ~10 s; one who stopped is caught by
 * their next "still here" (30-120 s), which is new when it arrives.
 */
const FRESH_MS = 20_000;
const CLEAR_RATIO = 0.7; // back together only well inside the limit, so GPS wobble can't flip it

export interface RawMemberData {
  location: DbRoomLocation;
  user: DbUser;
  role: MemberRole;
}

export function computeGroupState(
  members: RawMemberData[],
  settings: GroupSettings,
  _context: GroupContext,
  stoppedSince: Map<string, number> = new Map(),
  /** Riders who have been with the group at least once (kept by the caller, updated here). */
  joined: Set<string> = new Set(),
  /** meetup: two people finding each other. quiet: paused or location off, so their pin is old. */
  { meetup = false, quiet = new Set<string>(), last = new Map<string, MemberStatus>() }:
    /** last: each rider's status last time (kept by the caller, updated here). */
    { meetup?: boolean; quiet?: Set<string>; last?: Map<string, MemberStatus> } = {}
): GroupState {
  if (members.length === 0) {
    return {
      centerLat: null,
      centerLng: null,
      riderCount: 0,
      separatedCount: 0,
      avgSpeedKmh: 0,
      members: [],
      separatedMembers: [],
      computedAt: Date.now(),
    };
  }

  const points = members.map((m) => ({
    lat: m.location.latitude,
    lng: m.location.longitude,
  }));

  const center = centerPoint(points)!;

  // Separation = distance to the nearest other live rider. (Distance from the
  // group's centre would make two riders alert only at twice the threshold.)
  const now = Date.now();
  const age = (m: RawMemberData) => now - new Date(m.location.updated_at).getTime();
  const isLive = (m: RawMemberData) => !quiet.has(m.user.id) && age(m) <= OFFLINE_LABEL_THRESHOLD_MS;
  const live = members.filter(isLive);

  const enriched: MemberLocation[] = members.map((m) => {
    const distFromCenter = haversineMeters(
      center.lat, center.lng,
      m.location.latitude, m.location.longitude
    );

    let nearest: number | null = null;
    let fresh = false; // this position and the nearest rider's
    for (const o of live) {
      if (o.user.id === m.user.id) continue;
      const d = haversineMeters(m.location.latitude, m.location.longitude, o.location.latitude, o.location.longitude);
      if (nearest === null || d < nearest) { nearest = d; fresh = Math.max(age(m), age(o)) < FRESH_MS; }
    }

    // Joined = actually together (not just inside the 'falling behind' band on the way in)
    if (nearest !== null && nearest <= settings.separationThresholdMeters * CLEAR_RATIO) joined.add(m.user.id);
    const before = last.get(m.user.id);
    const status: MemberStatus = !isLive(m) ? 'offline'
      : meetup ? (nearest !== null && nearest <= (before === 'together' ? TOGETHER_M / CLEAR_RATIO : TOGETHER_M) ? 'together' : 'coming')
      // The others' whereabouts are unknown (theirs or mine): nothing says this has changed
      : nearest === null && members.length > 1 && before ? before
      : computeMemberStatus(
      nearest,
      settings.separationThresholdMeters,
      joined.has(m.user.id),
      fresh,
      before
    );
    if (status !== 'offline') last.set(m.user.id, status);

    return {
      userId:            m.user.id,
      displayName:       m.user.display_name,
      avatarColor:       m.user.avatar_color,
      role:              m.role,
      lat:               m.location.latitude,
      lng:               m.location.longitude,
      speed:             m.location.speed,
      heading:           m.location.heading,
      accuracy:          m.location.accuracy,
      timestamp:         new Date(m.location.updated_at).getTime(),
      status,
      distanceFromCenter: distFromCenter,
      nearestMeters:      nearest,
      stoppedSince:       stoppedSince.get(m.user.id) ?? null,
    };
  });

  const separated = enriched.filter((m) => m.status === 'separated');

  const speeds = enriched
    .map((m) => m.speed)
    .filter((s): s is number => s !== null);
  const avgSpeedKmh =
    speeds.length > 0
      ? msToKmh(speeds.reduce((a, b) => a + b, 0) / speeds.length)
      : 0;

  return {
    centerLat:       center.lat,
    centerLng:       center.lng,
    riderCount:      enriched.length,
    separatedCount:  separated.length,
    avgSpeedKmh:     Math.round(avgSpeedKmh * 10) / 10,
    members:         enriched,
    separatedMembers: separated,
    computedAt:      Date.now(),
  };
}

function computeMemberStatus(
  nearestMeters: number | null,
  threshold: number,
  hasJoined: boolean,
  fresh: boolean,
  before: MemberStatus | undefined
): MemberStatus {
  if (nearestMeters === null) return 'together'; // riding alone: nothing to separate from
  // Still travelling to meet the group (e.g. joined the ride from home): not separated
  if (!hasJoined) return 'coming';
  if (nearestMeters <= threshold * CLEAR_RATIO) return 'together';
  if (before === 'separated') return 'separated';
  if (nearestMeters > threshold) return fresh ? 'separated' : before ?? 'slow';
  return 'slow';
}

/** Derive delivery status from speed + time since last update */
export function computeDeliveryStatus(
  speedMs: number | null,
  lastSeenMs: number,
  stationaryAlertMinutes: number
): import('../types').DeliveryStatus {
  const offlineMs = OFFLINE_LABEL_THRESHOLD_MS;
  const age = Date.now() - lastSeenMs;

  if (age > offlineMs) return 'delayed';

  const stationaryMs = stationaryAlertMinutes * 60 * 1000;
  const isStationary = speedMs !== null && speedMs < 0.5;
  if (isStationary && age > stationaryMs) return 'delayed';

  return 'en_route';
}

let ride = { room: '', joined: new Set<string>(), last: new Map<string, MemberStatus>() };
const rideOf = (roomId: string) =>
  (roomId === ride.room ? ride : (ride = { room: roomId, joined: new Set(), last: new Map() }));

/** Who has met up with the group in this ride; survives leaving and re-opening the ride screen. */
export const joinedFor = (roomId: string): Set<string> => rideOf(roomId).joined;

/** Everyone's status last time, in this ride: a new ride starts empty. */
export const lastStatusFor = (roomId: string): Map<string, MemberStatus> => rideOf(roomId).last;
