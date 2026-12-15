import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import {
  notificationCategorySchema,
  type NotificationCategory
} from '@/domain/notifications';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

import { PreferenceGroup, PreferenceSwitchRow, SectionHeading } from './PreferenceRows';
import { useNotificationPreferenceEditor } from './use-notification-preference-editor';

// Budget alerts live in the main "What reaches you?" group.
export const otherNotificationCategories: readonly NotificationCategory[] =
  notificationCategorySchema.options.filter((category) => category !== 'budget');

const serviceCategories = new Set<NotificationCategory>(['security', 'system', 'app_inactivity', 'assistant']);
const sections = [
  { title: 'notifications.preferences.financeGroup', categories: otherNotificationCategories.filter(item => !serviceCategories.has(item)) },
  { title: 'notifications.preferences.serviceGroup', categories: otherNotificationCategories.filter(item => serviceCategories.has(item)) }
];

export function NotificationOtherPreferencesScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const editor = useNotificationPreferenceEditor();
  const { preferences, value } = editor;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}>
      <AppBar
        variant="page"
        direction={direction}
        title={t('notifications.other.title')}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace('/notifications/preferences')
        }
      />
      {preferences.isLoading || preferences.isPending ? (
        <View accessibilityState={{ busy: true }} />
      ) : preferences.isError || !value ? (
        <StateView
          state="error"
          title={t('notifications.preferences.loadError')}
          actionLabel={t('notifications.preferences.retry')}
          onAction={() => preferences.refetch()}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.stack}>
          {sections.map(({title, categories}) => (
            <React.Fragment key={title}>
              <SectionHeading title={t(title)} />
              <PreferenceGroup>
                {categories.map((category) => (
              <PreferenceSwitchRow
                key={category}
                label={t(`notifications.preferences.category.${category}`)}
                value={value.categoryEnabled[category] ?? false}
                failed={editor.failedSwitch === `category:${category}`}
                onRetry={editor.retry}
                onValueChange={(enabled) =>
                  editor.toggle({ kind: 'category', key: category }, enabled)
                }
              />
            ))}
              </PreferenceGroup>
            </React.Fragment>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function t(key: string) {
  return translateDynamic(key);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stack: { gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 }
});
