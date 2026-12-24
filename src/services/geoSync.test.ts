import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Cb = (l?: unknown, e?: unknown) => void;
const native = vi.hoisted(() => {
  const f = () => vi.fn();
  return {
    addWatcher: f(), removeWatcher: f(), requestPermissions: f(), openSettings: f(),
    locationState: f(), ensureLocationOn: f(), ensureNotifications: f(), ensureBatteryExemption: f(), checkPermissions: f(),
    notifyAlert: f(), friendChime: f(), cancelNotification: f(), armWatchdog: f(), startAlarm: f(), isAlarmRinging: f(),
  };
});
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }, registerPlugin: () => native }));
const bc = vi.hoisted(() => ({
  broadcastLocation: vi.fn(), flushLeft: vi.fn(), sendLooking: vi.fn(), startLive: vi.fn(), stopLive: vi.fn(), sendNote: vi.fn(), sendPlace: vi.fn(),
  at: 0, msSinceLastSync: () => Date.now() - bc.at,
}));
vi.mock('./locationBroadcast', () => bc);
vi.mock('./announce', () => ({ announce: vi.fn() }));
const tick = vi.hoisted(() => ({ fn: () => {} }));
vi.mock('./liveSocket', () => ({ onNativeTick: (fn: () => void) => { tick.fn = fn; } }));
vi.mock('./liveLink', () => ({ isLive: () => false, isWatched: () => false, tickLive: () => {} }));
const doc = { visibilityState: 'hidden', on: new Set<() => void>(), addEventListener: (_: string, f: () => void) => doc.on.add(f), removeEventListener: (_: string, f: () => void) => doc.on.delete(f) };
vi.stubGlobal('document', doc);

const { getIsTracking, isSoloTracking, pauseTracking, resumeTracking, startTracking, stopTracking } = await import('./geoSync');
const { useAppStore } = await import('../stores/appStore');
const { getContextDefaults } = await import('../utils/contextDefaults');

const start = (roomId: string | null) => startTracking({ roomId, settings: getContextDefaults('biker'), privacy: 'full', onPositionUpdate: useAppStore.getState().setMyPosition, onSyncFired: () => {} });
let watchers: Map<string, Cb>;
const fix = (over = {}) => { for (const cb of watchers.values()) cb({ latitude: 13, longitude: 80, accuracy: 8, speed: 0, bearing: null, time: Date.now(), ...over }); };
const STOP = { lat: 13.2, lng: 80, name: 'Guindy', alertM: 1000, startM: 22000, rang: false };
/** `s` seconds with the page frozen or not: the heartbeat runs either way. A fix each second if `gps`. */
const pass = async (s: number, gps: boolean) => { for (let i = 0; i < s; i++) { await vi.advanceTimersByTimeAsync(1000); if (gps) fix(); } };
const shared = () => bc.broadcastLocation.mock.calls.map((c) => c[1]);

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  watchers = new Map();
  let n = 0;
  for (const f of Object.values(native)) f.mockReset().mockResolvedValue(undefined);
  native.addWatcher.mockImplementation(async (_o: unknown, cb: Cb) => { const id = `w${++n}`; watchers.set(id, cb); return id; });
  native.removeWatcher.mockImplementation(async ({ id }: { id: string }) => { watchers.delete(id); });
  native.requestPermissions.mockResolvedValue({ location: 'granted' });
  native.ensureLocationOn.mockResolvedValue({ granted: true });
  native.locationState.mockResolvedValue({ permission: true, on: true });
  native.ensureNotifications.mockResolvedValue({ granted: true });
  native.checkPermissions.mockResolvedValue({ notifications: 'granted' });
  bc.at = Date.now();
  bc.startLive.mockReset(); bc.stopLive.mockReset();
  bc.broadcastLocation.mockReset().mockImplementation(async () => { bc.at = Date.now(); });
  doc.visibilityState = 'hidden';
  useAppStore.setState({ destination: null, activeRoom: null, isPaused: false, pausedUntil: null, locationState: 'unknown', friendWatch: null, place: null });
});
afterEach(async () => { useAppStore.setState({ destination: null }); await stopTracking(); vi.useRealTimers(); });

describe('starting', () => {
  test('never waits for the notification and battery popups', async () => {
    native.ensureNotifications.mockReturnValue(new Promise(() => {}));
    await start('R1');
    expect(getIsTracking()).toBe(true);
  });
  test('gets every fix, in a ride and on a solo trip: silence must mean lost GPS', async () => {
    await start('R1');
    useAppStore.setState({ destination: STOP }); doc.visibilityState = 'visible';
    await start(null);
    expect(native.addWatcher.mock.calls.map((c) => c[0].distanceFilter)).toEqual([0, 0]);
  });
  test('a watcher that reports an error is started again by the heartbeat', async () => {
    await start('R1');
    watchers.get('w1')!(undefined, { code: 'NOT_AUTHORIZED' });
    expect(getIsTracking()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect([...watchers.keys()]).toEqual(['w2']);
  });
  test('nothing goes out after leaving, even while the watcher is still being removed', async () => {
    await start('R1');
    const late = watchers.get('w1')!;
    const stopping = stopTracking();
    late({ latitude: 13, longitude: 80, accuracy: 8, time: Date.now() });
    await stopping;
    expect(shared()).toEqual([]);
  });
});

describe('a ride ending with the wake-up alarm set', () => {
  test('keeps the same watcher, and shares nothing', async () => {
    useAppStore.setState({ destination: STOP });
    await start('R1'); fix(); bc.broadcastLocation.mockClear();
    await stopTracking(); // endRide
    await stopTracking(); // and the ride hook's own clean-up
    await start(null);    // the solo hook takes over
    expect(native.addWatcher).toHaveBeenCalledTimes(1);
    expect(native.removeWatcher).not.toHaveBeenCalled();
    expect(isSoloTracking()).toBe(true);
    await pass(120, true);
    expect(shared()).toEqual([]);
  });
  test('the notice stops saying "your group can see you" once the app is on screen, without a gap', async () => {
    useAppStore.setState({ destination: STOP });
    await start('R1'); await stopTracking();
    let least = 9;
    native.removeWatcher.mockImplementation(async ({ id }: { id: string }) => { watchers.delete(id); least = Math.min(least, watchers.size); });
    doc.visibilityState = 'visible'; doc.on.forEach((f) => f());
    await vi.advanceTimersByTimeAsync(0);
    expect(native.addWatcher.mock.calls[1][0].backgroundTitle).toContain('watching for your stop');
    expect([...watchers.keys()]).toEqual(['w2']);
    expect(least).toBe(1);
  });
  test('cancelling the alarm later ends it', async () => {
    useAppStore.setState({ destination: STOP });
    await start('R1'); await stopTracking();
    useAppStore.setState({ destination: null });
    await vi.advanceTimersByTimeAsync(5000);
    expect(watchers.size).toBe(0);
  });
});

describe('solo trip', () => {
  beforeEach(async () => { useAppStore.setState({ destination: STOP }); await start(null); });
  test('20 minutes standing still: no warning', async () => {
    await pass(20 * 60, true);
    expect(native.friendChime).not.toHaveBeenCalled();
  });
  test('no fixes for over 3 minutes: one warning', async () => {
    await pass(10, true); await pass(170, false);
    expect(native.friendChime).not.toHaveBeenCalled();
    await pass(400, false);
    expect(native.friendChime).toHaveBeenCalledTimes(1);
  });
  test('the native tick alone is enough', async () => {
    fix(); vi.setSystemTime(Date.now() + 200_000); tick.fn();
    expect(native.friendChime).toHaveBeenCalledTimes(1);
  });
  test('location off: known, reminded about the alarm, and it recovers', async () => {
    native.locationState.mockResolvedValue({ permission: true, on: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(useAppStore.getState().locationState).toBe('off');
    expect(native.notifyAlert.mock.calls[0][0].body).toContain('wake-up alarm');
    native.locationState.mockResolvedValue({ permission: true, on: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(useAppStore.getState().locationState).toBe('on');
  });
  test('the watchdog hears of every fix, dropped ones too, until it rings', () => {
    fix(); native.armWatchdog.mockClear();
    fix({ time: 5 }); fix({ time: Date.now() + 1000, accuracy: 900 }); fix({ time: Date.now() + 2000, latitude: 40 });
    expect(native.armWatchdog).toHaveBeenCalledTimes(3);
    useAppStore.setState({ destination: { ...STOP, rang: true } });
    fix();
    expect(native.armWatchdog).toHaveBeenCalledTimes(3);
  });
});

test('solo with location refused: starts once it is allowed', async () => {
  native.requestPermissions.mockResolvedValue({ location: 'denied' });
  native.locationState.mockResolvedValue({ permission: false, on: true });
  useAppStore.setState({ destination: STOP });
  await start(null);
  expect(getIsTracking()).toBe(false);
  native.requestPermissions.mockResolvedValue({ location: 'granted' });
  native.locationState.mockResolvedValue({ permission: true, on: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(getIsTracking()).toBe(true);
});

describe('what friends are told', () => {
  test('parked: still here. GPS lost: my old position is not sent as new', async () => {
    await start('R1');
    await pass(600, true);
    expect(shared().every((p) => p !== null)).toBe(true);
    expect(shared().length).toBeGreaterThan(2);
    await pass(200, false); bc.broadcastLocation.mockClear();
    await pass(300, false);
    expect(shared().length).toBeGreaterThan(0);
    expect(shared().every((p) => p === null)).toBe(true);
  });
  test('a GPS clock that is behind does not make every fix due, nor one ahead hold them back', async () => {
    await start('R1');
    for (let i = 0; i < 30; i++) { await vi.advanceTimersByTimeAsync(1000); fix({ time: Date.now() - 600_000 }); }
    expect(shared().length).toBe(1);
  });
});

describe('pause', () => {
  test('ends on time with the timers frozen', async () => {
    await start('R1'); pauseTracking(300_000);
    fix(); expect(shared()).toEqual([]);
    vi.setSystemTime(Date.now() + 301_000); tick.fn();
    expect(useAppStore.getState()).toMatchObject({ isPaused: false, pausedUntil: null });
    fix(); expect(shared().pop()).not.toBeNull();
  });
  test('survives a restart', async () => {
    useAppStore.setState({ pausedUntil: Date.now() + 60_000 });
    await start('R1'); fix();
    expect(useAppStore.getState().isPaused).toBe(true);
    expect(shared()).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(useAppStore.getState().isPaused).toBe(false);
  });
  test('pause, resume, pause: the second one gets its full time', async () => {
    await start('R1');
    pauseTracking(300_000); await vi.advanceTimersByTimeAsync(200_000); resumeTracking();
    pauseTracking(300_000); await vi.advanceTimersByTimeAsync(200_000);
    expect(useAppStore.getState().isPaused).toBe(true);
  });
});
