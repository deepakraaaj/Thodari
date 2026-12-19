import { registerPlugin } from '@capacitor/core';

/**
 * Our own Android plugin (android/.../RidePermissionsPlugin.java): one-tap
 * system prompts instead of sending riders into Settings, plus lock-screen alerts.
 */
export const RidePermissions = registerPlugin<{
  ensureLocationOn(): Promise<{ granted: boolean }>;
  ensureNotifications(): Promise<{ granted: boolean }>;
  ensureBatteryExemption(): Promise<{ granted: boolean }>;
  notifyAlert(options: { title: string; body: string; id?: number }): Promise<void>;
  /** Wake-up alarm: alarm tone + vibration + full-screen notice until stopped. */
  startAlarm(options: { title: string; body: string }): Promise<void>;
  stopAlarm(): Promise<void>;
  isAlarmRinging(): Promise<{ ringing: boolean }>;
  /** Status / navigation bar heights in CSS px (the app draws behind them). */
  getSystemInsets(): Promise<{ top: number; bottom: number }>;
}>('RidePermissions');
