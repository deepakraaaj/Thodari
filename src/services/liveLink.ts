/**
 * Live connection to the ride: positions and voice arrive the moment they're sent.
 * While it's down, locationBroadcast falls back to plain requests; tickLive() (run by geoSync)
 * reconnects.
 */
import { endSocket, openSocket, type Socket } from './liveSocket';
import { RELAY_URL, type IncomingVoice, type RelayMember } from './relayClient';

const PING_MS = 45_000;
const DEAD_MS = 100_000;        // two pings unanswered
const CONNECT_TIMEOUT_MS = 15_000;
const MAX_RETRY_MS = 60_000;
const RE_EMIT_MS = 30_000;      // so "last seen" still ages when nobody sends anything
const RECEIPT_MS = 5_000;

export interface LiveHandlers {
  hello: () => object;          // first message: who I am and which clips I already have
  onMembers: (members: RelayMember[]) => void;
  onVoices: (voices: IncomingVoice[], cursor: number) => void;
}

let _room: { id: string; userId: string; handlers: LiveHandlers } | null = null;
let _ws: Socket | null = null;
let _ready = false;             // got the group's positions on this connection
let _openedAt = 0;
let _heardAt = 0;
let _pingedAt = 0;
let _emittedAt = 0;
let _retryMs = 0;
let _retryAt = 0;
let _members = new Map<string, RelayMember>();
let _looking: string[] = [];
let _receiptId = 0;
const _receipts = new Map<number, (ok: boolean) => void>();

export const isLive = (): boolean => _ready;

/** Another rider has the map on screen. */
export const isWatched = (): boolean => _looking.some((id) => id !== _room?.userId);

export function openLive(roomId: string, userId: string, handlers: LiveHandlers): void {
  closeLive();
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

/** Resolves true once the relay confirms it has the message. */
export function sendLiveConfirmed(message: object): Promise<boolean> {
  const n = ++_receiptId;
  return new Promise((resolve) => {
    const done = (ok: boolean) => { clearTimeout(timer); _receipts.delete(n); resolve(ok); };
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
  if (now - _pingedAt >= PING_MS) { _pingedAt = now; _ws.send('ping'); }
  if (now - _emittedAt >= RE_EMIT_MS) emit();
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
  if (text === 'pong' || !_room) return;
  const msg = JSON.parse(text);
  // Relay clock → this phone's clock
  const local = (m: RelayMember, now: number) => ({ ...m, ts: m.ts + Date.now() - now });
  switch (msg.t) {
    case 'all':
      _members = new Map((msg.members as RelayMember[]).map((m) => [m.id, local(m, msg.now)]));
      _ready = true;
      _retryMs = 0;
      emit();
      _room.handlers.onVoices(msg.voices, msg.cursor);
      break;
    case 'member':
      _members.set(msg.m.id, local(msg.m, msg.now));
      if (_ready) emit();
      break;
    case 'voice': _room.handlers.onVoices([msg.v], msg.v.ts); break;
    case 'eyes': _looking = msg.ids; break;
    case 'ok': _receipts.get(msg.n)?.(true); break;
  }
}

if (typeof window !== 'undefined') {
  // Signal is back: don't sit out the retry delay
  window.addEventListener('online', () => { _retryAt = 0; tickLive(); });
}
