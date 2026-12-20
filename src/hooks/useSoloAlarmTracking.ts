import { useEffect } from 'react';
import { startTracking, stopTracking, isSoloTracking } from '../services/geoSync';
import { useAppStore } from '../stores/appStore';
import { getContextDefaults } from '../utils/contextDefaults';

/**
 * Keeps GPS running for a solo wake-up alarm on every screen, so the rest of the app stays
 * usable while it's set. Inside a ride, the ride's own tracking checks the alarm instead.
 */
export function useSoloAlarmTracking() {
  const solo = useAppStore((s) => !!s.destination && !s.destination.rang && !s.activeRoom);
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
