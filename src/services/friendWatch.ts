/**
 * Friend approach alert: as a watched friend gets within each breakpoint of the
 * meeting point, ring a different tone (single chime, double chime, full alarm).
 */

export type FriendTone = 'chime1' | 'chime2' | 'alarm';

/** Tone for breakpoint `index` of `count` (outermost first): last one is the alarm. */
export function toneFor(index: number, count: number): FriendTone {
  if (index === count - 1) return 'alarm';
  return index === 0 ? 'chime1' : 'chime2';
}

/**
 * breakpointsM descending. prevFired undefined = friend not seen yet: whatever they're
 * already inside counts as passed, silently. Fired never goes down, so GPS jitter at an
 * edge can't re-ring, and a jump past several breakpoints rings only the innermost.
 */
export function stepFriend(distanceM: number, breakpointsM: number[], prevFired: number | undefined):
  { fired: number; tone: FriendTone | null; breakpointM: number | null } {
  const inside = breakpointsM.filter((bp) => distanceM <= bp).length;
  if (prevFired === undefined) return { fired: inside, tone: null, breakpointM: null };
  if (inside <= prevFired) return { fired: prevFired, tone: null, breakpointM: null };
  return { fired: inside, tone: toneFor(inside - 1, breakpointsM.length), breakpointM: breakpointsM[inside - 1] };
}
