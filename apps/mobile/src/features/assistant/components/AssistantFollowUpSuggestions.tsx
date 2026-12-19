import React from 'react';
import { View, ScrollView, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { radius, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
import type { ThemeColors } from '@/design-system/tokens';

export interface AssistantFollowUpSuggestionsProps {
  onSelectSuggestion: (prompt: string) => void;
  disabled?: boolean;
}

export function AssistantFollowUpSuggestions({
  onSelectSuggestion,
  disabled = false
}: AssistantFollowUpSuggestionsProps) {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const direction = usePreferenceStore((state) => state.direction);

  const { width, fontScale } = useWindowDimensions();
  const chipWidth = Math.floor((width - 2 * spacing.md - 2 * spacing.xs) / 3);
  const wrap = fontScale <= 1.3 && chipWidth >= 94;
  const followUps = [
    {
      id: 'highest',
      label: translate('assistant.suggestions.highest')
    },
    {
      id: 'saving',
      label: translate('assistant.capabilities.savings')
    },
    {
      id: 'summary',
      label: translate('assistant.suggestions.spending')
    }
  ];

  const row = [
    styles.container,
    direction === 'rtl' ? styles.rtl : styles.ltr
  ];
  const chips = followUps.map((item) => (
    <Pressable
      key={item.id}
      testID={`follow-up-${item.id}`}
      onPress={() => !disabled && onSelectSuggestion(item.label)}
      disabled={disabled}
      style={({ pressed }) => [
        styles.chip,
        wrap && { width: chipWidth },
        pressed && styles.chipPressed
      ]}
      accessibilityRole="button"
      accessibilityLabel={item.label}
    >
      <StyledText style={styles.chipText}>{item.label}</StyledText>
    </Pressable>
  ));
  // The normal layout fits all three actions without a native scroll container.
  if (wrap) return <View style={row}>{chips}</View>;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={row}
      style={styles.scrollView}
    >
      {chips}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  scrollView: {
    flexGrow: 0,
    minHeight: 48
  },
  rtl: { flexDirection: 'row-reverse' },
  ltr: { flexDirection: 'row' },
  container: {
    direction: 'ltr',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md
  },
  chip: {
    alignItems: 'center',
    backgroundColor: colors.surfaces.card,
    borderColor: colors.borders.default,
    minHeight: 48,
    borderRadius: radius.control,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs
  },
  chipPressed: {
    backgroundColor: colors.surfaces.brandSubtle,
    borderColor: colors.content.link
  },
  chipText: {
    color: colors.content.primary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    fontWeight: '600'
  }
});
