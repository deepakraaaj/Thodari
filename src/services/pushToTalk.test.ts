import { beforeEach, expect, test, vi } from 'vitest';

/** Every microphone track ever opened: none may be left running. */
const tracks: { live: boolean; stop: () => void }[] = [];
let opens: ((ok: boolean) => void)[] = [];
let broken = false;

vi.stubGlobal('navigator', {
  mediaDevices: {
    getUserMedia: () => new Promise((resolve, reject) => opens.push((ok) => {
      if (!ok) return reject(new Error('denied'));
      const track = { live: true, stop() { this.live = false; } };
      tracks.push(track);
      resolve({ getTracks: () => [track] });
    })),
  },
});
vi.stubGlobal('MediaRecorder', class {
  static isTypeSupported = () => true;
  mimeType = 'audio/webm';
  onstop: () => void = () => {};
  constructor() { if (broken) throw new Error('unsupported'); }
  start() {}
  stop() { setTimeout(() => this.onstop()); }
});
const { startRecording, stopRecording } = await import('./pushToTalk');

const running = () => tracks.filter((t) => t.live).length;
const openMic = (ok = true) => opens.splice(0).forEach((open) => open(ok));

beforeEach(async () => { openMic(); await stopRecording(); tracks.length = 0; opens = []; broken = false; });

test('two quick starts open one microphone, and stopping turns it off', async () => {
  const both = [startRecording(() => {}), startRecording(() => {})];
  openMic();
  await Promise.all(both);
  expect(tracks.length).toBe(1);
  expect(running()).toBe(1);
  await stopRecording();
  expect(running()).toBe(0);
});

test('let go before the microphone opened: it is turned off the moment it opens', async () => {
  const start = startRecording(() => {});
  expect(await stopRecording()).toBeNull();
  openMic();
  await start;
  expect(tracks.length).toBe(1);
  expect(running()).toBe(0);
  expect(await stopRecording()).toBeNull();
});

test('let go and pressed again while it opens: records', async () => {
  const first = startRecording(() => {});
  await stopRecording();
  const second = startRecording(() => {});
  openMic();
  await Promise.all([first, second]);
  expect(running()).toBe(1);
  await stopRecording();
  expect(running()).toBe(0);
});

test("a recorder that won't start doesn't keep the microphone", async () => {
  broken = true;
  const start = startRecording(() => {});
  openMic();
  await expect(start).rejects.toThrow();
  expect(running()).toBe(0);
});

test('not allowed, then allowed: works', async () => {
  const denied = startRecording(() => {});
  openMic(false);
  await expect(denied).rejects.toThrow();
  const start = startRecording(() => {});
  openMic();
  await start;
  expect(running()).toBe(1);
  await stopRecording();
  expect(running()).toBe(0);
});
