import { describe, expect, test } from 'vitest';
import { alertsPending, livePositionDue, syncIntervalMs } from './syncPace';

const base = { thresholdSeconds: 60, relaxed: false, visible: false, awaitingFriend: false };

describe('syncIntervalMs', () => {
  test('locked with nothing to watch keeps the battery-friendly pace', () => {
    expect(syncIntervalMs(base)).toBe(60_000);
    expect(syncIntervalMs({ ...base, relaxed: true })).toBe(120_000);
  });
  test('on screen is near-live', () =>
    expect(syncIntervalMs({ ...base, relaxed: true, visible: true })).toBe(10_000));
  test('locked but waiting for a friend alert is near-live too', () =>
    expect(syncIntervalMs({ ...base, relaxed: true, awaitingFriend: true })).toBe(10_000));
});

describe('alertsPending', () => {
  const watch = { roomId: 'R', friendIds: ['a', 'b'], breakpoints: [{ m: 2000 }, { m: 500 }], ringing: null };
  test('no watch', () => expect(alertsPending(null)).toBe(false));
  test('friends not seen yet, or with alerts left', () => {
    expect(alertsPending({ ...watch, fired: {} })).toBe(true);
    expect(alertsPending({ ...watch, fired: { a: 2, b: 1 } })).toBe(true);
  });
  test('everyone has arrived', () => expect(alertsPending({ ...watch, fired: { a: 2, b: 2 } })).toBe(false));
});

describe('livePositionDue', () => {
  const p = { movedM: 0, sinceMs: 5000, watched: true, thresholdMeters: 50, idleMs: 60_000 };
  test('someone is looking: small steps, at most every 3 s', () => {
    expect(livePositionDue({ ...p, movedM: 12 })).toBe(true);
    expect(livePositionDue({ ...p, movedM: 12, sinceMs: 2000 })).toBe(false);
  });
  test('nobody is looking: bigger steps, at most every 10 s, to save battery', () => {
    expect(livePositionDue({ ...p, watched: false, movedM: 12 })).toBe(false);
    expect(livePositionDue({ ...p, watched: false, movedM: 80 })).toBe(false);
    expect(livePositionDue({ ...p, watched: false, movedM: 80, sinceMs: 10_000 })).toBe(true);
  });
  test('standing still sends only an occasional "still here"', () => {
    expect(livePositionDue({ ...p, sinceMs: 59_000 })).toBe(false);
    expect(livePositionDue({ ...p, sinceMs: 60_000 })).toBe(true);
  });
});
