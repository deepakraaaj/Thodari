import { describe, expect, test } from 'vitest';
import { stepFriend } from './friendWatch';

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
