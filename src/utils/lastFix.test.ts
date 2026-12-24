import { expect, test } from 'vitest';
import { lastFix } from './lastFix';

test('says how old the position is, once it is old', () => {
  const min = 60_000;
  expect(lastFix(0, 1.9 * min)).toBe(null);
  expect(lastFix(5 * min, 0)).toBe(null); // GPS clock ahead of the phone's
  expect(lastFix(0, 5.5 * min)).toBe('Last fix 5 min ago');
  expect(lastFix(0, 130 * min)).toBe('Last fix 2 h ago');
});
