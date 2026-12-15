import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import { spacing } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';

export function BackendUnavailableState({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: colors.surfaces.page }}
      contentContainerStyle={styles.page}
    >
      <SurfaceCard style={styles.card}>
        <StateView state="error" title={title} />
        <ActionButton
          label={translate('common.back')}
          size="large"
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/(tabs)/home')
          }
        />
      </SurfaceCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: spacing.md },
  card: { gap: spacing.md }
});
