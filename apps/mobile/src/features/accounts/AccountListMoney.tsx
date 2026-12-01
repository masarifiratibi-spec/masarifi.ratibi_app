import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { editorialFontFamilyForLocale } from '@/design-system/typography';
import { translate } from '@/localization/i18n';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { usePreferenceStore } from '@/state/preferences';

export function AccountListMoney({
  balanceMinor,
  currencyCode,
  hidden,
  color,
  unitColor = color,
  summary = false
}: {
  balanceMinor: number | null;
  currencyCode: string;
  hidden: boolean;
  color: string;
  unitColor?: string;
  summary?: boolean;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const amount = hidden
    ? '••••'
    : balanceMinor === null
      ? '—'
      : formatMinorAmount(balanceMinor, currencyCode, locale).split(
          '\u00a0'
        )[0];
  const currency =
    currencyCode === 'SAR'
      ? translate('coreFinance.accounts.statement.riyal', locale)
      : currencyCode;
  const label = hidden
    ? translate('designSystem.privacy.hidden', locale)
    : balanceMinor === null
      ? translate('coreFinance.accounts.balanceUnknown', locale)
      : `${amount} ${currencyCode}`;
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[
        styles.money,
        { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.digits,
          {
            color,
            fontSize: summary ? 27 : 17,
            lineHeight: summary ? 37 : 25,
            includeFontPadding: false,
            fontFamily: editorialFontFamilyForLocale(locale, 600)
          }
        ]}
      >
        {amount}
      </Text>
      {balanceMinor !== null || hidden ? (
        <Text
          style={{
            color: unitColor,
            fontSize: summary ? 14 : 12,
            lineHeight: summary ? 22 : 18,
            includeFontPadding: false,
            fontFamily: editorialFontFamilyForLocale(locale, 400),
            writingDirection: direction
          }}
        >
          {currency}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  money: {
    direction: 'ltr',
    alignItems: 'baseline',
    columnGap: 4,
    maxWidth: '100%'
  },
  digits: {
    direction: 'ltr',
    writingDirection: 'ltr',
    fontVariant: ['tabular-nums'],
    flexShrink: 1
  }
});
