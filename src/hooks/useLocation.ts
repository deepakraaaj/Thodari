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
  const setIsPaused   = useAppStore((s) => s.setIsPaused);
  const groupState    = useAppStore((s) => s.groupState);

  const pause5Min = useCallback(() => {
    pauseTracking(5 * 60 * 1000);
    setIsPaused(true);
    setTimeout(() => setIsPaused(false), 5 * 60 * 1000);
  }, [setIsPaused]);

  const resume = useCallback(() => {
    resumeTracking();
    setIsPaused(false);
  }, [setIsPaused]);

  const stop = useCallback(async () => {
    await stopTracking();
    setIsTracking(false);
    setIsPaused(false);
  }, [setIsTracking, setIsPaused]);

  return { pause5Min, resume, stop, groupState };
}
