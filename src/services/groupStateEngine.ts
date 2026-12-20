/**
 * Client-side group state computation.
 * Runs on every realtime location update; uses memoised inputs
 * to avoid unnecessary recomputation.
 */

import { haversineMeters, centerPoint, msToKmh } from '../utils/math';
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
  joined: Set<string> = new Set()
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
  const isLive = (m: RawMemberData) =>
    now - new Date(m.location.updated_at).getTime() <= OFFLINE_LABEL_THRESHOLD_MS;
  const live = members.filter(isLive);

  const enriched: MemberLocation[] = members.map((m) => {
    const distFromCenter = haversineMeters(
      center.lat, center.lng,
      m.location.latitude, m.location.longitude
    );

    let nearest: number | null = null;
    for (const o of live) {
      if (o.user.id === m.user.id) continue;
      const d = haversineMeters(m.location.latitude, m.location.longitude, o.location.latitude, o.location.longitude);
      if (nearest === null || d < nearest) nearest = d;
    }

    // Joined = actually together (not just inside the 'falling behind' band on the way in)
    if (nearest !== null && nearest <= settings.separationThresholdMeters * 0.7) joined.add(m.user.id);
    const status: MemberStatus = computeMemberStatus(
      nearest,
      settings.separationThresholdMeters,
      m.location.updated_at,
      joined.has(m.user.id)
    );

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
  isoTimestamp: string,
  hasJoined: boolean
): MemberStatus {
  const age = Date.now() - new Date(isoTimestamp).getTime();

  if (age > OFFLINE_LABEL_THRESHOLD_MS) return 'offline';
  if (nearestMeters === null) return 'together'; // riding alone: nothing to separate from
  // Still travelling to meet the group (e.g. joined the ride from home): not separated
  if (!hasJoined) return 'coming';
  if (nearestMeters > threshold) return 'separated';
  if (nearestMeters > threshold * 0.7) return 'slow';
  return 'together';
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

let joinedRoom = '';
let joinedSet = new Set<string>();

/** Who has met up with the group in this ride; survives leaving and re-opening the ride screen. */
export function joinedFor(roomId: string): Set<string> {
  if (roomId !== joinedRoom) { joinedRoom = roomId; joinedSet = new Set(); }
  return joinedSet;
}
