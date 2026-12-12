import React from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

/**
 * Android draws edge to edge, so the window does not shrink for the keyboard
 * and a pinned footer would stay under it. Lift the footer from the bottom of
 * the root view (which already clears the system bar) to the keyboard's top.
 * The keyboard top is used rather than its height, because whether the height
 * includes the navigation bar differs between devices.
 */
export function useFooterKeyboardLift(enabled: boolean) {
  const bottomInset = React.useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const [lift, setLift] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) {
      setLift(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      const rootBottom = Dimensions.get('screen').height - bottomInset;
      setLift(Math.max(0, Math.round(rootBottom - event.endCoordinates.screenY)));
    });
    const hide = Keyboard.addListener(hideEvent, () => setLift(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [bottomInset, enabled]);
  return lift;
}
