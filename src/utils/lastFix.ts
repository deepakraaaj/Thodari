/** "Last fix 5 min ago" once a position is old; null while it's fresh. */
export function lastFix(timestamp: number, now: number): string | null {
  const min = Math.floor((now - timestamp) / 60_000);
  if (min < 2) return null;
  return `Last fix ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`} ago`;
}
