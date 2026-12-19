import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { useStartupContentVisible } from '@/design-system/components/feedback/StartupLoadingBoundary';

type Props = {
  initialHome: boolean;
  navigation: {
    isFocused(): boolean;
    preload(name: 'transactions' | 'reports' | 'more'): void;
  };
};

// Prepare the first ledger visit only after the admitted Home is visible.
// Never preload over a deep link or after the user has switched tabs.
export function WarmTransactionTab({ initialHome, navigation }: Props) {
  const visible = useStartupContentVisible();
  const attempted = useRef(new Set<'transactions' | 'reports' | 'more'>());
  const leftHome = useRef(false);
  useEffect(() => {
    if (!initialHome) leftHome.current = true;
    if (leftHome.current || Platform.OS !== 'android' || !visible) return;

    // Stagger tab preparation. More's section prefetch still requires focus.
    const idle: number[] = [];
    const schedule = (tab: 'transactions' | 'reports' | 'more', delay: number) =>
      setTimeout(() => {
        if (attempted.current.has(tab)) return;
        idle.push(requestIdleCallback(() => {
          if (leftHome.current || AppState.currentState !== 'active' || !navigation.isFocused()) return;
          attempted.current.add(tab);
          navigation.preload(tab);
        }));
      }, delay);
    const timers = [
      schedule('transactions', 3000),
      schedule('reports', 5500),
      schedule('more', 8500)
    ];
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      idle.forEach((handle) => cancelIdleCallback(handle));
    };
  }, [initialHome, navigation, visible]);
  return null;
}
