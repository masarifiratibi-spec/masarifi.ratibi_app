import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AppIcon } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { UnavailableNotice } from './UnavailableNotice';

type Props = React.ComponentProps<typeof UnavailableNotice> & {
  backLabel?: string;
  onBack: () => void;
  children?: React.ReactNode;
};

export function UnavailablePage({ title, icon, detail, backLabel, onBack, children }: Props) {
  const { colors } = useTheme();
  const direction = usePreferenceStore(state => state.direction);
  return (
    <ScrollView
      style={{ backgroundColor: colors.surfaces.page }}
      contentContainerStyle={styles.page}
    >
      <SurfaceCard style={styles.card}>
        <UnavailableNotice title={title} icon={icon} detail={detail} />
        <View style={styles.actions}>
          {children}
          <ActionButton
            emphasized={!children}
            variant={children ? 'secondary' : 'primary'}
            style={children ? { borderColor: colors.primary } : undefined}
            labelStyle={children ? { color: colors.content.primary } : undefined}
            icon={
              <AppIcon
                name="back"
                direction={direction}
                decorative
                color={children ? colors.content.primary : colors.textInverse}
              />
            }
            label={backLabel ?? translate('common.back')}
            size="large"
            onPress={onBack}
          />
        </View>
      </SurfaceCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  actions: { gap: spacing.md },
  card: {
    gap: 28,
    paddingVertical: 32,
    paddingHorizontal: spacing.xl,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center'
  }
});
