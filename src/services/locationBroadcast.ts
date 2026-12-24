import { syncRoom, type IncomingVoice, type Note, type OutgoingNote, type OutgoingPlace, type Person, type RelayMember, type VoiceClip } from './relayClient';
import { closeLive, isLive, openLive, sendLive, sendLiveConfirmed, sendPosition } from './liveLink';
import { useAppStore, type PendingLeft } from '../stores/appStore';
import type { RawPosition } from '../types';
import { ringsOf } from './friendWatch';
import { locationIsOff } from './locationGate';
import { receiveNote } from './notes';
import { receivePlace } from './reach';

type MembersListener = (members: RelayMember[]) => void;
type VoicesListener = (voices: IncomingVoice[]) => void;

let _listener: MembersListener | null = null;
let _voiceListener: VoicesListener | null = null;
let _waitingVoices: IncomingVoice[] = []; // arrived while no screen was listening
let _heard = new Set<string>();           // clips already received: a resend isn't played twice
let _lastSyncAt = 0;
let _voiceCursor: number | null = null;   // relay clock; null = "from now on"
let _members: RelayMember[] | null = null; // the last list received, however it came
let _asked = 0, _answered = 0;            // requests: only the newest answer says where people are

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

/** Joins the ride's live connection. `whereIAm`: my position if it may be shared now, sent on every (re)connect. */
export function startLive(roomId: string, whereIAm: () => RawPosition | null): void {
  const user = useAppStore.getState().user;
  if (!user) return;
  _waitingVoices = [];
  _heard = new Set();
  _members = null;
  const { voiceCursor, pendingLeft } = useAppStore.getState();
  _voiceCursor = voiceCursor?.roomId === roomId ? voiceCursor.at : null;
  // Back in a ride I left: that news is out of date
  useAppStore.setState({ people: [], pendingLeft: pendingLeft.filter((p) => p.roomId !== roomId) });
  watchStatus();
  openLive(roomId, user.id, {
    hello: () => ({ ...message(whereIAm()), since: _voiceCursor }),
    onMembers: receiveMembers,
    onPeople: receivePeople,
    onPlace: receivePlace,
    onNotes: receiveNotes,
    onVoices: receiveVoices,
  });
}

export function stopLive(): void {
  _unwatch();
  closeLive();
}

/** Am I sharing, and whose approach rings my phone: friends see this under "Who sees who". */
function myStatus(): { st: Person['st']; rings: Person['rings'] } {
  const { isPaused, friendWatch, meetPoint, activeRoom } = useAppStore.getState();
  return {
    st: isPaused ? 'paused' : locationIsOff() ? 'nogps' : 'on',
    rings: friendWatch && friendWatch.roomId === activeRoom?.id ? ringsOf(friendWatch, meetPoint) : {},
  };
}

let _unwatch: () => void = () => {};

/** Friends hear about a change right away, not on the next sync. */
function watchStatus(): void {
  _unwatch();
  let last = JSON.stringify(myStatus());
  _unwatch = useAppStore.subscribe(() => {
    const now = JSON.stringify(myStatus());
    if (now === last || !useAppStore.getState().activeRoom) return;
    last = now;
    sendLive(message(null));
  });
}

const LEFT_RETRY_MS = 30_000;
const LEFT_TIMEOUT_MS = 20_000;
const LEFT_FORGET_MS = 12 * 60 * 60_000; // the relay forgets positions by itself after this

/** Tells the group I'm gone; the relay deletes my position. Call before stopping. */
export function sendLeft(): void {
  const { user, activeRoom } = useAppStore.getState();
  if (!user || !activeRoom) return;
  _unwatch();
  const msg = { ...message(null), st: 'left' as const };
  sendLive(msg); // quickest, but nobody confirms it: the connection may be dead, and closes now
  const others = useAppStore.getState().pendingLeft.filter((p) => p.roomId !== activeRoom.id);
  useAppStore.setState({ pendingLeft: [...others, { roomId: activeRoom.id, user: msg.user, at: Date.now() }].slice(-5) });
  flushLeft();
}

const _inFlight = new Set<Promise<unknown>>(); // positions on their way to the relay
let _leaving = false;
let _leftTimer: ReturnType<typeof setTimeout> | undefined;

/** Tells each ride I left until its relay confirms it, also after a restart of the app. */
export async function flushLeft(): Promise<void> {
  if (_leaving || !useAppStore.getState().pendingLeft.length) return;
  _leaving = true;
  clearTimeout(_leftTimer);
  // A position arriving after the goodbye would put me back in the ride
  if (_inFlight.size) await Promise.race([Promise.allSettled([..._inFlight]), new Promise((resolve) => setTimeout(resolve, LEFT_TIMEOUT_MS))]);
  for (const p of useAppStore.getState().pendingLeft) {
    const done = Date.now() - p.at > LEFT_FORGET_MS || await tellLeft(p);
    if (done) useAppStore.setState({ pendingLeft: useAppStore.getState().pendingLeft.filter((x) => x !== p) });
  }
  _leaving = false;
  if (useAppStore.getState().pendingLeft.length) _leftTimer = setTimeout(flushLeft, LEFT_RETRY_MS);
}

const tellLeft = (p: PendingLeft): Promise<boolean> => Promise.race([
  syncRoom(p.roomId, p.user, null, null, { st: 'left', rings: {} }).then(() => true, () => false),
  new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LEFT_TIMEOUT_MS)),
]);

if (typeof window !== 'undefined') {
  window.addEventListener('online', flushLeft);
  flushLeft(); // the app was closed before it got through
}

function receiveMembers(members: RelayMember[]): void {
  _members = members;
  _listener?.(members);
}

function moveCursor(cursor: number): void {
  if (cursor <= (_voiceCursor ?? 0)) return;
  _voiceCursor = cursor;
  const roomId = useAppStore.getState().activeRoom?.id;
  if (roomId) useAppStore.setState({ voiceCursor: { roomId, at: cursor } });
}

function receivePeople(people: Person[]): void {
  useAppStore.setState({ people });
}

function receiveNotes(notes: Note[], cursor: number): void {
  moveCursor(cursor);
  for (const n of notes) {
    if (_heard.has(n.cid)) continue;
    _heard.add(n.cid);
    receiveNote(n);
  }
}

/** Tells the group whether I'm looking at the map, so they send small steps only when it's seen. */
export function sendLooking(): void {
  sendLive(message(null));
}

function receiveVoices(voices: IncomingVoice[], cursor: number): void {
  moveCursor(cursor);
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
    ...myStatus(),
  };
}

async function request(roomId: string, position: RawPosition | null, more: { voice?: VoiceClip; note?: OutgoingNote; place?: OutgoingPlace | null } = {}): Promise<{ heard: boolean }> {
  const { user, loc, st, rings } = message(position);
  const asked = ++_asked;
  const sent = syncRoom(roomId, user, loc, _voiceCursor, { ...more, st, rings });
  _inFlight.add(sent);
  const res = await sent.finally(() => _inFlight.delete(sent));
  if (useAppStore.getState().activeRoom?.id !== roomId) return { heard: res.heard }; // I've left since
  if (!isLive() && asked > _answered) { // otherwise something newer has already arrived
    _answered = asked;
    receivePeople(res.people);
    receiveMembers(res.members);
    receivePlace(res.place, false);
  }
  receiveNotes(res.notes, res.cursor);
  receiveVoices(res.voices, res.cursor);
  return { heard: res.heard };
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
    // So "last seen" ages: without news nobody may look live for ever
    if (_members && useAppStore.getState().activeRoom?.id === roomId) _listener?.(_members);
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
  await request(roomId, null, { voice });
}

/** unheard: the friend it's for isn't connected (their app is closed, or no internet). */
export async function sendNote(note: OutgoingNote): Promise<'sent' | 'unheard' | 'failed'> {
  const { user, activeRoom } = useAppStore.getState();
  if (!user || !activeRoom) return 'failed';
  const got = await sendLiveConfirmed({ ...message(null), note }) || await request(activeRoom.id, null, { note }).catch(() => false as const);
  return !got ? 'failed' : got.heard ? 'sent' : 'unheard';
}

/** Sets where the ride is going, for everyone (null: nowhere). Resolves true once the relay has it. */
export async function sendPlace(place: OutgoingPlace | null): Promise<boolean> {
  const { user, activeRoom } = useAppStore.getState();
  if (!user || !activeRoom) return false;
  return !!(await sendLiveConfirmed({ ...message(null), place }) || await request(activeRoom.id, null, { place }).catch(() => false));
}
