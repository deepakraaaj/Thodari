/** The decisions behind "Meet a friend": when they'll arrive, and when we've met. No side effects. */

export interface Sample { at: number; m: number } // time (ms), distance left

const WINDOW_MS = 180_000;
const MIN_SPAN_MS = 30_000;
const MIN_CLOSING_MS = 0.5; // m/s; slower is standing still plus GPS noise
const MAX_ETA_MIN = 180;

export const addSample = (samples: Sample[], s: Sample): Sample[] =>
  [...samples.filter((x) => s.at - x.at <= WINDOW_MS), s];

/** Rough minutes left from how fast the gap has been closing (straight line), or null if unclear. */
export function etaMinutes(samples: Sample[]): number | null {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || last.at - first.at < MIN_SPAN_MS) return null;
  const closing = (first.m - last.m) / ((last.at - first.at) / 1000);
  if (closing < MIN_CLOSING_MS) return null;
  const min = Math.max(1, Math.round(last.m / closing / 60));
  return min <= MAX_ETA_MIN ? min : null;
}

export interface Met {
  wasApart: boolean;          // must come from somewhere else first: starting out together isn't meeting
  closeSince: number | null;
  askedAt: number | null;     // "You've met! Stop sharing?" is showing
}

export const newMet: Met = { wasApart: false, closeSince: null, askedAt: null };

export const TOGETHER_M = 60;
const APART_M = 200;
const ASK_AFTER_MS = 2 * 60_000;
export const END_AFTER_MS = 5 * 60_000;

/** `m` = distance to the friend, null when unknown (they've stopped sharing or lost signal). */
export function stepMet(met: Met, m: number | null, now: number): { met: Met; event: 'ask' | 'end' | null } {
  if (m !== null && m > APART_M) return { met: { wasApart: true, closeSince: null, askedAt: null }, event: null };
  if (met.askedAt !== null) return { met, event: now - met.askedAt >= END_AFTER_MS ? 'end' : null };
  if (m === null) return { met, event: null };
  if (m > TOGETHER_M) return { met: { ...met, closeSince: null }, event: null };

  const closeSince = met.closeSince ?? now;
  if (met.wasApart && now - closeSince >= ASK_AFTER_MS) return { met: { ...met, closeSince, askedAt: now }, event: 'ask' };
  return { met: { ...met, closeSince }, event: null };
}
