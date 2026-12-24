import { useEffect, useRef } from 'react';
import { startRide } from '../services/startRide';
import { useAppStore } from '../stores/appStore';
import type { GroupContext } from '../types';

let _last: Promise<unknown> = Promise.resolve();

/**
 * startRide, but the ride is dropped if it's no longer wanted when it's ready: resolves null.
 * It's taken out the moment it becomes the active one, before anything is shared or connected.
 * One at a time, so a dropped ride can't be mistaken for the next one.
 */
export function startRideWhile(wanted: () => boolean, name: string, context: GroupContext): Promise<string | null> {
  const run = _last.then(async () => {
    if (!wanted()) return null;
    const drop = useAppStore.subscribe((s, before) => {
      const room = s.activeRoom;
      if (wanted() || !room || room === before.activeRoom) return;
      if (room.organizer_id !== s.user?.id || s.roomList.some((r) => r.code === room.code)) return; // not the new one
      useAppStore.setState({ activeRoom: before.activeRoom, friendWatch: before.friendWatch });
    });
    try {
      const code = await startRide(name, context);
      if (useAppStore.getState().activeRoom?.code === code) return code;
      useAppStore.setState((s) => ({ roomList: s.roomList.filter((r) => r.code !== code) }));
      return null;
    } finally {
      drop();
    }
  });
  _last = run.catch(() => {});
  return run;
}

/** For a screen: `here()` is false once the rider has gone back. */
export function useStartRide() {
  const shown = useRef(true);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  const here = () => shown.current;
  return { here, start: (name: string, context: GroupContext) => startRideWhile(here, name, context) };
}
