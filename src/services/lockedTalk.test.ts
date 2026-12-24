import { beforeEach, expect, test, vi } from 'vitest';

const native = vi.hoisted(() => ({ endTalk: vi.fn(), unlock: vi.fn() }));
vi.mock('./ridePermissions', () => ({ RidePermissions: native }));
vi.mock('../stores/appStore', () => ({ useAppStore: { getState: () => ({}) } }));

import { endTalk, talkTo, unlockToMap, useLockedTalk } from './lockedTalk';
import type { Person } from './relayClient';

const p = (id: string, st: Person['st'] = 'on') => ({ id, name: `${id} K`, st }) as Person;
beforeEach(() => useLockedTalk.setState({ on: true }));

test('who I would be talking to', () => {
  expect(talkTo([p('me')], 'me')).toBeNull();
  expect(talkTo([p('me'), p('Rajesh', 'left')], 'me')).toBeNull();
  expect(talkTo([p('me'), p('Rajesh', 'nogps')], 'me')).toBe('Rajesh');
  expect(talkTo([p('me'), p('Rajesh'), p('Ravi')], 'me')).toBe('Rajesh and Ravi');
  expect(talkTo([p('me'), p('a'), p('b'), p('c')], 'me')).toBe('your group');
});
test('the map stays covered while the phone is still locked', async () => {
  native.endTalk.mockResolvedValue({ locked: true });
  await endTalk();
  native.unlock.mockResolvedValue({ unlocked: false });
  await unlockToMap();
  expect(useLockedTalk.getState().on).toBe(true);
});
test('unlocked: the map', async () => {
  native.unlock.mockResolvedValue({ unlocked: true });
  await unlockToMap();
  expect(useLockedTalk.getState().on).toBe(false);
});
