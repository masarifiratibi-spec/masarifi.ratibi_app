import React, {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import { AppState, BackHandler, Platform, StyleSheet, View } from 'react-native';

import { localDateInTimeZone } from '@/domain/financial-period';
import { AccountScopeSheet } from '@/features/accounts/AccountScopeSheet';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import type { DatePeriod } from '@/features/filters/date-period';
import { usePreferenceStore } from '@/state/preferences';

type HostState = {
  accountsReady?: boolean;
  selection: (Selection & { day: string }) | null;
  visible: 'period' | 'accounts' | null;
};

type Selection = {
  period: DatePeriod;
  onApply: (period: DatePeriod) => void;
};

export const OpenHomeAccounts = createContext<(() => void) | null>(null);
export const OpenHomePeriod = createContext<
  ((selection: Selection, prepareOnly?: boolean) => void) | null
>(null);

// Reuse only the preset list. A custom draft must never survive dismissal.
const Presets = React.memo(DateRangeSheet);
const Accounts = React.memo(AccountScopeSheet);

export function HomePeriodHost({
  isHome,
  children
}: {
  isHome: boolean;
  children: React.ReactNode;
}) {
  const [{ accountsReady, selection, visible }, setHost] = useState<HostState>({
    selection: null, visible: null
  });
  const custom = useRef(false);
  const periodOpen = isHome && visible === 'period' && selection !== null;
  const accountsOpen = isHome && visible === 'accounts';
  const open = periodOpen || accountsOpen;
  // Stage an untouched picker after Home is idle. Consume it on the first
  // open so dismissal always discards local list state. A still untouched
  // picker can stay offscreen while switching tabs without a second commit.
  useEffect(() => {
    if (Platform.OS !== 'android' || !isHome || open || accountsReady || !selection) return;
    let idle: number | undefined;
    const timer = setTimeout(() => {
      idle = requestIdleCallback(() => {
        if (AppState.currentState !== 'active') return;
        setHost((state) => state.visible ? state : { ...state, accountsReady: true });
      });
    }, 1250);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [accountsReady, isHome, open, selection]);
  const presentAccounts = useCallback(() => {
    setHost((state) => ({ ...state, accountsReady: false, visible: 'accounts' }));
  }, []);
  const present = useCallback((next: Selection, prepareOnly = false) => {
    const { timeZone } = usePreferenceStore.getState();
    const day = localDateInTimeZone(Date.now(), timeZone);
    // Commit visibility and the matching selection together, including on a
    // first tap that races idle preparation or a change of financial day.
    setHost((state) => {
      const previous = state.selection;
      if (prepareOnly && previous) return state;
      const reuse = previous?.day === day &&
        previous.period === next.period && previous.onApply === next.onApply;
      return {
        accountsReady: state.accountsReady,
        selection: reuse ? previous : { ...next, day },
        visible: prepareOnly ? state.visible : 'period'
      };
    });
  }, []);
  const onCustom = useCallback(() => {
    custom.current = true;
  }, []);
  const dismiss = useCallback(() => {
    const discard = custom.current;
    custom.current = false;
    setHost((state) => !state.visible && !discard
      ? state
      : {
          accountsReady: !discard && state.visible === 'period' && state.accountsReady,
          selection: discard ? null : state.selection,
          visible: null
        });
  }, []);
  useEffect(() => {
    if (!isHome) dismiss();
    if (!open) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => handler.remove();
  }, [dismiss, isHome, open]);

  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <OpenHomePeriod.Provider value={present}>
      <View
        collapsable={false}
        renderToHardwareTextureAndroid={isHome && selection !== null}
        style={styles.tabs}
        testID="period-host-tabs"
        pointerEvents={open ? 'none' : 'auto'}
        importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}
      >
        <OpenHomeAccounts.Provider value={presentAccounts}>
          {children}
        </OpenHomeAccounts.Provider>
      </View>
      {(accountsReady || accountsOpen) && (
        <View
          testID="home-accounts-overlay"
          collapsable={false}
          style={[StyleSheet.absoluteFill, accountsOpen ? styles.shown : styles.hidden]}
          pointerEvents={accountsOpen ? 'auto' : 'none'}
          importantForAccessibility={accountsOpen ? 'auto' : 'no-hide-descendants'}
        >
          <Accounts visible inline onDismiss={dismiss} />
        </View>
      )}
      {selection && (
        <View
          collapsable={false}
          renderToHardwareTextureAndroid={isHome}
          style={[StyleSheet.absoluteFill, periodOpen ? styles.shown : styles.hidden]}
          pointerEvents={periodOpen ? 'auto' : 'none'}
          importantForAccessibility={periodOpen ? 'auto' : 'no-hide-descendants'}
          testID="home-period-overlay"
        >
          <Presets
            key={selection.day}
            inline
            visible
            period={selection.period}
            onApply={selection.onApply}
            onCustom={onCustom}
            onDismiss={dismiss}
          />
        </View>
      )}
    </OpenHomePeriod.Provider>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1 },
  shown: { transform: [{ translateY: 0 }] },
  hidden: { transform: [{ translateY: '100%' }] }
});
