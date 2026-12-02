import React, { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { translate } from '@/localization/i18n';
import type { MessageKey } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';

import {
  type DeviceNotificationStatus,
  useDeviceNotificationStatus,
  useOpenNotificationSettings,
  useRequestNotificationPermission
} from './notification-preferences-queries';

/**
 * Says honestly what this phone can receive. Permission and account
 * registration are separate steps, so each failure has its own text and fix.
 */
export function DeviceNotificationStatusCard() {
  const theme = useTheme();
  const status = useDeviceNotificationStatus();
  const request = useRequestNotificationPermission();
  const openSettings = useOpenNotificationSettings();
  const refetch = status.refetch;

  useEffect(() => {
    // Coming back from the system settings must show the new state.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refetch();
    });
    return () => subscription.remove();
  }, [refetch]);

  const value: DeviceNotificationStatus | null = status.data ?? null;
  const tone =
    value === 'registered'
      ? { bg: theme.colors.surfaces.brandSubtle, fg: theme.colors.status.success }
      : value === 'registration_failed' || value === 'not_requested'
        ? { bg: theme.colors.surfaces.attention, fg: theme.colors.status.warning }
        : { bg: theme.colors.surfaces.inset, fg: theme.colors.status.danger };
  const action =
    value === 'not_requested' || value === 'denied'
      ? {
          label: 'notifications.device.action.allow' as const,
          busy: request.isPending,
          run: () => request.mutate()
        }
      : value === 'permanently_denied'
        ? {
            label: 'notifications.device.action.openSettings' as const,
            busy: openSettings.isPending,
            run: () => openSettings.mutate()
          }
        : value === 'registration_failed'
          ? {
              label: 'notifications.device.action.retry' as const,
              busy: status.isFetching,
              run: () => void refetch()
            }
          : null;

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.header}>
        <View style={styles.text}>
          <StyledText variant="subtitle">
            {translate('notifications.device.title')}
          </StyledText>
          <StyledText variant="caption">
            {value
              ? translate(`notifications.device.detail.${value}` as MessageKey)
              : translate('notifications.device.checking')}
          </StyledText>
        </View>
        {value ? (
          <View
            accessibilityLabel={translate(
              `notifications.device.status.${value}` as MessageKey
            )}
            style={[styles.pill, { backgroundColor: tone.bg }]}
          >
            <StyledText variant="caption" style={{ color: tone.fg }}>
              {translate(`notifications.device.status.${value}` as MessageKey)}
            </StyledText>
          </View>
        ) : null}
      </View>
      {action ? (
        <ActionButton
          label={translate(action.label)}
          variant={value === 'registration_failed' ? 'primary' : 'secondary'}
          loading={action.busy}
          onPress={action.run}
        />
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }
});
