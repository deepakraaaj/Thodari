import { useEffect } from 'react';
import { useAppStore } from '../stores/appStore';
import { startTracking, stopTracking, updatePrivacy } from '../services/geoSync';
import { useGroupRealtime } from './useGroupRealtime';

/**
 * Shares my location and follows the group for as long as the ride lasts, on every screen
 * (pinning a place on the map must not drop me off friends' maps or silence friend alerts).
 */
export function useRideTracking(riding: boolean) {
  const roomId = useAppStore((s) => (riding ? s.activeRoom?.id : undefined));
  const userId = useAppStore((s) => s.user?.id);
  const privacyMode = useAppStore((s) => s.rideSetup.privacyMode);

  useEffect(() => {
    const { activeRoom, rideSetup, setMyPosition, setIsTracking } = useAppStore.getState();
    if (!roomId || !userId || !activeRoom) return;
    startTracking({
      roomId,
      settings: activeRoom.settings,
      privacy: rideSetup.privacyMode,
      onPositionUpdate: setMyPosition,
      onSyncFired: () => {},
    }).then(() => setIsTracking(true));
    return () => {
      stopTracking().then(() => setIsTracking(false));
    };
  }, [roomId, userId]);

  // When privacy mode changes mid-ride, propagate immediately
  useEffect(() => {
    updatePrivacy(privacyMode);
  }, [privacyMode]);

  useGroupRealtime(riding);
}
