import { expect, test } from 'vitest';
import { isAssistiveClick, isAssistivePress } from './assistive';

test('a finger or mouse is not assistive', () => {
  expect(isAssistiveClick({ detail: 1, buttons: 0 })).toBe(false);
  expect(isAssistivePress({ width: 24, height: 24, pressure: 0.6, pointerType: 'touch' })).toBe(false);
  expect(isAssistivePress({ width: 1, height: 1, pressure: 0.5, pointerType: 'mouse' })).toBe(false);
});

test('keyboard and TalkBack are', () => {
  expect(isAssistiveClick({ detail: 0, buttons: 0 })).toBe(true);
  expect(isAssistiveClick({ detail: 1, buttons: 1 })).toBe(true);
  expect(isAssistivePress({ width: 0, height: 0, pressure: 0, pointerType: 'touch' })).toBe(true);
  expect(isAssistivePress({ width: 1, height: 1, pressure: 0, pointerType: 'mouse' })).toBe(true);
});
