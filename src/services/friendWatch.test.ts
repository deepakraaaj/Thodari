import { beforeEach, describe, expect, test, vi } from 'vitest';
import { checkFriends, sound, startFriendWatch, stepFriend } from './friendWatch';
import { useAppStore } from '../stores/appStore';
import type { MemberLocation } from '../types';

const B = [5000, 2000, 500];

describe('stepFriend', () => {
  test('first sighting records what is already inside, no tone', () =>
    expect(stepFriend(1500, B, undefined)).toEqual({ fired: 2, tone: null, breakpointM: null }));
  test('first breakpoint chimes once', () =>
    expect(stepFriend(4900, B, 0)).toEqual({ fired: 1, tone: 'chime1', breakpointM: 5000 }));
  test('second of three is double chime', () =>
    expect(stepFriend(1999, B, 1)).toEqual({ fired: 2, tone: 'chime2', breakpointM: 2000 }));
  test('last is the alarm', () =>
    expect(stepFriend(450, B, 2)).toEqual({ fired: 3, tone: 'alarm', breakpointM: 500 }));
  test('two breakpoints: chime then alarm', () => {
    expect(stepFriend(1900, [2000, 500], 0).tone).toBe('chime1');
    expect(stepFriend(400, [2000, 500], 1).tone).toBe('alarm');
  });
  test('skips to innermost', () =>
    expect(stepFriend(400, B, 0)).toEqual({ fired: 3, tone: 'alarm', breakpointM: 500 }));
  test('does not re-fire after leaving and re-entering', () => {
    expect(stepFriend(5100, B, 1)).toEqual({ fired: 1, tone: null, breakpointM: null });
    expect(stepFriend(4900, B, 1).tone).toBeNull();
  });
  test('exactly on the line counts as inside', () =>
    expect(stepFriend(2000, B, 1).tone).toBe('chime2'));
});

const MEET = { lat: 12.9653, lng: 80.2461, name: 'Perungudi bus stop' };
const M_PER_DEG_LAT = 111195;

function friend(id: string, name: string, metersNorth: number, accuracy = 10): MemberLocation {
  return {
    userId: id, displayName: name, avatarColor: '#000', role: 'member',
    lat: MEET.lat + metersNorth / M_PER_DEG_LAT, lng: MEET.lng,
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
    startFriendWatch(['a'], [5000, 2000, 500]);
  });

  test('startFriendWatch resets fired', () => {
    useAppStore.setState({ friendWatch: { ...useAppStore.getState().friendWatch!, fired: { a: 2 } } });
    startFriendWatch(['a'], [500, 5000]);
    const w = useAppStore.getState().friendWatch!;
    expect(w.fired).toEqual({});
    expect(w.breakpointsM).toEqual([5000, 500]);
    expect(w.ringing).toBeNull();
  });

  test('chimes and names the friend', () => {
    checkFriends([friend('a', 'Ravi', 6000)]);
    checkFriends([friend('a', 'Ravi', 4900)]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('chime1', 'Ravi is 5 km from Perungudi bus stop', 'a');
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

  test('alarm sets ringing', () => {
    checkFriends([friend('a', 'Ravi', 1000)]);
    checkFriends([friend('a', 'Ravi', 450)]);
    expect(play).toHaveBeenCalledWith('alarm', 'Ravi is 500 m from Perungudi bus stop', 'a');
    expect(useAppStore.getState().friendWatch!.ringing).toEqual({ name: 'Ravi', breakpointM: 500 });
  });
});
