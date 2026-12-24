/**
 * "Where are we going?": one place for the whole ride, kept by the relay. Each phone notices when
 * its own rider gets there (within 100 m), tells the others once, and says what they report.
 */
import { formatDistance, haversineMeters } from '../utils/math';
import { firstName } from '../utils/rideStatus';
import { useAppStore, type MeetPoint, type MyReach } from '../stores/appStore';
import type { MemberLocation, RawPosition } from '../types';
import type { Person, SharedPlace } from './relayClient';
import { announce } from './announce';
import { sendNote, sendPlace } from './locationBroadcast';

export const REACH_M = 100;
const MAX_ACCURACY_M = 50;
const NOTIFICATION_ID = 7306;
const PLACE_NOTIFICATION_ID = 7307;

export const placeLabel = (p: { name: string | null }) => p.name ?? 'the pinned place';

/**
 * set → (on the way) armed → reached → (relay has it) told
 * set → (already there when it was picked) here → told, without announcing an arrival
 */
export function stepReach(state: MyReach['state'], metres: number, accuracy: number | null): MyReach['state'] {
  if ((accuracy ?? 0) > MAX_ACCURACY_M) return state;
  if (state === 'set') return metres > REACH_M ? 'armed' : 'here';
  if (state === 'armed' && metres <= REACH_M) return 'reached';
  return state;
}

/** Everyone still in the ride has got there. */
export function allReached(place: SharedPlace, people: Person[], members: MemberLocation[]): boolean {
  const left = new Set(people.filter((p) => p.st === 'left').map((p) => p.id));
  const ids = new Set([...people.map((p) => p.id), ...members.map((m) => m.userId)].filter((id) => !left.has(id)));
  return ids.size > 1 && [...ids].every((id) => place.reached.includes(id));
}

const everyone = (place: SharedPlace) => {
  const { people, groupState } = useAppStore.getState();
  return allReached(place, people, groupState?.members ?? []);
};

/** Picks (or, with null, removes) the place for everyone. False if the relay couldn't be reached. */
export async function choosePlace(at: MeetPoint | null): Promise<boolean> {
  return sendPlace(at && { id: crypto.randomUUID(), ...at });
}

/** The ride's place as the relay has it. `live`: it changed just now, rather than on (re)connecting. */
export function receivePlace(place: SharedPlace | null, live: boolean): void {
  const { place: before, user, activeRoom } = useAppStore.getState();
  if (!activeRoom) return;
  const known = before?.roomId === activeRoom.id ? before : null;
  if (!place) { useAppStore.setState({ place: null, myReach: null }); return; }
  const isNew = known?.id !== place.id;
  useAppStore.setState({
    place: { ...place, roomId: activeRoom.id },
    ...(isNew && { myReach: { placeId: place.id, state: place.reached.includes(user?.id ?? '') ? 'told' : 'set', cid: crypto.randomUUID() } }),
  });
  if (isNew && place.by !== user?.id && (live || known)) {
    announce(`${firstName(place.byName)} ${known ? 'changed the place to' : 'picked a place to go:'} ${placeLabel(place)}`, PLACE_NOTIFICATION_ID);
  }
  const pos = useAppStore.getState().myPosition;
  if (isNew && pos) checkReach(pos);
}

/** Runs on every position I share. */
export function checkReach(pos: RawPosition): void {
  const { place, myReach: mine, activeRoom } = useAppStore.getState();
  if (!place || place.roomId !== activeRoom?.id || mine?.placeId !== place.id) return;
  const state = stepReach(mine.state, haversineMeters(pos.lat, pos.lng, place.lat, place.lng), pos.accuracy);
  if (state === mine.state) return;
  useAppStore.setState({ myReach: { ...mine, state } });
  if (state === 'reached' || state === 'here') flushReach();
}

let _sending = false;

/** Sends an arrival that hasn't got through yet. */
export async function flushReach(): Promise<void> {
  const { place, myReach: mine, activeRoom } = useAppStore.getState();
  if (!place || place.roomId !== activeRoom?.id || mine?.placeId !== place.id || _sending) return;
  if (mine.state !== 'reached' && mine.state !== 'here') return;
  _sending = true;
  const quiet = mine.state === 'here';
  const sent = await sendNote({ cid: mine.cid, kind: 'reached', place: placeLabel(place), at: place.id, quiet }).finally(() => { _sending = false; });
  const now = useAppStore.getState();
  if (sent === 'failed' || now.myReach?.cid !== mine.cid) return;
  useAppStore.setState({ myReach: { ...mine, state: 'told' } });
  if (quiet) return;
  const friends = now.people.some((p) => p.id !== now.user?.id && p.st !== 'left');
  announce(now.place && everyone(now.place) ? `You reached ${placeLabel(place)}. Everyone has reached.`
    : `You reached ${placeLabel(place)}.${friends ? ' Your friends have been told.' : ''}`, NOTIFICATION_ID);
}

/** What my phone says when a friend gets there. */
export function reachedText(name: string, where: string): string {
  const { place, user, myPosition } = useAppStore.getState();
  if (!place || placeLabel(place) !== where) return `${name} reached ${where}`; // the place has changed since
  if (everyone(place)) return `${name} is here. Everyone has reached ${where}`;
  if (place.reached.includes(user?.id ?? '') || !myPosition) return `${name} reached ${where}`;
  const left = haversineMeters(myPosition.lat, myPosition.lng, place.lat, place.lng);
  const far = left < 10_000 ? `${Math.max(10, Math.round(left / 10) * 10)} metres` : `${Math.round(left / 1000)} kilometres`;
  return `${name} reached ${where}. You have ${far} to go`;
}

/** Each rider's line on the map's place card, nearest first; me on top. */
export function placeLines(place: SharedPlace, me: string, myPosition: { lat: number; lng: number } | null, members: MemberLocation[]):
  { id: string; name: string; text: string }[] {
  const text = (id: string, at: { lat: number; lng: number } | null) =>
    place.reached.includes(id) ? 'Reached' : at ? `${formatDistance(haversineMeters(at.lat, at.lng, place.lat, place.lng))} to go` : 'Finding location';
  const far = (m: MemberLocation) => (place.reached.includes(m.userId) ? 0 : haversineMeters(m.lat, m.lng, place.lat, place.lng));
  return [
    { id: me, name: 'You', text: text(me, myPosition) },
    ...members.filter((m) => m.userId !== me).sort((a, b) => far(a) - far(b))
      .map((m) => ({ id: m.userId, name: firstName(m.displayName), text: m.status === 'offline' && !place.reached.includes(m.userId) ? 'Not sharing now' : text(m.userId, m) })),
  ];
}
