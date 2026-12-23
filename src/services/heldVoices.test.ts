import { beforeEach, expect, it, vi } from 'vitest';
import { holdVoices, takeHeldVoices } from './heldVoices';
import type { IncomingVoice } from './relayClient';

const clip = (ts: number) => ({ from: 'ravi', name: 'Ravi', ts, mime: 'audio/webm', data: 'AAAA', dur: 1 }) as IncomingVoice;

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
});

it('hands held clips out once, in order', () => {
  holdVoices('A', [clip(1)]);
  holdVoices('A', [clip(2)]);
  expect(takeHeldVoices('A').map((c) => c.ts)).toEqual([1, 2]);
  expect(takeHeldVoices('A')).toEqual([]);
});

it("doesn't play another ride's clips", () => {
  holdVoices('A', [clip(1)]);
  expect(takeHeldVoices('B')).toEqual([]);
});

it('keeps only the newest when many arrive', () => {
  for (let i = 0; i < 35; i++) holdVoices('A', [clip(i)]);
  const got = takeHeldVoices('A');
  expect(got.length).toBe(30);
  expect(got[29].ts).toBe(34);
});
