import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import type { NotificationPreferences } from '@/domain/notifications';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { FormField } from '@/design-system/components/forms/FormField';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

import {
  useNotificationPreferences,
  useSaveNotificationPreferences
} from './notification-preferences-queries';
import { preferenceInput } from './use-notification-preference-editor';

const dayKeys = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

type QuietHours = NotificationPreferences['quietHours'];

/** Quiet hours change several linked values, so this screen keeps a Save button. */
export function NotificationQuietHoursScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const preferences = useNotificationPreferences();
  const save = useSaveNotificationPreferences();
  const [quiet, setQuiet] = useState<QuietHours | null>(null);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (preferences.data && !quiet) setQuiet(preferences.data.quietHours);
  }, [preferences.data, quiet]);

  const update = (patch: Partial<QuietHours>) => {
    setStatus('idle');
    setQuiet((current) => (current ? { ...current, ...patch } : current));
  };
  const dayLabels = dayKeys.map(
    (day) =>
      `${t('notifications.preferences.quietPrefix')} ${t(`notifications.preferences.day.${day}`)}`
  );

  const body = () => {
    if (preferences.isLoading || preferences.isPending)
      return <View accessibilityState={{ busy: true }} />;
    if (preferences.isError || !preferences.data || !quiet)
      return (
        <StateView
          state="error"
          title={t('notifications.preferences.loadError')}
          actionLabel={t('notifications.preferences.retry')}
          onAction={() => preferences.refetch()}
        />
      );
    const data = preferences.data;
    return (
      <ScrollView contentContainerStyle={styles.stack}>
        <Text style={[styles.caption, { color: theme.colors.textSecondary }]}>
          {t('notifications.quiet.description')}
        </Text>
        <SurfaceCard style={styles.section}>
          <SwitchRow
            label={t('notifications.preferences.quietHours')}
            value={quiet.enabled}
            onValueChange={(enabled) => update({ enabled })}
          />
          <FormField
            label={t('notifications.preferences.quietStart')}
            value={quiet.start}
            onChangeText={(start) => update({ start })}
          />
          <FormField
            label={t('notifications.preferences.quietEnd')}
            value={quiet.end}
            onChangeText={(end) => update({ end })}
          />
          <FormField
            label={t('notifications.preferences.quietTimezone')}
            value={quiet.timeZone}
            onChangeText={(timeZone) => update({ timeZone })}
          />
          <ChipSelector
            options={dayLabels}
            selected={quiet.weekdays.map((weekday) => dayLabels[weekday])}
            onToggle={(label) => {
              const weekday = dayLabels.indexOf(label);
              update({
                weekdays: quiet.weekdays.includes(weekday)
                  ? quiet.weekdays.filter((value) => value !== weekday)
                  : [...quiet.weekdays, weekday].sort()
              });
            }}
          />
        </SurfaceCard>
        {status === 'error' ? (
          <Text accessibilityRole="alert" style={{ color: theme.colors.status.danger }}>
            {t('notifications.preferences.saveError')}
          </Text>
        ) : null}
        {status === 'saved' ? (
          <Text accessibilityRole="alert" style={{ color: theme.colors.status.success }}>
            {t('notifications.quiet.saved')}
          </Text>
        ) : null}
        <ActionButton
          label={t('notifications.quiet.save')}
          loading={save.isPending}
          onPress={() => {
            setStatus('idle');
            save.mutate(
              {
                input: { ...preferenceInput(data), quietHours: quiet },
                expectedVersion: data.version,
                operationId: `notification-quiet-hours:${Date.now()}`
              },
              {
                onSuccess: () => setStatus('saved'),
                onError: () => setStatus('error')
              }
            );
          }}
        />
      </ScrollView>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}>
      <AppBar
        variant="page"
        direction={direction}
        title={t('notifications.quiet.title')}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace('/notifications/preferences')
        }
      />
      {body()}
    </View>
  );
}

function t(key: string) {
  return translateDynamic(key);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stack: { gap: 16, padding: 16, paddingBottom: 32 },
  section: { gap: 8 },
  caption: { fontSize: 13, lineHeight: 20 }
});
