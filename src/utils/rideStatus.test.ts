import { describe as group, expect, test } from 'vitest';
import { canAsk, describeRide, ringLine, seesLine } from './rideStatus';
import type { MemberLocation, MemberStatus } from '../types';
import type { Person } from '../services/relayClient';

const ME = { lat: 13, lng: 80 };
const friend = (status: MemberStatus, metres = 6000, name = 'Ravi K'): MemberLocation => ({
  userId: name, displayName: name, avatarColor: '#000', role: 'member', lat: 13 + metres / 111195, lng: 80,
  speed: null, heading: null, accuracy: 5, timestamp: Date.now(), status, distanceFromCenter: 0, nearestMeters: null, stoppedSince: null,
});
const person = (st: Person['st'], name = 'Ravi K'): Person => ({ id: name, name, color: '#000', st, rings: {}, ts: 0 });
const say = (o: Partial<Parameters<typeof describeRide>[0]>) =>
  describeRide({ others: [], people: [], me: ME, paused: false, meAway: false, eta: () => '', ...o }).text;

group('describeRide', () => {
  test('never "together" before my own location is known', () =>
    expect(say({ me: null, others: [friend('together')] })).toBe('Finding your location'));
  test('a friend on the way shows the distance', () => expect(say({ others: [friend('coming')] })).toBe('Ravi is 6.0 km away'));
  test('a few metres is with you: GPS cannot tell', () => {
    expect(say({ others: [friend('coming', 1)] })).toBe('Ravi is with you');
    expect(say({ others: [friend('coming', 25)] })).toBe('Ravi is 25 m away');
  });
  test('together', () => expect(say({ others: [friend('together', 20)] })).toBe('You and Ravi are together'));
  test('says why a friend went quiet', () => {
    expect(say({ others: [friend('offline')], people: [person('paused')] })).toBe('Ravi paused sharing');
    expect(say({ others: [friend('offline')], people: [person('nogps')] })).toBe("Ravi's location is off");
    expect(say({ others: [friend('offline')], people: [person('on')] })).toBe('No signal from Ravi');
  });
  test('a friend who left', () => expect(say({ people: [person('left')] })).toBe('Ravi left the ride'));
  test('nobody yet', () => expect(say({})).toBe('Waiting for your group'));
  test('"all" only when it is all', () =>
    expect(say({ others: [friend('together', 9, 'A'), friend('together', 9, 'B'), friend('offline', 9, 'C')] })).toBe('3 of you together'));
});

group('seesLine', () => {
  test('an old app has no person entry: judged by its position', () => {
    expect(seesLine(undefined, friend('coming'), false)).toBe('You both see each other');
    expect(seesLine(person('unknown'), undefined, false)).toBe('Finding their location');
    expect(seesLine(person('unknown'), friend('coming'), false)).toBe('You both see each other');
    expect(seesLine(undefined, { ...friend('offline'), timestamp: Date.now() - 6 * 60000 }, false)).toBe('No signal, last seen 6 min ago');
  });
  test('states', () => {
    expect(seesLine(person('paused'), friend('offline'), false)).toBe('Paused sharing');
    expect(seesLine(person('nogps'), undefined, false)).toBe('Location is off');
    expect(seesLine(person('left'), undefined, false)).toBe('Left the ride');
    expect(seesLine(person('on'), undefined, false)).toBe('Finding their location');
  });
  test('while I am paused they do not see me', () => expect(seesLine(person('on'), friend('coming'), true)).toBe("You see Ravi. You're paused"));
});

group('ringLine', () => {
  test('mine and theirs', () => {
    expect(ringLine('Ravi', { m: 500, from: null }, true)).toBe('Your phone rings when Ravi is 500 m away');
    expect(ringLine('Ravi', { m: 500, from: null }, false)).toBe("Ravi's phone rings when you are 500 m away");
    expect(ringLine('Ravi', { m: 500, from: 'Guindy' }, true)).toBe('Your phone rings when Ravi is 500 m from Guindy');
    expect(ringLine('Ravi', { m: 0, from: 'Guindy' }, false)).toBe("Ravi's phone rings when you reach Guindy");
    expect(ringLine('Ravi', { m: 0, from: 'Guindy' }, true)).toBe('Your phone rings when Ravi reaches Guindy');
  });
});

group('canAsk', () => {
  test('location off, gone quiet, or never seen', () => {
    expect(canAsk(person('nogps'), friend('coming'))).toBe(true);
    expect(canAsk(person('on'), friend('offline'))).toBe(true);
    expect(canAsk(person('on'), undefined)).toBe(true);
    expect(canAsk(undefined, friend('offline'))).toBe(true); // an older app or relay doesn't say
  });
  test('not when I can see them, they paused, or they left', () => {
    expect(canAsk(person('on'), friend('coming'))).toBe(false);
    expect(canAsk(person('paused'), friend('offline'))).toBe(false);
    expect(canAsk(person('left'), undefined)).toBe(false);
  });
});
