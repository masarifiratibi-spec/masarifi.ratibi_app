import React from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';

import { useKeyboardAwareScroll } from '@/design-system/useKeyboardAwareScroll';

/**
 * A ScrollView that keeps the focused field above the keyboard. It adds room
 * under the content while the keyboard is open, so a field near the bottom
 * can scroll clear of it.
 */
export function KeyboardAwareScrollView({ children, onScroll, ...props }: ScrollViewProps) {
  const keyboard = useKeyboardAwareScroll();
  return (
    <ScrollView
      ref={keyboard.scrollRef}
      {...keyboard.scrollProps}
      {...props}
      onScroll={(event) => {
        keyboard.scrollProps.onScroll(event);
        onScroll?.(event);
      }}
    >
      {children}
      {keyboard.keyboardInset ? <View style={{ height: keyboard.keyboardInset }} /> : null}
    </ScrollView>
  );
}
