/**
 * Live connection to the ride: positions and voice arrive the moment they're sent.
 * While it's down, locationBroadcast falls back to plain requests; tickLive() (run by geoSync)
 * reconnects.
 */
import { endSocket, openSocket, type Socket } from './liveSocket';
import { RELAY_URL, type IncomingVoice, type Note, type Person, type RelayMember, type SharedPlace } from './relayClient';

const PING_MS = 45_000;
const DEAD_MS = 100_000;        // two pings unanswered
const PROBE_MS = 8_000;         // back in signal or on screen: an answer must come this fast
const CONNECT_TIMEOUT_MS = 15_000;
const MAX_RETRY_MS = 60_000;
const RE_EMIT_MS = 30_000;      // so "last seen" still ages when nobody sends anything
const RECEIPT_MS = 5_000;

export interface LiveHandlers {
  hello: () => object;          // first message: who I am and which clips I already have
  onMembers: (members: RelayMember[]) => void;
  onPeople: (people: Person[]) => void;
  onPlace: (place: SharedPlace | null, live: boolean) => void;
  onNotes: (notes: Note[], cursor: number) => void;
  onVoices: (voices: IncomingVoice[], cursor: number) => void;
}

let _room: { id: string; userId: string; handlers: LiveHandlers } | null = null;
let _ws: Socket | null = null;
let _ready = false;             // got the group's positions on this connection
let _openedAt = 0;
let _heardAt = 0;
let _pingedAt = 0;
let _probedAt = 0;              // 0 = not waiting for an answer
let _emittedAt = 0;
let _retryMs = 0;
let _retryAt = 0;
let _members = new Map<string, RelayMember>();
let _people = new Map<string, Person>();
let _looking: string[] = [];
/** false: no answer. heard false: the relay has it, but it didn't reach the friend it was for (not connected, or an older relay). */
export type Receipt = false | { heard: boolean };
let _receiptId = 0;
const _receipts = new Map<number, (got: Receipt) => void>();

export const isLive = (): boolean => _ready;

/** Another rider has the map on screen. */
export const isWatched = (): boolean => _looking.some((id) => id !== _room?.userId);

export function openLive(roomId: string, userId: string, handlers: LiveHandlers): void {
  closeLive();
  _members = new Map(); // nobody from an earlier ride
  _people = new Map();
  _room = { id: roomId, userId, handlers };
  connect();
}

export function closeLive(): void {
  _room = null;
  _retryMs = 0;
  _retryAt = 0;
  drop();
  endSocket();
}

/** Returns false if there's no live connection to send on. */
export function sendLive(message: object): boolean {
  if (!_ready || !_ws) return false;
  _ws.send(JSON.stringify(message));
  return true;
}

/** Sends my position, and adds it to the group list here: the relay doesn't echo it back. */
export function sendPosition(me: RelayMember, message: object): boolean {
  if (!sendLive(message)) return false;
  _members.set(me.id, me);
  emit();
  return true;
}

/** Resolves once the relay confirms it has the message. */
export function sendLiveConfirmed(message: object): Promise<Receipt> {
  const n = ++_receiptId;
  return new Promise((resolve) => {
    const done = (got: Receipt) => { clearTimeout(timer); _receipts.delete(n); resolve(got); };
    const timer = setTimeout(() => done(false), RECEIPT_MS);
    _receipts.set(n, done);
    if (!sendLive({ ...message, n })) done(false);
  });
}

/** Keeps the connection healthy; call every few seconds. */
export function tickLive(): void {
  if (!_room) return;
  const now = Date.now();
  if (!_ws) {
    if (now >= _retryAt) connect();
    return;
  }
  if (!_ready ? now - _openedAt > CONNECT_TIMEOUT_MS : now - _heardAt > DEAD_MS) { lost(); return; }
  if (!_ready) return;
  if (_probedAt && now - _probedAt >= PROBE_MS) { lost(); return; }
  if (now - _pingedAt >= PING_MS) { _pingedAt = now; _ws.send('ping'); }
  // Only while connected: when it's down, plain requests bring newer lists than this one
  if (now - _emittedAt >= RE_EMIT_MS) emit();
}

/** The connection may have died unnoticed (sends still seem to work): find out now, not in 100 s. */
function probe(): void {
  _retryAt = 0; // nor sit out the retry delay
  if (_ready && !_probedAt) {
    _probedAt = _pingedAt = Date.now();
    _ws?.send('ping');
    setTimeout(tickLive, PROBE_MS);
  }
  tickLive();
}

function connect(): void {
  if (!_room) return;
  const { id, userId, handlers } = _room;
  _openedAt = _heardAt = _pingedAt = Date.now();
  _ws = openSocket(`${RELAY_URL.replace(/^http/, 'ws')}/rooms/${id}/live?id=${encodeURIComponent(userId)}`, {
    open: () => _ws?.send(JSON.stringify({ ...handlers.hello(), all: true })),
    message: receive,
    close: lost,
  });
}

function drop(): void {
  const ws = _ws;
  _ws = null;
  _ready = false;
  _probedAt = 0;
  _looking = [];
  for (const done of [..._receipts.values()]) done(false);
  ws?.close();
}

function lost(): void {
  drop();
  _retryMs = Math.min(_retryMs ? _retryMs * 2 : 2_000, MAX_RETRY_MS);
  _retryAt = Date.now() + _retryMs;
}

function emit(): void {
  _emittedAt = Date.now();
  _room?.handlers.onMembers([..._members.values()]);
}

function receive(text: string): void {
  _heardAt = Date.now();
  _probedAt = 0;
  if (text === 'pong' || !_room) return;
  const msg = JSON.parse(text);
  // Relay clock → this phone's clock
  const local = (m: RelayMember, now: number) => ({ ...m, ts: m.ts + Date.now() - now });
  switch (msg.t) {
    case 'all':
      _members = new Map((msg.members as RelayMember[]).map((m) => [m.id, local(m, msg.now)]));
      _people = new Map(((msg.people ?? []) as Person[]).map((p) => [p.id, p]));
      _room.handlers.onPeople([..._people.values()]);
      _ready = true;
      _retryMs = 0;
      emit();
      if (!_room) return; // that list ended the meet-up
      _room.handlers.onPlace(msg.place ?? null, false);
      _room.handlers.onNotes(msg.notes ?? [], msg.cursor);
      _room.handlers.onVoices(msg.voices, msg.cursor);
      break;
    case 'member':
      _members.set(msg.m.id, local(msg.m, msg.now));
      if (_ready) emit();
      break;
    case 'person':
      _people.set(msg.p.id, msg.p);
      if (msg.p.st === 'left') _members.delete(msg.p.id);
      _room.handlers.onPeople([..._people.values()]);
      if (_ready) emit();
      break;
    case 'place': _room.handlers.onPlace(msg.p, true); break;
    case 'note': _room.handlers.onNotes([msg.n], msg.n.ts); break;
    case 'voice': _room.handlers.onVoices([msg.v], msg.v.ts); break;
    case 'eyes': _looking = msg.ids; break;
    case 'ok': _receipts.get(msg.n)?.({ heard: msg.heard === true }); break;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', probe);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') probe(); });
}
