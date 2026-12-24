import { beforeEach, expect, test, vi } from 'vitest';

const native = vi.hoisted(() => ({ playVoice: vi.fn(), notifyAlert: vi.fn(async () => {}), showTalk: vi.fn(async () => {}) }));
const holdVoices = vi.hoisted(() => vi.fn());
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }));
vi.mock('./ridePermissions', () => ({ RidePermissions: native }));
vi.mock('./heldVoices', () => ({ holdVoices }));
vi.mock('../stores/appStore', () => ({ useAppStore: { getState: () => ({ toneStyle: 'game' }) } }));

import { voicesWhileHidden } from './lockedVoice';
import type { IncomingVoice } from './relayClient';

const clip = (name: string, ageMs = 0) => ({ from: name, name, color: '', mime: 'audio/webm', data: name, dur: 2, ts: Date.now() - ageMs }) as IncomingVoice;
beforeEach(() => { vi.clearAllMocks(); native.playVoice.mockResolvedValue({ played: true }); });

test('played out loud: nothing is kept, and it can be answered', async () => {
  await voicesWhileHidden('r', [clip('Deepak')]);
  expect(native.playVoice).toHaveBeenCalledWith({ data: 'Deepak' });
  expect(holdVoices).not.toHaveBeenCalled();
  expect(native.showTalk.mock.calls[0]).toMatchObject([{ title: 'Deepak talked to you' }]);
});
test('phone on silent, or no player: kept, with the alert', async () => {
  native.playVoice.mockResolvedValueOnce({ played: false }).mockRejectedValueOnce(new Error('x'));
  const clips = [clip('A'), clip('B'), clip('C')];
  await voicesWhileHidden('r', clips);
  expect(holdVoices).toHaveBeenCalledWith('r', clips.slice(0, 2));
  expect(native.notifyAlert.mock.calls[0]).toMatchObject([{ title: 'A, B sent a voice message' }]);
});
test('an old clip is not played out of the blue', async () => {
  await voicesWhileHidden('r', [clip('A', 5 * 60_000)]);
  expect(native.playVoice).not.toHaveBeenCalled();
  expect(holdVoices).toHaveBeenCalled();
});
