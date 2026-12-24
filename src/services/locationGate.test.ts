import { expect, test } from 'vitest';
import { reminderDue } from './locationGate';

test('reminds at once, then every 2 minutes, 3 times at most', () => {
  const MIN = 60_000;
  expect(reminderDue(0, 0, 0)).toBe(true);
  expect(reminderDue(1, 0, MIN)).toBe(false);
  expect(reminderDue(1, 0, 2 * MIN)).toBe(true);
  expect(reminderDue(2, 2 * MIN, 4 * MIN)).toBe(true);
  expect(reminderDue(3, 4 * MIN, 60 * MIN)).toBe(false);
});
