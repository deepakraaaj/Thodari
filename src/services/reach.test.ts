import { beforeEach, expect, test, vi } from 'vitest';
const sendNote = vi.fn(); const announce = vi.fn(); const sendPlace = vi.fn();
vi.mock('./locationBroadcast', () => ({ sendNote, sendPlace }));
vi.mock('./announce', () => ({ announce }));
const { allReached, checkReach, flushReach, placeLines, reachedText, receivePlace, stepReach } = await import('./reach');
const { useAppStore } = await import('../stores/appStore');

const G = (over = {}) => ({ id: 'p1', lat: 13, lng: 80, name: 'Guindy', by: 'me', byName: 'Deepak', reached: [] as string[], ts: 0, ...over });
const at = (m: number, accuracy = 10) => ({ lat: 13 + m / 111195, lng: 80, accuracy, speed: null, heading: null, timestamp: 0 });
const state = () => useAppStore.getState().myReach?.state;
const said = () => announce.mock.calls.map((c) => c[0]);

beforeEach(() => {
  sendNote.mockReset().mockResolvedValue('sent'); announce.mockReset();
  useAppStore.setState({ activeRoom: { id: 'R' } as never, people: [{ id: 'me', st: 'on' }, { id: 'ravi', st: 'on' }] as never,
    user: { id: 'me' } as never, place: null, myReach: null, myPosition: null, groupState: null });
});

test('steps', () => {
  expect(stepReach('set', 50, 10)).toBe('here');
  expect(stepReach('set', 500, 10)).toBe('armed');
  expect(stepReach('armed', 90, 10)).toBe('reached');
  expect(stepReach('armed', 90, 80)).toBe('armed'); // too rough to trust
  expect(stepReach('told', 500, 10)).toBe('told');
});

test('tells friends once, and me when it is confirmed', async () => {
  receivePlace(G(), true);
  checkReach(at(900)); checkReach(at(60)); await vi.waitFor(() => expect(state()).toBe('told'));
  checkReach(at(900)); checkReach(at(60)); await flushReach();
  expect(sendNote).toHaveBeenCalledTimes(1);
  expect(sendNote.mock.calls[0][0]).toMatchObject({ kind: 'reached', place: 'Guindy', at: 'p1', quiet: false });
  expect(said()).toEqual(['You reached Guindy. Your friends have been told.']);
});

test('already there when it was picked: counted, not announced', async () => {
  receivePlace(G(), true);
  checkReach(at(20)); await vi.waitFor(() => expect(state()).toBe('told'));
  expect(sendNote.mock.calls[0][0]).toMatchObject({ quiet: true });
  expect(said()).toEqual([]);
});

test('no signal: keeps the same message and sends it later', async () => {
  sendNote.mockResolvedValue('failed');
  receivePlace(G(), true);
  checkReach(at(900)); checkReach(at(60)); await flushReach();
  expect(state()).toBe('reached');
  expect(said()).toEqual([]);
  sendNote.mockResolvedValue('sent');
  await flushReach();
  expect(state()).toBe('told');
  expect(new Set(sendNote.mock.calls.map((c) => c[0].cid)).size).toBe(1);
});

test('a friend picking or changing the place is said; my own, or joining later, is not', () => {
  receivePlace(G(), true);
  expect(said()).toEqual([]);
  receivePlace(G({ id: 'p2', name: 'Adyar', by: 'ravi', byName: 'Ravi K' }), true);
  expect(said()).toEqual(['Ravi changed the place to Adyar']);
  receivePlace(G({ id: 'p2', name: 'Adyar', by: 'ravi', byName: 'Ravi K', reached: ['ravi'] }), true); // only an arrival
  expect(announce).toHaveBeenCalledTimes(1);
  useAppStore.setState({ place: null });
  receivePlace(G({ id: 'p3', by: 'ravi' }), false);
  expect(announce).toHaveBeenCalledTimes(1);
  useAppStore.setState({ place: null });
  receivePlace(G({ id: 'p4', by: 'ravi', byName: 'Ravi' }), true);
  expect(said()[1]).toBe('Ravi picked a place to go: Guindy');
});

test('a changed place starts over', async () => {
  receivePlace(G(), true);
  checkReach(at(900)); checkReach(at(60)); await vi.waitFor(() => expect(state()).toBe('told'));
  receivePlace(G({ id: 'p2', lat: 14 }), true);
  expect(state()).toBe('set');
});

test('what a friend arriving sounds like', () => {
  useAppStore.setState({ myPosition: at(1204) });
  receivePlace(G({ reached: ['ravi'] }), true);
  expect(reachedText('Ravi', 'Guindy')).toBe('Ravi reached Guindy. You have 1200 metres to go');
  receivePlace(G({ reached: ['me', 'ravi'] }), true);
  expect(reachedText('Ravi', 'Guindy')).toBe('Ravi is here. Everyone has reached Guindy');
  expect(reachedText('Ravi', 'Adyar')).toBe('Ravi reached Adyar');
});

test('everyone: people who left do not count, old apps do', () => {
  const p = (id: string, st = 'on') => ({ id, st }) as never;
  expect(allReached(G({ reached: ['me', 'ravi'] }), [p('me'), p('ravi'), p('kumar', 'left')], [])).toBe(true);
  expect(allReached(G({ reached: ['me', 'ravi'] }), [p('me'), p('ravi')], [{ userId: 'old' }] as never)).toBe(false);
  expect(allReached(G({ reached: ['me'] }), [p('me')], [])).toBe(false); // alone
});

test('the card lists me, then friends', () => {
  const m = (id: string, metres: number, status = 'coming') => ({ userId: id, displayName: id, status, ...at(metres) }) as never;
  expect(placeLines(G({ reached: ['Kumar'] }), 'me', at(2400), [m('me', 2400), m('Ravi', 5100), m('Kumar', 40), m('Gopu', 9000, 'offline')]).map((l) => `${l.name}: ${l.text}`))
    .toEqual(['You: 2.4 km to go', 'Kumar: Reached', 'Ravi: 5.1 km to go', 'Gopu: Not sharing now']);
});
