import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { minTouchTarget, radius } from '@/design-system/tokens';
import { StyledText } from '@/components/StyledText';
import { fontFamilyForLocale } from '@/design-system/typography';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function ChipSelector({
  options,
  selected,
  columns,
  disabledOptions = [],
  onToggle
}: {
  options: string[];
  selected: string[];
  columns?: 1 | 2 | 3;
  disabledOptions?: string[];
  onToggle: (value: string) => void;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View
      testID="chip-selector"
      style={[
        styles.wrap,
        {
          direction: 'ltr',
          flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
        }
      ]}
    >
      {options.map((option) => {
        const isSelected = selected.includes(option);
        const disabled = disabledOptions.includes(option);
        return (
          <Chip
            columns={columns}
            key={option}
            label={option}
            accessibilityLabel={`${option} ${translate(
              disabled
                ? 'designSystem.state.disabled'
                : isSelected
                  ? 'designSystem.state.selected'
                  : 'designSystem.state.available'
            )}`}
            disabled={disabled}
            selected={isSelected}
            onPress={() => onToggle(option)}
          />
        );
      })}
    </View>
  );
}

export function KeywordChipEditor({
  keywords,
  onChange
}: {
  keywords: string[];
  onChange: (keywords: string[]) => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const [draft, setDraft] = useState('');

  function addKeyword() {
    const next = draft.trim();
    if (next && !keywords.includes(next)) {
      onChange([...keywords, next]);
    }
    setDraft('');
  }

  return (
    <View style={styles.stack}>
      <TextInput
        accessibilityLabel={translate('designSystem.form.keyword')}
        onChangeText={setDraft}
        style={[
          styles.input,
          {
            borderColor: theme.colors.border,
            color: theme.colors.textPrimary,
            fontFamily: fontFamilyForLocale(locale, 400)
          }
        ]}
        value={draft}
      />
      <Pressable
        accessibilityLabel={translate('designSystem.form.addKeyword')}
        accessibilityRole="button"
        onPress={addKeyword}
        style={[styles.addButton, { backgroundColor: theme.colors.primary }]}
      >
        <StyledText accessible={false} variant="subtitle" style={{ color: theme.colors.textInverse }}>
          {translate('designSystem.action.add')}
        </StyledText>
      </Pressable>
      <View
        style={[
          styles.wrap,
          {
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
          }
        ]}
      >
        {keywords.map((keyword) => (
          <Chip
            key={keyword}
            label={keyword}
            accessibilityLabel={`${translate('designSystem.action.remove')} ${keyword}`}
            onPress={() =>
              onChange(keywords.filter((item) => item !== keyword))
            }
          />
        ))}
      </View>
    </View>
  );
}

function Chip({
  columns,
  label,
  accessibilityLabel,
  selected = false,
  disabled = false,
  onPress
}: {
  columns?: 1 | 2 | 3;
  label: string;
  accessibilityLabel: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.chip,
        columns && [styles.column, { flexBasis: columns === 3 ? '30%' : columns === 2 ? '46%' : '100%' }],
        {
          borderColor: selected ? theme.colors.primary : theme.colors.border,
          backgroundColor: selected ? theme.colors.primary : columns ? theme.colors.surfaces.inset : theme.colors.surfaces.card,
          opacity: disabled ? 0.6 : 1
        }
      ]}
    >
      <StyledText accessible={false} variant={columns ? 'body' : 'subtitle'}
        style={[columns && styles.columnLabel, { color: selected ? theme.colors.textInverse : theme.colors.textPrimary }]}
      >
        {label}
      </StyledText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 8
  },
  wrap: {
    writingDirection: 'ltr',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  columnLabel: { width: '100%', textAlign: 'center' },
  column: {
    borderRadius: 24,
    borderWidth: 0,
    flexGrow: 1,
    paddingVertical: 6,
    paddingHorizontal: 6
  },
  chip: {
    borderRadius: radius.control,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    maxWidth: '100%',
    alignItems: 'center',
    paddingHorizontal: 12
  },
  input: {
    borderRadius: radius.control,
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 12
  },
  addButton: {
    alignItems: 'center',
    borderRadius: radius.control,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 12
  }
});
