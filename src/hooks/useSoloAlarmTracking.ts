import { useEffect } from 'react';
import { isGuarded } from '../services/arrival';
import { keepTicking } from '../services/liveSocket';
import { RidePermissions } from '../services/ridePermissions';
import { startTracking, stopTracking, isSoloTracking } from '../services/geoSync';
import { useAppStore } from '../stores/appStore';
import { getContextDefaults } from '../utils/contextDefaults';

/**
 * Keeps GPS running for a solo wake-up alarm on every screen, so the rest of the app stays
 * usable while it's set. Inside a ride, the ride's own tracking checks the alarm instead.
 */
export function useSoloAlarmTracking() {
  // While the alarm still has to ring, in a ride too: the phone says so if the app dies before it does
  const guarded = useAppStore((s) => isGuarded(s.destination));
  useEffect(() => {
    (guarded ? RidePermissions.armWatchdog() : RidePermissions.disarmWatchdog()).catch(() => {});
    keepTicking(guarded); // so geoSync notices lost GPS on a locked phone, when no position comes to wake it
  }, [guarded]);

  // Also while it rings: Android may kill the app, and the sound with it, once tracking stops
  const solo = useAppStore((s) => !!s.destination && !s.activeRoom);
  useEffect(() => {
    if (!solo) return;
    startTracking({
      roomId: null,
      settings: getContextDefaults('family'),
      privacy: 'full',
      onPositionUpdate: useAppStore.getState().setMyPosition,
      onSyncFired: () => {},
    });
    // A ride taking over replaces this session itself (startTracking stops the old one);
    // stopping here too could race with it. Otherwise stop, but only our own solo session.
    return () => { if (!useAppStore.getState().activeRoom && isSoloTracking()) stopTracking(); };
  }, [solo]);
}
