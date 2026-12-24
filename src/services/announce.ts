import { Capacitor } from '@capacitor/core';
import { useAppStore } from '../stores/appStore';
import { RidePermissions } from './ridePermissions';
import { speak } from './voiceControl';

/** Chime, notification and voice, also on a locked phone. */
export function announce(text: string, id: number): void {
  if (Capacitor.getPlatform() === 'android') {
    RidePermissions.friendChime({ level: 1, title: 'Thodari', body: text, speech: text, id, style: useAppStore.getState().toneStyle }).catch(() => {});
  } else {
    speak(text).catch(() => {});
  }
}
