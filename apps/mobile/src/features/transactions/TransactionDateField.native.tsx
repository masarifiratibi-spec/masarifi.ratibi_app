import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent
} from '@react-native-community/datetimepicker';

import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { iosTextLayoutStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { localDateInTimeZone, replaceDateInTimeZone } from '@/domain/financial-period';
import { currentLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';
import { replaceLocalDate } from './transaction-date';

export function TransactionDateField({
  value,
  disabled = false,
  label: providedLabel,
  maximumDate,
  timeZone,
  onChange
}: {
  value: number;
  disabled?: boolean;
  label?: string;
  maximumDate?: Date;
  timeZone?: string;
  onChange: (value: number) => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const [visible, setVisible] = useState(false);
  const label = providedLabel ?? translate('coreFinance.transaction.date');
  const locale = currentLocale();
  const timezoneOffset = timeZone ? undefined : new Date(value).getTimezoneOffset();
  // Offset changes can move this date-only label across midnight on a mounted form.
  const dateLabel = useMemo(
    () => formatDate(value, locale, timeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The formatter uses the current device timezone implicitly.
    [value, locale, timeZone, timezoneOffset]
  );
  const update = (event: DateTimePickerEvent, selected?: Date) => {
    if (event.type === 'set' && selected) {
      onChange(
        timeZone
          ? replaceDateInTimeZone(
              value, localDateInTimeZone(selected.getTime(), timeZone), timeZone, maximumDate?.getTime()
            )
          : replaceLocalDate(value, selected.getTime(), maximumDate?.getTime())
      );
    }
  };
  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: new Date(value),
        maximumDate,
        timeZoneName: timeZone,
        mode: 'date',
        onChange: update
      });
    } else {
      setVisible(true);
    }
  };

  return (
    <View style={styles.stack}>
      <Text
        style={[
          styles.label,
          { color: theme.colors.content.primary },
          iosTextLayoutStyle(direction)
        ]}
      >
        {label}
      </Text>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open}
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: pressed
              ? theme.colors.interactions.quietPressed
              : theme.colors.surfaces.card,
            borderColor: theme.colors.borders.strong,
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
            opacity: disabled ? 0.56 : 1
          }
        ]}
      >
        <DesignIcon
          name="calendar"
          label={label}
          color={theme.colors.content.link}
          decorative
        />
        <Text
          style={[
            styles.value,
            { color: theme.colors.content.primary },
            iosTextLayoutStyle(direction),
            { textAlign: direction === 'rtl' ? 'right' : 'left' }
          ]}
        >
          {dateLabel}
        </Text>
        <DesignIcon
          name="chevronEnd"
          label={label}
          color={theme.colors.content.muted}
          direction={direction}
          decorative
        />
      </Pressable>
      {Platform.OS === 'ios' ? (
        <AppSheet
          title={label}
          visible={visible}
          onDismiss={() => setVisible(false)}
        >
          <DateTimePicker
            display="inline"
            mode="date"
            value={new Date(value)}
            maximumDate={maximumDate}
            timeZoneName={timeZone}
            onChange={update}
          />
        </AppSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  label: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  card: {
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    writingDirection: 'ltr',
    gap: spacing.md,
    minHeight: minTouchTarget + spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  value: { flex: 1, fontSize: 16, fontWeight: '600', lineHeight: 24 }
});
