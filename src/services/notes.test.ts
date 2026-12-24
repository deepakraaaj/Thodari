import { beforeEach, expect, test, vi } from 'vitest';

const gate = vi.hoisted(() => ({ askLocation: vi.fn(), locationIsOff: vi.fn(), notifyAsked: vi.fn(), notifyLocationOff: vi.fn() }));
vi.mock('./locationGate', () => gate);
vi.mock('./announce', () => ({ announce: vi.fn() }));
vi.mock('./reach', () => ({ reachedText: vi.fn() }));
vi.mock('../stores/appStore', () => ({ useAppStore: { getState: () => ({ myPosition: { lat: 13, lng: 80 } }) } }));

import { receiveNote } from './notes';
import type { Note } from './relayClient';

const ask = (off: boolean, visibilityState: string) => {
  gate.locationIsOff.mockReturnValue(off);
  vi.stubGlobal('document', { visibilityState });
  receiveNote({ kind: 'nudge', from: 'd', name: 'Deepak B', to: 'r', cid: '1', ts: 1 } as unknown as Note);
};
beforeEach(() => Object.values(gate).forEach((f) => f.mockReset()));

test('asked with location off: the popup, or a notification when the app is not on screen', () => {
  ask(true, 'visible');
  expect(gate.askLocation).toHaveBeenCalledTimes(1);
  ask(true, 'hidden');
  expect(gate.notifyLocationOff).toHaveBeenCalledWith('Deepak');
});
test('asked with location on: still notified, unless the app is open', () => {
  ask(false, 'hidden');
  expect(gate.notifyAsked).toHaveBeenCalledWith('Deepak');
  ask(false, 'visible');
  expect(gate.notifyAsked).toHaveBeenCalledTimes(1);
  expect(gate.askLocation).not.toHaveBeenCalled();
});
