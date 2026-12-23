import { expect, test } from 'vitest';
import { glideMs, pointAt } from './glide';

const a = { lat: 10, lng: 80 }, b = { lat: 10.01, lng: 80.02 };

test('moves steadily from one point to the next', () => {
  expect(pointAt(a, b, 0)).toEqual(a);
  expect(pointAt(a, b, 0.5).lat).toBeCloseTo(10.005);
  expect(pointAt(a, b, 0.5).lng).toBeCloseTo(80.01);
  expect(pointAt(a, b, 2)).toEqual(b);
});
test('takes as long as the gap between updates, so motion never stops and starts', () =>
  expect(glideMs(4000, 60)).toBe(4000));
test('a long silence does not turn into a slow crawl', () => expect(glideMs(90_000, 200)).toBe(11_000));
test('a jump too fast to be travel is not animated', () => expect(glideMs(2000, 5000)).toBe(0));
