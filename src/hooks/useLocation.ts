import { useCallback } from 'react';
import { useAppStore } from '../stores/appStore';
import {
  stopTracking,
  pauseTracking,
  resumeTracking,
} from '../services/geoSync';

/** Pause / resume / stop controls. Tracking itself runs app-wide in useRideTracking. */
export function useLocation() {
  const setIsTracking = useAppStore((s) => s.setIsTracking);
  const groupState    = useAppStore((s) => s.groupState);

  const pause5Min = useCallback(() => {
    pauseTracking(5 * 60 * 1000);
  }, []);

  const resume = useCallback(() => {
    resumeTracking();
  }, []);

  const stop = useCallback(async () => {
    await stopTracking();
    resumeTracking();
    setIsTracking(false);
  }, [setIsTracking]);

  return { pause5Min, resume, stop, groupState };
}
