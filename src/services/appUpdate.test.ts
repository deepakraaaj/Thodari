import { expect, test, vi } from 'vitest';

const native = vi.hoisted(() => ({ latest: vi.fn(), install: vi.fn(), addListener: vi.fn(), get: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' }, registerPlugin: () => native, CapacitorHttp: { get: native.get } }));
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ version: '0.1.9' }) } }));

import pkg from '../../package.json';
import news from '../whats-new.json';
import { checkNow, findUpdate, installUpdate, isNewer, justUpdated, markSeen, whatsNewIn } from './appUpdate';

test('isNewer', () => {
  expect(isNewer('0.2.0', '0.1.9')).toBe(true);
  expect(isNewer('0.10.0', '0.9.9')).toBe(true);
  expect(isNewer('1.0', '0.9.9')).toBe(true);
  for (const v of ['0.1.9', '0.1.8', '0.1', '', 'beta']) expect(isNewer(v, '0.1.9')).toBe(false);
});
test('offline is asked again next time; an answer is kept for a minute', async () => {
  native.latest.mockRejectedValueOnce(new Error('offline'));
  expect(await findUpdate()).toBeNull();
  native.latest.mockResolvedValue({ version: '0.2.0' });
  expect(await findUpdate()).toBe('0.2.0');
  expect(await findUpdate()).toBe('0.2.0');
  expect(native.latest).toHaveBeenCalledTimes(2);
});
test('the button asks right away, and says when it could not', async () => {
  native.latest.mockResolvedValueOnce({ version: '0.1.9' });
  expect(await checkNow()).toBeNull();
  native.latest.mockRejectedValueOnce(new Error('offline'));
  await expect(checkNow()).rejects.toThrow();
});
test('installs the newest, also when the card still shows an older one', async () => {
  native.addListener.mockResolvedValue({ remove: vi.fn() });
  native.install.mockResolvedValueOnce(undefined);
  native.latest.mockResolvedValueOnce({ version: '0.2.2' });
  await installUpdate('0.2.0', () => {});
  expect(native.install).toHaveBeenLastCalledWith({ version: '0.2.2' });
});
test('stops listening for progress, also when the download fails', async () => {
  const remove = vi.fn();
  native.addListener.mockResolvedValue({ remove });
  native.install.mockRejectedValue(new Error('download failed'));
  await expect(installUpdate('0.2.0', () => {})).rejects.toThrow();
  expect(remove).toHaveBeenCalled();
});
test("what's new is written for this version", () => {
  expect(news.version).toBe(pkg.version);
  expect(news.items.length).toBeGreaterThan(0);
});
test("what's new in a newer version: read as text or JSON; nothing when missing or odd", async () => {
  native.get.mockResolvedValueOnce({ status: 200, data: '{"items":["A","B"]}' });
  expect(await whatsNewIn('9.0.0')).toEqual(['A', 'B']);
  native.get.mockResolvedValueOnce({ status: 200, data: { items: ['A', 5] } });
  expect(await whatsNewIn('9.0.0')).toEqual(['A']);
  native.get.mockResolvedValueOnce({ status: 404, data: 'Not Found' });
  expect(await whatsNewIn('9.0.0')).toEqual([]);
});
test('shown once after an update', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  expect(justUpdated()).toBe(true);
  markSeen();
  expect(justUpdated()).toBe(false);
});
