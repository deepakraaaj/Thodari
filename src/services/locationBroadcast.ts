import { syncRoom, type IncomingVoice, type RelayMember, type VoiceClip } from './relayClient';
import { useAppStore } from '../stores/appStore';
import type { RawPosition } from '../types';

type MembersListener = (members: RelayMember[]) => void;
type VoicesListener = (voices: IncomingVoice[]) => void;

let _listener: MembersListener | null = null;
let _voiceListener: VoicesListener | null = null;
let _lastSyncAt = 0;
let _voiceCursor: number | null = null; // relay clock; null = "from now on"

/** Receive every member list the relay sends back. Returns an unsubscribe fn. */
export function onMembers(listener: MembersListener): () => void {
  _listener = listener;
  return () => { if (_listener === listener) _listener = null; };
}

/** Receive push-to-talk clips from other riders. Returns an unsubscribe fn. */
export function onVoices(listener: VoicesListener): () => void {
  _voiceListener = listener;
  _voiceCursor = null;
  return () => { if (_voiceListener === listener) _voiceListener = null; };
}

export function msSinceLastSync(): number {
  return Date.now() - _lastSyncAt;
}

async function sync(roomId: string, position: RawPosition | null, voice?: VoiceClip): Promise<void> {
  const { user, activeRoom } = useAppStore.getState();
  if (!user) return;

  _lastSyncAt = Date.now();
  const res = await syncRoom(
    roomId,
    { id: user.id, name: user.display_name, color: user.avatar_color, role: activeRoom?.myRole ?? 'member' },
    position && {
      lat: position.lat,
      lng: position.lng,
      acc: position.accuracy,
      spd: position.speed,
      hdg: position.heading,
    },
    _voiceCursor,
    voice
  );
  _voiceCursor = res.cursor;
  _listener?.(res.members);
  if (res.voices.length) _voiceListener?.(res.voices);
}

/**
 * One round trip: send my position (null = just poll) and get everyone's back.
 * Failures are dropped: the next sync sends a fresher position anyway.
 */
export async function broadcastLocation(roomId: string, position: RawPosition | null): Promise<void> {
  try {
    await sync(roomId, position);
  } catch (err) {
    console.warn('[LocationBroadcast] Sync failed, will retry on next sync:', err);
  }
}

/**
 * Sends a push-to-talk clip right away. Carries no position: that only travels
 * via normal syncs, which respect pause and anonymous mode. Throws on failure.
 */
export async function sendVoice(roomId: string, clip: VoiceClip): Promise<void> {
  await sync(roomId, null, clip);
}
