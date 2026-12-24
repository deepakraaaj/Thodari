import { beforeEach, describe, expect, test, vi } from 'vitest';
import { alertText, applyFriendDraft, checkFriends, fenceOf, reachedList, ringsOf, spokenText, MAX_STOPS, rowsToBreakpoints, setRowDistance, sound, startFriendWatch, stepFriend, STOPS, toneFor, type Breakpoint } from './friendWatch';
import * as arrival from './arrival';
import { sortStops } from './roadRoute';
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

describe('a pinned stop\'s own fence', () => {
  const bps = (m: number): Breakpoint[] => [{ m, at: GUINDY }, { m: 500 }];
  test('300 m unless it is set, also for watches saved before', () => {
    expect([fenceOf({ m: 0 }), fenceOf({ m: '' }), fenceOf({} as never), fenceOf({ m: 100 }), fenceOf({ m: '1500' }), fenceOf({ m: 20 }), fenceOf({ m: 9000 })])
      .toEqual([300, 300, 300, 100, 1500, 100, 2000]);
    expect(reachedList(north(8290), MEET, bps(0))[0]).toBe(true);
    expect(reachedList(north(8310), MEET, bps(0))[0]).toBe(false);
  });
  test('custom sizes', () => {
    expect(reachedList(north(8110), MEET, bps(100))[0]).toBe(false);
    expect(reachedList(north(8090), MEET, bps(100))[0]).toBe(true);
    expect(reachedList(north(9490), MEET, bps(1500))[0]).toBe(true);
  });
  test('a pinned row keeps its size, which is not a distance to anyone', () => {
    expect(rowsToBreakpoints([{ m: '3000' }, { m: '1500', at: GUINDY }, { m: '2000' }])).toEqual([{ m: 3000 }, { m: 1500, at: GUINDY }, { m: 2000 }]);
    const rows = [{ m: '5000' }, { m: '100', at: GUINDY }, { m: '500' }];
    expect(setRowDistance(rows, 2, 3000)).toEqual([{ m: '5000' }, { m: '100', at: GUINDY }, { m: '3000' }]);
  });
  test('a big fence says near, not reached', () => {
    expect(alertText('Ravi', { m: 300, at: GUINDY }, null)).toBe('Ravi reached Guindy');
    expect(alertText('Ravi', { m: 1500, at: GUINDY }, null)).toBe('Ravi is near Guindy');
    expect(spokenText('Ravi', { m: 1500, at: GUINDY }, null)).toBe('Ravi is near Guindy');
    const watch = (m: number) => ({ roomId: 'R1', friendIds: ['a'], breakpoints: [{ m, at: GUINDY }], fired: {}, ringing: null });
    expect(ringsOf(watch(0), null).a).toEqual({ m: 0, from: 'Guindy' });
    expect(ringsOf(watch(1500), null).a).toEqual({ m: 1500, from: 'Guindy' });
  });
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
    expect(play).toHaveBeenCalledWith('chime1', 'Ravi is 5000 m from Perungudi bus stop', 'a', 'Ravi is 5000 metres from Perungudi bus stop');
  });

  test('a pinned place says where they reached', () => {
    startFriendWatch(['a'], [{ m: 0, at: GUINDY }, { m: 2000 }, { m: 500 }]);
    checkFriends([friend('a', 'Ravi', 9000)]);
    checkFriends([friend('a', 'Ravi', 8100)]);
    expect(play).toHaveBeenCalledWith('chime1', 'Ravi reached Guindy', 'a', 'Ravi reached Guindy');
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

  test('nothing rings just because my own position arrives', () => {
    useAppStore.setState({ meetPoint: null, myPosition: null });
    checkFriends([friend('a', 'Ravi', 400)]);
    useAppStore.setState({ myPosition: { ...north(0), accuracy: 10, speed: null, heading: null, timestamp: 0 } });
    checkFriends([friend('a', 'Ravi', 390)]);
    expect(play).not.toHaveBeenCalled();
    expect(useAppStore.getState().friendWatch!.fired).toEqual({ a: 3 });
  });

  test('where someone was before they went quiet neither rings nor counts as passed', () => {
    checkFriends([{ ...friend('a', 'Ravi', 400), status: 'offline' }]);
    checkFriends([{ ...friend('a', 'Ravi', 400), timestamp: Date.now() - 10 * 60_000 }]);
    expect(useAppStore.getState().friendWatch!.fired).toEqual({ a: 0 });
    checkFriends([friend('a', 'Ravi', 6000)]);
    checkFriends([{ ...friend('a', 'Ravi', 400), status: 'offline' }]);
    expect(play).not.toHaveBeenCalled();
    checkFriends([friend('a', 'Ravi', 4900)]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test('no signal when the alerts started, then already close: rings', () => {
    checkFriends([{ ...friend('a', 'Ravi', 6000), timestamp: Date.now() - 10 * 60_000 }]);
    checkFriends([friend('a', 'Ravi', 400)]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][0]).toBe('alarm');
  });

  test('my GPS turning rough while I wait does not silence the alarm', () => {
    const mine = (accuracy: number) => ({ ...north(0), accuracy, speed: null, heading: null, timestamp: 0 });
    useAppStore.setState({ meetPoint: null, myPosition: mine(10) });
    checkFriends([friend('a', 'Ravi', 8000)]);
    useAppStore.setState({ myPosition: mine(400) });
    checkFriends([friend('a', 'Ravi', 50)]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][0]).toBe('alarm');
  });

  test('a rough fix of mine does not make a friend look close', () => {
    const mine = (accuracy: number) => ({ ...north(0), accuracy, speed: null, heading: null, timestamp: 0 });
    useAppStore.setState({ meetPoint: null, myPosition: mine(10) });
    checkFriends([friend('a', 'Ravi', 6000)]);
    useAppStore.setState({ myPosition: { ...mine(3000), ...north(5900) } });
    checkFriends([friend('a', 'Ravi', 6000)]);
    expect(play).not.toHaveBeenCalled();
  });

  test('alarm sets ringing with the alert text', () => {
    checkFriends([friend('a', 'Ravi', 1000)]);
    checkFriends([friend('a', 'Ravi', 450)]);
    expect(play).toHaveBeenCalledWith('alarm', 'Ravi is 500 m from Perungudi bus stop', 'a', 'Ravi is 500 metres from Perungudi bus stop');
    expect(useAppStore.getState().friendWatch!.ringing).toEqual({ name: 'Ravi', text: 'Ravi is 500 m from Perungudi bus stop' });
  });
});

test('the alarm title says who and how far, not just Kelambu', () => {
  vi.restoreAllMocks();
  const start = vi.spyOn(arrival, 'startAlarm').mockImplementation(() => {});
  sound.play('alarm', 'Ravi is 1000 m from you', 'a', 'Ravi is 1000 metres away');
  expect(start).toHaveBeenCalledWith('Ravi is 1000 m from you', 'Kelambu! Time to leave', 'Leaving now', 'kelambu', 'Ravi is 1000 metres away');
});

describe('rowsToBreakpoints', () => {
  test('typed metres become breakpoints, pinned rows keep their place', () =>
    expect(rowsToBreakpoints([{ m: '', at: GUINDY }, { m: '2000' }, { m: '500' }]))
      .toEqual([{ m: 0, at: GUINDY }, { m: 2000 }, { m: 500 }]));
  test('distances must shrink in route order', () =>
    expect(rowsToBreakpoints([{ m: '2000' }, { m: '5000' }])).toBeNull());
  test('no rows at all is not a watch', () => expect(rowsToBreakpoints([])).toBeNull());
  test('an empty or out-of-range distance is invalid', () => {
    expect(rowsToBreakpoints([{ m: '' }, { m: '1000' }])).toBeNull();
    expect(rowsToBreakpoints([{ m: '50' }, { m: '10' }])).toBeNull();
  });
});

describe('setting distances', () => {
  const rows = [{ m: '5000' }, { m: '2000' }, { m: '500' }];
  const ms = (r: { m: string }[]) => r.map((x) => x.m);
  test('moving one leaves the others alone when the order holds', () =>
    expect(ms(setRowDistance(rows, 1, 1000))).toEqual(['5000', '1000', '500']));
  test('going past a neighbour pushes it along', () => {
    expect(ms(setRowDistance(rows, 2, 5000))).toEqual(['10000', '7500', '5000']);
    expect(ms(setRowDistance(rows, 0, 500))).toEqual(['500', '400', '300']);
  });
  test('any circle dragged to any size gives alerts that can start', () => {
    for (const start of [rows, [rows[0], rows[2]], [{ m: '800' }, { m: '', at: GUINDY }, { m: '150' }], [{ m: '100000' }, { m: '99000' }, { m: '100' }]])
      for (let i = 0; i < start.length; i++)
        for (const m of [0, 50, ...STOPS, 550, 6150, 99950, 250000]) expect(rowsToBreakpoints(setRowDistance(start, i, m))).not.toBeNull();
  });
  test('the most stops allowed still give alerts that can start', () => {
    const many = Array.from({ length: MAX_STOPS }, (_, i) => ({ m: String((MAX_STOPS - i) * 100) }));
    for (const start of [many, many.map((r, i) => (i % 3 === 1 ? { m: '', at: GUINDY } : r))])
      for (let i = 0; i < start.length; i++) {
        for (const m of STOPS) expect(rowsToBreakpoints(setRowDistance(start, i, m))).not.toBeNull();
      }
  });
});

describe('applyFriendDraft', () => {
  test('sets the meeting point and restarts progress for this ride', () => {
    useAppStore.setState({ meetPoint: null, friendWatch: { roomId: 'R1', friendIds: ['a'], breakpoints: KM, fired: { a: 3 }, ringing: null } });
    expect(applyFriendDraft({ friendIds: ['a'], meet: MEET, rows: [{ m: '5000' }, { m: '500' }] }, 'R1')).toBe(true);
    const { meetPoint, friendWatch } = useAppStore.getState();
    expect(meetPoint).toEqual(MEET);
    expect(friendWatch).toEqual({ roomId: 'R1', friendIds: ['a'], breakpoints: [{ m: 5000 }, { m: 500 }], fired: {}, ringing: null });
  });
  test('the road line goes with the watch', () => {
    const line = [north(5000), north(0)];
    applyFriendDraft({ friendIds: ['a'], meet: MEET, rows: [{ m: '500' }], line }, 'R1');
    expect(useAppStore.getState().friendWatch!.line).toEqual(line);
  });
  test('an invalid draft changes nothing', () => {
    useAppStore.setState({ meetPoint: null, friendWatch: null });
    expect(applyFriendDraft({ friendIds: ['a'], meet: MEET, rows: [{ m: '1000' }, { m: '3000' }] }, 'R1')).toBe(false);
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

describe('Karapakkam to SRP Tools with stops on the way', () => {
  const HOME = { lat: 12.91775, lng: 80.23066 };
  const BSR = { lat: 12.94978, lng: 80.24049, name: 'BSR Mall' };
  const WTC = { lat: 12.96181, lng: 80.24467, name: 'WTC' };
  const SRP = { lat: 12.97914, lng: 80.25259, name: 'SRP Tools' };
  const PTC = { lat: 12.93, lng: 80.2315, name: 'PTC' };
  const PERUNGUDI = { lat: 12.9697, lng: 80.2491, name: 'Perungudi' };

  let play: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    play = vi.spyOn(sound, 'play').mockImplementation(() => {});
    useAppStore.setState({ friendWatch: null, myPosition: null });
  });

  /** The trip along the real road's stops, a fix about every 100 m, from the `from`th part on. */
  const drive = (from = 0) => {
    const road = [HOME, PTC, BSR, WTC, PERUNGUDI, SRP];
    for (let i = from; i < road.length - 1; i++)
      for (let k = 0; k <= 40; k++) {
        const at = (key: 'lat' | 'lng') => road[i][key] + ((road[i + 1][key] - road[i][key]) * k) / 40;
        checkFriends([{ ...friend('a', 'Ravi', 0), lat: at('lat'), lng: at('lng') }]);
      }
  };
  const start = (added: typeof BSR[]) => applyFriendDraft({
    friendIds: ['a'], meet: SRP,
    rows: [...sortStops(HOME, added, SRP).map((at) => ({ m: '', at })), { m: '500' }],
  }, 'R1');
  const rung = () => play.mock.calls.map((c: unknown[]) => [c[0], c[1]]);

  test('stops added out of order each ring in turn, then the alarm', () => {
    expect(start([WTC, BSR])).toBe(true);
    drive();
    expect(rung()).toEqual([
      ['chime1', 'Ravi reached BSR Mall'],
      ['chime2', 'Ravi reached WTC'],
      ['alarm', 'Ravi is 500 m from SRP Tools'],
    ]);
  });
  test('five alerts all ring, only the last is the alarm', () => {
    start([PERUNGUDI, WTC, PTC, BSR]);
    drive();
    expect(rung().map((r: unknown[]) => r[0])).toEqual(['chime1', 'chime2', 'chime2', 'chime2', 'alarm']);
    expect(rung().map((r: unknown[]) => r[1]).slice(0, 4)).toEqual(['PTC', 'BSR Mall', 'WTC', 'Perungudi'].map((n) => `Ravi reached ${n}`));
  });
  test('stops already passed when alerts start stay silent', () => {
    start([WTC, BSR]);
    drive(3);
    expect(rung()).toEqual([['alarm', 'Ravi is 500 m from SRP Tools']]);
  });
  const startSized = (a: string, b: string) => applyFriendDraft({
    friendIds: ['a'], meet: SRP, rows: [{ m: a, at: BSR }, { m: b, at: WTC }, { m: '500' }],
  }, 'R1');
  test.each([['1000', '1000'], ['300', '2000'], ['2000', '2000']])('overlapping fences (%s m, %s m) ring in travel order', (a, b) => {
    startSized(a, b);
    drive();
    expect(rung().map((r: unknown[]) => String(r[1]).replace(/reached|is near/, '>'))).toEqual(['Ravi > BSR Mall', 'Ravi > WTC', 'Ravi is 500 m from SRP Tools']);
  });
  test('a stop they drive past from far away does not hold up the next one', () => {
    startSized('100', '300');
    for (let k = 0; k <= 40; k++) checkFriends([{ ...friend('a', 'Ravi', 0), lat: 12.93 + (WTC.lat - 12.93) * k / 40, lng: WTC.lng + 0.01 * (1 - k / 40) }]);
    expect(rung()).toEqual([['chime2', 'Ravi reached WTC']]);
  });
  test('one alert alone is the alarm', () => expect(toneFor(0, 1)).toBe('alarm'));
});
