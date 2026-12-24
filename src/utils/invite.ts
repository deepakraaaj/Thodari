import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { RidePermissions } from '../services/ridePermissions';
import { RELAY_URL, ROOM_CODE_RE } from '../services/relayClient';

/** Link that opens Thodari straight into the ride, or a download page if it isn't installed. */
export const inviteLink = (code: string) => `${RELAY_URL}/j/${code}`;

/** The ride code in anything a friend might paste: the link, the whole message or just the code. */
export function parseInvite(text: string): string | null {
  const found = text.match(/(?:\/j\/|join\/|\bcode )([A-Za-z0-9]{6})(?![A-Za-z0-9])/i)?.[1] ?? text.replace(/\s/g, '');
  const code = found.toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
}

/** What's been copied on this phone, or null if it can't be read (yet). */
export async function readCopied(): Promise<string | null> {
  if (Capacitor.getPlatform() === 'android') {
    const r = await RidePermissions.readClipboard().catch(() => null);
    return r?.focused ? r.text : null;
  }
  return navigator.clipboard.readText().catch(() => null);
}

/** Opens the share sheet with the invite link. Returns true when it fell back to copying it. */
export async function shareInvite(code: string, message = 'Join my ride on Thodari. Tap to join'): Promise<boolean> {
  const url = inviteLink(code);
  const text = `${message} (code ${code}):`;
  if (Capacitor.isNativePlatform()) {
    await Share.share({ title: 'Thodari', text, url, dialogTitle: 'Send invite' }).catch(() => {});
    return false;
  }
  if (navigator.share) {
    await navigator.share({ title: 'Thodari', text, url }).catch(() => {});
    return false;
  }
  await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
  return true;
}
