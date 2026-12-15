import React from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';

import { iosTextLayoutStyle, layoutDirectionStyle } from '@/design-system/direction';
import { CurrencyFlagIcon } from '@/design-system/components/currency/CurrencyFlagIcon';
import { DesignIcon } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import { getCurrencyDetails } from '@/domain/currencies';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { colorTokens } from '@/design-system/tokens';
export function CurrencyRow({
  currencyCode,
  editable = true,
  onPress
}: {
  currencyCode: string;
  editable?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
  const largeText = PixelRatio.getFontScale() >= 1.5;

  const t = (key: string) => translateDynamic(key, {}, locale);
  const currency = getCurrencyDetails(currencyCode);
  const name = locale === 'ar' ? currency.nameAr : currency.nameEn;

  return (
    <View style={[styles.wrapper, layoutDirectionStyle(direction)]}>
      <Text
        style={[
          styles.label,
          {
            color: theme.colors.textPrimary,
            textAlign: isRtl ? 'right' : 'left',
            writingDirection: direction
          },
          iosTextLayoutStyle(direction)
        ]}
      >
        {t('coreFinance.accounts.currency')}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('coreFinance.accounts.currency')}: ${currency.code} - ${name}`}
        disabled={!editable}
        onPress={editable ? onPress : undefined}
        style={({ pressed }) => [
          styles.row,
          styles.physicalLtr,
          {
            backgroundColor: editable
              ? pressed
                ? theme.colors.surfaceMuted
                : theme.colors.surface
              : theme.colors.surfaces?.grouped ?? colorTokens.raw["F8FAFB"],
            borderColor: theme.colors.borders?.subtle ?? colorTokens.raw["E7E9E6"],
            flexDirection: isRtl ? 'row-reverse' : 'row',
            opacity: editable ? 1 : 0.7
          }
        ]}
      >
        {/* Flag + Code + Name */}
        <View
          style={[
            styles.content,
            styles.physicalLtr,
            { flexDirection: isRtl ? 'row-reverse' : 'row' }
          ]}
        >
          <CurrencyFlagIcon code={currency.code} size={20} />
          <Text
            style={[
              styles.code,
              {
                color: theme.colors.textPrimary,
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              }
            ]}
          >
            {currency.code}
          </Text>
          <Text
            style={[
              styles.separator,
              { color: theme.colors.textSecondary }
            ]}
          >
            ·
          </Text>
          <Text
            style={[
              styles.name,
              {
                color: theme.colors.textSecondary,
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              }
            ]}
            numberOfLines={largeText ? undefined : 1}
          >
            {name}
          </Text>
        </View>

        {/* Chevron if editable */}
        {editable ? (
          <DesignIcon
            name="chevronEnd"
            label={currency.code}
            color={colorTokens.raw["A0A8A4"]}
            size="sm"
            direction={direction}
            decorative
          />
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  wrapper: {
    gap: spacing.xs
  },
  label: {
    alignSelf: 'flex-start',
    fontSize: 14,
    fontWeight: '600',
    paddingHorizontal: 2
  },
  row: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: spacing.md
  },
  content: {
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1
  },
  code: {
    fontSize: 15,
    fontWeight: '700'
  },
  separator: {
    fontSize: 14
  },
  name: {
    fontSize: 13,
    flex: 1
  }
});
