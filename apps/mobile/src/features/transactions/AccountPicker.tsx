import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { PickerNoResults, PickerSearch } from '@/design-system/components/forms/PickerSearch';
import { StateView } from '@/design-system/components/feedback/StateView';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { spacing } from '@/design-system/tokens';
import type { Account } from '@/domain/core-finance';
import { AccountRow } from '@/features/accounts/AccountRow';
import { projectAccount } from '@/features/accounts/account-presentation';
import {
  useAccountBalances,
  useHomeAccountBalances,
  useAccounts
} from '@/features/core-finance/core-finance-queries';
import { translate, translateDynamic } from '@/localization/i18n';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import type { AccountBalanceProjection } from '@/services/contracts/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';

type AccountPickerProps = {
  selectedId?: string;
  selectedIds?: string[];
  excludedIds?: string[];
  currencyCode?: string;
  appearance?: 'cards' | 'grouped';
  onSelect?: (account: Account) => void;
};

export function AccountPicker(props: AccountPickerProps) {
  const balances = useAccountBalances(true);
  return <AccountPickerRows {...props} balances={balances} />;
}

export function AccountScopePicker(
  props: Pick<AccountPickerProps, 'selectedId' | 'onSelect'>
) {
  const balances = useHomeAccountBalances();
  return (
    <AccountPickerRows {...props} appearance="grouped" balances={balances} />
  );
}

function AccountPickerRows({
  selectedId,
  selectedIds = [],
  excludedIds = [],
  currencyCode,
  appearance = 'cards',
  onSelect,
  balances
}: AccountPickerProps & { balances: ReturnType<typeof useAccountBalances> }) {
  const accounts = useAccounts(true);
  const [search, setSearch] = useState('');
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const term = normalizeLocalizedNumber(search).toLowerCase();
  const grouped = appearance === 'grouped';

  const balanceByAccount = useMemo(
    () =>
      new Map<string, AccountBalanceProjection>(
        ((balances.data ?? []) as AccountBalanceProjection[]).map((item) => [
          item.accountId,
          item
        ])
      ),
    [balances.data]
  );

  const eligible = useMemo<Account[]>(
    () =>
      (accounts.data ?? []).filter(
        (account: Account) =>
          account.status === 'active' &&
          !excludedIds.includes(account.id) &&
          (!currencyCode ||
            account.currencyCode === currencyCode ||
            account.id === selectedId)
      ),
    [accounts.data, currencyCode, excludedIds, selectedId]
  );

  const filtered = useMemo<Account[]>(
    () =>
      eligible.filter((account: Account) =>
        normalizeLocalizedNumber(
          `${account.name} ${account.currencyCode} ${account.lastFour ?? ''}`
        )
          .toLowerCase()
          .includes(term)
      ),
    [eligible, term]
  );

  const hasEligibleAccounts = eligible.length > 0;

  const noActive = accounts.data?.every((account) => account.status !== 'active');
  const currencyMismatch = !hasEligibleAccounts && currencyCode && accounts.data?.some(
    (account) => account.status === 'active' && !excludedIds.includes(account.id)
  );
  const emptyTitle = hasEligibleAccounts
    ? translate('coreFinance.accounts.noSearchResults')
    : noActive
      ? translate('coreFinance.accounts.noActive')
      : currencyMismatch
        ? translateDynamic('coreFinance.accounts.currencyUnavailable', { currency: currencyCode })
        : translate('coreFinance.accounts.noEligible');

  const loading = accounts.isLoading || balances.isLoading;

  if (
    (accounts.isError && !hasReadableSnapshot(accounts)) ||
    (balances.isError && !hasReadableSnapshot(balances))
  ) {
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => {
          void accounts.refetch();
          void balances.refetch();
        }}
      />
    );
  }

  return (
    <FlatList
      testID="account-picker-list"
      contentContainerStyle={[
        styles.listContent,
        grouped && styles.groupedListContent
      ]}
      keyboardShouldPersistTaps={grouped ? undefined : 'handled'}
      data={filtered}
      keyExtractor={(account) => account.id}
      ItemSeparatorComponent={
        grouped ? undefined : () => <View style={styles.separator} />
      }
      ListHeaderComponent={
        grouped || !hasEligibleAccounts ? null : (
          <View style={styles.searchBoxContainer}>
            <PickerSearch
              fieldTestID="account-search-field"
              testID="account-search-input"
              label={translate('coreFinance.accounts.search')}
              value={search}
              onChangeText={setSearch}
            />
          </View>
        )
      }
      ListEmptyComponent={!loading && hasEligibleAccounts ? (
        <PickerNoResults
          title={emptyTitle}
          hint={translate('coreFinance.accounts.searchHint')}
        />
      ) : (
        <StateView
          state={loading ? 'loading' : 'empty'}
          message={
            !loading && !grouped && noActive
              ? translate('coreFinance.accounts.activateHint')
              : undefined
          }
          title={loading ? translate('coreFinance.state.loading') : emptyTitle}
        />
      )}
      renderItem={({ item, index }) => {
        const balance = balanceByAccount.get(item.id);
        return (
          <AccountRow
            presentation={projectAccount(
              item,
              balance?.currencyCode === item.currencyCode ? balance : undefined,
              hideBalances && !revealed
            )}
            selected={selectedId === item.id || selectedIds.includes(item.id)}
            groupedPosition={
              grouped
                ? filtered.length === 1
                  ? 'only'
                  : index === 0
                    ? 'first'
                    : index === filtered.length - 1
                      ? 'last'
                      : 'middle'
                : undefined
            }
            onPress={() => onSelect?.(item)}
          />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingBottom: spacing.sm,
    paddingTop: spacing.xs
  },
  groupedListContent: {
    paddingBottom: 0,
    paddingTop: 0
  },
  searchBoxContainer: {
    marginBottom: spacing.md
  },
  separator: {
    height: spacing.sm
  }
});
