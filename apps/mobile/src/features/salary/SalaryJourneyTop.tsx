import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { currentLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function useSalaryJourneyDirection() {
  const storedDirection = usePreferenceStore((state) => state.direction);
  return currentLocale() === 'ar' ? 'rtl' : storedDirection;
}

export function SalaryJourneyTop({ onBack }: { onBack: () => void }) {
  const theme = useTheme();
  const direction = useSalaryJourneyDirection();

  return (
    <View style={[styles.bar, { borderBottomColor: theme.colors.border, direction }]}>
      <Pressable
        accessibilityLabel={translate('common.back')}
        accessibilityRole="button"
        onPress={onBack}
        style={styles.back}
      >
        <DesignIcon name="back" decorative direction={direction} />
      </Pressable>
      <StyledText style={styles.title} variant="subtitle">
        {translate('planning.salary.title')}
      </StyledText>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.sm
  },
  back: {
    position: 'absolute',
    zIndex: 1,
    start: 0,
    top: 0,
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: {
    flex: 1,
    minHeight: minTouchTarget,
    textAlign: 'center',
    textAlignVertical: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: minTouchTarget
  }
});
