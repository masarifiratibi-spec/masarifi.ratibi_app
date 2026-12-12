import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from './ActionButton';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function SensitiveValue({
  value,
  revealed,
  onReveal,
  onHide
}: {
  value: string;
  revealed: boolean;
  onReveal: () => void;
  onHide: () => void;
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);

  return (
    <View style={styles.stack}>
      <Text
        accessibilityLabel={revealed ? value : translate('designSystem.privacy.hidden', locale)}
        style={[styles.value, { color: theme.colors.textPrimary }]}
      >
        {revealed ? value : '****'}
      </Text>
      <ActionButton
        label={translate(revealed ? 'designSystem.action.hide' : 'designSystem.action.reveal', locale)}
        variant="secondary"
        onPress={revealed ? onHide : onReveal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 8
  },
  value: {
    fontVariant: ['tabular-nums'],
    minWidth: 88
  }
});
