/**
 * GeoSync Engine — the core battery-efficient location engine.
 *
 * Principle: GPS events fire continuously from Capacitor, but we only
 * push to the backend when the perimeter threshold is crossed (distance
 * OR time), preventing unnecessary network calls.
 *
 * Local Zustand state is always updated immediately for a live UI.
 * Backend pushes are rate-limited by the group's context settings.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { haversineMeters, secondsSince } from '../utils/math';
import { filterFix, newFilterState, type FilterState } from '../utils/locationFilter';
import { alertsPending, livePositionDue, syncIntervalMs } from '../utils/syncPace';
import { broadcastLocation, msSinceLastSync, sendLooking, startLive, stopLive } from './locationBroadcast';
import { onNativeTick } from './liveSocket';
import { isLive, isWatched, tickLive } from './liveLink';
import { RidePermissions } from './ridePermissions';
import { checkArrival } from './arrival';
import { useAppStore } from '../stores/appStore';
import type { RawPosition, GroupSettings, PrivacyMode } from '../types';
import {
  STATIONARY_THRESHOLD_SECONDS,
  STATIONARY_POLL_MULTIPLIER,
} from '../utils/contextDefaults';

const IS_WEB = !Capacitor.isNativePlatform();

// Native: keeps delivering fixes with the screen locked (Android foreground
// service with a notification; iOS background location mode).
const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

type OnPositionUpdate = (pos: RawPosition) => void;
type OnSyncFired     = (pos: RawPosition) => void;

interface GeoSyncConfig {
  /** null = solo trip (wake-up alarm only): nothing is sent anywhere, works offline. */
  roomId:   string | null;
  settings: GroupSettings;
  privacy:  PrivacyMode;
  onPositionUpdate: OnPositionUpdate;
  onSyncFired:      OnSyncFired;
}

interface SyncState {
  lastSyncPosition:  RawPosition | null;
  lastSyncTime:      number;
  lastMovedTime:     number;  // for stationary detection
  watchId:           string | null;
  webWatchId:        number | null;  // browser navigator.geolocation watch id
  isPaused:          boolean;
  pauseTimer:        ReturnType<typeof setTimeout> | null;
  heartbeat:         ReturnType<typeof setInterval> | null;
  lastFix:           RawPosition | null;
  filter:            FilterState;
}

// Module-level singleton — only one tracking session at a time
let _config:    GeoSyncConfig | null = null;
let _syncState: SyncState = {
  lastSyncPosition:  null,
  lastSyncTime:      0,
  lastMovedTime:     Date.now(),
  watchId:           null,
  webWatchId:        null,
  isPaused:          false,
  pauseTimer:        null,
  heartbeat:         null,
  lastFix:           null,
  filter:            newFilterState(),
};

export async function startTracking(config: GeoSyncConfig): Promise<void> {
  if (_syncState.watchId || _syncState.webWatchId !== null) {
    await stopTracking();
  }

  _config = config;
  _syncState = {
    lastSyncPosition:  null,
    lastSyncTime:      0,
    lastMovedTime:     Date.now(),
    watchId:           null,
    webWatchId:        null,
    isPaused:          false,
    pauseTimer:        null,
    heartbeat:         null,
    lastFix:           null,
    filter:            newFilterState(),
  };


  // Time-based sync even when no new fix arrives (stationary, or OS batching
  // fixes): keeps me "online" for others and fetches their positions.
  if (config.roomId) {
    startLive(config.roomId);
    onNativeTick(heartbeat); // the timer below is frozen a minute after leaving the screen
    document.addEventListener('visibilitychange', sendLooking);
    _syncState.heartbeat = setInterval(heartbeat, HEARTBEAT_TICK_MS);
  }

  if (IS_WEB) {
    // Use browser's native geolocation API on web
    if (!('geolocation' in navigator)) {
      console.warn('[GeoSync] Geolocation not supported');
      return;
    }


    const webWatchId = navigator.geolocation.watchPosition(
      (position) => {

        const raw: RawPosition = {
          lat:       position.coords.latitude,
          lng:       position.coords.longitude,
          accuracy:  position.coords.accuracy,
          speed:     position.coords.speed,
          heading:   position.coords.heading,
          timestamp: position.timestamp,
        };


        handlePositionUpdate(raw);
      },
      (err) => {
        console.error('[GeoSync] Browser geolocation error:', {
          code: err.code,
          message: err.message,
        });
      },
      {
        enableHighAccuracy: true,
        timeout:            30_000,
        maximumAge:         0,
      }
    );

    _syncState.webWatchId = webWatchId;
    return;
  }

  // Native platform — background-capable watcher
  try {
    // Ask first: if the watcher starts before permission is granted, Android
    // silently never delivers updates and refuses the foreground service.
    // (requestPermissions comes from Capacitor's base Plugin class.)
    const perms = await (BackgroundGeolocation as unknown as {
      requestPermissions(): Promise<{ location: string }>;
    }).requestPermissions();
    if (perms.location !== 'granted') {
      console.error('[GeoSync] Location permission not granted:', perms.location);
      await BackgroundGeolocation.openSettings();
      return;
    }

    if (Capacitor.getPlatform() === 'android') {
      // Device Location switch off → one-tap "Turn on location?" dialog.
      const { granted: locationOn } = await RidePermissions.ensureLocationOn();
      if (!locationOn) {
        console.error('[GeoSync] Device location is off; tracking not started');
        return;
      }
      // Shows the "sharing your location" notice; tracking works even if declined.
      await RidePermissions.ensureNotifications().catch(() => {});
      // Stops the OS from pausing tracking on a locked screen. Asked each ride until allowed.
      await RidePermissions.ensureBatteryExemption().catch(() => {});
    }

    const id = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle:   config.roomId ? 'Thodari is sharing your location' : 'Thodari is watching for your stop',
        backgroundMessage: config.roomId
          ? 'Your group can see you. Stop the ride to end sharing.'
          : 'An alarm rings before you arrive. Works without mobile data.',
        requestPermissions: true,
        stale: false,
        // Ride: let the JS sync threshold decide what to send. Solo: a fix every ~25 m is plenty.
        distanceFilter: config.roomId ? 0 : 25,
      },
      (location, err) => {
        if (err) {
          console.error('[GeoSync] Background watcher error:', err);
          return;
        }
        if (!location) return;
        handlePositionUpdate({
          lat:       location.latitude,
          lng:       location.longitude,
          accuracy:  location.accuracy,
          speed:     location.speed,
          heading:   location.bearing,
          timestamp: location.time ?? Date.now(),
        });
      }
    );
    _syncState.watchId = id;
  } catch (err) {
    console.error('[GeoSync] Failed to start background watcher:', err);
  }
}

export async function stopTracking(): Promise<void> {
  stopLive();
  document.removeEventListener('visibilitychange', sendLooking);
  if (_syncState.webWatchId !== null) {
    navigator.geolocation.clearWatch(_syncState.webWatchId);
    _syncState.webWatchId = null;
  }
  if (_syncState.heartbeat) {
    clearInterval(_syncState.heartbeat);
    _syncState.heartbeat = null;
  }
  if (_syncState.watchId) {
    try {
      await BackgroundGeolocation.removeWatcher({ id: _syncState.watchId });
    } catch (err) {
      console.warn('[GeoSync] Error clearing native watch:', err);
    }
    _syncState.watchId = null;
  }
  if (_syncState.pauseTimer) {
    clearTimeout(_syncState.pauseTimer);
    _syncState.pauseTimer = null;
  }
  _config = null;
}

export function pauseTracking(durationMs: number): void {
  if (!_config) return;
  _syncState.isPaused = true;

  if (_syncState.pauseTimer) clearTimeout(_syncState.pauseTimer);
  _syncState.pauseTimer = setTimeout(() => {
    _syncState.isPaused = false;
    _syncState.pauseTimer = null;
  }, durationMs);
}

export function resumeTracking(): void {
  _syncState.isPaused = false;
  if (_syncState.pauseTimer) {
    clearTimeout(_syncState.pauseTimer);
    _syncState.pauseTimer = null;
  }
}

export function updateSettings(settings: GroupSettings): void {
  if (_config) _config.settings = settings;
}

export function updatePrivacy(privacy: PrivacyMode): void {
  if (_config) _config.privacy = privacy;
}

function handlePositionUpdate(raw: RawPosition): void {
  if (!_config) return;

  const pos = filterFix(_syncState.filter, raw);
  if (!pos) {
    return;
  }
  _syncState.lastFix = pos;


  // Always update local UI state regardless of sync threshold
  _config.onPositionUpdate(pos);
  checkArrival(pos);

  if (!_config.roomId) return; // solo trip: nothing to share

  if (_syncState.isPaused) {
    return;
  }

  // Anonymous privacy mode: never push to backend
  if (_config.privacy === 'anonymous') {
    return;
  }

  const shouldSync = checkSyncThreshold(pos);
  if (shouldSync) {
    fireSync(pos);
  } else {
  }
}

function checkSyncThreshold(pos: RawPosition): boolean {
  if (!_config) return false;

  const { settings } = _config;
  const { lastSyncPosition, lastSyncTime } = _syncState;

  // Detect stationary — double the threshold to save battery
  const isStationary = canRelax();
  const effectiveMeters  = isStationary
    ? settings.syncThresholdMeters * STATIONARY_POLL_MULTIPLIER
    : settings.syncThresholdMeters;

  if (!lastSyncPosition) return true; // first fix always syncs

  const distMoved = haversineMeters(
    lastSyncPosition.lat, lastSyncPosition.lng,
    pos.lat, pos.lng
  );

  const msSinceSync = pos.timestamp - lastSyncTime;

  // Update lastMovedTime when we detect meaningful movement
  if (distMoved > 5) {
    _syncState.lastMovedTime = Date.now();
  }

  if (isLive()) {
    return livePositionDue({
      movedM: distMoved,
      sinceMs: msSinceSync,
      watched: isWatched(),
      thresholdMeters: settings.syncThresholdMeters,
      idleMs: currentIntervalMs(isStationary),
    });
  }
  return distMoved >= effectiveMeters || msSinceSync >= currentIntervalMs(isStationary);
}

function fireSync(pos: RawPosition): void {
  if (!_config) return;

  _syncState.lastSyncPosition = pos;
  _syncState.lastSyncTime     = pos.timestamp;

  _config.onSyncFired(pos);

  if (_config.roomId) broadcastLocation(_config.roomId, pos);
}

/**
 * Sync less often only when I've been still for a while AND the group is calm.
 * If anyone is drifting or separated, keep full speed so alerts stay prompt.
 */
const HEARTBEAT_TICK_MS = 5_000;

function canRelax(): boolean {
  if (secondsSince(_syncState.lastMovedTime) <= STATIONARY_THRESHOLD_SECONDS) return false;
  const members = useAppStore.getState().groupState?.members ?? [];
  // 'coming': someone travelling to meet us; keep their distance (and friend alerts) prompt
  return !members.some((m) => m.status === 'separated' || m.status === 'slow' || m.status === 'coming');
}

function currentIntervalMs(relaxed: boolean): number {
  const live = isLive(); // others' positions arrive on their own: no need to keep asking
  return syncIntervalMs({
    thresholdSeconds: _config!.settings.syncThresholdSeconds,
    relaxed,
    visible: !live && document.visibilityState === 'visible',
    awaitingFriend: !live && alertsPending(useAppStore.getState().friendWatch),
  });
}

function heartbeat(): void {
  if (!_config?.roomId) return;
  tickLive();
  if (msSinceLastSync() < currentIntervalMs(canRelax())) return;

  const share = !_syncState.isPaused && _config.privacy !== 'anonymous' && _syncState.lastFix;
  if (share) fireSync({ ..._syncState.lastFix!, timestamp: Date.now() });
  else broadcastLocation(_config.roomId, null); // still fetch everyone else
}

/** True while tracking for a solo wake-up alarm (no ride). */
export function isSoloTracking(): boolean {
  return !!_config && _config.roomId === null;
}

export function getIsTracking(): boolean {
  return _syncState.watchId !== null || _syncState.webWatchId !== null;
}

export function getIsPaused(): boolean {
  return _syncState.isPaused;
}
