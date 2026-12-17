import React, {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';

import { localDateInTimeZone } from '@/domain/financial-period';
import { AccountScopeSheet } from '@/features/accounts/AccountScopeSheet';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import type { DatePeriod } from '@/features/filters/date-period';
import { usePreferenceStore } from '@/state/preferences';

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

export function HomePeriodHost({
  isHome,
  children
}: {
  isHome: boolean;
  children: React.ReactNode;
}) {
  const [selection, setSelection] = useState<
    (Selection & { day: string }) | null
  >(null);
  const [visible, setVisible] = useState<'accounts' | 'period' | null>(null);
  const custom = useRef(false);
  const periodOpen = isHome && visible === 'period' && selection !== null;
  const accountsOpen = isHome && visible === 'accounts';
  const open = periodOpen || accountsOpen;
  const presentAccounts = useCallback(() => setVisible('accounts'), []);
  const present = useCallback((next: Selection, prepareOnly = false) => {
    const { timeZone } = usePreferenceStore.getState();
    const day = localDateInTimeZone(Date.now(), timeZone);
    if (prepareOnly) {
      setSelection((previous) => previous ?? { ...next, day });
      return;
    }
    setSelection((previous) =>
      previous?.day === day &&
      previous.period === next.period &&
      previous.onApply === next.onApply
        ? previous
        : { ...next, day }
    );
    setVisible('period');
  }, []);
  const onCustom = useCallback(() => {
    custom.current = true;
  }, []);
  const dismiss = useCallback(() => {
    if (custom.current) setSelection(null);
    custom.current = false;
    setVisible(null);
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
      {accountsOpen && (
        <View style={StyleSheet.absoluteFill} testID="home-accounts-overlay">
          <AccountScopeSheet visible inline onDismiss={dismiss} />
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
