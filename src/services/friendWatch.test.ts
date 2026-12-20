import { beforeEach, describe, expect, test, vi } from 'vitest';
import { applyFriendDraft, checkFriends, reachedList, rowsToBreakpoints, sound, startFriendWatch, stepFriend, type Breakpoint } from './friendWatch';
import { useAppStore } from '../stores/appStore';
import type { MemberLocation } from '../types';

const MEET = { lat: 12.9653, lng: 80.2461, name: 'Perungudi bus stop' };
const M_PER_DEG_LAT = 111195;
const north = (m: number) => ({ lat: MEET.lat + m / M_PER_DEG_LAT, lng: MEET.lng });
const KM: Breakpoint[] = [{ m: 5000 }, { m: 2000 }, { m: 500 }];
const GUINDY = { ...north(8000), name: 'Guindy' };

describe('reachedList', () => {
  test('distance breakpoints count from the meeting point, edge inclusive', () =>
    expect(reachedList(north(2000), MEET, KM)).toEqual([true, true, false]));
  test('a pinned place is reached within 300 m of it', () => {
    const bps: Breakpoint[] = [{ m: 0, at: GUINDY }, { m: 500 }];
    expect(reachedList(north(8250), MEET, bps)).toEqual([true, false]);
    expect(reachedList(north(8400), MEET, bps)).toEqual([false, false]);
  });
  test('without a meeting point only pinned places can be reached', () =>
    expect(reachedList(north(8000), null, [{ m: 0, at: GUINDY }, { m: 50000 }])).toEqual([true, false]));
});

describe('stepFriend', () => {
  test('first sighting records what is already passed, no tone', () =>
    expect(stepFriend([true, true, false], undefined)).toEqual({ fired: 2, tone: null, index: null }));
  test('first breakpoint chimes once', () =>
    expect(stepFriend([true, false, false], 0)).toEqual({ fired: 1, tone: 'chime1', index: 0 }));
  test('second of three is double chime', () =>
    expect(stepFriend([true, true, false], 1)).toEqual({ fired: 2, tone: 'chime2', index: 1 }));
  test('last is the alarm', () =>
    expect(stepFriend([true, true, true], 2)).toEqual({ fired: 3, tone: 'alarm', index: 2 }));
  test('two breakpoints: chime then alarm', () => {
    expect(stepFriend([true, false], 0).tone).toBe('chime1');
    expect(stepFriend([true, true], 1).tone).toBe('alarm');
  });
  test('skips to the furthest reached', () =>
    expect(stepFriend([true, true, true], 0)).toEqual({ fired: 3, tone: 'alarm', index: 2 }));
  test('a later place reached after passing an earlier one counts the earlier as passed', () =>
    expect(stepFriend([false, true, false], 0)).toEqual({ fired: 2, tone: 'chime2', index: 1 }));
  test('does not re-fire after leaving and re-entering', () => {
    expect(stepFriend([false, false, false], 1)).toEqual({ fired: 1, tone: null, index: null });
    expect(stepFriend([true, false, false], 1).tone).toBeNull();
  });
});

function friend(id: string, name: string, metersNorth: number, accuracy = 10): MemberLocation {
  return {
    userId: id, displayName: name, avatarColor: '#000', role: 'member',
    ...north(metersNorth),
    speed: null, heading: null, accuracy, timestamp: Date.now(),
    status: 'together', distanceFromCenter: 0, nearestMeters: null, stoppedSince: null,
  };
}

describe('checkFriends', () => {
  let play: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    play = vi.spyOn(sound, 'play').mockImplementation(() => {});
    useAppStore.setState({ meetPoint: MEET, myPosition: null, friendWatch: null });
    startFriendWatch(['a'], KM);
  });

  test('startFriendWatch resets fired', () => {
    useAppStore.setState({ friendWatch: { ...useAppStore.getState().friendWatch!, fired: { a: 2 } } });
    startFriendWatch(['a'], [{ m: 2000 }, { m: 500 }]);
    const w = useAppStore.getState().friendWatch!;
    expect(w.fired).toEqual({});
    expect(w.breakpoints).toEqual([{ m: 2000 }, { m: 500 }]);
    expect(w.ringing).toBeNull();
  });

  test('chimes and names the friend', () => {
    checkFriends([friend('a', 'Ravi', 6000)]);
    checkFriends([friend('a', 'Ravi', 4900)]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('chime1', 'Ravi is 5 km from Perungudi bus stop', 'a');
  });

  test('a pinned place says where they reached', () => {
    startFriendWatch(['a'], [{ m: 0, at: GUINDY }, { m: 2000 }, { m: 500 }]);
    checkFriends([friend('a', 'Ravi', 9000)]);
    checkFriends([friend('a', 'Ravi', 8100)]);
    expect(play).toHaveBeenCalledWith('chime1', 'Ravi reached Guindy', 'a');
  });

  test('ignores fixes worse than 150 m', () => {
    checkFriends([friend('a', 'Ravi', 6000)]);
    checkFriends([friend('a', 'Ravi', 4900, 200)]);
    expect(play).not.toHaveBeenCalled();
    expect(useAppStore.getState().friendWatch!.fired).toEqual({ a: 0 });
  });

  test('ignores members not watched', () => {
    checkFriends([friend('b', 'Kumar', 6000)]);
    checkFriends([friend('b', 'Kumar', 400)]);
    expect(play).not.toHaveBeenCalled();
  });

  test('skips when meeting point is me and I have no position', () => {
    useAppStore.setState({ meetPoint: null, myPosition: null });
    expect(() => checkFriends([friend('a', 'Ravi', 400)])).not.toThrow();
    expect(play).not.toHaveBeenCalled();
  });

  test('alarm sets ringing with the alert text', () => {
    checkFriends([friend('a', 'Ravi', 1000)]);
    checkFriends([friend('a', 'Ravi', 450)]);
    expect(play).toHaveBeenCalledWith('alarm', 'Ravi is 500 m from Perungudi bus stop', 'a');
    expect(useAppStore.getState().friendWatch!.ringing).toEqual({ name: 'Ravi', text: 'Ravi is 500 m from Perungudi bus stop' });
  });
});

describe('rowsToBreakpoints', () => {
  test('km rows become metres, pinned rows keep their place', () =>
    expect(rowsToBreakpoints([{ km: '', at: GUINDY }, { km: '2' }, { km: '0.5' }]))
      .toEqual([{ m: 0, at: GUINDY }, { m: 2000 }, { m: 500 }]));
  test('distances must shrink in route order', () =>
    expect(rowsToBreakpoints([{ km: '2' }, { km: '5' }])).toBeNull());
  test('an empty or out-of-range distance is invalid', () => {
    expect(rowsToBreakpoints([{ km: '' }, { km: '1' }])).toBeNull();
    expect(rowsToBreakpoints([{ km: '0.05' }, { km: '0.01' }])).toBeNull();
  });
});

describe('applyFriendDraft', () => {
  test('sets the meeting point and restarts progress for this ride', () => {
    useAppStore.setState({ meetPoint: null, friendWatch: { roomId: 'R1', friendIds: ['a'], breakpoints: KM, fired: { a: 3 }, ringing: null } });
    expect(applyFriendDraft({ friendIds: ['a'], meet: MEET, rows: [{ km: '5' }, { km: '0.5' }] }, 'R1')).toBe(true);
    const { meetPoint, friendWatch } = useAppStore.getState();
    expect(meetPoint).toEqual(MEET);
    expect(friendWatch).toEqual({ roomId: 'R1', friendIds: ['a'], breakpoints: [{ m: 5000 }, { m: 500 }], fired: {}, ringing: null });
  });
  test('an invalid draft changes nothing', () => {
    useAppStore.setState({ meetPoint: null, friendWatch: null });
    expect(applyFriendDraft({ friendIds: ['a'], meet: MEET, rows: [{ km: '1' }, { km: '3' }] }, 'R1')).toBe(false);
    expect(useAppStore.getState().meetPoint).toBeNull();
  });
});

describe('a watch from another ride', () => {
  test('joining a different ride drops the old friend alerts', () => {
    useAppStore.setState({ friendWatch: { roomId: 'OLD', friendIds: ['a'], breakpoints: KM, fired: { a: 3 }, ringing: null } });
    useAppStore.getState().setActiveRoom({ id: 'NEW', code: 'NEW', name: 'x', context: 'biker', organizer_id: 'u', settings: {} as never, myRole: 'member' });
    expect(useAppStore.getState().friendWatch).toBeNull();
  });
});
