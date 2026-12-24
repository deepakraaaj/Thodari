import { beforeEach, describe, expect, test, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { get } }));

import { roadAhead, roadRoute, searchPlaces, sortStops } from './roadRoute';

const HOME = { lat: 12.91775, lng: 80.23066 };
const BSR = { lat: 12.94978, lng: 80.24049, name: 'BSR Mall' };
const WTC = { lat: 12.96181, lng: 80.24467, name: 'WTC' };
const SRP = { lat: 12.97914, lng: 80.25259, name: 'SRP Tools' };

const ok = (data: unknown) => ({ status: 200, data });
const feature = (properties: object, coordinates: unknown = [80.2404935, 12.9497795]) =>
  ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
const MALL = feature({ name: 'BSR Mall', street: 'Rajiv Gandhi Salai', district: 'Thoraipakkam', county: 'Sholinganallur', state: 'Tamil Nadu' });

beforeEach(() => get.mockReset());

describe('searchPlaces', () => {
  test('gives the name, area and position; the same place once', async () => {
    get.mockResolvedValue(ok({ features: [MALL, MALL] }));
    expect(await searchPlaces('BSR Mall', HOME)).toEqual([
      { name: 'BSR Mall', area: 'Rajiv Gandhi Salai, Thoraipakkam', lat: 12.9497795, lng: 80.2404935 },
    ]);
    expect(get.mock.calls[0][0].params).toMatchObject({ q: 'BSR Mall', lat: '12.91775', lon: '80.23066' });
  });
  test('looks further away only when nothing is near, and [] means nothing found', async () => {
    get.mockResolvedValue(ok({ features: [] }));
    expect(await searchPlaces('nowhere', HOME)).toEqual([]);
    expect(get).toHaveBeenCalledTimes(2);
  });
  test('at most 6, and the same search is not sent again', async () => {
    get.mockResolvedValue(ok({ features: Array.from({ length: 10 }, (_, i) => feature({ name: `Shop ${i}` })) }));
    expect(await searchPlaces('shop', null)).toHaveLength(6);
    await searchPlaces(' Shop ', null);
    expect(get).toHaveBeenCalledTimes(1);
  });
  test('WTC is searched by its long name', async () => {
    get.mockResolvedValue(ok({ features: [MALL] }));
    await searchPlaces('wtc', HOME);
    expect(get.mock.calls[0][0].params.q).toBe('World Trade Center');
  });
  test('nothing typed asks nobody', async () => {
    expect(await searchPlaces('  ', HOME)).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });
  test('throws when offline, refused or unreadable, and tries again next time', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    await expect(searchPlaces('mall', HOME)).rejects.toThrow();
    get.mockResolvedValueOnce({ status: 429, data: '' });
    await expect(searchPlaces('mall', HOME)).rejects.toThrow();
    get.mockResolvedValueOnce(ok('<html>'));
    await expect(searchPlaces('mall', HOME)).rejects.toThrow();
    get.mockResolvedValueOnce(ok({ features: [MALL] }));
    expect(await searchPlaces('mall', HOME)).toHaveLength(1);
  });
  test('skips results without a name or position', async () => {
    get.mockResolvedValue(ok({ features: [feature({}), feature({ name: 'x' }, null), {}, MALL] }));
    expect(await searchPlaces('broken', HOME)).toHaveLength(1);
  });
});

describe('roadRoute', () => {
  const answer = (coordinates: unknown) => ok({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates } }] });

  test('goes through the points in order, asked once', async () => {
    get.mockResolvedValue(answer([[80.230631, 12.91739], [80.24, 12.95], [80.252646, 12.979129]]));
    const line = await roadRoute([HOME, BSR, SRP]);
    expect(line![0]).toEqual({ lat: 12.91739, lng: 80.230631 });
    expect(line).toHaveLength(3);
    expect(get.mock.calls[0][0].url).toContain('/80.23066,12.91775;80.24049,12.94978;80.25259,12.97914');
    await roadRoute([HOME, BSR, SRP]);
    expect(get).toHaveBeenCalledTimes(1);
  });
  test('a long road is cut to 300 points and keeps its ends', async () => {
    const road = Array.from({ length: 5000 }, (_, i) => [80 + i * 0.0005, 13 + Math.sin(i / 20) * 0.01]);
    get.mockResolvedValue(answer(road));
    const line = (await roadRoute([HOME, WTC]))!;
    expect(line.length).toBeLessThanOrEqual(300);
    expect(line.length).toBeGreaterThan(50);
    expect([line[0].lng, line[line.length - 1].lng]).toEqual([road[0][0], road[4999][0]]);
  });
  test('null when offline, refused, malformed or without a road; asks again next time', async () => {
    const trip = [HOME, BSR, WTC, SRP];
    get.mockRejectedValueOnce(new Error('offline'));
    expect(await roadRoute(trip)).toBeNull();
    for (const bad of [{ status: 429, data: '' }, ok('<html>'), ok({ code: 'NoRoute' }), ok({ code: 'Ok', routes: [] }), answer([[80, null], ['x', 12]]), answer([])]) {
      get.mockResolvedValueOnce(bad);
      expect(await roadRoute(trip)).toBeNull();
    }
    get.mockResolvedValueOnce(answer([[80.23, 12.91], [80.25, 12.97]]));
    expect(await roadRoute(trip)).toHaveLength(2);
  });
  test('needs two points', async () => {
    expect(await roadRoute([HOME])).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('sortStops', () => {
  test('none or one', () => {
    expect(sortStops(HOME, [], SRP)).toEqual([]);
    expect(sortStops(HOME, [BSR], SRP)).toEqual([BSR]);
  });
  test('stops added out of order come out in travel order, the input untouched', () => {
    const added = [WTC, BSR];
    expect(sortStops(HOME, added, SRP)).toEqual([BSR, WTC]);
    expect(sortStops(SRP, added, HOME)).toEqual([WTC, BSR]);
    expect(added).toEqual([WTC, BSR]);
  });
  test('a detour off the direct line keeps its place between its neighbours', () => {
    const start = { lat: 0, lng: 0 };
    const end = { lat: 0, lng: 0.1 };
    const a = { lat: 0, lng: 0.02 };
    const detour = { lat: 0.05, lng: 0.05 };
    const b = { lat: 0, lng: 0.08 };
    expect(sortStops(start, [b, detour, a], end)).toEqual([a, detour, b]);
  });
  test('a stop past the end or behind the start still sorts', () => {
    const at = (lng: number) => ({ lat: 0, lng });
    expect(sortStops(at(0), [at(0.12), at(0.05), at(-0.01)], at(0.1))).toEqual([at(-0.01), at(0.05), at(0.12)]);
  });
  test('stops at the same spot keep the order given', () => {
    const [x, y] = [{ ...BSR, name: 'x' }, { ...BSR, name: 'y' }];
    expect(sortStops(HOME, [WTC, x, y], SRP).map((s) => s.name)).toEqual(['x', 'y', 'WTC']);
  });
  test('8 and 15 stops', () => {
    for (const n of [8, 15]) {
      const stops = Array.from({ length: n }, (_, i) => ({ lat: 12.92 + i * 0.003, lng: 80.231 + i * 0.001 }));
      const mixed = stops.map((_, i) => stops[(i * 7) % n]);
      expect(sortStops(HOME, mixed, SRP)).toEqual(stops);
    }
  });
});

describe('roadAhead', () => {
  // North, then east: about 1.1 km each
  const road = [{ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }, { lat: 0.01, lng: 0.01 }];
  test('the part already driven is gone', () => {
    const { line, off } = roadAhead(road, { lat: 0.004, lng: 0.0001 });
    expect(line).toEqual([{ lat: 0.004, lng: 0 }, road[1], road[2]]);
    expect(off).toBeCloseTo(11, 0);
  });
  test('past the bend, and at the end', () => {
    expect(roadAhead(road, { lat: 0.01, lng: 0.005 }).line).toEqual([{ lat: 0.01, lng: 0.005 }, road[2]]);
    expect(roadAhead(road, road[2])).toEqual({ line: [road[2], road[2]], off: 0 });
  });
  test('says how far they are from the road', () => {
    expect(roadAhead(road, { lat: 0.005, lng: -0.01 }).off).toBeCloseTo(1112, -1);
  });
});
