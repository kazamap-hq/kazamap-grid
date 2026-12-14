/**
 * Whether the key is part of an IME composition. Safari sends the Enter that commits a composition with
 * isComposing: false and keyCode: 229, so both are checked
 */
export const isComposingKey = (e: { nativeEvent: KeyboardEvent } | KeyboardEvent): boolean => {
  const native = 'nativeEvent' in e ? e.nativeEvent : e;
  return native.isComposing || native.keyCode === 229;
};
