import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { translate } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import { radius, spacing } from '@/design-system/tokens';

const useNotice = create<{ receipt: object | null }>(() => ({ receipt: null }));

export function announceTransactionEdit() {
  useNotice.setState({ receipt: {} });
}

export function TransactionEditNotice() {
  const receipt = useNotice((state) => state.receipt);
  const { colors } = useTheme();
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => useNotice.setState({ receipt: null }), 3500);
    return () => clearTimeout(timer);
  }, [receipt]);
  if (!receipt) return null;
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', top: top + spacing.sm, left: spacing.md, right: spacing.md,
      zIndex: 20, borderRadius: radius.md, padding: spacing.md,
      backgroundColor: colors.surfaces.card, borderWidth: 1, borderColor: colors.status.success
    }}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
        style={{ color: colors.status.success, textAlign: 'center', fontWeight: '700' }}>
        {translate('coreFinance.manual.edited')}
      </Text>
    </View>
  );
}
