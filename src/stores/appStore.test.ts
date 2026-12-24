import { expect, test, vi } from 'vitest';
import { onlyChanges, useAppStore } from './appStore';

test('the same text is not written again', () => {
  const setItem = vi.fn();
  const s = onlyChanges({ getItem: () => 'a', setItem, removeItem: () => {} } as unknown as Storage);
  s.getItem('k');
  s.setItem('k', 'a'); s.setItem('k', 'b'); s.setItem('k', 'b');
  expect(setItem.mock.calls).toEqual([['k', 'b']]);
});

test('leaving a ride forgets its meeting point and pause, not the rides still to be told', () => {
  const left = { roomId: 'OLD', user: {} as never, at: 1 };
  useAppStore.setState({ meetPoint: { lat: 1, lng: 1, name: null }, isPaused: true, pausedUntil: 5, pendingLeft: [left] });
  useAppStore.getState().resetRideState();
  expect(useAppStore.getState()).toMatchObject({ meetPoint: null, isPaused: false, pausedUntil: null, pendingLeft: [left] });
});

test('a pause does not follow me into another ride', () => {
  useAppStore.setState({ activeRoom: { id: 'A' } as never, isPaused: true, pausedUntil: 5 });
  useAppStore.getState().setActiveRoom({ id: 'B' } as never);
  expect(useAppStore.getState().pausedUntil).toBeNull();
});

test('a finished ride leaves no friend alerts for the next one, not even unsaved ones', () => {
  useAppStore.setState({ friendDraft: { friendIds: ['old'], meet: null, rows: [{ m: '500' }] }, friendWatch: { roomId: 'R1' } as never });
  useAppStore.getState().resetRideState();
  expect(useAppStore.getState()).toMatchObject({ friendDraft: null, friendWatch: null });
});
