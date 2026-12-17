import React, {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';

import { localDateInTimeZone } from '@/domain/financial-period';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import type { DatePeriod } from '@/features/filters/date-period';
import { usePreferenceStore } from '@/state/preferences';

type Selection = {
  period: DatePeriod;
  onApply: (period: DatePeriod) => void;
};

export const OpenHomePeriod = createContext<
  ((selection: Selection) => void) | null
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
  const [visible, setVisible] = useState(false);
  const custom = useRef(false);
  const open = isHome && visible && selection !== null;
  const present = useCallback((next: Selection) => {
    const { timeZone } = usePreferenceStore.getState();
    const day = localDateInTimeZone(Date.now(), timeZone);
    setSelection((previous) =>
      previous?.day === day &&
      previous.period === next.period &&
      previous.onApply === next.onApply
        ? previous
        : { ...next, day }
    );
    setVisible(true);
  }, []);
  const onCustom = useCallback(() => {
    custom.current = true;
  }, []);
  const dismiss = useCallback(() => {
    if (custom.current) setSelection(null);
    custom.current = false;
    setVisible(false);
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
        style={styles.tabs}
        testID="period-host-tabs"
        pointerEvents={open ? 'none' : 'auto'}
        importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {selection && (
        <View
          style={[StyleSheet.absoluteFill, !open && styles.hidden]}
          pointerEvents={open ? 'auto' : 'none'}
          importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
          renderToHardwareTextureAndroid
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

const styles = StyleSheet.create({ tabs: { flex: 1 }, hidden: { opacity: 0 } });
