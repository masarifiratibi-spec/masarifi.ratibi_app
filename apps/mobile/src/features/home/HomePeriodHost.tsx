import React, { createContext, useEffect, useState } from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';

import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import type { DatePeriod } from '@/features/filters/date-period';

type Selection = {
  period: DatePeriod;
  onApply: (period: DatePeriod) => void;
};

export const OpenHomePeriod = createContext<((selection: Selection) => void) | null>(null);

// Keep the sheet above the tab bar, outside the scrolling Home content. Other
// sheets still own a native window, including those opened from another modal.
export function HomePeriodHost({ isHome, children }: {
  isHome: boolean;
  children: React.ReactNode;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const open = isHome && selection !== null;
  useEffect(() => {
    if (!isHome) setSelection(null);
    if (!open) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelection(null);
      return true;
    });
    return () => handler.remove();
  }, [isHome, open]);

  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <OpenHomePeriod.Provider value={setSelection}>
      <View
        style={styles.tabs}
        testID="period-host-tabs"
        pointerEvents={open ? 'none' : 'auto'}
        importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {open && (
        <View style={StyleSheet.absoluteFill} testID="home-period-overlay">
          <DateRangeSheet
            inline
            visible
            period={selection.period}
            onApply={selection.onApply}
            onDismiss={() => setSelection(null)}
          />
        </View>
      )}
    </OpenHomePeriod.Provider>
  );
}

const styles = StyleSheet.create({ tabs: { flex: 1 } });
