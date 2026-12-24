import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ToneStyle } from '../stores/appStore';

/** Off Android there is nothing to guard or allow. */
const offAndroid = {
  armWatchdog: async () => {},
  disarmWatchdog: async () => {},
  alarmReadiness: async () => ({ alarmVolumePercent: 100, fullScreenAllowed: true, notificationsAllowed: true, batteryUnrestricted: true }),
  openFullScreenSetting: async () => {},
};

/**
 * Our own Android plugin (android/.../RidePermissionsPlugin.java): one-tap
 * system prompts instead of sending riders into Settings, plus lock-screen alerts.
 */
export const RidePermissions = registerPlugin<{
  /** Looks without asking: allowed for this app, and the phone's Location switch. */
  locationState(): Promise<{ permission: boolean; on: boolean }>;
  /** The copied text; `focused` false = asked too early, try again. */
  readClipboard(): Promise<{ text: string; focused: boolean }>;
  cancelNotification(options: { id: number }): Promise<void>;
  ensureLocationOn(): Promise<{ granted: boolean }>;
  ensureNotifications(): Promise<{ granted: boolean }>;
  ensureBatteryExemption(): Promise<{ granted: boolean }>;
  notifyAlert(options: { title: string; body: string; id?: number; tone?: 'voice' | 'met'; style?: ToneStyle }): Promise<void>;
  /** Wake-up alarm: alarm tone + vibration + full-screen notice until stopped. */
  startAlarm(options: { title: string; body: string; action?: string; tone?: 'wake' | 'kelambu'; speech?: string; style: ToneStyle }): Promise<void>;
  /** Friend alert: short chime at alarm volume (1 = one call, 2 = call and answer) + notification. */
  friendChime(options: { level: 1 | 2; title: string; body: string; speech?: string; id: number; style: ToneStyle }): Promise<void>;
  /** Plays a set's "friend is closer" tone, so it can be heard before choosing. */
  previewTone(options: { style: ToneStyle }): Promise<void>;
  stopAlarm(): Promise<void>;
  isAlarmRinging(): Promise<{ ringing: boolean }>;
  /** A wake-up stop is set: if the app dies, the phone says the alarm stopped working. Cheap to call on every position. */
  armWatchdog(): Promise<void>;
  /** The alarm rang or was cancelled. */
  disarmWatchdog(): Promise<void>;
  /** Looks without asking: what could keep the wake-up alarm from waking someone. */
  alarmReadiness(): Promise<{ alarmVolumePercent: number; fullScreenAllowed: boolean; notificationsAllowed: boolean; batteryUnrestricted: boolean }>;
  /** Android 14+: the setting that lets the alarm cover the lock screen. */
  openFullScreenSetting(): Promise<void>;
  /** The silent "Talk" notification that also works on the lock screen. */
  showTalk(options: { id: number; title: string; body?: string; reply?: boolean }): Promise<void>;
  /** Plays a clip with the phone locked. false: on silent, in a call, volume off or unreadable. */
  playVoice(options: { data: string }): Promise<{ played: boolean }>;
  /** "Talk" was tapped. `locked`: the app is now over the lock screen. */
  addListener(event: 'talk', fn: (e: { locked: boolean }) => void): Promise<PluginListenerHandle>;
  /** The map is covered: the page, kept invisible until now, may show. */
  talkShown(): Promise<void>;
  /** Puts the app back behind the lock. */
  endTalk(): Promise<{ locked: boolean }>;
  /** Asks for the PIN or fingerprint. */
  unlock(): Promise<{ unlocked: boolean }>;
  /** Status / navigation bar heights in CSS px (the app draws behind them). */
  getSystemInsets(): Promise<{ top: number; bottom: number }>;
}>('RidePermissions', { web: offAndroid, ios: offAndroid });
