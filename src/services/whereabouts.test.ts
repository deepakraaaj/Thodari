import { expect, test, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn(async () => ({ data: { name: 'Indian Oil' } })));
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { get } }));
const { placeName, relativeTo } = await import('./whereabouts');

test('the outside lookup gets a rounded position', async () => {
  expect(await placeName(12.96181234, 80.24467891)).toBe('Indian Oil');
  expect(get).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ lat: '12.9618', lon: '80.2447' }) }));
});

test('a few metres apart is with you', () => {
  const me = { lat: 13, lng: 80, heading: null, speed: 0 } as never;
  expect(relativeTo(me, { lat: 13.00001, lng: 80 } as never)).toBe('with you');
  expect(relativeTo(me, { lat: 13.001, lng: 80 } as never)).toBe('111 m north of you');
});
