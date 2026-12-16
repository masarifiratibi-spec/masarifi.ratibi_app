import React from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { AppIcon } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';

export function UnavailableNotice({
  title,
  icon = 'info'
}: {
  title: string;
  icon?: 'info' | 'calendar';
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.notice}>
      <View style={[styles.icon, { backgroundColor: colors.iconBadges.primary.background }]}>
        <AppIcon name={icon} decorative size="lg" color={colors.iconBadges.primary.foreground} />
      </View>
      <StyledText accessibilityRole="alert" variant="subtitle" style={styles.title}>
        {title}
      </StyledText>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { alignItems: 'center', gap: spacing.md },
  icon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: { textAlign: 'center', fontSize: 18, lineHeight: 28 }
});
