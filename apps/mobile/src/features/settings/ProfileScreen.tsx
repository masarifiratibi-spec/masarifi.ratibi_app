import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View
} from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid
} from '@react-native-community/datetimepicker';
import { router } from 'expo-router';

import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { type AppIconName, DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { useSaveSettingsProfile, useSettingsProfile } from './settings-queries';
import { useAppShellStore } from '@/state/app-shell';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { TransactionDateField } from '@/features/transactions/TransactionDateField';

import { ProfilePhotoEditor } from './ProfilePhoto';

type ProfileEdits = {
  name?: string;
  email?: string;
  gender?: 'male' | 'female' | null;
  birthday?: string;
};

export function ProfileScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3 || (width > 0 && width < 360 * fontScale);

  const profile = useSettingsProfile();
  const save = useSaveSettingsProfile();
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const [draft, setDraft] = useState<{
    ownerId: string | null;
    edits: ProfileEdits;
    error: string | null;
  }>({ ownerId, edits: {}, error: null });
  const edits = draft.ownerId === ownerId ? draft.edits : {};
  const name = edits.name ?? profile.data?.name ?? '';
  const email = edits.email ?? profile.data?.email ?? '';
  const birthday = edits.birthday ?? profile.data?.birthday;
  const [birthdayPicker, setBirthdayPicker] = useState<{
    ownerId: string | null;
    date: Date;
  } | null>(null);
  const selectedGender =
    edits.gender === undefined ? (profile.data?.gender ?? null) : edits.gender;
  const error = draft.ownerId === ownerId ? draft.error : null;
  const updateDraft = (
    fields: ProfileEdits,
    nextError: string | null = null
  ) => {
    if (save.isSuccess || save.isError) save.reset();
    setDraft((current) => ({
      ownerId,
      edits: {
        ...(current.ownerId === ownerId ? current.edits : {}),
        ...fields
      },
      error: nextError
    }));
  };

  if (profile.isLoading && !profile.data) {
    return (
      <ScrollView
        contentContainerStyle={[
          styles.stack,
          { backgroundColor: theme.colors.surfaces.page }
        ]}
      >
        <AppBar
          title={translateDynamic('settings.profile.title')}
          onBack={() => router.back()}
          direction={direction}
        />
        <View accessibilityState={{ busy: true }} />
      </ScrollView>
    );
  }

  if (!hasReadableSnapshot(profile) || !profile.data) {
    return (
      <StateView
        state="error"
        title={translateDynamic('settings.profile.error')}
      />
    );
  }

  const initial = (name || profile.data.name || 'M')
    .trim()
    .charAt(0)
    .toUpperCase();
  const saveBlocked = save.isPending || profile.isError || profile.isFetching;
  const saveFields = (fields: ProfileEdits = {}) => {
    if (saveBlocked) return;
    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      updateDraft({}, 'settings.profile.validation.email');
      return;
    }

    updateDraft({});
    save.mutate({
      input: {
        ...profile.data,
        name,
        email: trimmedEmail || null,
        gender: selectedGender,
        birthday,
        ...fields
      },
      expectedVersion: profile.data.version,
      operationId: `settings-profile-${Date.now()}`
    });
  };

  const handleGenderSelect = (gender: 'male' | 'female') => {
    updateDraft({ gender });
    saveFields({ gender });
  };

  const saveBirthday = (date: Date) => {
    if ((useAppShellStore.getState().session?.userId ?? null) !== ownerId)
      return;
    if (date.getTime() > Date.now() || !Number.isFinite(date.getTime())) return;
    const selected = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    updateDraft({ birthday: selected });
    saveFields({ birthday: selected });
    setBirthdayPicker(null);
  };
  const openBirthdayPicker = () => {
    if (saveBlocked) return;
    const [year, month, day] = birthday?.split('-').map(Number) ?? [];
    const date =
      year && month && day
        ? new Date(year, month - 1, day)
        : new Date(2000, 0, 1);
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: date,
        maximumDate: new Date(),
        mode: 'date',
        onChange: (event, selected) => {
          if (event.type === 'set' && selected) saveBirthday(selected);
        }
      });
    } else {
      setBirthdayPicker({ ownerId, date });
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.stack,
        { backgroundColor: theme.colors.surfaces.page }
      ]}
    >
      <AppBar
        title={translateDynamic('settings.profile.title')}
        onBack={() => router.back()}
        direction={direction}
      />
      <FinancialRefreshStatus query={profile} />

      {/* Profile Hero Presentation */}
      <View style={styles.heroSection}>
        <ProfilePhotoEditor initial={initial} />

        <View style={[styles.activityPill, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
          <StyledText style={[styles.activityPillText, { color: theme.colors.content.primary }]}>
            {translateDynamic('settings.profile.activity')}
          </StyledText>
        </View>
      </View>

      {/* Account Info & Edit Form Card */}
      <View
        style={[
          styles.cardGroup,
          styles.formCard,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border
          }
        ]}
      >
        <FormField
          label={translateDynamic('settings.profile.name')}
          value={name}
          onChangeText={(value) => updateDraft({ name: value })}
        />
        <FormField
          label={translateDynamic('settings.profile.email')}
          value={email}
          onChangeText={(value) => updateDraft({ email: value })}
          errorText={error ? translateDynamic(error) : undefined}
        />
        <ActionButton
          size="large"
          label={translateDynamic('settings.profile.save')}
          loading={save.isPending}
          disabled={saveBlocked}
          onPress={() => saveFields()}
        />
        {save.isError ? (
          <StyledText
            accessibilityRole="alert"
            style={{ color: theme.colors.status.danger }}
          >
            profileSetup.saveError
          </StyledText>
        ) : save.isSuccess ? (
          <StyledText accessibilityLiveRegion="polite">
            settings.profile.saved
          </StyledText>
        ) : null}
      </View>

      {/* Grouped Account Details Card */}
      <View style={styles.section}>
        <StyledText style={[styles.sectionHeading, { color: theme.colors.content.secondary }]} variant="subtitle">
          {translateDynamic('settings.profile.details')}
        </StyledText>
        <View
          style={[
            styles.cardGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          {/* 1. Phone Number */}
          <ProfileRow
            stacked={stacked}
            valueIsPhone={profile.data.phone != null}
            icon="phone"
            iconBg={theme.colors.iconBadges.success.background}
            iconFg={theme.colors.iconBadges.success.foreground}
            label={translateDynamic('settings.profile.phone')}
            value={
              profile.data.phone ??
              translateDynamic('settings.profile.phone.notSet')
            }
            onPress={() => router.push('/profile/phone')}
            showChevron
          />

          <ProfileDivider />

          {/* 2. Birthday */}
          <ProfileRow
            stacked={stacked}
            icon="gift"
            iconBg={theme.colors.iconBadges.warning.background}
            iconFg={theme.colors.iconBadges.warning.foreground}
            label={translateDynamic('settings.profile.birthday')}
            value={
              birthday ?? translateDynamic('settings.profile.birthday.notSet')
            }
            onPress={saveBlocked ? undefined : openBirthdayPicker}
            showChevron
          />

          <ProfileDivider />

          {/* 3. Gender Segmented Row */}
          <View
            style={[
              styles.row,
              stacked ? styles.stackedRow : { flexDirection: isRtl ? 'row-reverse' : 'row' }
            ]}
          >
            <View
              style={[
                styles.rowLeft,
                !stacked && styles.inlineLabel,
                { flexDirection: isRtl ? 'row-reverse' : 'row' }
              ]}
            >
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: theme.colors.iconBadges.info.background }
                ]}
              >
                <DesignIcon
                  name="profile"
                  label={translateDynamic('settings.profile.gender')}
                  color={theme.colors.iconBadges.info.foreground}
                  size="control"
                  direction={direction}
                  decorative
                />
              </View>
              <StyledText
                style={[styles.rowLabel, { color: theme.colors.textPrimary }]}
              >
                {translateDynamic('settings.profile.gender')}
              </StyledText>
            </View>

            <View
              style={[
                styles.genderPillsGroup,
                {
                  backgroundColor: theme.colors.surfaceMuted,
                  flexDirection: isRtl ? 'row-reverse' : 'row'
                }
              ]}
            >
              {(['male', 'female'] as const).map((gender) => {
                const selected = selectedGender === gender;
                const label = translateDynamic(`settings.profile.gender.${gender}`);
                return (
                  <Pressable
                    key={gender}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}
                    onPress={() => handleGenderSelect(gender)}
                    style={[
                      styles.genderPill,
                      stacked && styles.inlineLabel,
                      selected && { backgroundColor: theme.colors.primary }
                    ]}
                  >
                    <StyledText style={[
                      styles.genderPillText,
                      { color: selected ? theme.colors.textInverse : theme.colors.content.primary }
                    ]}>
                      {label}
                    </StyledText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>
      {birthdayPicker && birthdayPicker.ownerId === ownerId ? (
        <AppSheet
          title={translateDynamic('settings.profile.birthday')}
          visible
          onDismiss={() => setBirthdayPicker(null)}
        >
          {Platform.OS === 'ios' ? (
            <DateTimePicker
              value={birthdayPicker.date}
              maximumDate={new Date()}
              mode="date"
              display="spinner"
              locale={isRtl ? 'ar' : 'en'}
              themeVariant={theme.mode}
              onChange={(event, date) => {
                if (event.type === 'set' && date)
                  setBirthdayPicker({ ownerId, date });
              }}
            />
          ) : (
            <TransactionDateField
              label={translateDynamic('settings.profile.birthday')}
              value={birthdayPicker.date.getTime()}
              maximumDate={new Date()}
              onChange={(timestamp) =>
                setBirthdayPicker({ ownerId, date: new Date(timestamp) })
              }
            />
          )}
          <ActionButton
            size="large"
            label="settings.profile.save"
            disabled={saveBlocked}
            onPress={() => saveBirthday(birthdayPicker.date)}
          />
        </AppSheet>
      ) : null}
    </ScrollView>
  );
}

function ProfileRow({
  stacked,
  icon,
  iconBg,
  iconFg,
  label,
  value,
  valueIsPhone,
  onPress,
  showChevron
}: {
  stacked: boolean;
  icon: AppIconName;
  iconBg: string;
  iconFg: string;
  label: string;
  value?: string;
  valueIsPhone?: boolean;
  onPress?: () => void;
  showChevron?: boolean;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const separateValue = stacked || (value?.length ?? 0) > 18;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [
        styles.row,
        separateValue ? styles.stackedRow : { flexDirection: isRtl ? 'row-reverse' : 'row' },
        pressed && onPress && { backgroundColor: theme.colors.surfaceMuted }
      ]}
    >
      <View
        style={[
          styles.rowLeft,
          !separateValue && styles.inlineLabel,
          { flexDirection: isRtl ? 'row-reverse' : 'row' }
        ]}
      >
        <View style={[styles.iconBadge, { backgroundColor: iconBg }]}>
          <DesignIcon
            name={icon}
            label={label}
            color={iconFg}
            size="control"
            direction={direction}
            decorative
          />
        </View>
        <StyledText
          style={[styles.rowLabel, { color: theme.colors.textPrimary }]}
        >
          {label}
        </StyledText>
      </View>

      <View
        style={[
          styles.rowRight,
          { flexDirection: isRtl ? 'row-reverse' : 'row' }
        ]}
      >
        {value ? (
          <StyledText
            style={[
              styles.rowValue,
              separateValue && styles.stackedValue,
              valueIsPhone
                ? { direction: 'ltr', writingDirection: 'ltr', textAlign: isRtl ? 'right' : 'left' }
                : leadingTextStyle(direction),
              { color: theme.colors.content.secondary }
            ]}
          >
            {value}
          </StyledText>
        ) : null}
        {showChevron ? (
          <DesignIcon
            name="chevronEnd"
            label={label}
            color={theme.colors.textSecondary}
            direction={direction}
            decorative
          />
        ) : null}
      </View>
    </Pressable>
  );
}

function ProfileDivider() {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.divider,
        {
          backgroundColor: theme.colors.border,
          marginStart: 56
        }
      ]}
    />
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xxl
  },
  heroSection: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm
  },
  activityPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: spacing.xs
  },
  activityPillText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    fontWeight: '600'
  },
  cardGroup: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden'
  },
  formCard: {
    padding: spacing.md,
    gap: spacing.md
  },
  section: {
    gap: spacing.xs
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '600',
    paddingHorizontal: 4
  },
  row: {
    alignItems: 'center',
    ...layoutDirectionStyle('ltr'),
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 52
  },
  stackedRow: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm },
  inlineLabel: { flex: 1 },
  rowLeft: {
    alignItems: 'center',
    gap: spacing.sm
  },
  rowRight: {
    alignItems: 'center',
    gap: spacing.xs
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowLabel: {
    lineHeight: 22,
    fontSize: 14,
    flexShrink: 1,
    fontWeight: '600'
  },
  stackedValue: { flex: 1 },
  rowValue: {
    lineHeight: 22,
    fontSize: 14,
    flexShrink: 1
  },
  divider: {
    height: StyleSheet.hairlineWidth
  },
  genderPillsGroup: {
    flexWrap: 'wrap',
    borderRadius: 20,
    padding: 3,
    gap: 4
  },
  genderPill: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 16
  },
  genderPillText: {
    fontSize: 14,
    fontWeight: '600'
  }
});
