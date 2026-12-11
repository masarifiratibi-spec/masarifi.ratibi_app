import React, { useState } from 'react';
import { View } from 'react-native';

import { StyledText } from '@/components/StyledText';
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
  return (
    <View style={{ gap: 8 }}>
      {sourceCurrency ? (
        <StyledText>{`${translate('coreFinance.accounts.currency')} ${sourceCurrency}`}</StyledText>
      ) : (
        <PickerField
          label={translate('coreFinance.accounts.currency')}
          value={currency ?? undefined}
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
        value={matching.find((account) => account.id === accountId)?.name}
        disabled={disabled || !matching.length}
        onPress={() => setOpen(open === 'account' ? null : 'account')}
      />
      {!disabled && open === 'account' ? (
        <SelectionList
          direction={direction}
          items={matching.map(({ id, name }) => ({ id, title: name }))}
          selectedId={accountId ?? ''}
          onSelect={({ id }) => {
            onAccountChange(id);
            setOpen(null);
          }}
        />
      ) : null}
      {!disabled && noAccounts ? (
        <StyledText accessibilityRole="alert">
          {translate('tracking.review.sourceCurrency.noAccounts')}
        </StyledText>
      ) : null}
    </View>
  );
}
