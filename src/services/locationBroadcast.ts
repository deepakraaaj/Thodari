import { syncRoom, type RelayMember } from './relayClient';
import { useAppStore } from '../stores/appStore';
import type { RawPosition } from '../types';

type MembersListener = (members: RelayMember[]) => void;

let _listener: MembersListener | null = null;
let _lastSyncAt = 0;

/** Receive every member list the relay sends back. Returns an unsubscribe fn. */
export function onMembers(listener: MembersListener): () => void {
  _listener = listener;
  return () => { if (_listener === listener) _listener = null; };
}

export function msSinceLastSync(): number {
  return Date.now() - _lastSyncAt;
}

/**
 * One round trip: send my position (null = just poll) and get everyone's back.
 * Failures are dropped: the next sync sends a fresher position anyway.
 */
export async function broadcastLocation(roomId: string, position: RawPosition | null): Promise<void> {
  const { user, activeRoom } = useAppStore.getState();
  if (!user) return;

  _lastSyncAt = Date.now();
  try {
    const members = await syncRoom(
      roomId,
      { id: user.id, name: user.display_name, color: user.avatar_color, role: activeRoom?.myRole ?? 'member' },
      position && {
        lat: position.lat,
        lng: position.lng,
        acc: position.accuracy,
        spd: position.speed,
        hdg: position.heading,
      }
    );
    _listener?.(members);
  } catch (err) {
    console.warn('[LocationBroadcast] Sync failed, will retry on next sync:', err);
  }
}
