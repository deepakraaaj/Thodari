import { Capacitor } from '@capacitor/core';

/** Opens the share sheet with the ride code. Returns true if it copied instead. */
export async function shareInvite(code: string): Promise<boolean> {
  // In the app, origin is https://localhost: useless to a friend, so share the code alone.
  const url = Capacitor.isNativePlatform() ? '' : `${window.location.origin}?join=${code}`;
  const text = `Join my ride on Thodari. Open the app, tap Join with code and enter ${code}`;
  if (navigator.share) {
    await navigator.share({ title: 'Thodari', text, ...(url && { url }) }).catch(() => {});
    return false;
  }
  await navigator.clipboard.writeText(url ? `${text}\n${url}` : text).catch(() => {});
  return true;
}
