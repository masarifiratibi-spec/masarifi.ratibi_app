import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import {
  notificationGroupReadiness,
  notificationGroupSchema
} from '@/domain/notification-groups';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { useSettingsProfile } from '@/features/settings/settings-queries';
import { translateDynamic } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

import { DeviceNotificationStatusCard } from './DeviceNotificationStatusCard';
import { useDeviceNotificationStatus } from './notification-preferences-queries';
import {
  PreferenceGroup,
  PreferenceLinkRow,
  PreferenceSwitchRow,
  SectionHeading
} from './PreferenceRows';
import { useNotificationPreferenceEditor } from './use-notification-preference-editor';

export function NotificationPreferencesScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const profile = useSettingsProfile(Boolean(ownerId));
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
        title={t('notifications.preferences.screenTitle')}
        onBack={back}
      />
      {children}
    </View>
  );

  if (preferences.isLoading || preferences.isPending)
    return frame(<PreferencesSkeleton />);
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
  const email = profile.data?.googleAccount ?? null;
  const failed = editor.failedSwitch;

  return frame(
    <ScrollView contentContainerStyle={styles.stack}>
      <DeviceNotificationStatusCard />
      <ActionButton
        label={t('notifications.preferences.openCenter')}
        variant="secondary"
        size="large"
        onPress={() => router.navigate('/notifications')}
      />

      <SectionHeading
        title={t('notifications.groups.title')}
        helper={waitingForPhone ? t('notifications.groups.waitingPermission') : null}
      />
      <PreferenceGroup>
        {notificationGroupSchema.options.map((group) => {
          const upcoming = notificationGroupReadiness[group] === 'upcoming';
          const description = t(`notifications.groups.${group}.description`);
          return (
            <PreferenceSwitchRow
              key={group}
              label={t(`notifications.groups.${group}.label`)}
              badge={upcoming ? t('notifications.groups.upcomingBadge') : null}
              description={
                upcoming
                  ? `${description}. ${t('notifications.groups.upcoming')}`
                  : description
              }
              value={value.groupEnabled[group]}
              failed={failed === `group:${group}`}
              onRetry={editor.retry}
              onValueChange={(enabled) =>
                editor.toggle({ kind: 'group', key: group }, enabled)
              }
            />
          );
        })}
      </PreferenceGroup>

      <SectionHeading title={t('notifications.email.section')} />
      <PreferenceGroup>
        <PreferenceSwitchRow
          label={t('notifications.email.label')}
          description={
            email
              ? translateDynamic('notifications.email.descriptionTo', {
                  // Isolated so the Latin address keeps its order in Arabic.
                  email: `⁦${email}⁩`
                })
              : t('notifications.email.description')
          }
          value={value.emailCopyEnabled}
          failed={failed === 'email'}
          onRetry={editor.retry}
          onValueChange={(enabled) => editor.toggle({ kind: 'email' }, enabled)}
        />
      </PreferenceGroup>

      <SectionHeading title={t('notifications.preferences.timingSection')} />
      <PreferenceGroup>
        <PreferenceLinkRow
          label={t('notifications.preferences.quietRow')}
          description={
            quiet.enabled
              ? translateDynamic('notifications.preferences.quietRange', {
                  start: formatClock(quiet.start, locale),
                  end: formatClock(quiet.end, locale)
                })
              : t('notifications.preferences.quietOff')
          }
          onPress={() => router.push('/notifications/quiet-hours')}
        />
        <PreferenceLinkRow
          label={t('notifications.preferences.otherRow')}
          description={t('notifications.preferences.otherDescription')}
          onPress={() => router.push('/notifications/other')}
        />
      </PreferenceGroup>
    </ScrollView>
  );
}

function PreferencesSkeleton() {
  const theme = useTheme();
  const block = { backgroundColor: theme.colors.surfaces.inset };
  return (
    <View
      accessibilityState={{ busy: true }}
      accessibilityLabel={t('notifications.preferences.loading')}
      style={styles.stack}
    >
      <View style={[styles.skeleton, block, { height: 96 }]} />
      <View style={[styles.skeletonHead, block]} />
      <View style={[styles.skeleton, block, { height: 248 }]} />
      <View style={[styles.skeletonHead, block]} />
      <View style={[styles.skeleton, block, { height: 72 }]} />
    </View>
  );
}

/** "22:00" → "10 م" / "10 PM"; minutes only when they are not zero. */
export function formatClock(clock: string, locale: string) {
  const [hourText, minuteText = '00'] = clock.split(':');
  const hour = Number(hourText);
  if (!Number.isFinite(hour)) return clock;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const minutes = minuteText === '00' ? '' : `:${minuteText}`;
  const suffix =
    locale === 'ar' ? (hour < 12 ? 'ص' : 'م') : hour < 12 ? 'AM' : 'PM';
  return `${h12}${minutes} ${suffix}`;
}

function t(key: string) {
  return translateDynamic(key);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stack: { gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
  skeleton: { borderRadius: 18 },
  skeletonHead: { borderRadius: 6, height: 16, width: 96, marginTop: 6, marginHorizontal: 4 }
});
