/** The words for "who sees who": the status bar on the map and the lines in the riders list. */
import { formatDistance, haversineMeters } from './math';
import type { MemberLocation } from '../types';
import type { Person, Ring } from '../services/relayClient';

export type Tone = 'ok' | 'slow' | 'warn' | 'idle';
export interface RideStatus { tone: Tone; text: string; action?: string }

/** Closer than this, GPS can't tell us apart. */
export const BESIDE_M = 20;

export const firstName = (name: string) => name.split(' ')[0];

export function describeRide(o: {
  others: MemberLocation[];
  people: Person[];                          // everyone but me
  me: { lat: number; lng: number } | null;
  paused: boolean;
  meAway: boolean;
  eta: (m: MemberLocation) => string;        // " · about 5 min", or ""
}): RideStatus {
  const { others, people, me } = o;
  const first = (m: MemberLocation) => firstName(m.displayName);
  if (o.paused) return { tone: 'idle', text: 'Sharing paused for 5 min' };
  if (others.length === 0) {
    const left = people.filter((p) => p.st === 'left');
    if (left.length === 1 && people.length === 1) return { tone: 'idle', text: `${firstName(left[0].name)} left the ride` };
    return { tone: 'idle', text: 'Waiting for your group', action: 'Invite' };
  }
  if (!me) return { tone: 'idle', text: 'Finding your location' }; // can't say how far anyone is yet

  const away = (m: MemberLocation) => {
    const metres = haversineMeters(me.lat, me.lng, m.lat, m.lng);
    return metres < BESIDE_M ? 'with you' : `${formatDistance(metres)} away`;
  };
  const separated = others.filter((m) => m.status === 'separated');
  if (separated.length === 1) return { tone: 'warn', text: `${first(separated[0])} is ${away(separated[0])}` };
  if (o.meAway && others.filter((m) => m.status === 'together').length >= 2) return { tone: 'warn', text: "You're away from the group" };
  if (separated.length > 1) return { tone: 'warn', text: `${separated.length} riders are away from the group` };

  const slow = others.filter((m) => m.status === 'slow');
  if (slow.length === 1) return { tone: 'slow', text: `${first(slow[0])} is falling behind` };
  if (slow.length > 1) return { tone: 'slow', text: `${slow.length} riders are falling behind` };

  const coming = others.filter((m) => m.status === 'coming');
  if (coming.length === 1) return { tone: 'ok', text: `${first(coming[0])} is ${away(coming[0])}${o.eta(coming[0])}` };
  if (coming.length > 1) return { tone: 'ok', text: `${coming.length} riders on the way` };

  const live = others.filter((m) => m.status !== 'offline');
  if (live.length === 0) {
    if (others.length > 1) return { tone: 'idle', text: "Can't see your group right now" };
    const st = people.find((p) => p.id === others[0].userId)?.st;
    const name = first(others[0]);
    return { tone: 'idle', text: st === 'paused' ? `${name} paused sharing` : st === 'nogps' ? `${name}'s location is off` : `No signal from ${name}` };
  }
  if (live.length === 1) return { tone: 'ok', text: `You and ${first(live[0])} are together` };
  return { tone: 'ok', text: `${live.length === others.length ? 'All ' : ''}${live.length + 1} of you together` };
}

/** One friend's line. `person` is missing or 'unknown' for app versions that don't say (0.1.9 and older): go by the position. */
export function seesLine(person: Person | undefined, m: MemberLocation | undefined, iAmPaused: boolean): string {
  if (person?.st === 'left') return 'Left the ride';
  if (person?.st === 'paused') return 'Paused sharing';
  if (person?.st === 'nogps') return 'Location is off';
  if (!m) return 'Finding their location';
  if (m.status === 'offline') return `No signal, last seen ${Math.max(1, Math.round((Date.now() - m.timestamp) / 60000))} min ago`;
  return iAmPaused ? `You see ${firstName(m.displayName)}. You're paused` : 'You both see each other';
}

/** Can't see where they are, and they haven't chosen that: offer to ask them. */
export const canAsk = (person: Person | undefined, m: MemberLocation | undefined): boolean =>
  person?.st !== 'left' && person?.st !== 'paused' && (person?.st === 'nogps' || !m || m.status === 'offline');

/** Whose phone rings, and when. `mine`: my phone, about them; otherwise theirs, about me. */
export function ringLine(name: string, ring: Ring, mine: boolean): string {
  const phone = mine ? 'Your' : `${name}'s`;
  const who = mine ? `${name} is` : 'you are';
  if (ring.m === 0) return `${phone} phone rings when ${mine ? `${name} reaches` : 'you reach'} ${ring.from ?? 'the pinned place'}`;
  return `${phone} phone rings when ${who} ${ring.m} m ${ring.from ? `from ${ring.from}` : 'away'}`;
}
