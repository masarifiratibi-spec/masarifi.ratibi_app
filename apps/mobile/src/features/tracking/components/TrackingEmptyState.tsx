import React from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { leadingTextStyle } from '@/design-system/direction';
import { IconBadge, type DesignIconName } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function TrackingEmptyState({ icon, title, message }: {
  icon: DesignIconName;
  title: string;
  message?: string;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const { colors } = useTheme();
  const leading = leadingTextStyle(direction);

  return (
    <View style={[styles.content, { direction }]} accessibilityLiveRegion="polite">
      <IconBadge icon={icon} label={title} tone="primary" size="lg" decorative />
      <StyledText variant="subtitle" accessibilityRole="header" style={leading}>
        {title}
      </StyledText>
      {message ? (
        <StyledText style={[leading, { color: colors.content.secondary, lineHeight: 26 }]}>
          {message}
        </StyledText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.md,
    gap: spacing.md
  }
});
