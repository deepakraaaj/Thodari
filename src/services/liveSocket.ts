/**
 * One socket at a time: native on Android (android/.../LiveSocketPlugin.java), because the page's
 * own WebSocket is frozen a minute after the app leaves the screen; the browser's elsewhere.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface SocketEvents {
  open: () => void;
  message: (text: string) => void;
  close: () => void;
}
export interface Socket {
  send: (text: string) => void;
  close: () => void;
}

type SocketEvent = { id: number; data?: string };
const Native = registerPlugin<{
  open(o: { url: string; id: number }): Promise<void>;
  send(o: { text: string }): Promise<void>;
  close(o: { done?: boolean }): Promise<void>;
  keepTicking(o: { on: boolean }): Promise<void>;
  addListener(event: 'open' | 'message' | 'close', fn: (e: SocketEvent) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tick', fn: () => void): Promise<PluginListenerHandle>;
}>('LiveSocket');

const isNative = Capacitor.getPlatform() === 'android';
let _id = 0;
let _events: SocketEvents | null = null;
let _onTick: () => void = () => {};

if (isNative) {
  const current = (e: SocketEvent) => (e.id === _id ? _events : null);
  Native.addListener('open', (e) => current(e)?.open());
  Native.addListener('message', (e) => current(e)?.message(e.data ?? ''));
  Native.addListener('close', (e) => current(e)?.close());
  Native.addListener('tick', () => _onTick());
}

/** Runs every 10 s during a ride (30 s if only keepTicking), even with the page frozen. (No-op off Android: timers do it.) */
export function onNativeTick(fn: () => void): void {
  _onTick = fn;
}

export function openSocket(url: string, events: SocketEvents): Socket {
  if (isNative) {
    const id = ++_id;
    _events = events;
    Native.open({ url, id }).catch(() => events.close());
    return {
      send: (text) => { Native.send({ text }).catch(() => {}); },
      close: () => { if (id === _id) { _events = null; Native.close({}).catch(() => {}); } },
    };
  }
  let open = true;
  const ws = new WebSocket(url);
  ws.onopen = () => open && events.open();
  ws.onmessage = (e) => open && events.message(e.data as string);
  ws.onclose = () => open && events.close();
  return {
    send: (text) => { if (ws.readyState === WebSocket.OPEN) ws.send(text); },
    close: () => { open = false; ws.close(); },
  };
}

/** Native ticks without a ride too, for a wake-up trip. Repeating it is harmless; a ride's ticks don't depend on it. */
export function keepTicking(on: boolean): void {
  if (isNative) Native.keepTicking({ on }).catch(() => {});
}

/** The ride is over: stop the native ticks, unless keepTicking is on. */
export function endSocket(): void {
  if (isNative) Native.close({ done: true }).catch(() => {});
}
