import React from 'react';
import { StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { layoutDirectionStyle } from '@/design-system/direction';
import { colorTokens, spacing } from '@/design-system/tokens';
import { getCurrencyDetails, getCurrencySymbol } from '@/domain/currencies';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { formatCardAmount } from './credit-card-statement-presentation';

export function cardCurrencyUnit(currencyCode: string, locale: 'ar' | 'en') {
  if (locale === 'en') return currencyCode;
  return currencyCode === 'SAR'
    ? translate('coreFinance.accounts.statement.riyal', 'ar')
    : getCurrencySymbol(getCurrencyDetails(currencyCode), 'ar');
}

export function CardAmount({
  amount,
  currencyCode,
  hidden,
  headline = false,
  detail = false,
  inverse = false
}: {
  currencyCode: string;
  hidden: boolean;
  amount: number | null;
  headline?: boolean;
  detail?: boolean;
  inverse?: boolean;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const value = formatCardAmount(amount, currencyCode, hidden, locale);
  // Keep the ledger's exact decimal string. Only Arabic presentation abbreviates whole units.
  const numeric = value.text.replace(/[\u2066\u2069]/g, '').split(/\s+/)[0];
  const arabicNumber = numeric.replace(/[.٫]0+$/, '');
  const numberStyle = [
    styles.amount,
    headline ? styles.headlineAmount : styles.smallAmount,
    detail && styles.detailAmount,
    inverse && styles.inverse,
    headline && inverse && styles.heroAmount
  ];
  if (locale === 'ar') {
    return (
      <View
        accessible
        accessibilityLabel={value.accessibilityLabel}
        style={[styles.ltrRow, styles.amountWithUnit]}
      >
        <StyledText
          accessible={false}
          variant={headline ? 'amount' : 'subtitle'}
          style={numberStyle}
        >
          {arabicNumber}
        </StyledText>
        <StyledText
          accessible={false}
          variant="subtitle"
          style={[styles.smallAmount, detail && styles.detailUnit, inverse && styles.inverse]}
        >
          {cardCurrencyUnit(currencyCode, locale)}
        </StyledText>
      </View>
    );
  }
  return (
    <StyledText
      accessibilityLabel={value.accessibilityLabel}
      variant={headline ? 'amount' : 'subtitle'}
      style={numberStyle}
    >
      {value.text}
    </StyledText>
  );
}

const styles = StyleSheet.create({
  amount: {
    fontVariant: ['tabular-nums'],
    writingDirection: 'ltr',
    textAlign: 'left'
  },
  detailAmount: { fontSize: 18, lineHeight: 27 },
  detailUnit: { fontSize: 15, lineHeight: 23 },
  smallAmount: { fontSize: 13, lineHeight: 20 },
  headlineAmount: { fontSize: 28, lineHeight: 39 },
  heroAmount: { fontSize: 32, lineHeight: 46 },
  amountWithUnit: { alignItems: 'baseline', gap: spacing.xs, flexShrink: 1 },
  inverse: { color: colorTokens.surface.white },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' }
});
