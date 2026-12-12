import React, { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { fontFamilyForLocale } from '@/design-system/typography';
import { translate } from '@/localization/i18n';
import type { MessageKey } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

import {
  type DeviceNotificationStatus,
  useDeviceNotificationStatus,
  useOpenNotificationSettings,
  useRequestNotificationPermission
} from './notification-preferences-queries';
import { type PillTone, SoftPill } from './PreferenceRows';

/**
 * Says honestly what this phone can receive. Permission and account
 * registration are separate steps, so each failure has its own text and fix.
 * The fix sits inside the card, and the note under it says what still works.
 */
export function DeviceNotificationStatusCard() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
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
  const tone: PillTone =
    value === 'registered'
      ? 'success'
      : value === 'registration_failed' || value === 'not_requested'
        ? 'warning'
        : value === 'unsupported'
          ? 'neutral'
          : 'danger';
  const blocked = value === 'denied' || value === 'permanently_denied';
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
  const note: MessageKey | null = !value
    ? null
    : value === 'registered' || value === 'unsupported'
      ? 'notifications.device.note.registered'
      : value === 'registration_failed'
        ? 'notifications.device.note.unlinked'
        : 'notifications.device.note.blocked';
  const text = {
    direction: 'ltr' as const,
    textAlign: isRtl ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: blocked
            ? theme.colors.iconBadges.danger.border
            : theme.colors.borders.default
        }
      ]}
    >
      <View
        style={[
          styles.header,
          { direction: 'ltr', flexDirection: isRtl ? 'row-reverse' : 'row' }
        ]}
      >
        <View style={styles.text}>
          <StyledText
            accessibilityRole="header"
            style={[
              styles.title,
              text,
              {
                color: theme.colors.content.primary,
                fontFamily: fontFamilyForLocale(locale, 600)
              }
            ]}
          >
            {translate('notifications.device.title')}
          </StyledText>
          <StyledText
            variant="caption"
            style={[styles.sub, text, { color: theme.colors.content.secondary }]}
          >
            {value
              ? translate(`notifications.device.detail.${value}` as MessageKey)
              : translate('notifications.device.checking')}
          </StyledText>
        </View>
        {value ? (
          <View
            accessible
            accessibilityLabel={translate(
              `notifications.device.status.${value}` as MessageKey
            )}
          >
            <SoftPill
              label={translate(`notifications.device.status.${value}` as MessageKey)}
              tone={tone}
            />
          </View>
        ) : null}
      </View>
      {action ? (
        <View style={styles.action}>
          <ActionButton
            size="large"
            label={translate(action.label)}
            variant="primary"
            loading={action.busy}
            onPress={action.run}
          />
        </View>
      ) : null}
      {note ? (
        <StyledText
          variant="caption"
          style={[
            styles.note,
            text,
            { color: theme.colors.content.secondary, marginTop: action ? 10 : 8 }
          ]}
        >
          {translate(note)}
        </StyledText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14
  },
  header: { alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 22 },
  sub: { fontSize: 12.5, lineHeight: 19 },
  action: { marginTop: 12 },
  note: { fontSize: 12.5, lineHeight: 20 }
});
