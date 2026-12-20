import { renderOverviewScroll } from '@/components/OverviewScrollView';
import { useOverviewBack } from '@/features/shell/useOverviewBack';
import React, { useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from 'react-native';

import { layoutDirectionStyle } from '@/design-system/direction';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { StateView } from '@/design-system/components/feedback/StateView';
import { DesignIcon } from '@/design-system/icons';
import { accountScreenColors } from '@/design-system/tokens';
import { editorialFontFamilyForLocale } from '@/design-system/typography';
import type { AccountType } from '@/domain/core-finance';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  useAccounts,
  useAccountBalances
} from '@/features/core-finance/core-finance-queries';
import { useScreenPerformance } from '@/features/shell/useScreenPerformance';
import { translate } from '@/localization/i18n';
import {
  accountCardLabel,
  accountsListCopy,
  accountListStatuses,
  activeAccountCount,
  type AccountListStatus
} from '@/localization/messages/accounts-list';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { AccountListMoney } from './AccountListMoney';
import { AccountListRow } from './AccountListRow';
import { projectAccount } from './account-presentation';

const groupOrder: AccountType[] = [
  'bank',
  'cash',
  'credit_card',
  'debit_card',
  'wallet',
  'savings',
  'other'
];

export function AccountListScreen() {
  const back = useOverviewBack(() => router.replace('/(tabs)/more'));
  return <AccountListContent back={back} />;
}

const AccountListContent = React.memo(function AccountListContent({ back }: { back: () => void }) {
  const theme = useTheme();
  const palette = accountScreenColors(theme.colors, theme.mode);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AccountListStatus>('active');
  const accounts = useAccounts(true);
  const balances = useAccountBalances(true);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const { revealed } = useSensitiveVisibility();
  const hidden = hideBalances && !revealed;
  const rtl = direction === 'rtl';
  const row = rtl ? 'row-reverse' : 'row';
  const edge = rtl ? 'flex-end' : 'flex-start';
  const regular = editorialFontFamilyForLocale(locale, 400);
  const semibold = editorialFontFamilyForLocale(locale, 600);
  const textDirection = {
    writingDirection: direction,
    textAlign: rtl ? ('right' as const) : ('left' as const)
  };
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.5 || (width > 0 && width < 350);
  const copy = accountsListCopy[locale];

  const projected = useMemo(() => {
    const byId = new Map(
      (balances.data ?? []).map((item) => [item.accountId, item])
    );
    return (accounts.data ?? []).map((account) =>
      projectAccount(account, byId.get(account.id), hidden)
    );
  }, [accounts.data, balances.data, hidden]);
  const searchTerm = search.trim().toLocaleLowerCase(locale);
  const sections = useMemo(() => {
    const visible = projected.filter(
      ({ account }) =>
        (account.status ?? 'active') === status &&
        (account.name.toLocaleLowerCase(locale).includes(searchTerm) ||
          Boolean(account.lastFour?.includes(searchTerm)) ||
          accountCardLabel(account.type, locale)?.toLocaleLowerCase(locale).includes(searchTerm))
    );
    return groupOrder
      .map((type) => ({
        key: type,
        title: copy.groups[type],
        data: visible.filter(({ account }) => account.type === type)
      }))
      .filter((section) => section.data.length);
  }, [projected, searchTerm, locale, status, copy]);

  const active = projected.filter(
    ({ account }) => (account.status ?? 'active') === 'active'
  );
  const baseAccounts = active.filter(
    ({ account }) => account.currencyCode === baseCurrencyCode
  );
  const total =
    hasReadableSnapshot(accounts) &&
    hasReadableSnapshot(balances) &&
    baseAccounts.every(({ balanceMinor }) => balanceMinor !== null)
      ? baseAccounts.reduce((sum, item) => sum + (item.balanceMinor ?? 0), 0)
      : null;
  const onPerformanceLayout = useScreenPerformance(
    'accounts',
    [accounts, balances],
    search
  );

  const header = (
    <View testID="accounts-screen-masthead">
      <AppBar
        title={translate('appShell.shell.accounts', locale)}
        variant="page"
        direction={direction}
        onBack={back}
      />
    </View>
  );

  if (
    (accounts.isError && !hasReadableSnapshot(accounts)) ||
    (balances.isError && !hasReadableSnapshot(balances))
  ) {
    return (
      <>
        {header}
        <StateView
          state="error"
          title={translate('coreFinance.state.error', locale)}
          actionLabel={translate('coreFinance.action.retry', locale)}
          onAction={() => {
            void accounts.refetch();
            void balances.refetch();
          }}
        />
      </>
    );
  }

  return (
    <View
      onLayout={onPerformanceLayout}
      style={[styles.root, { backgroundColor: palette.page }]}
    >
      {header}
      <SectionList
        sections={sections}
        renderScrollComponent={Platform.OS === 'android' ? renderOverviewScroll : undefined}
        initialNumToRender={Platform.OS === 'android' ? 6 : 10}
        maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 10}
        keyExtractor={(item) => item.account.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { backgroundColor: palette.page }
        ]}
        ListHeaderComponent={
          <>
            <FinancialRefreshStatus
              query={{
                dataUpdatedAt: Math.min(
                  accounts.dataUpdatedAt,
                  balances.dataUpdatedAt
                ),
                isFetching: accounts.isFetching || balances.isFetching,
                isError: accounts.isError || balances.isError
              }}
            />
            <View
              testID="accounts-total-card"
              style={[
                styles.summary,
                {
                  flexDirection: row,
                  backgroundColor: theme.colors.surfaces.financialHero,
                  borderColor: theme.colors.surfaces.financialHero
                }
              ]}
            >
              <View style={[styles.summaryCopy, { alignItems: edge }]}>
                <View
                  testID="accounts-total-heading"
                  style={[
                    styles.summaryHeading,
                    {
                      flexDirection: 'column',
                      alignItems: edge
                    }
                  ]}
                >
                  <Text
                    style={[
                      textDirection,
                      {
                        fontSize: 15,
                        lineHeight: 22,
                        includeFontPadding: false,
                        fontFamily: regular,
                        color: theme.colors.content.onFinancialHero
                      }
                    ]}
                  >
                    {translate('coreFinance.accounts.totalBalance', locale)}
                  </Text>
                  <AccountListMoney
                    summary
                    balanceMinor={total}
                    currencyCode={baseCurrencyCode}
                    hidden={hidden}
                    color={theme.colors.content.onFinancialHero}
                  />
                </View>
                <Text
                  style={[
                    textDirection,
                    {
                      fontSize: 14,
                      lineHeight: 21,
                      includeFontPadding: false,
                      fontFamily: regular,
                      color: theme.colors.content.onFinancialHero
                    }
                  ]}
                >
                  {activeAccountCount(
                    accounts.data === undefined ? undefined : active.length,
                    locale
                  )}
                </Text>
                {baseAccounts.length < active.length && (
                  <Text
                    style={[
                      textDirection,
                      {
                        fontSize: 14,
                        lineHeight: 21,
                        fontFamily: regular,
                        color: theme.colors.content.onFinancialHero
                      }
                    ]}
                  >
                    {translate(
                      'coreFinance.accounts.otherCurrenciesExcluded',
                      locale
                    )}
                  </Text>
                )}
              </View>
              <View
                style={[
                  styles.summaryIcon,
                  { backgroundColor: theme.colors.horizon.glass }
                ]}
              >
                <DesignIcon
                  name="wallet"
                  label=""
                  color={theme.colors.content.onFinancialHero}
                  size="md"
                  decorative
                />
              </View>
            </View>
            <View
              style={[
                styles.searchShell,
                {
                  flexDirection: row,
                  borderColor: palette.line,
                  backgroundColor: theme.colors.surfaces.card
                }
              ]}
            >
              <DesignIcon
                name="search"
                label=""
                color={palette.secondary}
                size="sm"
                decorative
              />
              <TextInput
                testID="accounts-list-search"
                accessibilityLabel={translate(
                  'coreFinance.accounts.search',
                  locale
                )}
                placeholder={translate('coreFinance.accounts.search', locale)}
                placeholderTextColor={palette.secondary}
                returnKeyType="search"
                value={search}
                onChangeText={setSearch}
                style={[
                  styles.search,
                  textDirection,
                  { color: palette.ink, fontFamily: regular }
                ]}
              />
              {search.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={translate('common.clearSearch', locale)}
                  onPress={() => setSearch('')}
                  style={styles.clear}
                >
                  <DesignIcon
                    name="close"
                    label=""
                    color={palette.secondary}
                    size="sm"
                    decorative
                  />
                </Pressable>
              )}
            </View>
            <View
              accessibilityRole="tablist"
              style={[
                styles.tabs,
                { flexDirection: row, borderColor: palette.line }
              ]}
            >
              {accountListStatuses.map((key) => (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: status === key }}
                  onPress={() => setStatus(key)}
                  style={[
                    styles.tab,
                    status === key && {
                      borderBottomWidth: 2,
                      borderBottomColor: palette.action
                    }
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: status === key ? semibold : regular,
                      fontSize: 15,
                      color: status === key ? palette.action : palette.secondary
                    }}
                  >
                    {copy.tabs[key]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        }
        ListEmptyComponent={
          accounts.isPending ? (
            <View accessibilityState={{ busy: true }} />
          ) : (
            <StateView
              state="empty"
              title={
                searchTerm
                  ? translate('coreFinance.accounts.noSearchResults', locale)
                  : accounts.data?.length || status !== 'active'
                    ? copy.empty[status]
                    : translate('coreFinance.accounts.empty', locale)
              }
            />
          )
        }
        renderSectionHeader={({ section }) => (
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionTitle,
              textDirection,
              { color: palette.secondary, fontFamily: semibold }
            ]}
          >
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <AccountListRow
            item={item}
            stacked={stacked}
            onPress={() => router.push(`/accounts/${item.account.id}`)}
          />
        )}
      />
      <View
        style={[
          styles.actions,
          {
            flexDirection: stacked ? 'column' : row,
            borderColor: palette.line,
            backgroundColor: palette.page
          }
        ]}
      >
        {(['add', 'addCreditCard'] as const).map((key) => {
          const primary = key === 'add';
          const label = translate(`coreFinance.accounts.${key}`, locale);
          const foreground = primary
            ? theme.colors.content.inverse
            : palette.action;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() =>
                primary
                  ? router.push('/accounts/new')
                  : router.push({
                      pathname: '/accounts/new',
                      params: { type: 'credit_card' }
                    })
              }
              style={({ pressed }) => [
                styles.addButton,
                !stacked && styles.expand,
                {
                  flexDirection: row,
                  opacity: pressed ? 0.8 : 1,
                  borderColor: primary ? palette.action : palette.summaryBorder,
                  backgroundColor: primary
                    ? palette.action
                    : theme.colors.surfaces.brandSubtle
                }
              ]}
            >
              <DesignIcon
                name="add"
                label=""
                size="xs"
                color={foreground}
                decorative
              />
              <Text
                style={[
                  styles.buttonText,
                  { fontFamily: semibold, color: foreground }
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, ...layoutDirectionStyle('ltr') },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  summary: {
    ...layoutDirectionStyle('ltr'),
    minHeight: 118,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 10
  },
  summaryCopy: { flex: 1, minWidth: 0, gap: 1 },
  summaryHeading: { direction: 'ltr' },
  summaryIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    borderRadius: 19
  },
  searchShell: {
    ...layoutDirectionStyle('ltr'),
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8
  },
  search: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingHorizontal: 0,
    paddingVertical: 5,
    fontSize: 15
  },
  clear: {
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 48,
    minHeight: 48
  },
  tabs: {
    ...layoutDirectionStyle('ltr'),
    borderBottomWidth: 1,
    columnGap: 16,
    flexWrap: 'wrap'
  },
  tab: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2
  },
  sectionTitle: {
    marginHorizontal: 2,
    marginTop: 16,
    marginBottom: 8,
    fontSize: 16,
    lineHeight: 24
  },
  actions: {
    ...layoutDirectionStyle('ltr'),
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 9,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  addButton: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 5,
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 5,
    paddingHorizontal: 6
  },
  expand: { flex: 1 },
  buttonText: { fontSize: 15, textAlign: 'center', flexShrink: 1 }
});
