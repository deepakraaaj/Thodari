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
import { broadcastLocation, flushLeft, msSinceLastSync, sendLooking, startLive, stopLive } from './locationBroadcast';
import { onNativeTick } from './liveSocket';
import { isLive, isWatched, tickLive } from './liveLink';
import { RidePermissions } from './ridePermissions';
import { askLocation, checkLocation, clearReminders, justAsked, locationIsOff, remindIfDue } from './locationGate';
import { checkReach, flushReach } from './reach';
import { checkArrival, checkLost, isGuarded, resetArrival } from './arrival';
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
  lastSyncTime:      number;  // this phone's clock, not the GPS's
  lastMovedTime:     number;  // for stationary detection
  watchId:           string | null;
  webWatchId:        number | null;  // browser navigator.geolocation watch id
  noticeFor:         'ride' | 'solo' | null; // what Android's notice about the watcher says
  pauseTimer:        ReturnType<typeof setTimeout> | null;
  heartbeat:         ReturnType<typeof setInterval> | null;
  lastFix:           RawPosition | null;
  lastFixAt:         number;  // when it got here, by this phone's clock
  shown:             RawPosition | null; // solo: the last one the screens were given
  filter:            FilterState;
}

const newState = (): SyncState => ({
  lastSyncPosition:  null,
  lastSyncTime:      0,
  lastMovedTime:     Date.now(),
  watchId:           null,
  webWatchId:        null,
  noticeFor:         null,
  pauseTimer:        null,
  heartbeat:         null,
  lastFix:           null,
  lastFixAt:         0,
  shown:             null,
  filter:            newFilterState(),
});

// Module-level singleton — only one tracking session at a time
let _config:    GeoSyncConfig | null = null;
let _syncState: SyncState = newState();

export async function startTracking(config: GeoSyncConfig): Promise<void> {
  // A watcher that's running is kept: Android may refuse to start one with the app in the background
  const running = getIsTracking();
  const { watchId, webWatchId, noticeFor, lastFix, lastFixAt, filter } = _syncState;
  endSession();

  _config = config;
  _syncState = newState();
  if (running) Object.assign(_syncState, { watchId, webWatchId, noticeFor, lastFix, lastFixAt, filter });
  else resetArrival();

  const paused = isPausedNow(); // may have started before the app was closed
  if (useAppStore.getState().isPaused !== paused) useAppStore.setState({ isPaused: paused });
  const { pausedUntil } = useAppStore.getState();
  if (pausedUntil) _syncState.pauseTimer = setTimeout(isPausedNow, pausedUntil - Date.now());

  // Runs even when no new fix arrives. Ride: keeps me "online" for others and fetches their
  // positions. Solo: notices when location is off or GPS is lost.
  onNativeTick(heartbeat); // the timer below is frozen a minute after leaving the screen
  document.addEventListener('visibilitychange', onVisible);
  _syncState.heartbeat = setInterval(heartbeat, HEARTBEAT_TICK_MS);
  if (config.roomId) {
    startLive(config.roomId, shareable);
    document.addEventListener('visibilitychange', sendLooking);
  }

  if (!running || oldNotice()) await startWatcher(config, !config.roomId);
}

/** Android's notice still describes the ride (or trip) before this one. Replaced only on screen, see above. */
const oldNotice = (): boolean =>
  _syncState.watchId !== null && document.visibilityState === 'visible' && _syncState.noticeFor !== (_config?.roomId ? 'ride' : 'solo');

let _starting: Promise<void> | null = null;

/** Asks for location if needed (`tapped`: from a button), then starts getting positions. */
export function turnOnLocation(tapped: boolean): Promise<unknown> {
  if (!_config) return askLocation(tapped);
  if (getIsTracking()) return askLocation(tapped); // positions resume by themselves
  return _starting ?? startWatcher(_config, tapped);
}

function startWatcher(config: GeoSyncConfig, tapped = false): Promise<void> {
  const run = watch(config, tapped).finally(() => { if (_starting === run) _starting = null; });
  _starting = run;
  return run;
}

async function watch(config: GeoSyncConfig, tapped: boolean): Promise<void> {
  if (IS_WEB) {
    // Use browser's native geolocation API on web
    if (!('geolocation' in navigator)) {
      console.warn('[GeoSync] Geolocation not supported');
      return;
    }


    const webWatchId = navigator.geolocation.watchPosition(
      (position) => {
        useAppStore.setState({ locationState: 'on' });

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
        if (err.code === 1) { // not allowed: start again once it is
          navigator.geolocation.clearWatch(webWatchId);
          if (_syncState.webWatchId === webWatchId) _syncState.webWatchId = null;
          useAppStore.setState({ locationState: 'denied' });
        }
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
    // Then the "Turn on location?" dialog. In a ride, LocationGate stays up until it's on.
    if (!(await askLocation(tapped))) {
      console.error('[GeoSync] Location is off or not allowed; tracking not started');
      return;
    }
    if (_config !== config) return; // ended while the popups were up

    await addWatcher(config);
    if (Capacitor.getPlatform() === 'android') askTheRest(config); // tracking runs meanwhile
  } catch (err) {
    console.error('[GeoSync] Failed to start background watcher:', err);
  }
}

async function addWatcher(config: GeoSyncConfig): Promise<void> {
  let id: string | null = null;
  let failed = false;
  id = await BackgroundGeolocation.addWatcher(
    {
      backgroundTitle:   config.roomId ? 'Thodari is sharing your location' : 'Thodari is watching for your stop',
      backgroundMessage: config.roomId
        ? 'Your group can see you. Stop the ride to end sharing.'
        : 'An alarm rings before you arrive. Works without mobile data.',
      requestPermissions: true,
      stale: false,
      // Every fix, also standing still: silence then means GPS is lost, not that we're parked.
      // (GPS runs once a second whatever this says; it only decides which fixes are passed on.)
      distanceFilter: 0,
    },
    (location, err) => {
      if (err) {
        console.error('[GeoSync] Background watcher error:', err);
        failed = true;
        if (id && _syncState.watchId === id) { _syncState.watchId = null; removeWatcher(id); } // the heartbeat tries again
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
  if (failed || !_config) { await removeWatcher(id); return; } // didn't start, or no longer wanted
  // The old one goes only now: there's always one running, so Android has no reason to stop us
  const old = _syncState.watchId;
  _syncState.watchId = id;
  _syncState.noticeFor = config.roomId ? 'ride' : 'solo';
  if (old) await removeWatcher(old);
}

const removeWatcher = (id: string): Promise<void> =>
  BackgroundGeolocation.removeWatcher({ id }).catch((err) => console.warn('[GeoSync] Error clearing native watch:', err));

/** Popups for what tracking is better with but can do without. */
async function askTheRest(config: GeoSyncConfig): Promise<void> {
  // Every Capacitor plugin with permissions has checkPermissions
  const plugin = RidePermissions as unknown as { checkPermissions(): Promise<{ notifications: string }> };
  const before = await plugin.checkPermissions().catch(() => null);
  // Shows the "sharing your location" notice; tracking works even if declined.
  const { granted } = await RidePermissions.ensureNotifications().catch(() => ({ granted: false }));
  // Allowed only now: the notice was dropped when the watcher started, so start it again
  if (granted && before?.notifications !== 'granted' && _config === config && document.visibilityState === 'visible') await addWatcher(config).catch(() => {});
  // Stops the OS from pausing tracking on a locked screen. Asked each ride until allowed.
  await RidePermissions.ensureBatteryExemption().catch(() => {});
}

/** Ends everything but the watcher itself. */
function endSession(): void {
  _config = null; // first: a late fix must not go out
  stopLive();
  document.removeEventListener('visibilitychange', sendLooking);
  document.removeEventListener('visibilitychange', onVisible);
  clearReminders();
  if (_syncState.heartbeat) clearInterval(_syncState.heartbeat);
  if (_syncState.pauseTimer) clearTimeout(_syncState.pauseTimer);
  _syncState.heartbeat = null;
  _syncState.pauseTimer = null;
}

/** The ride or trip is over. With a wake-up alarm still set, tracking goes on for that alone. */
export async function stopTracking(): Promise<void> {
  if (_config && getIsTracking() && useAppStore.getState().destination) {
    if (_config.roomId) await startTracking({ ..._config, roomId: null, privacy: 'full', onSyncFired: () => {} });
    return;
  }
  endSession();
  resetArrival();
  const { webWatchId, watchId } = _syncState;
  _syncState.webWatchId = null;
  _syncState.watchId = null;
  if (webWatchId !== null) navigator.geolocation.clearWatch(webWatchId);
  if (watchId) await removeWatcher(watchId);
}

export function pauseTracking(durationMs: number): void {
  if (!_config) return;
  useAppStore.setState({ isPaused: true, pausedUntil: Date.now() + durationMs });
  if (_syncState.pauseTimer) clearTimeout(_syncState.pauseTimer);
  _syncState.pauseTimer = setTimeout(isPausedNow, durationMs);
}

export function resumeTracking(): void {
  useAppStore.setState({ isPaused: false, pausedUntil: null });
  if (_syncState.pauseTimer) {
    clearTimeout(_syncState.pauseTimer);
    _syncState.pauseTimer = null;
  }
}

/** Ends the pause when its time is up: the timer may be frozen, so every fix and heartbeat asks. */
function isPausedNow(): boolean {
  const { pausedUntil } = useAppStore.getState();
  if (pausedUntil === null) return false;
  if (Date.now() < pausedUntil) return true;
  resumeTracking();
  return false;
}

export function updateSettings(settings: GroupSettings): void {
  if (_config) _config.settings = settings;
}

export function updatePrivacy(privacy: PrivacyMode): void {
  if (_config) _config.privacy = privacy;
}

function handlePositionUpdate(raw: RawPosition): void {
  if (!_config) return;

  // Even a fix that's dropped below shows that GPS is alive
  if (isGuarded(useAppStore.getState().destination)) RidePermissions.armWatchdog().catch(() => {});

  const pos = filterFix(_syncState.filter, raw);
  if (!pos) {
    return;
  }
  _syncState.lastFix = pos;
  _syncState.lastFixAt = Date.now();

  // Always update local UI state regardless of sync threshold
  if (_config.roomId || worthShowing(pos)) _config.onPositionUpdate(pos);
  checkArrival(pos);

  if (!_config.roomId) return; // solo trip: nothing to share

  if (isPausedNow()) {
    return;
  }

  // Anonymous privacy mode: never push to backend
  if (_config.privacy === 'anonymous') {
    return;
  }

  checkReach(pos);

  const shouldSync = checkSyncThreshold(pos);
  if (shouldSync) {
    fireSync(pos);
  }
}

/** Solo: nothing needs redrawing (and saving) every second for hours; the alarm still checks every fix. */
function worthShowing(pos: RawPosition): boolean {
  const { shown } = _syncState;
  if (shown && pos.timestamp - shown.timestamp < SHOW_EVERY_MS && haversineMeters(shown.lat, shown.lng, pos.lat, pos.lng) < SHOW_EVERY_M) return false;
  _syncState.shown = pos;
  return true;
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

  const msSinceSync = Date.now() - lastSyncTime;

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
  _syncState.lastSyncTime     = Date.now();

  _config.onSyncFired(pos);

  if (_config.roomId) broadcastLocation(_config.roomId, pos);
}

/**
 * Sync less often only when I've been still for a while AND the group is calm.
 * If anyone is drifting or separated, keep full speed so alerts stay prompt.
 */
const HEARTBEAT_TICK_MS = 5_000;
const GPS_LOST_MS = 3 * 60_000;
const SHOW_EVERY_MS = 10_000;
const SHOW_EVERY_M = 10;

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
  if (!_config) return;
  if (!_config.roomId && !useAppStore.getState().destination) { stopTracking(); return; } // cancelled
  flushLeft();
  keepLocationOn();
  checkLost();
  if (!_config.roomId) return;
  isPausedNow();
  tickLive();
  if (!_config?.roomId) return; // that ended the meet-up
  flushReach();
  if (msSinceLastSync() < currentIntervalMs(canRelax())) return;

  const pos = shareable();
  if (pos) fireSync(pos);
  else broadcastLocation(_config.roomId, null); // still fetch everyone else
}

/**
 * Where I am now, if my group may know. A parked phone still gets a fix a second, so minutes
 * without one means GPS is lost: the last position is old, and mustn't go out as if it were live.
 */
function shareable(): RawPosition | null {
  if (!_config?.roomId || _config.privacy === 'anonymous' || locationIsOff() || isPausedNow()) return null;
  return Date.now() - _syncState.lastFixAt < GPS_LOST_MS ? _syncState.lastFix : null;
}

/** Location switched off mid-ride or mid-trip: popup if the app is open, a notification if it isn't. */
async function keepLocationOn(): Promise<void> {
  const wasOff = locationIsOff();
  await checkLocation().catch(() => {});
  if (!_config) return;
  if (!locationIsOff()) {
    // On again, however that came about (popup, a friend's reminder, the phone's settings)
    if (useAppStore.getState().locationState === 'on' && !getIsTracking() && !_starting) startWatcher(_config);
    return;
  }
  _syncState.lastFix = null;
  if (document.visibilityState === 'hidden') remindIfDue();
  else if (!wasOff && !justAsked()) turnOnLocation(false);
}

function onVisible(): void {
  if (document.visibilityState !== 'visible' || !_config) return;
  if (oldNotice() && !_starting) startWatcher(_config);
  checkLocation().catch(() => {}).then(() => { if (_config && locationIsOff() && !justAsked()) turnOnLocation(false); });
}

/** True while tracking for a solo wake-up alarm (no ride). */
export function isSoloTracking(): boolean {
  return !!_config && _config.roomId === null;
}

export function getIsTracking(): boolean {
  return _syncState.watchId !== null || _syncState.webWatchId !== null;
}

export function getIsPaused(): boolean {
  return isPausedNow();
}
