import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { spacing } from '@/design-system/tokens';
import type { Account } from '@/domain/core-finance';
import { calculateCreditCardPayoff } from '@/domain/credit-card-payoff';
import { minorToMajorAmountText } from '@/domain/currencies';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { parseUserAmountToMinor } from '@/domain/user-amount';
import { translate, translateDynamic } from '@/localization/i18n';

export function CardPayoffCalculator({
  account,
  debt
}: {
  account: Account;
  debt: number | null;
}) {
  const [balanceText, setBalance] = useState<string>();
  const [rate, setRate] = useState(
    String((account.monthlyInterestRateBasisPoints ?? 0) / 100)
  );
  const [payment, setPayment] = useState(
    account.minimumPaymentMinor == null
      ? ''
      : minorToMajorAmountText(
          account.minimumPaymentMinor,
          account.currencyCode
        )
  );
  const [result, setResult] = useState<string>();
  const balance =
    balanceText ??
    (debt === null ? '' : minorToMajorAmountText(debt, account.currencyCode));
  const calculate = () => {
    const balanceMinor = parseUserAmountToMinor(balance, account.currencyCode);
    const paymentMinor = parseUserAmountToMinor(payment, account.currencyCode);
    const percent = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(
      normalizeLocalizedNumber(rate)
    );
    const rateBps =
      percent &&
      Number(percent[1]) * 100 + Number((percent[2] ?? '').padEnd(2, '0'));
    if (
      balanceMinor === null ||
      paymentMinor === null ||
      paymentMinor <= 0 ||
      rateBps === null ||
      rateBps > 10000
    ) {
      setResult(translate('coreFinance.validation.invalid'));
      return;
    }
    try {
      const estimate = calculateCreditCardPayoff({
        balanceMinor: BigInt(balanceMinor),
        monthlyInterestRateBasisPoints: BigInt(rateBps),
        paymentMinor: BigInt(paymentMinor)
      });
      setResult(
        estimate.status === 'payoff'
          ? translateDynamic('coreFinance.accounts.payoff.months', {
              months: estimate.months
            })
          : translate(
              estimate.reason === 'payment_not_above_interest'
                ? 'coreFinance.accounts.payoff.paymentNotAboveInterest'
                : 'coreFinance.accounts.payoff.monthLimitExceeded'
            )
      );
    } catch {
      setResult(translate('coreFinance.state.error'));
    }
  };
  return (
    <View style={styles.form}>
      <FormField
        label={translate('coreFinance.accounts.payoff.balance')}
        variant="amount"
        value={balance}
        onChangeText={(text) => {
          setBalance(text);
          setResult(undefined);
        }}
      />
      <FormField
        label={translate('coreFinance.accounts.journey.monthlyPercent')}
        keyboardType="decimal-pad"
        value={rate}
        onChangeText={(text) => {
          setRate(text);
          setResult(undefined);
        }}
      />
      <FormField
        label={translate('coreFinance.accounts.payoff.payment')}
        variant="amount"
        value={payment}
        onChangeText={(text) => {
          setPayment(text);
          setResult(undefined);
        }}
      />
      <ActionButton
        size="large"
        label={translate('coreFinance.accounts.payoff.calculate')}
        onPress={calculate}
      />
      {result ? (
        <StyledText accessibilityLiveRegion="polite" style={styles.result}>{result}</StyledText>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  form: { gap: spacing.md },
  result: { lineHeight: 26, marginTop: spacing.xs }
});
