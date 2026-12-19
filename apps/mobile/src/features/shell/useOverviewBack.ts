import { useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { router } from 'expo-router';

// Let nested stacks bubble the back action to their parent. A direct link
// without a previous screen still needs the destination-specific fallback.
export function useOverviewBack(fallback: () => void) {
  const navigation = useContext(NavigationContext);
  // Preloaded screens receive a new navigation object when pushed. Keep the
  // press handler stable while always dispatching against the committed route.
  const latest = useRef({ navigation, fallback });
  useLayoutEffect(() => {
    latest.current = { navigation, fallback };
  }, [navigation, fallback]);
  return useCallback(() => {
    const { navigation, fallback } = latest.current;
    if (Platform.OS === 'android' && navigation) {
      // canGoBack simulates a pop. A non-root stack entry already has a
      // predecessor. Nested roots still need the parent lookup.
      const state = navigation.getState?.();
      if ((state?.type === 'stack' && state.index > 0) || navigation.canGoBack()) {
        navigation.goBack();
        return;
      }
    }
    if (router.canGoBack()) router.back();
    else fallback();
  }, []);
}
