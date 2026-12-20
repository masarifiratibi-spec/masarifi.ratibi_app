import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { editorialFontFamilyForLocale } from '@/design-system/typography';
import { useTheme } from '@/state/theme-context';

// A separate LTR run keeps the English mark legible inside RTL account rows.
export function AccountCardBadge({ kind }: { kind: 'Debit' | 'Credit' }) {
  const { colors } = useTheme();
  const tone = kind === 'Credit' ? colors.iconBadges.info : colors.iconBadges.primary;
  return (
    <Text
      style={[styles.badge, { color: tone.foreground, backgroundColor: tone.background }]}
    >
      {kind}
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    writingDirection: 'ltr',
    fontFamily: editorialFontFamilyForLocale('en', 600),
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: 'hidden'
  }
});
