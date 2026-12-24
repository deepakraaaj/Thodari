import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const native = vi.hoisted(() => ({ startAlarm: vi.fn(), isAlarmRinging: vi.fn(), friendChime: vi.fn(), cancelNotification: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => native,
}));
vi.stubGlobal('document', { visibilityState: 'hidden' });
const { checkArrival, checkLost, isGuarded, resetArrival } = await import('./arrival');
const { filterFix, newFilterState } = await import('../utils/locationFilter');
const { useAppStore } = await import('../stores/appStore');

/** `m` metres south of the stop. */
const at = (m: number, accuracy: number | null = 10, east = 0) =>
  ({ lat: 13 - m / 111195, lng: 80 + east / 108345, accuracy, speed: 11, heading: null, timestamp: 0 });
const set = (over = {}) => useAppStore.setState({ destination: { lat: 13, lng: 80, name: 'Guindy', alertM: 1000, startM: null, rang: false, ...over }, locationState: 'on' });
const dest = () => useAppStore.getState().destination;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  for (const f of Object.values(native)) f.mockReset().mockResolvedValue(undefined);
  native.isAlarmRinging.mockResolvedValue({ ringing: true });
  useAppStore.setState({ destination: null });
  resetArrival();
  native.cancelNotification.mockClear();
  set();
});
afterEach(() => { vi.useRealTimers(); });

test('rings once on entering the circle', () => {
  checkArrival(at(3000)); checkArrival(at(1100));
  expect(dest()!.rang).toBe(false);
  checkArrival(at(990)); checkArrival(at(900));
  expect(dest()!.rang).toBe(true);
  expect(native.startAlarm).toHaveBeenCalledTimes(1);
});

test.each([60, 80, 100, 300])('a bus with good GPS for a minute, then only %i m fixes, rings before the stop', (accuracy) => {
  const filter = newFilterState();
  let rangAt: number | null = null;
  for (let s = 0; s * 11 <= 6000 && rangAt === null; s++) {
    const left = 6000 - s * 11;
    const pos = filterFix(filter, { ...at(left, s <= 60 ? 8 : accuracy), timestamp: s * 1000 });
    if (pos) checkArrival(pos);
    if (dest()!.rang) rangAt = left;
  }
  expect(rangAt).toBeGreaterThan(800);
});

describe('tunnel', () => {
  test('coming out beyond the circle rings', () => {
    checkArrival(at(3000)); checkArrival(at(1500)); checkArrival(at(-1600));
    expect(dest()!.rang).toBe(true);
    checkArrival(at(-1700));
    expect(native.startAlarm).toHaveBeenCalledTimes(1);
  });
  test('a road that passes outside the circle does not', () => {
    checkArrival(at(3000, 10, 1200)); checkArrival(at(1500, 10, 1200)); checkArrival(at(-1600, 10, 1200));
    expect(dest()!.rang).toBe(false);
  });
  test('where I was before setting this stop does not count', () => {
    checkArrival(at(1500));
    useAppStore.setState({ destination: null }); checkArrival(at(1400));
    set({ startM: 1600 }); checkArrival(at(-1600));
    expect(dest()!.rang).toBe(false);
  });
});

describe('the start of the trip', () => {
  test('a rough fix does not decide where it started', () => {
    checkArrival(at(400, 900));
    expect(dest()!.startM).toBeNull();
    checkArrival(at(900, 300)); // could be outside
    expect(dest()!.startM).toBeNull();
    checkArrival(at(5000));
    expect(Math.round(dest()!.startM!)).toBe(5000);
  });
  test('starting inside stays quiet, and wakes me once I have left and come back', () => {
    checkArrival(at(500)); checkArrival(at(300)); checkArrival(at(1020)); checkArrival(at(990));
    expect(dest()!.rang).toBe(false);
    checkArrival(at(1300)); checkArrival(at(950));
    expect(dest()!.rang).toBe(true);
  });
});

describe('after it rang', () => {
  beforeEach(() => { checkArrival(at(3000)); checkArrival(at(900)); });
  test('stopped from the notification: the trip ends, so GPS does too', async () => {
    native.isAlarmRinging.mockResolvedValue({ ringing: false });
    checkArrival(at(890)); await vi.advanceTimersByTimeAsync(0);
    expect(dest()).not.toBeNull(); // the sound may only just be starting
    await vi.advanceTimersByTimeAsync(6000);
    checkArrival(at(800)); await vi.advanceTimersByTimeAsync(0);
    expect(dest()).toBeNull();
  });
  test('still ringing: nothing changes', async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    checkArrival(at(500)); await vi.advanceTimersByTimeAsync(0);
    expect(dest()!.rang).toBe(true);
  });
});

describe("can't find me", () => {
  const wait = (min: number) => { vi.advanceTimersByTime(min * 60_000); checkLost(); };
  test('warns once per outage', () => {
    checkArrival(at(3000)); wait(2);
    expect(native.friendChime).not.toHaveBeenCalled();
    wait(2); wait(5);
    expect(native.friendChime).toHaveBeenCalledTimes(1);
    expect(native.friendChime.mock.calls[0][0]).toMatchObject({ id: 7308, title: "Can't find you", body: 'The alarm may not ring.', speech: "Can't find you. The alarm may not ring." });
    checkArrival(at(2500));
    expect(native.cancelNotification).toHaveBeenCalledTimes(1);
    wait(4);
    expect(native.friendChime).toHaveBeenCalledTimes(2);
  });
  test('a fix too rough for the alarm is not finding me', () => {
    checkArrival(at(3000)); wait(2); checkArrival(at(2500, 900)); wait(2);
    expect(native.friendChime).toHaveBeenCalledTimes(1);
  });
  test('location off has its own reminder, and gets its time again once on', () => {
    useAppStore.setState({ locationState: 'off' }); wait(10);
    useAppStore.setState({ locationState: 'on' }); wait(1);
    expect(native.friendChime).not.toHaveBeenCalled();
  });
  test('no alarm set, or it already rang: nothing to say', () => {
    set({ rang: true }); wait(10);
    useAppStore.setState({ destination: null }); wait(10);
    expect(native.friendChime).not.toHaveBeenCalled();
  });
});

describe('the watchdog', () => {
  test('guards a stop that can still ring', () => {
    const d = dest()!;
    expect(isGuarded(null)).toBe(false);
    expect(isGuarded(d)).toBe(true); // no fix yet
    expect(isGuarded({ ...d, startM: 5000 })).toBe(true);
    expect(isGuarded({ ...d, startM: 500 })).toBe(false);
    expect(isGuarded({ ...d, startM: 5000, rang: true })).toBe(false);
  });
});
