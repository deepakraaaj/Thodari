/** Updating from inside the app (android/.../UpdaterPlugin.java). */
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import here from '../whats-new.json';

const CHECK_EVERY_MS = 60_000; // each time the app comes on screen; the page can live for days

const Updater = registerPlugin<{
  latest(): Promise<{ version: string }>;
  install(o: { version: string }): Promise<void>;
  addListener(event: 'progress', fn: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
}>('Updater');

/** "0.10.0" is newer than "0.9.9". */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0; // NaN: not a version number, so not newer
  }
  return false;
}

let _checkedAt = 0;
let _found: string | null = null;

/** The newer version that can be installed, or null (also offline: it's asked again next time). */
export async function findUpdate(): Promise<string | null> {
  if (Capacitor.getPlatform() !== 'android') return null;
  if (Date.now() - _checkedAt < CHECK_EVERY_MS) return _found;
  return checkNow().catch(() => _found);
}

/** Asks right away. Throws when offline, so "up to date" is never said without knowing. */
export async function checkNow(): Promise<string | null> {
  const [{ version }, mine] = await Promise.all([Updater.latest(), App.getInfo()]);
  _checkedAt = Date.now();
  return _found = isNewer(version, mine.version) ? version : null;
}

/** What this version brought. The same file is published with each release, for the phones still to update. */
export const WHATS_NEW: string[] = here.items;

/** What a newer version brings; [] if it doesn't say or can't be reached. */
export async function whatsNewIn(version: string): Promise<string[]> {
  try {
    const { status, data } = await CapacitorHttp.get({
      url: `https://github.com/deepakraaaj/Thodari/releases/download/v${version}/whats-new.json`, connectTimeout: 8000, readTimeout: 8000,
    });
    const { items } = typeof data === 'string' ? JSON.parse(data) : data;
    return status === 200 && Array.isArray(items) ? items.filter((i) => typeof i === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

const SEEN_KEY = 'gt-seen-version';
export const markSeen = (): void => localStorage.setItem(SEEN_KEY, here.version);
/** Updated since they last looked (new users are marked on the welcome screen). */
export const justUpdated = (): boolean => localStorage.getItem(SEEN_KEY) !== here.version;

/** The version on this phone; null off Android. */
export const myVersion = async (): Promise<string | null> =>
  Capacitor.getPlatform() === 'android' ? (await App.getInfo()).version : null;

/** Downloads and installs the newest version; `shown` was newest when the card appeared. Throws if that fails. */
export async function installUpdate(shown: string, onProgress: (percent: number) => void): Promise<void> {
  const version = (await checkNow().catch(() => null)) ?? shown;
  const sub = await Updater.addListener('progress', (e) => onProgress(e.percent));
  try { await Updater.install({ version }); } finally { void sub.remove(); }
}
