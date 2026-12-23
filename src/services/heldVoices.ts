/**
 * Voice clips that arrived while the app was off the screen, to play when it's opened. In storage,
 * not memory: swiping the app away mid-ride means the next opening is a new page.
 */
import type { IncomingVoice } from './relayClient';

const KEY = 'gt-held-voices';
const MAX_CLIPS = 30; // ~40 KB each, storage holds 5 MB

export function holdVoices(roomId: string, clips: IncomingVoice[]): void {
  const all = [...read(roomId), ...clips].slice(-MAX_CLIPS);
  localStorage.setItem(KEY, JSON.stringify({ roomId, clips: all }));
}

/** The held clips of this ride (another ride's are dropped). They're handed out once. */
export function takeHeldVoices(roomId: string): IncomingVoice[] {
  const clips = read(roomId);
  localStorage.removeItem(KEY);
  return clips;
}

function read(roomId: string): IncomingVoice[] {
  const held = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  return held?.roomId === roomId ? held.clips : [];
}
