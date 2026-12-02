import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import {
  notificationGroupReadiness,
  notificationGroupSchema
} from '@/domain/notification-groups';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { NavigationRow } from '@/design-system/components/navigation/GroupedList';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

import { DeviceNotificationStatusCard } from './DeviceNotificationStatusCard';
import { useDeviceNotificationStatus } from './notification-preferences-queries';
import { useNotificationPreferenceEditor } from './use-notification-preference-editor';

export function NotificationPreferencesScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const editor = useNotificationPreferenceEditor();
  const device = useDeviceNotificationStatus();
  const { preferences, value } = editor;

  const back = () =>
    router.canGoBack() ? router.back() : router.replace('/(tabs)/more');
  const frame = (children: React.ReactNode) => (
    <View style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}>
      <AppBar
        variant="page"
        direction={direction}
        title={t('appShell.shell.notifications')}
        onBack={back}
      />
      {children}
    </View>
  );

  if (preferences.isLoading || preferences.isPending)
    return frame(<View accessibilityState={{ busy: true }} />);
  if (preferences.isError || !value) {
    const offline =
      (preferences.error as { code?: string } | null)?.code === 'offline';
    return frame(
      <StateView
        state={offline ? 'offline' : 'error'}
        title={t(
          offline
            ? 'notifications.preferences.offline'
            : 'notifications.preferences.loadError'
        )}
        actionLabel={t('notifications.preferences.retry')}
        onAction={() => preferences.refetch()}
      />
    );
  }

  const quiet = value.quietHours;
  const waitingForPhone =
    device.data !== undefined &&
    device.data !== 'registered' &&
    device.data !== 'unsupported';

  return frame(
    <ScrollView contentContainerStyle={styles.stack}>
      <DeviceNotificationStatusCard />

      <SurfaceCard style={styles.section}>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: theme.colors.textPrimary }]}
        >
          {t('notifications.groups.title')}
        </Text>
        {notificationGroupSchema.options.map((group) => (
          <SwitchRow
            key={group}
            label={t(`notifications.groups.${group}.label`)}
            subtext={
              notificationGroupReadiness[group] === 'upcoming'
                ? `${t(`notifications.groups.${group}.description`)} · ${t('notifications.groups.upcoming')}`
                : t(`notifications.groups.${group}.description`)
            }
            value={value.groupEnabled[group]}
            onValueChange={(enabled) =>
              editor.toggle({ kind: 'group', key: group }, enabled)
            }
          />
        ))}
        {waitingForPhone ? (
          <Text style={[styles.caption, { color: theme.colors.textSecondary }]}>
            {t('notifications.groups.waitingPermission')}
          </Text>
        ) : null}
      </SurfaceCard>

      <SurfaceCard style={styles.section}>
        <SwitchRow
          label={t('notifications.email.label')}
          subtext={t('notifications.email.description')}
          value={value.emailCopyEnabled}
          onValueChange={(enabled) => editor.toggle({ kind: 'email' }, enabled)}
        />
      </SurfaceCard>

      <SurfaceCard style={styles.section}>
        <NavigationRow
          label={t('notifications.preferences.quietRow')}
          value={
            quiet.enabled
              ? translateDynamic('notifications.preferences.quietRange', {
                  start: quiet.start,
                  end: quiet.end
                })
              : t('notifications.preferences.quietOff')
          }
          onPress={() => router.push('/notifications/quiet-hours')}
        />
        <NavigationRow
          label={t('notifications.preferences.otherRow')}
          description={t('notifications.preferences.otherDescription')}
          onPress={() => router.push('/notifications/other')}
        />
      </SurfaceCard>

      <SwitchSaveError editor={editor} />

      <Text style={[styles.caption, { color: theme.colors.textSecondary }]}>
        {t('notifications.preferences.inAppNote')}
      </Text>
    </ScrollView>
  );
}

export function SwitchSaveError({
  editor
}: {
  editor: Pick<
    ReturnType<typeof useNotificationPreferenceEditor>,
    'failedSwitch' | 'retry'
  >;
}) {
  const theme = useTheme();
  if (!editor.failedSwitch) return null;
  return (
    <View style={styles.error}>
      <Text accessibilityRole="alert" style={{ color: theme.colors.status.danger }}>
        {translateDynamic('notifications.preferences.switchSaveError', {
          label: switchLabel(editor.failedSwitch)
        })}
      </Text>
      <ActionButton
        label={t('notifications.preferences.switchRetry')}
        variant="secondary"
        onPress={editor.retry}
      />
    </View>
  );
}

export function switchLabel(id: string) {
  if (id === 'email') return t('notifications.email.label');
  if (id.startsWith('group:'))
    return t(`notifications.groups.${id.slice(6)}.label`);
  return t(`notifications.preferences.category.${id.slice(9)}`);
}

function t(key: string) {
  return translateDynamic(key);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stack: { gap: 16, padding: 16, paddingBottom: 32 },
  section: { gap: 4 },
  heading: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  caption: { fontSize: 13, lineHeight: 20 },
  error: { gap: 8 }
});
