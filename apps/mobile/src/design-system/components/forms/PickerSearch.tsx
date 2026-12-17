import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { leadingTextStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function PickerSearch({
  label,
  placeholder,
  value,
  onChangeText,
  testID,
  fieldTestID
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChangeText: (value: string) => void;
  testID?: string;
  fieldTestID?: string;
}) {
  const input = useRef<TextInput>(null);
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View style={{ direction, gap: spacing.xs }}>
      <Text
        accessible={false}
        style={{ color: colors.textPrimary, fontWeight: '600', writingDirection: direction }}
      >
        {label}
      </Text>
      <View
        testID={fieldTestID}
        style={[
          styles.field,
          {
            direction,
            backgroundColor: colors.surfaces.card,
            borderColor: colors.borders.default
          }
        ]}
      >
        <View style={styles.searchIcon}>
          <DesignIcon
            name="search"
            decorative
            color={colors.textSecondary}
            size="sm"
          />
        </View>
        <TextInput
          ref={input}
          testID={testID}
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          autoCapitalize="none"
          returnKeyType="search"
          value={value}
          onChangeText={onChangeText}
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              textAlign: direction === 'rtl' ? 'right' : 'left',
              writingDirection: direction
            }
          ]}
        />
        {value.length > 0 && (
          <Pressable
            accessibilityLabel={translate('common.clearSearch')}
            accessibilityRole="button"
            style={styles.action}
            onPress={() => {
              onChangeText('');
              input.current?.focus();
            }}
          >
            <DesignIcon
              name="close"
              size="sm"
              color={colors.textSecondary}
              decorative
            />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function PickerHeading({
  title,
  onClose
}: {
  title: string;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View style={[styles.heading, { direction }]}>
      <Text
        accessibilityRole="header"
        style={[
          styles.title,
          leadingTextStyle(direction),
          { color: colors.textPrimary }
        ]}
      >
        {title}
      </Text>
      <Pressable
        accessibilityLabel={translate('common.close')}
        accessibilityRole="button"
        onPress={onClose}
        style={styles.action}
      >
        <DesignIcon
          name="close"
          size="control"
          color={colors.textSecondary}
          decorative
        />
      </Pressable>
    </View>
  );
}

export function PickerNoResults({ title, hint }: { title: string; hint: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLiveRegion="polite" style={styles.noResults}>
      <View style={[styles.badge, { backgroundColor: colors.surfaces.grouped }]}>
        <DesignIcon name="search" decorative color={colors.primary} size="control" />
      </View>
      <Text style={[styles.resultTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.resultHint, { color: colors.textSecondary }]}>{hint}</Text>
    </View>
  );
}

export function NoSearchMatches() {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={[styles.empty, { color: colors.textSecondary }]}
    >
      {translate('common.noSearchMatches')}
    </Text>
  );
}

const styles = StyleSheet.create({
  noResults: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.xs
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 48,
    borderRadius: 24,
    marginBottom: spacing.sm
  },
  resultTitle: { fontSize: 17, lineHeight: 26, fontWeight: '700', textAlign: 'center' },
  resultHint: { fontSize: 15, lineHeight: 23, textAlign: 'center' },
  field: {
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    flexDirection: 'row'
  },
  searchIcon: { alignItems: 'center', width: 40 },
  input: {
    flex: 1,
    fontSize: 15,
    minHeight: minTouchTarget,
    minWidth: 0,
    paddingHorizontal: spacing.xs
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: minTouchTarget
  },
  heading: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
  empty: {
    fontSize: 15,
    lineHeight: 22,
    paddingVertical: spacing.lg,
    textAlign: 'center'
  }
});
