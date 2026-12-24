/** What friends' phones tell mine: "Deepak reached Guindy", or "please turn on location". */
import { announce } from './announce';
import { askLocation, locationIsOff, notifyAsked, notifyLocationOff } from './locationGate';
import { reachedText } from './reach';
import { useAppStore } from '../stores/appStore';
import type { Note } from './relayClient';

const FIRST_ID = 7500; // one notification per friend

export function receiveNote(n: Note): void {
  const name = n.name.split(' ')[0];
  if (n.kind === 'reached') {
    announce(reachedText(name, n.place ?? 'the pinned place'), FIRST_ID + [...n.from].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 100);
  } else if (locationIsOff() || !useAppStore.getState().myPosition) {
    if (document.visibilityState === 'visible') askLocation(false);
    else notifyLocationOff(name);
  } else if (document.visibilityState !== 'visible') {
    notifyAsked(name);
  }
}
