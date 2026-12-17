import React, { useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';

import { StyledText } from '@/components/StyledText';
import { PickerField } from '@/design-system/components/forms/PickerField';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { SelectionList } from '@/design-system/components/selection/SelectionList';
import { layoutDirectionStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { localDateInTimeZone } from '@/domain/financial-period';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMonthPeriod } from '@/utils/format-month-period';

export function BudgetMonthPicker({
  periodKey,
  onSelect
}: {
  periodKey: string;
  onSelect: (periodKey: string) => void;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const [year, setYear] = useState<number | null>(null);
  const label = translate('planning.budget.period', locale);
  const validPeriod = /^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey);
  const dismiss = () => setYear(null);
  const open = () => {
    Keyboard.dismiss();
    const previousYear = /^(\d{4})(?:-|$)/.exec(periodKey)?.[1];
    const currentDate = localDateInTimeZone(
      Date.now(),
      usePreferenceStore.getState().timeZone
    );
    setYear(Number(previousYear ?? currentDate.slice(0, 4)));
  };
  const yearButton = (step: -1 | 1, fromYear: number) => {
    const target = fromYear + step;
    const disabled = target < 0 || target > 9999;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={translate(
          step < 0
            ? 'planning.budget.previousYear'
            : 'planning.budget.nextYear',
          locale
        )}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setYear(target)}
        style={styles.yearButton}
      >
        <DesignIcon
          name={step < 0 ? 'chevronStart' : 'chevronEnd'}
          color={theme.colors.content.primary}
          direction={direction}
          decorative
        />
      </Pressable>
    );
  };

  return (
    <>
      <PickerField
        label={label}
        value={validPeriod ? formatMonthPeriod(periodKey, locale) : undefined}
        placeholder={translate('planning.budget.chooseMonth', locale)}
        expanded={year !== null}
        onPress={open}
      />
      {year !== null ? (
        <AppSheet title={label} visible onDismiss={dismiss}>
          <View style={[styles.yearRow, layoutDirectionStyle(direction)]}>
            {yearButton(-1, year)}
            <StyledText variant="subtitle" accessibilityLiveRegion="polite">
              {year}
            </StyledText>
            {yearButton(1, year)}
          </View>
          <ScrollView style={styles.months} key={year}>
            <SelectionList
              direction={direction}
              selectedId={periodKey}
              items={Array.from({ length: 12 }, (_, index) => {
                const month = String(index + 1).padStart(2, '0');
                const id = `${String(year).padStart(4, '0')}-${month}`;
                return { id, title: formatMonthPeriod(id, locale) };
              })}
              onSelect={({ id }) => {
                onSelect(id);
                dismiss();
              }}
            />
          </ScrollView>
        </AppSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  yearRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm
  },
  yearButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: minTouchTarget
  },
  months: { flexShrink: 1 }
});
