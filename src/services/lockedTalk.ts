/**
 * Talking from the lock screen: a quiet "Talk" notification during a ride opens the ride over the
 * lock with only the talk button on it. The map stays hidden until the phone is unlocked.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { create } from 'zustand';
import { useAppStore } from '../stores/appStore';
import { RidePermissions } from './ridePermissions';
import type { Person } from './relayClient';

const NOTIFICATION_ID = 7304;

/** `on`: the phone is locked and only the talk button may show. */
export const useLockedTalk = create<{ on: boolean }>(() => ({ on: false }));

/** Who I'd be talking to: "Rajesh", "Rajesh and Ravi", "your group"; null = no one's there. */
export function talkTo(people: Person[], me: string | undefined): string | null {
  const names = people.filter((p) => p.id !== me && p.st !== 'left').map((p) => p.name.split(' ')[0]);
  return names.length === 0 ? null : names.length > 2 ? 'your group' : names.join(' and ');
}

/** Back behind the lock. The cover stays until the page is off the screen, so the map never flashes. */
export async function endTalk(): Promise<void> {
  const { locked } = await RidePermissions.endTalk().catch(() => ({ locked: false }));
  if (!locked) useLockedTalk.setState({ on: false });
}

export async function unlockToMap(): Promise<void> {
  const { unlocked } = await RidePermissions.unlock().catch(() => ({ unlocked: false }));
  if (unlocked) useLockedTalk.setState({ on: false });
}

/** Once, in App. */
export function useLockedTalkSetup(): void {
  const navigate = useNavigate();
  const riding = useAppStore((s) => !!s.activeRoom);
  const who = useAppStore((s) => (s.activeRoom ? talkTo(s.people, s.user?.id) : null));

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const sub = RidePermissions.addListener('talk', ({ locked }) => {
      if (!useAppStore.getState().activeRoom) { void endTalk(); return; } // that ride is over
      useLockedTalk.setState({ on: locked });
      navigate('/active-ride');
      // Two frames: the cover has been drawn
      requestAnimationFrame(() => requestAnimationFrame(() => { RidePermissions.talkShown().catch(() => {}); }));
    });
    return () => { sub.then((h) => h.remove()); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The ride ended while talking: nothing else of the app over the lock
  useEffect(() => { if (!riding && useLockedTalk.getState().on) void endTalk(); }, [riding]);

  // The notification is there while the app isn't on screen
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const update = () => {
      const hidden = document.visibilityState === 'hidden';
      if (hidden) useLockedTalk.setState({ on: false });
      if (hidden && who) RidePermissions.showTalk({ id: NOTIFICATION_ID, title: `Talk to ${who}` }).catch(() => {});
      else RidePermissions.cancelNotification({ id: NOTIFICATION_ID }).catch(() => {});
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [who]);
}
