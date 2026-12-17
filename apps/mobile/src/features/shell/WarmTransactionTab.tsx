import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { useStartupContentVisible } from '@/design-system/components/feedback/StartupLoadingBoundary';

type Props = {
  initialHome: boolean;
  navigation: {
    isFocused(): boolean;
    preload(name: 'transactions'): void;
  };
};

// Prepare the first ledger visit only after the admitted Home is visible.
// Never preload over a deep link or after the user has switched tabs.
export function WarmTransactionTab({ initialHome, navigation }: Props) {
  const visible = useStartupContentVisible();
  const done = useRef(false);
  useEffect(() => {
    if (!initialHome) done.current = true;
    if (Platform.OS !== 'android' || !visible || done.current) return;
    let idle: number | undefined;
    const timer = setTimeout(() => {
      idle = requestIdleCallback(() => {
        done.current = true;
        if (AppState.currentState === 'active' && navigation.isFocused()) {
          navigation.preload('transactions');
        }
      });
    }, 3000);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [initialHome, navigation, visible]);
  return null;
}
