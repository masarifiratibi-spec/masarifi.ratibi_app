import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { DesignIcon } from '@/design-system/icons';
import { leadingTextStyle } from '@/design-system/direction';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { ActionButton } from '@/design-system/components/ActionButton';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { getLegalDocument, type LegalDocumentKind } from './legal-documents';

const documents = ['terms', 'privacy'] as const;

export function LegalDocumentLinks({
  active,
  variant
}: { active?: LegalDocumentKind; variant?: 'rows' | 'buttons' }) {
  const { width, fontScale } = useWindowDimensions();
  const inline = Boolean(active) && width >= 350 * fontScale;
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  if (variant === 'rows') {
    return (
      <View style={{ direction }}>
        {documents.map((kind, index) => {
          const title = getLegalDocument(locale, kind).title;
          return (
            <Pressable
              key={kind}
              accessibilityRole="link"
              accessibilityLabel={title}
              onPress={() => router.push(`/legal?document=${kind}`)}
              style={({ pressed }) => [
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                pressed && { backgroundColor: theme.colors.surfaces.brandSubtle }
              ]}
            >
              <StyledText style={[leadingTextStyle(direction), { flex: 1 }]}>{title}</StyledText>
              <DesignIcon name="chevronEnd" direction={direction} color={theme.colors.primary} decorative />
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View style={{ gap: theme.spacing.sm, direction, flexDirection: inline ? 'row' : 'column' }}>
      {documents.map((kind) => (
        <ActionButton
          key={kind}
          label={getLegalDocument(locale, kind).title}
          style={inline ? { flex: 1 } : undefined}
          variant={kind === active ? 'primary' : 'secondary'}
          accessibilityState={{ selected: active === kind }}
          onPress={() => {
            if (!active) router.push(`/legal?document=${kind}`);
            else if (kind !== active) router.setParams({ document: kind });
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTouchTarget,
    paddingVertical: spacing.sm,
    gap: spacing.sm
  }
});
