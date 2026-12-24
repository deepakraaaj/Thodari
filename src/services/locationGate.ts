/**
 * A ride needs everyone's location, and a wake-up alarm needs mine. This asks for it (Android's own popups), notices when it's
 * switched off, and reminds a rider whose app is in the background.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useAppStore, type LocationState } from '../stores/appStore';
import { RidePermissions } from './ridePermissions';

const REMIND_EVERY_MS = 2 * 60_000;
const MAX_REMINDERS = 3;
const NOTIFICATION_ID = 7305;
const ASK_AGAIN_MS = 5_000;

const isAndroid = Capacitor.getPlatform() === 'android';
const BackgroundGeolocation = registerPlugin<{
  requestPermissions(): Promise<{ location: string }>;
  openSettings(): Promise<void>;
}>('BackgroundGeolocation');

export const locationIsOff = (s: LocationState = useAppStore.getState().locationState): boolean => s === 'off' || s === 'denied';

const setState = (locationState: LocationState) => {
  if (useAppStore.getState().locationState !== locationState) useAppStore.setState({ locationState });
  if (locationState === 'on') clearReminders();
};

let _asking: Promise<boolean> | null = null;
let _askedAt = 0;

/**
 * Shows the popups that are needed and resolves true once location is on. `tapped`: the rider
 * pressed a button, so if Android won't show its popup any more, open the app's settings page.
 */
export function askLocation(tapped: boolean): Promise<boolean> {
  _asking ??= ask(tapped)
    .then((state) => { setState(state); return state === 'on'; })
    .finally(() => { _asking = null; _askedAt = Date.now(); });
  return _asking;
}

async function ask(tapped: boolean): Promise<LocationState> {
  if (!Capacitor.isNativePlatform()) {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) { resolve('denied'); return; }
      navigator.geolocation.getCurrentPosition(() => resolve('on'), (e) => resolve(e.code === 1 ? 'denied' : 'on'), { maximumAge: 60_000, timeout: 10_000 });
    });
  }
  const { location } = await BackgroundGeolocation.requestPermissions();
  if (location !== 'granted') {
    if (tapped && location === 'denied') await BackgroundGeolocation.openSettings().catch(() => {});
    return 'denied';
  }
  if (isAndroid && !(await RidePermissions.ensureLocationOn()).granted) return 'off';
  return 'on';
}

/** Looks without asking. */
export async function checkLocation(): Promise<void> {
  if (_asking) return;
  if (isAndroid) {
    const { permission, on } = await RidePermissions.locationState();
    if (!_asking) setState(!permission ? 'denied' : on ? 'on' : 'off');
  } else if (!Capacitor.isNativePlatform()) {
    const p = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
    if (p?.state === 'granted') setState('on');
    else if (p?.state === 'denied') setState('denied');
  }
}

/** The popup just closed: don't put it straight back up (the screen has a button for that). */
export const justAsked = (): boolean => !!_asking || Date.now() - _askedAt < ASK_AGAIN_MS;

let _reminders = 0;
let _remindedAt = 0;

export const reminderDue = (sent: number, lastAt: number, now: number): boolean =>
  sent === 0 || (sent < MAX_REMINDERS && now - lastAt >= REMIND_EVERY_MS);

/** App in the background with location off: a notification that opens the app, where the popup is. */
export function remindIfDue(): void {
  if (document.visibilityState === 'visible' || !reminderDue(_reminders, _remindedAt, Date.now())) return;
  _reminders++;
  _remindedAt = Date.now();
  const { people, user, activeRoom, destination } = useAppStore.getState();
  if (!activeRoom) { if (!destination?.rang) notifyOff("Your wake-up alarm can't ring without it. Tap to turn it on."); return; }
  const friends = people.filter((p) => p.id !== user?.id && p.st !== 'left');
  notifyLocationOff(friends.length === 1 ? friends[0].name.split(' ')[0] : 'Your group');
}

export const notifyLocationOff = (who: string): void => notifyOff(`${who} can't see you. Tap to turn it on.`);

/** Location is on here but no position gets to them: opening the app starts it again. */
export const notifyAsked = (who: string): void => notify(`${who} is asking where you are`, "They can't see you on the map. Tap to open Thodari.");

const notifyOff = (body: string): void => notify('Turn on location', body);

function notify(title: string, body: string): void {
  if (isAndroid) RidePermissions.notifyAlert({ id: NOTIFICATION_ID, title, body }).catch(() => {});
}

export function clearReminders(): void {
  if (_reminders && isAndroid) RidePermissions.cancelNotification({ id: NOTIFICATION_ID }).catch(() => {});
  _reminders = 0;
}
