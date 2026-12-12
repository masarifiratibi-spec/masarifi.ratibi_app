import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { PickerField } from '@/design-system/components/forms/PickerField';
import { SelectionList } from '@/design-system/components/selection/SelectionList';
import type { Account } from '@/domain/core-finance';
import { currentLocale, translate } from '@/localization/i18n';

export function SourceCurrencyReviewFields({
  accounts,
  sourceCurrency,
  currency,
  accountId,
  disabled,
  onCurrencyChange,
  onAccountChange
}: {
  accounts: readonly Account[];
  sourceCurrency: string | null;
  currency: string | null;
  accountId: string | null;
  disabled: boolean;
  onCurrencyChange: (currency: string) => void;
  onAccountChange: (accountId: string) => void;
}) {
  const [open, setOpen] = useState<'currency' | 'account' | null>(null);
  const direction = currentLocale() === 'ar' ? 'rtl' : 'ltr';
  const currencies = [...new Set(accounts.map((account) => account.currencyCode))].sort();
  const matching = accounts.filter((account) => account.currencyCode === currency);
  const noAccounts = sourceCurrency ? !matching.length : !currencies.length;
  const selected = matching.find((account) => account.id === accountId);
  const accountLabel = (account: Account) =>
    account.lastFour && matching.some((other) =>
      other.id !== account.id && other.name === account.name && other.type === account.type
    )
      ? `${account.name} · •••• ${account.lastFour}`
      : account.name;
  return (
    <View style={{ gap: 8 }}>
      {sourceCurrency ? (
        <View
          accessible
          accessibilityLabel={`${translate('coreFinance.accounts.currency')} ${sourceCurrency}, ${translate('tracking.review.sourceCurrency.fromMessage')}`}
          style={{ gap: 2 }}
        >
          <StyledText variant="caption">
            {translate('coreFinance.accounts.currency')}
          </StyledText>
          <StyledText variant="subtitle">{sourceCurrency}</StyledText>
          <StyledText variant="caption">
            {translate('tracking.review.sourceCurrency.fromMessage')}
          </StyledText>
        </View>
      ) : (
        <PickerField
          label={translate('coreFinance.accounts.currency')}
          value={currency ?? undefined}
          placeholder={translate('tracking.review.sourceCurrency.chooseCurrency')}
          disabled={disabled || noAccounts}
          onPress={() => setOpen(open === 'currency' ? null : 'currency')}
        />
      )}
      {!disabled && open === 'currency' ? (
        <SelectionList
          direction={direction}
          items={currencies.map((code) => ({ id: code, title: code }))}
          selectedId={currency ?? ''}
          onSelect={({ id }) => {
            onCurrencyChange(id);
            setOpen(null);
          }}
        />
      ) : null}
      <PickerField
        label={translate('coreFinance.transaction.account')}
        value={selected ? accountLabel(selected) : undefined}
        placeholder={translate(
          currency
            ? 'tracking.review.sourceCurrency.chooseAccount'
            : 'tracking.review.sourceCurrency.chooseCurrencyFirst'
        )}
        disabled={disabled || !matching.length}
        onPress={() => setOpen(open === 'account' ? null : 'account')}
      />
      {!disabled && open === 'account' ? (
        <SelectionList
          direction={direction}
          items={matching.map((account) => ({
            id: account.id,
            title: accountLabel(account),
            subtitle: translate(`coreFinance.accountType.${account.type}` as never)
          }))}
          selectedId={accountId ?? ''}
          onSelect={({ id }) => {
            onAccountChange(id);
            setOpen(null);
          }}
        />
      ) : null}
      {!disabled && !noAccounts && !selected ? (
        <StyledText variant="caption" testID="source-currency-next-step">
          {translate(currency
            ? 'tracking.review.sourceCurrency.chooseAccount'
            : 'tracking.review.sourceCurrency.chooseCurrencyFirst')}
        </StyledText>
      ) : null}
      {!disabled && noAccounts ? (
        <>
          <StyledText accessibilityRole="alert">
            {translate('tracking.review.sourceCurrency.noAccounts')}
          </StyledText>
          {/* The review stays open; the owner comes back to it after fixing an account. */}
          <ActionButton
            label={translate('tracking.review.sourceCurrency.openAccounts')}
            variant="secondary"
            onPress={() => router.push('/accounts')}
          />
        </>
      ) : null}
    </View>
  );
}
