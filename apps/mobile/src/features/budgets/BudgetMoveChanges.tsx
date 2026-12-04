import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export interface MoveChangeRow {
  id: string;
  name: string;
  beforeMinor: number;
  afterMinor: number;
}

/**
 * Limits of the two categories in a move, now → after, with the change.
 * Each row reads as one sentence for screen readers: "Food: 1,400 SAR".
 */
export function BudgetMoveChanges({
  rows,
  money,
  title
}: {
  rows: MoveChangeRow[];
  money: (minor: number) => string;
  title?: string;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((s) => s.direction);
  const row: ViewStyle = {
    direction: 'ltr',
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
  };
  const start = {
    direction: 'ltr' as const,
    textAlign: direction === 'rtl' ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const iso = (text: string) => `⁦${text}⁩`;

  return (
    <View
      style={[styles.box, { backgroundColor: theme.colors.surfaces.inset }]}
      testID="budget-move-changes"
    >
      <StyledText
        variant="caption"
        style={[start, { color: theme.colors.content.secondary }]}
      >
        {title ?? translate('planning.budget.afterMove')}
      </StyledText>
      {rows.map((item) => {
        const delta = item.afterMinor - item.beforeMinor;
        return (
          <View
            key={item.id}
            accessible
            accessibilityLabel={`${item.name}: ${money(item.afterMinor)}`}
            style={[styles.row, row]}
          >
            <StyledText style={[styles.flex, styles.bold, start]} numberOfLines={1}>
              {item.name}
            </StyledText>
            <View style={[styles.figures, row]}>
              <StyledText style={{ color: theme.colors.content.muted }}>
                {iso(money(item.beforeMinor))}
              </StyledText>
              <StyledText style={{ color: theme.colors.content.muted }}>
                {direction === 'rtl' ? '←' : '→'}
              </StyledText>
              <StyledText style={styles.bold}>{iso(money(item.afterMinor))}</StyledText>
            </View>
            <StyledText
              style={[
                styles.delta,
                {
                  color:
                    delta >= 0 ? theme.colors.status.success : theme.colors.status.danger
                }
              ]}
            >
              {iso(`${delta >= 0 ? '+' : '−'}${money(Math.abs(delta))}`)}
            </StyledText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  row: { alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  figures: { alignItems: 'center', gap: 6 },
  flex: { flexBasis: '100%', flexGrow: 1 },
  bold: { fontWeight: '700' },
  delta: { fontSize: 13, fontWeight: '700' }
});
