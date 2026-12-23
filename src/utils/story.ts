/** How long each scene of the first screen's picture story lasts. */
export const SCENE_MS = 5200;

/** Which scene is showing, and how far through it we are (0 to 1). */
export function storyAt(first: number, elapsedMs: number, count: number): { scene: number; t: number } {
  const n = Math.floor(elapsedMs / SCENE_MS);
  return { scene: (first + n) % count, t: elapsedMs / SCENE_MS - n };
}
