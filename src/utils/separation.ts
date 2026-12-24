import type { MemberLocation } from '../types';

/**
 * Who to announce, given who has been announced as separated so far. Someone who drops out of
 * sight (no signal, paused, left) isn't back: "all clear" needs them seen with the group again.
 */
export function stepSeparation(announced: Set<string>, members: MemberLocation[]) {
  const status = new Map(members.map((m) => [m.userId, m.status]));
  const back = [...announced].filter((id) => status.get(id) === 'together' || status.get(id) === 'slow');
  const newly = members.filter((m) => m.status === 'separated' && !announced.has(m.userId));
  const away = [...announced].filter((id) => status.has(id) && !back.includes(id)); // gone from the ride: nothing to wait for
  const next = new Set([...away, ...newly.map((m) => m.userId)]);
  const allClear = back.length > 0 && next.size === 0 && [...announced].every((id) => back.includes(id));
  return { announced: next, newly, allClear };
}
