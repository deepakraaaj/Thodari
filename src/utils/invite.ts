import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { RELAY_URL } from '../services/relayClient';

/** Link that opens Thodari straight into the ride, or a download page if it isn't installed. */
export const inviteLink = (code: string) => `${RELAY_URL}/j/${code}`;

/** Opens the share sheet with the invite link. Returns true when it fell back to copying it. */
export async function shareInvite(code: string): Promise<boolean> {
  const url = inviteLink(code);
  const text = `Join my ride on Thodari. Tap to join (code ${code}):`;
  if (Capacitor.isNativePlatform()) {
    await Share.share({ title: 'Thodari', text, url, dialogTitle: 'Invite your group' }).catch(() => {});
    return false;
  }
  if (navigator.share) {
    await navigator.share({ title: 'Thodari', text, url }).catch(() => {});
    return false;
  }
  await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
  return true;
}
