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
        { backgroundColor: colors.primary }
      ]}>
        <AppIcon name={icon} decorative size="lg" color={colors.textInverse} />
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
  notice: { alignItems: 'center', gap: spacing.sm },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center'
  },
  detail: { textAlign: 'center', fontSize: 16, lineHeight: 27 },
  title: { marginTop: spacing.lg, textAlign: 'center', fontWeight: '700', fontSize: 22, lineHeight: 32 }
});
