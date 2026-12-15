import React, { useMemo } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';

import { SelectionScreen } from '@/design-system/components/selection/SelectionScreen';
import type { SelectionItem, SelectionItemRenderProps } from '@/design-system/components/selection/selection-types';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, elevation, radius, spacing } from '@/design-system/tokens';
import {
  calculateCycleDateRange,
  formatDayOrdinal,
  SUPPORTED_CYCLE_START_DAYS
} from '@/domain/cycle-start';
import { currentLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';

export function CycleStartDaySelectionScreen({
  selectedDay,
  onSelectDay,
  onBack
}: {
  selectedDay?: number;
  onSelectDay?: (day: number) => void;
  onBack?: () => void;
}) {
  const locale = currentLocale();
  const { width } = useWindowDimensions();
  const fontScale = PixelRatio.getFontScale();
  const compact = width > 0 && width < 380 * fontScale;
  const largeText = fontScale >= 1.5;
  const columns = largeText ? 2 : compact ? 3 : 4;
  const globalMonthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const setMonthStartDay = usePreferenceStore((state) => state.setMonthStartDay);

  const activeDay = selectedDay ?? globalMonthStartDay;

  const items: SelectionItem<number>[] = useMemo(() => {
    const now = new Date();
    return SUPPORTED_CYCLE_START_DAYS.map((day) => {
      const range = calculateCycleDateRange(day, now, locale);
      return {
        id: day,
        title: formatDayOrdinal(day, locale),
        subtitle: range.formattedRange,
        metadata: { range }
      };
    });
  }, [locale]);

  const handleSelect = (item: SelectionItem<number>) => {
    if (onSelectDay) {
      onSelectDay(item.id);
    } else {
      setMonthStartDay(item.id);
      if (onBack) {
        onBack();
      } else {
        router.back();
      }
    }
  };

  const renderDayItem = ({
    item,
    isSelected,
    direction,
    onPress,
    theme
  }: SelectionItemRenderProps<number>) => {
    const range = item.metadata?.range as
      | ReturnType<typeof calculateCycleDateRange>
      | undefined;
    const rangeStyle = [
      styles.dayRange,
      {
        color: isSelected ? theme.colors.primary : theme.colors.content.secondary,
        writingDirection: direction
      }
    ];

    return (
      <Pressable
        key={item.id}
        testID={`cycle-start-day-${item.id}`}
        accessibilityLabel={`${item.title}, ${item.subtitle}`}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.dayCard,
          {
            backgroundColor: isSelected
              ? theme.colors.surfaces.brandSubtle
              : pressed
                ? theme.colors.surfaceMuted
                : theme.colors.surfaces.card,
            borderColor: isSelected
              ? colorTokens.teal[300]
              : theme.colors.borders.default,
            borderWidth: isSelected ? 1.5 : 1
          }
        ]}
      >
        {/* Day Number Header */}
        <View style={styles.numberRow}>
          <Text
            style={[
              styles.dayTitle,
              {
                color: isSelected
                  ? theme.colors.primary
                  : theme.colors.content.primary
              }
            ]}
          >
            {item.title}
          </Text>

          {isSelected ? (
            <View style={styles.checkCircle}>
              <DesignIcon
                name="check"
                label="Selected"
                color={colorTokens.raw["FFFFFF"]}
                size="xs"
                decorative
              />
            </View>
          ) : null}
        </View>

        {/* Structured Date Range */}
        <Text testID={`cycle-start-range-${item.id}`} style={rangeStyle}>
          {range ? `${range.startLabel}\u00a0–\n${range.endLabel}` : item.subtitle}
        </Text>
      </Pressable>
    );
  };

  return (
    <SelectionScreen<number>
      title={translate('settings.application.monthStartScreenTitle')}
      subtitle={translate('settings.application.monthStartSubtitle')}
      items={items}
      selectedId={activeDay}
      onSelect={handleSelect}
      onBack={onBack}
      layoutMode="grid"
      numColumns={columns}
      renderItem={renderDayItem}
    />
  );
}

const styles = StyleSheet.create({
  dayCard: {
    ...elevation.card,
    alignItems: 'center',
    borderRadius: radius.card,
    flexGrow: 1,
    gap: spacing.xs,
    justifyContent: 'center',
    minHeight: 84,
    paddingHorizontal: 4,
    paddingVertical: spacing.sm
  },
  numberRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center'
  },
  dayTitle: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 24
  },
  checkCircle: {
    alignItems: 'center',
    backgroundColor: colorTokens.teal[600],
    borderRadius: 8,
    height: 16,
    justifyContent: 'center',
    width: 16
  },
  dayRange: {
    maxWidth: '100%',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
    textAlign: 'center'
  }
});
