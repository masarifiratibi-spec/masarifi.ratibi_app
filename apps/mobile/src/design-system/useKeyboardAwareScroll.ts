import { useContext, useEffect, useRef, useState } from 'react';
import { NavigationContext } from '@react-navigation/native';
import {
  Dimensions,
  Keyboard,
  Platform,
  TextInput,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView
} from 'react-native';

/**
 * Keeps the focused field above the keyboard inside a ScrollView.
 *
 * Android draws edge to edge since Expo 55, so the window no longer shrinks
 * when the keyboard opens and a field low on the screen ends up under it.
 * The hook adds the keyboard height as bottom room and scrolls just enough to
 * show the focused field with a small gap.
 */
export function useKeyboardAwareScroll(gap = 32) {
  const scrollRef = useRef<ScrollView>(null);
  const offset = useRef(0);
  const [keyboardInset, setKeyboardInset] = useState(0);
  // Screens under the current one stay mounted in a stack and hear the same
  // keyboard events. Only the focused screen should react, or the one behind
  // scrolls too and the user comes back to a moved page.
  const navigation = useContext(NavigationContext);
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let timer: ReturnType<typeof setTimeout> | undefined;

    let generation = 0;
    const cancel = () => {
      generation++;
      clearTimeout(timer);
    };

    const show = Keyboard.addListener(showEvent, (event) => {
      cancel();
      const token = generation;
      const input = TextInput.State.currentlyFocusedInput?.();
      const parent = scrollRef.current?.getNativeScrollRef();
      const active = () => generation === token &&
        (!navigationRef.current || navigationRef.current.isFocused()) &&
        TextInput.State.currentlyFocusedInput?.() === input;
      if (!input || !parent || !active()) return;
      // A modal sheet can own the focus while the route underneath is still active.
      input.measureLayout(parent, () => {
        if (!active()) return;
        setKeyboardInset(event.endCoordinates.height);
        timer = setTimeout(() => {
          if (!active()) return;
          input.measureInWindow((_x, y, _width, height) => {
            if (!active()) return;
            const top = Math.min(event.endCoordinates.screenY,
              Dimensions.get('window').height - event.endCoordinates.height);
            const hidden = y + height + gap - top;
            if (hidden > 0) scrollRef.current?.scrollTo({ y: offset.current + hidden, animated: true });
          });
        }, Platform.OS === 'ios' ? 0 : 60);
      }, () => {});
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      cancel();
      setKeyboardInset(0);
    });
    return () => {
      cancel();
      show.remove();
      hide.remove();
    };
  }, [gap]);

  return {
    scrollRef,
    keyboardInset,
    scrollProps: {
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: 16,
      keyboardShouldPersistTaps: 'handled' as const
    }
  };
}
