import { useContext } from 'react';
import { Platform } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { router } from 'expo-router';

// Let nested stacks bubble the back action to their parent. A direct link
// without a previous screen still needs the destination-specific fallback.
export function useOverviewBack(fallback: () => void) {
  const navigation = useContext(NavigationContext);
  return () => {
    if (Platform.OS === 'android' && navigation?.canGoBack()) navigation.goBack();
    else if (router.canGoBack()) router.back();
    else fallback();
  };
}
