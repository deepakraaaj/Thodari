/** Friends' voices while the app isn't on screen: out loud like a walkie-talkie, or kept for later. */
import { Capacitor } from '@capacitor/core';
import { useAppStore } from '../stores/appStore';
import { holdVoices } from './heldVoices';
import { RidePermissions } from './ridePermissions';
import type { IncomingVoice } from './relayClient';

const NOTIFICATION_ID = 7303;
const LIVE_MS = 2 * 60_000; // older (they were out of signal): not suddenly out loud

export async function voicesWhileHidden(roomId: string, clips: IncomingVoice[]): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') { holdVoices(roomId, clips); return; }
  const played = await Promise.all(clips.map((c) =>
    Date.now() - c.ts > LIVE_MS ? false : RidePermissions.playVoice({ data: c.data }).then((r) => r.played, () => false)));
  const missed = clips.filter((_, i) => !played[i]);
  const names = (of: IncomingVoice[]) => [...new Set(of.map((c) => c.name))].join(', ');
  if (missed.length) {
    holdVoices(roomId, missed);
    RidePermissions.notifyAlert({
      id: NOTIFICATION_ID, title: `${names(missed)} sent a voice message`, body: 'Tap to listen',
      tone: 'voice', style: useAppStore.getState().toneStyle,
    }).catch(() => {});
  } else {
    RidePermissions.showTalk({ id: NOTIFICATION_ID, title: `${names(clips)} talked to you`, body: 'Tap to answer', reply: true }).catch(() => {});
  }
}
