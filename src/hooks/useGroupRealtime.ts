import { useEffect } from 'react';
import { computeGroupState, type RawMemberData } from '../services/groupStateEngine';
import { broadcastLocation, onMembers } from '../services/locationBroadcast';
import type { RelayMember } from '../services/relayClient';
import { useAppStore } from '../stores/appStore';
import type { MemberRole } from '../types';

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
export function useGroupRealtime() {
  const activeRoom    = useAppStore((s) => s.activeRoom);
  const user          = useAppStore((s) => s.user);
  const setGroupState = useAppStore((s) => s.setGroupState);

  useEffect(() => {
    if (!activeRoom || !user) return;
    const { id: roomId, settings, context } = activeRoom;

    const unsubscribe = onMembers((members) => {
      setGroupState(computeGroupState(members.map((m) => toRawMember(roomId, m)), settings, context));
    });

    broadcastLocation(roomId, null); // fetch the group right away
    return unsubscribe;
  }, [activeRoom?.id, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}
