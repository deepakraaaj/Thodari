import { useEffect, useRef } from 'react';
import { computeGroupState, joinedFor, type RawMemberData } from '../services/groupStateEngine';
import { broadcastLocation, onMembers } from '../services/locationBroadcast';
import { checkMeetup } from '../services/meetup';
import { checkFriends } from '../services/friendWatch';
import type { RelayMember } from '../services/relayClient';
import { useAppStore } from '../stores/appStore';
import type { MemberRole } from '../types';

const STOPPED_SPEED_MS = 0.5; // below ~2 km/h counts as stopped

function toRawMember(roomId: string, m: RelayMember): RawMemberData {
  return {
    location: {
      room_id:    roomId,
      user_id:    m.id,
      latitude:   m.lat,
      longitude:  m.lng,
      accuracy:   m.acc,
      speed:      m.spd,
      heading:    m.hdg,
      updated_at: new Date(m.ts).toISOString(),
    },
    user: {
      id:           m.id,
      display_name: m.name,
      avatar_color: m.color,
      phone_hash:   null,
      device_id:    null,
      created_at:   '',
    },
    role: m.role as MemberRole,
  };
}

/**
 * Keeps group state current from the member lists the relay returns on every
 * sync (geoSync sends on movement and on a heartbeat). Group state is computed
 * on the device.
 */
export function useGroupRealtime(riding: boolean) {
  const activeRoom    = useAppStore((s) => (riding ? s.activeRoom : null));
  const user          = useAppStore((s) => s.user);
  const setGroupState = useAppStore((s) => s.setGroupState);
  // userId → when they stopped moving (kept across syncs to say "stopped 4 min")
  const stoppedSince  = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!activeRoom || !user) return;
    const { id: roomId, settings, context } = activeRoom;

    stoppedSince.current.clear();
    const unsubscribe = onMembers((members) => {
      for (const m of members) {
        const stopped = m.spd !== null && m.spd < STOPPED_SPEED_MS;
        if (!stopped) stoppedSince.current.delete(m.id);
        else if (!stoppedSince.current.has(m.id)) stoppedSince.current.set(m.id, m.ts);
      }
      setGroupState(computeGroupState(
        members.map((m) => toRawMember(roomId, m)), settings, context, stoppedSince.current, joinedFor(roomId)
      ));
      const current = useAppStore.getState().groupState?.members ?? [];
      checkMeetup(current); // first: it may switch the friend alerts on
      checkFriends(current);
    });

    broadcastLocation(roomId, null); // fetch the group right away
    return unsubscribe;
  }, [activeRoom?.id, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}
