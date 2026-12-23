import type { GroupContext } from '../types';
import type { IconName } from '../components/ui/Icon';
import { ACTIVITIES } from '../components/ui/kit';

/**
 * "Track a friend" is a normal ride, recognised by its name. A new ride type would break friends
 * on older app versions, which have no settings for it. 'convoy' is the calmest fit (2 km apart).
 */
const PREFIX = 'Meet up with ';
export const MEETUP_CONTEXT: GroupContext = 'convoy';
export const meetupName = (displayName: string) => `${PREFIX}${displayName.split(' ')[0]}`;
export const isMeetup = (rideName: string) => rideName.startsWith(PREFIX);

/** What a ride is called and its icon, in lists. */
export function rideKind(ride: { name: string; context: GroupContext }): { label: string; icon: IconName } {
  return isMeetup(ride.name) ? { label: 'Tracking a friend', icon: 'users' } : ACTIVITIES[ride.context] ?? ACTIVITIES.biker;
}
