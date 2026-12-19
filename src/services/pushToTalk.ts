/**
 * Push-to-talk: record a short clip while the button is held, and play clips
 * from other riders one after another.
 */
import type { IncomingVoice, VoiceClip } from './relayClient';

export const MAX_CLIP_SECONDS = 10;
const MIN_CLIP_MS = 400;     // shorter = accidental tap, discarded
const BITRATE = 24_000;      // Opus speech: ~30 KB for 10 s

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let startedAt = 0;
let autoStop: ReturnType<typeof setTimeout> | null = null;

/** Starts recording. Rejects if the microphone is unavailable or denied. */
export async function startRecording(onAutoStop: () => void): Promise<void> {
  if (recorder) return;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
  recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITRATE });
  chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start();
  startedAt = Date.now();
  autoStop = setTimeout(onAutoStop, MAX_CLIP_SECONDS * 1000);
}

/** Stops recording. Resolves with the clip, or null if it was too short. */
export function stopRecording(): Promise<VoiceClip | null> {
  const rec = recorder;
  if (!rec) return Promise.resolve(null);
  if (autoStop) clearTimeout(autoStop);
  const durMs = Date.now() - startedAt;

  return new Promise((resolve) => {
    rec.onstop = async () => {
      stream?.getTracks().forEach((t) => t.stop()); // release the mic right away
      recorder = null;
      stream = null;
      if (durMs < MIN_CLIP_MS || chunks.length === 0) return resolve(null);
      const blob = new Blob(chunks, { type: rec.mimeType });
      resolve({ mime: rec.mimeType.split(';')[0], data: await toBase64(blob), dur: Math.min(durMs / 1000, MAX_CLIP_SECONDS) });
    };
    rec.stop();
  });
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// ── Playback queue ──────────────────────────────────────────

type PlayingListener = (clip: IncomingVoice | null) => void;
const queue: IncomingVoice[] = [];
let playing = false;
let onPlaying: PlayingListener = () => {};

export function onPlayingChange(listener: PlayingListener): void {
  onPlaying = listener;
}

export function enqueue(clips: IncomingVoice[]): void {
  queue.push(...clips.sort((a, b) => a.ts - b.ts));
  if (!playing) playNext();
}

function playNext(): void {
  const clip = queue.shift();
  if (!clip) {
    playing = false;
    onPlaying(null);
    return;
  }
  playing = true;
  onPlaying(clip);
  const audio = new Audio(`data:${clip.mime};base64,${clip.data}`);
  audio.onended = audio.onerror = () => playNext();
  audio.play().catch(() => playNext()); // blocked (e.g. background): skip, UI shows it
}
