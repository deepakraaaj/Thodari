import { expect, test } from 'vitest';
import { filterFix, newFilterState } from './locationFilter';
import { haversineMeters } from './math';

const fix = (m: number, accuracy: number, s: number, speed = 11) =>
  ({ lat: 13 + m / 111195, lng: 80, accuracy, speed, heading: null, timestamp: s * 1000 });
const off = (a: { lat: number; lng: number }, m: number) => haversineMeters(a.lat, a.lng, 13 + m / 111195, 80);

test('a poor fix accepted after a minute counts as where I am, and says how poor it is', () => {
  const state = newFilterState();
  for (let s = 0; s <= 60; s++) filterFix(state, fix(11 * s, 8, s));
  for (let s = 61; s < 120; s++) expect(filterFix(state, fix(11 * s, 300, s))).toBeNull();
  const got = filterFix(state, fix(1320, 300, 120))!;
  expect(got.accuracy).toBe(300);
  expect(off(got, 1320)).toBeLessThan(1);
});

test('with only poor fixes they keep coming, not once a minute', () => {
  const state = newFilterState();
  filterFix(state, fix(0, 100, 0));
  expect(filterFix(state, fix(55, 100, 5))).toBeNull();
  expect(filterFix(state, fix(110, 100, 10))).not.toBeNull();
});

test('a good fix replaces a rough first one, however far off that was', () => {
  const state = newFilterState();
  filterFix(state, fix(9000, 2000, 0));
  const got = filterFix(state, fix(0, 10, 2))!;
  expect(off(got, 0)).toBeLessThan(1);
  expect(got.accuracy).toBe(10);
});

test('an impossible jump between good fixes is still dropped', () => {
  const state = newFilterState();
  filterFix(state, fix(0, 10, 0));
  expect(filterFix(state, fix(5000, 10, 2))).toBeNull();
});
