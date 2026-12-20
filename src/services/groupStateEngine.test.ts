import { describe, expect, test } from 'vitest';
import { computeGroupState, joinedFor, type RawMemberData } from './groupStateEngine';
import { getContextDefaults } from '../utils/contextDefaults';

const BASE = { lat: 12.9653, lng: 80.2461 };
const M_PER_DEG_LAT = 111195;
const settings = { ...getContextDefaults('biker'), separationThresholdMeters: 500 };

function rider(id: string, metersNorth: number): RawMemberData {
  return {
    location: {
      room_id: 'r', user_id: id, latitude: BASE.lat + metersNorth / M_PER_DEG_LAT, longitude: BASE.lng,
      accuracy: 10, speed: null, heading: null, updated_at: new Date().toISOString(),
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
