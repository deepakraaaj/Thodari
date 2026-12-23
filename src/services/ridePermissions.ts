import { registerPlugin } from '@capacitor/core';
import type { ToneStyle } from '../stores/appStore';

/**
 * Our own Android plugin (android/.../RidePermissionsPlugin.java): one-tap
 * system prompts instead of sending riders into Settings, plus lock-screen alerts.
 */
export const RidePermissions = registerPlugin<{
  ensureLocationOn(): Promise<{ granted: boolean }>;
  ensureNotifications(): Promise<{ granted: boolean }>;
  ensureBatteryExemption(): Promise<{ granted: boolean }>;
  notifyAlert(options: { title: string; body: string; id?: number; tone?: 'voice' | 'met'; style?: ToneStyle }): Promise<void>;
  /** Wake-up alarm: alarm tone + vibration + full-screen notice until stopped. */
  startAlarm(options: { title: string; body: string; action?: string; tone?: 'wake' | 'kelambu'; style: ToneStyle }): Promise<void>;
  /** Friend alert: short chime at alarm volume (1 = one call, 2 = call and answer) + notification. */
  friendChime(options: { level: 1 | 2; title: string; body: string; id: number; style: ToneStyle }): Promise<void>;
  /** Plays a set's "friend is closer" tone, so it can be heard before choosing. */
  previewTone(options: { style: ToneStyle }): Promise<void>;
  stopAlarm(): Promise<void>;
  isAlarmRinging(): Promise<{ ringing: boolean }>;
  /** Status / navigation bar heights in CSS px (the app draws behind them). */
  getSystemInsets(): Promise<{ top: number; bottom: number }>;
}>('RidePermissions');
