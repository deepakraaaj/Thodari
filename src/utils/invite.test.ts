import { expect, test, vi } from 'vitest';
vi.mock('../services/relayClient', () => ({ RELAY_URL: 'https://relay', ROOM_CODE_RE: /^[A-HJKMNP-Z2-9]{6}$/ }));
const { parseInvite } = await import('./invite');

test('finds the code in a link, a whole message or on its own', () => {
  expect(parseInvite('https://relay/j/3HMSDY')).toBe('3HMSDY');
  expect(parseInvite('No more "where are you?" calls! Tap to join (code 3HMSDY): https://relay/j/3HMSDY')).toBe('3HMSDY');
  expect(parseInvite('Tap to join (code 3HMSDY):')).toBe('3HMSDY');
  expect(parseInvite('thodari://join/3hmsdy')).toBe('3HMSDY');
  expect(parseInvite(' 3hm sdy ')).toBe('3HMSDY');
});
test('nothing in unrelated text', () => {
  expect(parseInvite('')).toBeNull();
  expect(parseInvite('No more calls')).toBeNull();
  expect(parseInvite('https://example.com/a/b')).toBeNull();
});
