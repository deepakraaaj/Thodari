import { expect, test } from 'vitest';
import { stepSeparation } from './separation';

const ride = (o: Record<string, string>) => Object.entries(o).map(([userId, status]) => ({ userId, status })) as never;
const ids = (m: { userId: string }[]) => m.map((x) => x.userId);

test('each person is announced once', () => {
  const a = stepSeparation(new Set(), ride({ ravi: 'separated', anu: 'together' }));
  expect(ids(a.newly)).toEqual(['ravi']);
  const b = stepSeparation(a.announced, ride({ ravi: 'separated', anu: 'separated' }));
  expect(ids(b.newly)).toEqual(['anu']);
  expect(stepSeparation(b.announced, ride({ ravi: 'separated', anu: 'separated' })).newly).toEqual([]);
});

test('losing signal is not coming back', () => {
  const lost = stepSeparation(new Set(['ravi']), ride({ ravi: 'offline', anu: 'together' }));
  expect(lost.allClear).toBe(false);
  expect(stepSeparation(lost.announced, ride({ ravi: 'separated' })).newly).toEqual([]);
  expect(stepSeparation(lost.announced, ride({ ravi: 'together' })).allClear).toBe(true);
});

test('leaving the ride is not coming back', () => {
  const s = stepSeparation(new Set(['ravi', 'anu']), ride({ anu: 'together' }));
  expect(s.allClear).toBe(false);
  expect(s.announced.size).toBe(0);
});

test('all clear needs everyone', () => {
  expect(stepSeparation(new Set(['ravi', 'anu']), ride({ ravi: 'slow', anu: 'separated' })).allClear).toBe(false);
  expect(stepSeparation(new Set(['ravi', 'anu']), ride({ ravi: 'slow', anu: 'together' })).allClear).toBe(true);
  expect(stepSeparation(new Set(), ride({ anu: 'together' })).allClear).toBe(false);
});
