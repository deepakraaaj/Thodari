import { syncRoom, type IncomingVoice, type RelayMember, type VoiceClip } from './relayClient';
import { closeLive, openLive, sendLive, sendLiveConfirmed, sendPosition } from './liveLink';
import { useAppStore } from '../stores/appStore';
import type { RawPosition } from '../types';

type MembersListener = (members: RelayMember[]) => void;
type VoicesListener = (voices: IncomingVoice[]) => void;

let _listener: MembersListener | null = null;
let _voiceListener: VoicesListener | null = null;
let _waitingVoices: IncomingVoice[] = []; // arrived while no screen was listening
let _heard = new Set<string>();           // clips already received: a resend isn't played twice
let _lastSyncAt = 0;
let _voiceCursor: number | null = null;   // relay clock; null = "from now on"

/** Receive every member list the relay sends back. Returns an unsubscribe fn. */
export function onMembers(listener: MembersListener): () => void {
  _listener = listener;
  return () => { if (_listener === listener) _listener = null; };
}

/** Receive push-to-talk clips from other riders. Returns an unsubscribe fn. */
export function onVoices(listener: VoicesListener): () => void {
  _voiceListener = listener;
  if (_waitingVoices.length) listener(_waitingVoices.splice(0));
  return () => { if (_voiceListener === listener) _voiceListener = null; };
}

export function msSinceLastSync(): number {
  return Date.now() - _lastSyncAt;
}

/** Joins the ride's live connection. */
export function startLive(roomId: string): void {
  const user = useAppStore.getState().user;
  if (!user) return;
  _waitingVoices = [];
  _heard = new Set();
  _voiceCursor = null;
  openLive(roomId, user.id, {
    hello: () => ({ ...message(null), since: _voiceCursor }),
    onMembers: (members) => _listener?.(members),
    onVoices: receiveVoices,
  });
}

export const stopLive = closeLive;

/** Tells the group whether I'm looking at the map, so they send small steps only when it's seen. */
export function sendLooking(): void {
  sendLive(message(null));
}

function receiveVoices(voices: IncomingVoice[], cursor: number): void {
  _voiceCursor = Math.max(_voiceCursor ?? 0, cursor);
  const fresh = voices.filter((v) => {
    const key = v.cid ?? `${v.from}:${v.ts}`;
    return !_heard.has(key) && _heard.add(key);
  });
  if (!fresh.length) return;
  if (_voiceListener) _voiceListener(fresh);
  else _waitingVoices.push(...fresh);
}

function message(position: RawPosition | null) {
  const { user, activeRoom } = useAppStore.getState();
  return {
    user: { id: user!.id, name: user!.display_name, color: user!.avatar_color, role: activeRoom?.myRole ?? 'member' },
    loc: position && {
      lat: position.lat,
      lng: position.lng,
      acc: position.accuracy,
      spd: position.speed,
      hdg: position.heading,
    },
    eyes: document.visibilityState === 'visible',
  };
}

async function request(roomId: string, position: RawPosition | null, voice?: VoiceClip): Promise<void> {
  const { user, loc } = message(position);
  const res = await syncRoom(roomId, user, loc, _voiceCursor, voice);
  _listener?.(res.members);
  receiveVoices(res.voices, res.cursor);
}

/**
 * Sends my position (null = just fetch everyone's). Live: goes straight to the others, whose
 * positions arrive on their own. Otherwise one request does both.
 * Failures are dropped: the next sync sends a fresher position anyway.
 */
export async function broadcastLocation(roomId: string, position: RawPosition | null): Promise<void> {
  if (!useAppStore.getState().user) return;
  _lastSyncAt = Date.now();
  const msg = message(position);
  if (msg.loc ? sendPosition({ ...msg.user, ...msg.loc, ts: Date.now() }, msg) : sendLive(msg)) return;
  try {
    await request(roomId, position);
  } catch (err) {
    console.warn('[LocationBroadcast] Sync failed, will retry on next sync:', err);
  }
}

/**
 * Sends a push-to-talk clip right away. Carries no position: that only travels
 * via normal syncs, which respect pause and anonymous mode. Throws on failure.
 */
export async function sendVoice(roomId: string, clip: VoiceClip): Promise<void> {
  if (!useAppStore.getState().user) return;
  const voice = { ...clip, cid: crypto.randomUUID() };
  if (await sendLiveConfirmed({ ...message(null), voice })) return;
  await request(roomId, null, voice);
}
