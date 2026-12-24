/**
 * TalkBack and keyboards "click" without a finger on the screen. Chrome on Android marks those
 * with a pressed button on the click itself, or sends a zero-size press first.
 */
export const isAssistiveClick = (e: { detail: number; buttons: number }): boolean => e.detail === 0 || e.buttons === 1;

export const isAssistivePress = (e: { width: number; height: number; pressure: number; pointerType: string }): boolean =>
  (e.width === 0 && e.height === 0) || (e.width === 1 && e.height === 1 && e.pressure === 0 && e.pointerType === 'mouse');
