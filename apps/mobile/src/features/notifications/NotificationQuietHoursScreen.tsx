import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';
import { router } from 'expo-router';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent
} from '@react-native-community/datetimepicker';

import type { NotificationPreferences } from '@/domain/notifications';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { fontFamilyForLocale } from '@/design-system/typography';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { useTheme } from '@/state/theme-context';

import {
  useNotificationPreferences,
  useSaveNotificationPreferences
} from './notification-preferences-queries';
import { formatClock } from './NotificationPreferencesScreen';
import {
  PreferenceGroup,
  PreferenceSwitchRow,
  SectionHeading
} from './PreferenceRows';
import { preferenceInput } from './use-notification-preference-editor';

const dayKeys = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
] as const;

const presets = [
  { key: 'all', days: [0, 1, 2, 3, 4, 5, 6] },
  { key: 'workdays', days: [0, 1, 2, 3, 4] },
  { key: 'weekend', days: [5, 6] }
] as const;

type QuietHours = NotificationPreferences['quietHours'];
type Edge = 'start' | 'end';

/** The phone's own time zone; quiet hours follow it instead of a typed name. */
export function deviceTimeZone(fallback: string) {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return fallback;
    new Intl.DateTimeFormat('en', { timeZone: zone }).format();
    return zone;
  } catch {
    return fallback;
  }
}

function sameDays(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((day) => b.includes(day));
}

function minutesOf(clock: string) {
  const [h, m = '0'] = clock.split(':');
  return Number(h) * 60 + Number(m);
}

function toClock(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function clockDate(clock: string) {
  const [h, m = '0'] = clock.split(':');
  return new Date(2000, 0, 1, Number(h), Number(m));
}

/** "كل الأيام" / "أيام الدوام" / "أحد، ثلاثاء" … */
export function daysSummary(days: readonly number[]) {
  const preset = presets.find((item) => sameDays(item.days, days));
  if (preset) return t(`notifications.quiet.preset.${preset.key}`);
  if (days.length >= 4) {
    // Shorter to read the one or two days that are off.
    const off = dayKeys
      .map((_, day) => day)
      .filter((day) => !days.includes(day))
      .map((day) => t(`notifications.quiet.dayShort.${dayKeys[day]}`))
      .join('، ');
    return translateDynamic('notifications.quiet.allExcept', { days: off });
  }
  return [...days]
    .sort()
    .map((day) => t(`notifications.quiet.dayShort.${dayKeys[day]}`))
    .join('، ');
}

function zoneName(zone: string) {
  const key = `notifications.quiet.zone.${zone}`;
  const name = translateDynamic(key);
  return name === key
    ? (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
    : name;
}

/** Quiet hours change several linked values, so this screen keeps a Save button. */
export function NotificationQuietHoursScreen() {
  const owner = useAppShellStore(state => state.session?.userId ?? '');
  return <QuietHoursEditor key={owner} />;
}

function QuietHoursEditor() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
  const row = {
    direction: 'ltr' as const,
    flexDirection: isRtl ? ('row-reverse' as const) : ('row' as const)
  };
  const textAlign = {
    direction: 'ltr' as const,
    textAlign: isRtl ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const preferences = useNotificationPreferences();
  const save = useSaveNotificationPreferences();
  const [draft, setDraft] = useState<Partial<QuietHours> | null>(null);
  const quiet = preferences.data && { ...preferences.data.quietHours, ...draft };
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [picking, setPicking] = useState<Edge | null>(null);

  const update = (patch: Partial<QuietHours>) => {
    setStatus('idle');
    setDraft((current) => ({ ...current, ...patch }));
  };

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
    const stored = data.quietHours;
    const dirty =
      stored.enabled !== quiet.enabled ||
      stored.start !== quiet.start ||
      stored.end !== quiet.end ||
      !sameDays(stored.weekdays, quiet.weekdays);
    // The phone's zone is saved with every change; nobody types it.
    const timeZone = deviceTimeZone(quiet.timeZone);
    const range = translateDynamic('notifications.preferences.quietRange', {
      start: formatClock(quiet.start, locale),
      end: formatClock(quiet.end, locale)
    });
    const days = daysSummary(quiet.weekdays);
    const overnight = minutesOf(quiet.end) <= minutesOf(quiet.start);

    const pick = (edge: Edge) => {
      const apply = (event: DateTimePickerEvent, selected?: Date) => {
        if (event.type === 'set' && selected)
          update({ [edge]: toClock(selected) });
      };
      if (Platform.OS === 'android') {
        DateTimePickerAndroid.open({
          value: clockDate(quiet[edge]),
          mode: 'time',
          is24Hour: false,
          onChange: apply
        });
      } else {
        setPicking(edge);
      }
    };

    const timeTile = (edge: Edge) => {
      const formatted = formatClock(quiet[edge], locale);
      const suffix = formatted.split(' ').pop();
      // The tile always shows minutes ("10:00"), the summary keeps "10 م".
      const [hours, minutes = '00'] = quiet[edge].split(':');
      const clock = `${Number(hours) % 12 === 0 ? 12 : Number(hours) % 12}:${minutes}`;
      const label = t(`notifications.quiet.${edge}`);
      const hint =
        edge === 'end' && overnight
          ? t('notifications.quiet.nextDay')
          : edge === 'start' && minutesOf(quiet.start) >= 18 * 60
            ? t('notifications.quiet.night')
            : null;
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[label, formatted, hint]
            .filter(Boolean)
            .join(', ')}
          onPress={() => pick(edge)}
          style={({ pressed }) => [
            styles.tile,
            {
              backgroundColor: pressed
                ? theme.colors.surfaces.brandSubtle
                : theme.colors.surfaces.inset,
              borderColor: pressed
                ? theme.colors.interactions.primary
                : theme.colors.surfaces.inset
            }
          ]}
        >
          <StyledText
            accessible={false}
            variant="caption"
            style={[
              styles.tileKey,
              textAlign,
              {
                color: theme.colors.content.secondary,
                fontFamily: fontFamilyForLocale(locale, 600)
              }
            ]}
          >
            {label}
          </StyledText>
          <View style={[styles.tileTime, row]}>
            <StyledText
              accessible={false}
              style={[
                styles.clock,
                {
                  color: theme.colors.content.primary,
                  fontFamily: fontFamilyForLocale('en', 700),
                  writingDirection: 'ltr'
                }
              ]}
            >
              {clock}
            </StyledText>
            <StyledText
              accessible={false}
              style={[
                styles.suffix,
                {
                  color: theme.colors.content.primary,
                  fontFamily: fontFamilyForLocale(locale, 600)
                }
              ]}
            >
              {suffix}
            </StyledText>
          </View>
          <StyledText
            accessible={false}
            variant="caption"
            style={[
              styles.tileHint,
              textAlign,
              { color: theme.colors.content.muted }
            ]}
          >
            {hint ?? ' '}
          </StyledText>
        </Pressable>
      );
    };

    return (
      <ScrollView contentContainerStyle={styles.stack}>
        <PreferenceGroup>
          <PreferenceSwitchRow
            label={t('notifications.preferences.quietHours')}
            description={
              quiet.enabled
                ? `${range} · ${days}`
                : t('notifications.preferences.quietOff')
            }
            value={quiet.enabled}
            onValueChange={(enabled) => update({ enabled })}
          />
        </PreferenceGroup>
        <StyledText
          variant="caption"
          style={[
            styles.note,
            textAlign,
            { color: theme.colors.content.secondary }
          ]}
        >
          {t('notifications.quiet.description')}
        </StyledText>

        {quiet.enabled ? (
          <>
            <SectionHeading title={t('notifications.quiet.timeSection')} />
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surfaces.card,
                  borderColor: theme.colors.borders.default
                }
              ]}
            >
              <View style={[styles.times, row]}>
                {timeTile('start')}
                <StyledText
                  accessible={false}
                  style={[styles.arrow, { color: theme.colors.content.muted }]}
                >
                  {isRtl ? '←' : '→'}
                </StyledText>
                {timeTile('end')}
              </View>
              <StyledText
                variant="caption"
                style={[
                  styles.zone,
                  textAlign,
                  { color: theme.colors.content.secondary }
                ]}
              >
                {translateDynamic('notifications.quiet.zoneLine', {
                  zone: zoneName(timeZone)
                })}
              </StyledText>
            </View>
            <SectionHeading title={t('notifications.quiet.daysSection')} />
            <View
              style={[
                styles.segments,
                row,
                { backgroundColor: theme.colors.surfaces.inset }
              ]}
            >
              {presets.map((preset) => {
                const on = sameDays(preset.days, quiet.weekdays);
                const label = t(`notifications.quiet.preset.${preset.key}`);
                return (
                  <Pressable
                    key={preset.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, checked: on }}
                    accessibilityLabel={label}
                    onPress={() => update({ weekdays: [...preset.days] })}
                    style={({ pressed }) => [
                      styles.segment,
                      on && {
                        backgroundColor: theme.colors.surfaces.card,
                        borderColor: theme.colors.borders.default
                      },
                      pressed && { opacity: 0.8 }
                    ]}
                  >
                    <StyledText
                      accessible={false}
                      variant="caption"
                      numberOfLines={1}
                      style={[
                        styles.presetText,
                        {
                          color: on
                            ? theme.colors.content.primary
                            : theme.colors.content.secondary,
                          fontFamily: fontFamilyForLocale(locale, 600)
                        }
                      ]}
                    >
                      {label}
                    </StyledText>
                  </Pressable>
                );
              })}
            </View>
            <View style={[styles.days, row]}>
              {dayKeys.map((day, weekday) => {
                const selected = quiet.weekdays.includes(weekday);
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={t(
                      `notifications.preferences.day.${day}`
                    )}
                    onPress={() =>
                      update({
                        weekdays: selected
                          ? quiet.weekdays.filter((value) => value !== weekday)
                          : [...quiet.weekdays, weekday].sort()
                      })
                    }
                    style={({ pressed }) => [
                      styles.day,
                      {
                        backgroundColor: selected
                          ? theme.colors.surfaces.brandSubtle
                          : theme.colors.surfaces.card,
                        borderColor: selected
                          ? theme.colors.interactions.primary
                          : theme.colors.borders.default,
                        borderWidth: selected ? 1.5 : 1
                      },
                      pressed && { opacity: 0.8 }
                    ]}
                  >
                    <StyledText
                      accessible={false}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[
                        styles.dayText,
                        {
                          color: selected
                            ? theme.colors.interactions.primary
                            : theme.colors.content.secondary,
                          fontFamily: fontFamilyForLocale(locale, 600)
                        }
                      ]}
                    >
                      {t(`notifications.quiet.dayShort.${day}`)}
                    </StyledText>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : (
          <View
            style={[
              styles.offHint,
              { backgroundColor: theme.colors.surfaces.inset }
            ]}
          >
            <StyledText
              variant="caption"
              style={[
                styles.offText,
                textAlign,
                { color: theme.colors.content.secondary }
              ]}
            >
              {translateDynamic('notifications.quiet.offHint', { range, days })}
            </StyledText>
          </View>
        )}

        <View style={styles.saveArea}>
          {/* Save appears only once something changed. */}
          {dirty ? (
            <ActionButton
              size="large"
              label={t('notifications.quiet.save')}
              loading={save.isPending}
              onPress={() => {
                setStatus('idle');
                save.mutate(
                  {
                    input: {
                      ...preferenceInput(data),
                      quietHours: { ...quiet, timeZone }
                    },
                    expectedVersion: data.version,
                    operationId: `notification-quiet-hours:${Date.now()}`
                  },
                  {
                    onSuccess: () => {
                      setDraft(current => current === draft ? null : current);
                      setStatus('saved');
                    },
                    onError: () => setStatus('error')
                  }
                );
              }}
            />
          ) : null}
          {status === 'error' ? (
            <StyledText
              accessibilityRole="alert"
              variant="caption"
              style={[styles.status, { color: theme.colors.status.danger }]}
            >
              {t('notifications.preferences.saveError')}
            </StyledText>
          ) : null}
          {status === 'saved' ? (
            <StyledText
              accessibilityRole="alert"
              variant="caption"
              style={[styles.status, { color: theme.colors.status.success }]}
            >
              {t('notifications.quiet.saved')}
            </StyledText>
          ) : null}
        </View>

        {Platform.OS === 'ios' && picking ? (
          <AppSheet
            title={t(`notifications.quiet.${picking}`)}
            visible
            onDismiss={() => setPicking(null)}
          >
            <DateTimePicker
              display="spinner"
              mode="time"
              value={clockDate(quiet[picking])}
              onChange={(_event, selected) => {
                if (selected) update({ [picking]: toClock(selected) });
              }}
            />
          </AppSheet>
        ) : null}
      </ScrollView>
    );
  };

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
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
  stack: { gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
  note: { fontSize: 12.5, lineHeight: 20, marginHorizontal: 4 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14
  },
  times: { alignItems: 'stretch', gap: 10 },
  tile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 2
  },
  tileKey: { fontSize: 12, lineHeight: 18 },
  tileTime: { alignItems: 'baseline', gap: 4 },
  clock: { fontSize: 24, lineHeight: 32 },
  suffix: { fontSize: 15, lineHeight: 22 },
  tileHint: { fontSize: 11.5, lineHeight: 17 },
  arrow: { alignSelf: 'center', fontSize: 18, lineHeight: 22 },
  zone: { fontSize: 12.5, lineHeight: 19, marginTop: 12 },
  days: { gap: 5 },
  day: {
    flex: 1,
    height: 46,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2
  },
  dayText: { fontSize: 12, lineHeight: 17, textAlign: 'center' },
  segments: { borderRadius: 14, padding: 3, gap: 3 },
  segment: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6
  },
  presetText: { fontSize: 13, lineHeight: 18, flexShrink: 0 },
  offHint: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  offText: { fontSize: 13, lineHeight: 21 },
  saveArea: { marginTop: 4, gap: 8 },
  status: { fontSize: 12.5, lineHeight: 19, textAlign: 'center' }
});
