import React from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { AppIcon, type AppIconName } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';

export function UnavailableNotice({
  title,
  detail,
  icon = 'info'
}: {
  title: string;
  detail?: string;
  icon?: AppIconName;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.notice}>
      <View style={[
        styles.icon,
        { backgroundColor: colors.iconBadges.primary.background }
      ]}>
        <AppIcon name={icon} decorative size="lg" color={colors.iconBadges.primary.foreground} />
      </View>
      <StyledText accessibilityRole="alert" variant="subtitle" style={styles.title}>
        {title}
      </StyledText>
      {detail ? (
        <StyledText style={[styles.detail, { color: colors.content.primary }]}>
          {detail}
        </StyledText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { alignItems: 'center', gap: spacing.lg },
  icon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center'
  },
  detail: { textAlign: 'center', fontSize: 16, lineHeight: 27 },
  title: { textAlign: 'center', fontWeight: '700', fontSize: 20, lineHeight: 30 }
});
