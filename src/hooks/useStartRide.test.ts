import { beforeEach, expect, test, vi } from 'vitest';
const createRoom = vi.fn();
vi.mock('../services/relayClient', () => ({ createRoom, ROOM_CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' }));
const { startRideWhile } = await import('./useStartRide');
const { useAppStore } = await import('../stores/appStore');

let ready: () => void;
beforeEach(() => {
  createRoom.mockReset().mockImplementation((code, name, context, organizerId) =>
    new Promise((r) => { ready = () => r({ code, name, context, organizerId }); }));
  useAppStore.setState({ user: { id: 'me' } as never, activeRoom: null, roomList: [], friendWatch: null });
});

test('still there: the ride becomes the active one', async () => {
  const run = startRideWhile(() => true, 'Trip', 'biker');
  await vi.waitFor(() => expect(createRoom).toHaveBeenCalled());
  ready();
  const code = await run;
  expect(useAppStore.getState().activeRoom?.code).toBe(code);
});

test('gone back: nothing is left of it, and it was never seen as active after the change', async () => {
  let here = true;
  const joined = { id: 'OTHER1', code: 'OTHER1', organizer_id: 'ravi' } as never;
  const run = startRideWhile(() => here, 'Trip', 'biker');
  await vi.waitFor(() => expect(createRoom).toHaveBeenCalled());
  here = false;
  useAppStore.setState({ activeRoom: joined }); // joined a friend's ride meanwhile
  ready();
  let seen: string | undefined;
  Promise.resolve().then(() => { seen = useAppStore.getState().activeRoom?.code; });
  expect(await run).toBe(null);
  expect(seen).toBe('OTHER1');
  expect(useAppStore.getState().activeRoom?.code).toBe('OTHER1');
  expect(useAppStore.getState().roomList).toEqual([]);
});

test('gone back before it began: no ride is made', async () => {
  expect(await startRideWhile(() => false, 'Trip', 'biker')).toBe(null);
  expect(createRoom).not.toHaveBeenCalled();
});
