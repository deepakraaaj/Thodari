/**
 * Talks to the Thodari relay (relay/ — a Cloudflare Worker).
 *
 * CapacitorHttp sends requests natively on Android/iOS, so they keep working
 * while the phone is locked (WebView requests get throttled in the background).
 * On the web it falls back to fetch.
 */
import { CapacitorHttp } from '@capacitor/core';
import type { GroupContext } from '../types';

export const RELAY_URL = ((import.meta.env.VITE_RELAY_URL as string | undefined) ?? '').replace(/\/$/, '');
if (!RELAY_URL) throw new Error('Missing VITE_RELAY_URL. Copy .env.example → .env and set it.');

/** Unambiguous characters only (no 0/O, 1/I/L). Must match CODE_RE in relay/. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;

export interface RoomMeta {
  code: string;
  name: string;
  context: GroupContext;
  organizerId: string;
}

export interface RelayMember {
  id: string;
  name: string;
  color: string;
  role: string;
  lat: number;
  lng: number;
  acc: number | null;
  spd: number | null;
  hdg: number | null;
  ts: number; // relay clock, ms
}

export interface SyncUser {
  id: string;
  name: string;
  color: string;
  role: string;
}

export interface VoiceClip {
  mime: string;
  data: string; // base64
  dur: number;  // seconds
  cid?: string; // unique per clip, so a resend isn't played twice
}

export interface IncomingVoice extends VoiceClip {
  from: string;
  name: string;
  color: string;
  ts: number;
}

/** My alarm for a friend: `m` metres from me (from: null) or a place; m 0 = when they reach it. */
export interface Ring { m: number; from: string | null }

/** Someone in the ride, whether or not their position is known. Missing for 0.1.9 and older. */
export interface Person {
  id: string;
  name: string;
  color: string;
  st: 'on' | 'paused' | 'nogps' | 'left' | 'unknown'; // unknown: an older app that doesn't say; go by their position
  rings: Record<string, Ring>; // friend id → that person's alarm for them
  ts: number;
}

/** Where the whole ride is going. */
export interface SharedPlace {
  id: string;
  lat: number;
  lng: number;
  name: string | null;
  by: string;
  byName: string;
  reached: string[]; // ids of those who have got there
  ts: number;
}
export type OutgoingPlace = Pick<SharedPlace, 'id' | 'lat' | 'lng' | 'name'>;

export interface OutgoingNote {
  cid: string; // so a resend isn't announced twice
  kind: 'reached' | 'nudge';
  place?: string;
  at?: string;     // the shared place's id
  quiet?: boolean; // I was already there: count me, don't announce it
  to?: string;
}

export interface Note {
  cid: string;
  kind: 'reached' | 'nudge';
  from: string;
  name: string;
  place: string | null;
  ts: number;
}

export interface SyncResult {
  members: RelayMember[];
  people: Person[];
  notes: Note[];
  place: SharedPlace | null;
  heard: boolean; // false: the friend I reminded isn't connected, or the relay can't remind
  voices: IncomingVoice[];
  cursor: number; // pass back as `since` to get only newer clips
}

export interface SyncLoc {
  lat: number;
  lng: number;
  acc: number | null;
  spd: number | null;
  hdg: number | null;
}

async function request(method: 'GET' | 'POST', path: string, data?: unknown) {
  const res = await CapacitorHttp.request({
    url: RELAY_URL + path,
    method,
    headers: { 'Content-Type': 'application/json' },
    data,
  });
  return { status: res.status, body: res.data };
}

/** Returns the room, or null if the code is already taken. */
export async function createRoom(
  code: string, name: string, context: GroupContext, organizerId: string
): Promise<RoomMeta | null> {
  const { status, body } = await request('POST', `/rooms/${code}`, { name, context, organizerId });
  if (status === 409) return null;
  if (status !== 201) throw new Error(body?.error ?? `Create failed (${status})`);
  return body as RoomMeta;
}

/** Returns the room, or null if no room has this code. */
export async function getRoom(code: string): Promise<RoomMeta | null> {
  const { status, body } = await request('GET', `/rooms/${code}`);
  if (status === 404) return null;
  if (status !== 200) throw new Error(body?.error ?? `Lookup failed (${status})`);
  return body as RoomMeta;
}

/**
 * Sends my position (or nothing, to just poll) and optionally a push-to-talk
 * clip; returns every member's latest position (timestamps converted to this
 * device's clock) and clips from others newer than `since`.
 */
export async function syncRoom(
  code: string, user: SyncUser, loc: SyncLoc | null, since: number | null,
  more: { voice?: VoiceClip; note?: OutgoingNote; place?: OutgoingPlace | null; st?: Person['st']; rings?: Person['rings'] }
): Promise<SyncResult> {
  const { status, body } = await request('POST', `/rooms/${code}/sync`, { user, loc, since, ...more });
  if (status !== 200) throw new Error(body?.error ?? `Sync failed (${status})`);
  const skew = Date.now() - (body.now as number);
  return {
    members: (body.members as RelayMember[]).map((m) => ({ ...m, ts: m.ts + skew })),
    people: (body.people as Person[] | undefined) ?? [],
    notes: (body.notes as Note[] | undefined) ?? [],
    place: (body.place as SharedPlace | null | undefined) ?? null,
    heard: body.heard === true,
    voices: (body.voices as IncomingVoice[] | undefined) ?? [],
    cursor: body.cursor as number,
  };
}
