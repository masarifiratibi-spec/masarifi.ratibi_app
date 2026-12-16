import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ActionButton } from '@/design-system/components/ActionButton';
import { colorTokens, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';

type Props = {
  label: string;
  testID?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function PlanningConfirmationActions({ label, testID, onConfirm, onCancel }: Props) {
  const theme = useTheme();
  // The confirmation can replace a trigger at the same touch position.
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setReady(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.actions}>
      <ActionButton
        size="large"
        testID={testID}
        disabled={!ready}
        label={label}
        variant="destructive"
        style={styles.confirm}
        labelStyle={styles.confirmLabel}
        onPress={onConfirm}
      />
      <ActionButton
        size="large"
        label="coreFinance.cancel"
        variant="secondary"
        style={{ borderRadius: spacing.md, borderWidth: 1.5, borderColor: theme.colors.primary }}
        onPress={onCancel}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.lg, marginTop: spacing.md },
  confirm: { borderRadius: spacing.md, backgroundColor: colorTokens.financial.negative, borderColor: colorTokens.financial.negative },
  confirmLabel: { color: colorTokens.surface.white }
});
