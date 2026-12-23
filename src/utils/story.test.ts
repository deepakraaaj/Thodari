import { describe, expect, test } from 'vitest';
import { SCENE_MS, storyAt } from './story';

describe('storyAt', () => {
  test('starts at the chosen scene', () => expect(storyAt(1, 0, 3)).toEqual({ scene: 1, t: 0 }));
  test('runs through a scene', () => expect(storyAt(0, SCENE_MS / 2, 3)).toEqual({ scene: 0, t: 0.5 }));
  test('moves on when a scene ends', () => expect(storyAt(0, SCENE_MS, 3)).toEqual({ scene: 1, t: 0 }));
  test('goes back to the first scene after the last', () => expect(storyAt(2, SCENE_MS, 3)).toEqual({ scene: 0, t: 0 }));
  test('a single scene repeats', () => expect(storyAt(0, SCENE_MS * 1.5, 1)).toEqual({ scene: 0, t: 0.5 }));
});
