import React, { useCallback, useState } from 'react';
import { Platform, Pressable, View, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { StyledText } from '@/components/StyledText';
import { leadingTextStyle, layoutDirectionStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { translate } from '@/localization/i18n';
import { financialResetRuntimeAvailable } from '@/services/financial-reset';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { FinancialResetDialog } from './FinancialResetDialog';
import { financialResetStateQuery } from './financial-reset-queries';

export function FinancialResetCard({ ownerId }: { ownerId: string }) {
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  useFocusEffect(
    useCallback(() => {
      const prepare = () => {
        if (financialResetRuntimeAvailable()) {
          void queryClient.prefetchQuery(financialResetStateQuery(ownerId));
        }
      };
      if (Platform.OS !== 'android') return prepare();
      // This card is below the fold. Don't start an optional read while the
      // previous screen is being removed, or after leaving the menu.
      const timer = setTimeout(prepare, 350);
      return () => clearTimeout(timer);
    }, [ownerId, queryClient])
  );

  if (!financialResetRuntimeAvailable()) return null;
  const direction = locale === 'ar' ? 'rtl' : 'ltr';
  const label = translate('financialReset.title', locale);
  const subtitle = translate('financialReset.subtitle', locale);
  return (
    <View
      style={[
        styles.card,
        {
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface
        }
      ]}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${label}, ${subtitle}`}
        onPress={() => setConfirming(true)}
        style={({ pressed }) => [
          layoutDirectionStyle(direction),
          {
            flexDirection: 'row',
            alignItems: 'center',
            padding: theme.spacing.lg,
            gap: theme.spacing.md,
            backgroundColor: pressed ? theme.colors.surfaceMuted : theme.colors.surface
          }
        ]}
      >
        <DesignIcon name="warning" label={label} color={theme.colors.status.danger} decorative />
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          <StyledText variant="subtitle" style={leadingTextStyle(direction)}>{label}</StyledText>
          <StyledText style={[leadingTextStyle(direction), { color: theme.colors.content.secondary }]}>
            {subtitle}
          </StyledText>
        </View>
        <DesignIcon name="chevronEnd" label={label} direction={direction} color={theme.colors.textSecondary} decorative />
      </Pressable>
      {confirming ? (
        <FinancialResetDialog
          ownerId={ownerId}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    overflow: 'hidden'
  }
});
