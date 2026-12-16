import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { layoutDirectionStyle } from '@/design-system/direction';
import { CurrencyFlagIcon } from '@/design-system/components/currency/CurrencyFlagIcon';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import {
  NoSearchMatches,
  PickerSearch
} from '@/design-system/components/forms/PickerSearch';
import { colorTokens, spacing } from '@/design-system/tokens';
import {
  matchesCurrencySearch,
  supportedCurrencies
} from '@/domain/currencies';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function CurrencyPickerSheet({
  visible,
  selectedCurrency,
  onSelect,
  onClose
}: {
  visible: boolean;
  selectedCurrency: string;
  onSelect: (code: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';

  const [search, setSearch] = useState('');
  const t = (key: string) => translateDynamic(key, {}, locale);

  const filtered = supportedCurrencies.filter((item) =>
    matchesCurrencySearch(item, search)
  );

  const dismiss = () => {
    setSearch('');
    onClose();
  };

  return (
    <AppSheet
      appearance="picker"
      testIDPrefix="currency-picker"
      visible={visible}
      onDismiss={dismiss}
      title={t('coreFinance.accounts.setup.currencyPickerTitle')}
    >
      <PickerSearch
        label={t('coreFinance.accounts.setup.currencySearchPlaceholder')}
        value={search}
        onChangeText={setSearch}
      />
      <ScrollView
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      >
        {filtered.length === 0 && <NoSearchMatches />}
        {filtered.map((item) => {
          const isSelected =
            item.code.toUpperCase() === selectedCurrency.toUpperCase();
          const name = locale === 'ar' ? item.nameAr : item.nameEn;

          return (
            <Pressable
              key={item.code}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${item.code} - ${name}`}
              onPress={() => {
                onSelect(item.code);
                dismiss();
              }}
              style={({ pressed }) => [
                styles.currencyRow,
                styles.physicalLtr,
                {
                  backgroundColor: isSelected
                    ? (theme.colors.surfaces?.brandSubtle ??
                      colorTokens.raw['EAF5F0'])
                    : pressed
                      ? theme.colors.surfaceMuted
                      : theme.colors.surface,
                  borderColor: isSelected
                    ? theme.colors.borders.selected
                    : (theme.colors.borders?.subtle ??
                      colorTokens.raw['E8EFEC']),
                  flexDirection: isRtl ? 'row-reverse' : 'row'
                }
              ]}
            >
              <CurrencyFlagIcon code={item.code} size={32} />
              <View
                style={[
                  styles.nameContainer,
                  { alignItems: isRtl ? 'flex-end' : 'flex-start' }
                ]}
              >
                <Text
                  style={[
                    styles.code,
                    {
                      color: isSelected
                        ? theme.colors.primary
                        : theme.colors.textPrimary,
                      textAlign: isRtl ? 'right' : 'left',
                      writingDirection: direction
                    }
                  ]}
                >
                  {item.code}
                </Text>
                <Text
                  style={[
                    styles.currencyName,
                    {
                      color: theme.colors.textSecondary,
                      textAlign: isRtl ? 'right' : 'left',
                      writingDirection: direction
                    }
                  ]}
                >
                  {name}
                </Text>
              </View>
              {isSelected ? (
                <Text
                  style={{
                    color: theme.colors.primary,
                    fontSize: 16,
                    fontWeight: '700'
                  }}
                >
                  ✓
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  listContent: {
    paddingTop: spacing.md,
    gap: spacing.xs,
    paddingBottom: 20
  },
  currencyRow: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 52
  },
  nameContainer: {
    flex: 1,
    gap: 2
  },
  code: {
    fontSize: 15,
    fontWeight: '700'
  },
  currencyName: {
    fontSize: 14, lineHeight: 22
  }
});
