import { createRoom, ROOM_CODE_ALPHABET } from './relayClient';
import { getContextDefaults } from '../utils/contextDefaults';
import { useAppStore } from '../stores/appStore';
import type { GroupContext } from '../types';

function generateRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

/** Creates a ride, makes it the active one and returns its code. Throws if the relay can't be reached. */
export async function startRide(name: string, context: GroupContext): Promise<string> {
  const { user, setActiveRoom, addRoomToList } = useAppStore.getState();
  // Codes are random; on the rare clash the relay says 409 and we retry.
  let room = null;
  for (let tries = 0; tries < 5 && !room; tries++) {
    room = await createRoom(generateRoomCode(), name, context, user!.id);
  }
  if (!room) throw new Error('busy');

  const { code } = room;
  useAppStore.setState({ groupState: null }); // nobody from an earlier ride
  setActiveRoom({ id: code, code, name: room.name, context, organizer_id: user!.id, settings: getContextDefaults(context), myRole: 'organizer' });
  addRoomToList({ id: code, code, name: room.name, context, myRole: 'organizer', last_seen_at: new Date().toISOString(), is_active: true });
  return code;
}
