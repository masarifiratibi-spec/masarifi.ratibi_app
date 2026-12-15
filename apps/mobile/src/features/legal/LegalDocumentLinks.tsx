import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { ActionButton } from '@/design-system/components/ActionButton';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { getLegalDocument, type LegalDocumentKind } from './legal-documents';

export function LegalDocumentLinks({ active }: { active?: LegalDocumentKind }) {
  const { width, fontScale } = useWindowDimensions();
  const inline = Boolean(active) && width >= 350 * fontScale;
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm, direction, flexDirection: inline ? 'row' : 'column' }}>
      {(['terms', 'privacy'] as const).map((kind) => (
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
