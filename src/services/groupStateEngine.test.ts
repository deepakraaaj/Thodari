import { describe, expect, test } from 'vitest';
import { computeGroupState, joinedFor, lastStatusFor, type RawMemberData } from './groupStateEngine';
import { getContextDefaults } from '../utils/contextDefaults';

const BASE = { lat: 12.9653, lng: 80.2461 };
const M_PER_DEG_LAT = 111195;
const settings = { ...getContextDefaults('biker'), separationThresholdMeters: 500 };

function rider(id: string, metersNorth: number, ageS = 0): RawMemberData {
  return {
    location: {
      room_id: 'r', user_id: id, latitude: BASE.lat + metersNorth / M_PER_DEG_LAT, longitude: BASE.lng,
      accuracy: 10, speed: null, heading: null, updated_at: new Date(Date.now() - ageS * 1000).toISOString(),
    },
    user: { id, display_name: id, avatar_color: '#000', phone_hash: null, device_id: null, created_at: '' },
    role: 'member',
  };
}

const status = (s: ReturnType<typeof computeGroupState>, id: string) => s.members.find((m) => m.userId === id)!.status;

describe('joining before separation', () => {
  test('far-away rider who has never met the group is coming, not separated', () => {
    const s = computeGroupState([rider('me', 0), rider('ravi', 10000)], settings, 'biker', new Map(), new Set());
    expect(status(s, 'ravi')).toBe('coming');
    expect(s.separatedCount).toBe(0);
  });

  test('once within the threshold they have joined, and drifting away later is separated', () => {
    const joined = new Set<string>();
    computeGroupState([rider('me', 0), rider('ravi', 300)], settings, 'biker', new Map(), joined);
    const s = computeGroupState([rider('me', 0), rider('ravi', 3000)], settings, 'biker', new Map(), joined);
    expect(status(s, 'ravi')).toBe('separated');
  });

  test('arriving rider inside the threshold but not yet together is still coming, not falling behind', () => {
    const s = computeGroupState([rider('me', 0), rider('ravi', 400)], settings, 'biker', new Map(), new Set());
    expect(status(s, 'ravi')).toBe('coming');
  });

  test('riders together from the start behave as before', () => {
    const s = computeGroupState([rider('me', 0), rider('ravi', 100)], settings, 'biker', new Map(), new Set());
    expect(status(s, 'ravi')).toBe('together');
  });
});

describe('meeting a friend', () => {
  const meet = (m: number, quiet = new Set<string>()) =>
    computeGroupState([rider('me', 0), rider('ravi', m)], getContextDefaults('convoy'), 'convoy', new Map(), new Set(['ravi', 'me']), { meetup: true, quiet });
  test('1.1 km apart is on the way, never together', () => expect(status(meet(1100), 'ravi')).toBe('coming'));
  test('together within 60 m', () => expect(status(meet(50), 'ravi')).toBe('together'));
  test('parting again is not "separated"', () => expect(status(meet(5000), 'ravi')).toBe('coming'));
  test('paused or location off: their pin goes grey', () => expect(status(meet(50, new Set(['ravi'])), 'ravi')).toBe('offline'));
});

describe('separation from old or wobbling positions', () => {
  /** One ride: each call is the next member list. */
  const ride = (limit = 500, options: { meetup?: boolean } = {}) => {
    const joined = new Set<string>();
    const last = new Map();
    return (members: RawMemberData[], quiet = new Set<string>()) =>
      computeGroupState(members, { ...settings, separationThresholdMeters: limit }, 'biker', new Map(), joined, { ...options, quiet, last });
  };

  test('riding on during a 60 s signal gap is no alarm: their pin is just old', () => {
    const step = ride();
    step([rider('me', 0), rider('ravi', 0)]);
    for (let s = 5; s <= 60; s += 5) {
      const g = step([rider('me', s * 16.7), rider('ravi', 0, s)]);
      if (s >= 30) expect(s * 16.7).toBeGreaterThan(500);
      expect(g.separatedCount).toBe(0);
    }
    expect(step([rider('me', 1000), rider('ravi', 900)]).separatedCount).toBe(0);
  });

  test('a friend who really stopped is caught by their next "still here"', () => {
    const step = ride();
    step([rider('me', 0), rider('ravi', 0)]);
    expect(status(step([rider('me', 900), rider('ravi', 0, 55)]), 'ravi')).toBe('together');
    expect(status(step([rider('me', 1000), rider('ravi', 0, 1)]), 'ravi')).toBe('separated');
    expect(status(step([rider('me', 1500), rider('ravi', 0, 50)]), 'ravi')).toBe('separated'); // stays so
  });

  test('my own old position starts no alarm either', () => {
    const step = ride();
    step([rider('me', 0), rider('ravi', 0)]);
    expect(step([rider('me', 0, 40), rider('ravi', 700)]).separatedCount).toBe(0);
  });

  test('wobbling around the limit alerts once, and clears below 70% of it', () => {
    const step = ride(100);
    step([rider('me', 0), rider('ravi', 0)]);
    const seen = [98, 104, 97, 103, 98, 75, 65, 98].map((m) => status(step([rider('me', 0), rider('ravi', m)]), 'ravi'));
    expect(seen).toEqual(['slow', 'separated', 'separated', 'separated', 'separated', 'separated', 'together', 'slow']);
  });

  test('meeting: together at 60 m, and still together until clearly apart', () => {
    const step = ride(500, { meetup: true });
    const seen = [70, 58, 63, 59, 80, 90, 80].map((m) => status(step([rider('me', 0), rider('ravi', m)]), 'ravi'));
    expect(seen).toEqual(['coming', 'together', 'together', 'together', 'together', 'coming', 'coming']);
  });

  test("my location goes off: a separated friend isn't suddenly back", () => {
    const step = ride();
    step([rider('me', 0), rider('ravi', 0)]);
    step([rider('me', 0), rider('ravi', 900)]);
    const g = step([rider('me', 0), rider('ravi', 900)], new Set(['me']));
    expect(status(g, 'me')).toBe('offline');
    expect(status(g, 'ravi')).toBe('separated');
  });
});

describe('lastStatusFor', () => {
  test('kept for the same ride, empty for another', () => {
    lastStatusFor('R1').set('ravi', 'separated');
    expect(lastStatusFor('R1').get('ravi')).toBe('separated');
    expect(lastStatusFor('R2').size).toBe(0);
    expect(lastStatusFor('R1').size).toBe(0);
  });
});

describe('joinedFor', () => {
  test('keeps who has met up for the same ride across screens', () => {
    joinedFor('R1').add('ravi');
    expect(joinedFor('R1').has('ravi')).toBe(true);
  });
  test('a different ride starts empty', () => {
    joinedFor('R1').add('ravi');
    expect(joinedFor('R2').has('ravi')).toBe(false);
  });
});
