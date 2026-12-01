import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import React, { useState } from 'react';
import {
  Alert,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import {
  AppBar,
  BrandedScreenHeader
} from '@/design-system/components/navigation/AppNavigation';
import {
  iosTextLayoutStyle,
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, elevation, spacing } from '@/design-system/tokens';
import { editorialFontFamilyForLocale } from '@/design-system/typography';
import {
  emptyTransactionFilters,
  supportsAutomaticTrackingAccountType,
  type Transaction
} from '@/domain/core-finance';
import {
  invalidateCoreFinanceScopes,
  useAccount,
  useAccountBalances,
  useCreditCardStatement,
  useTransactions
} from '@/features/core-finance/core-finance-queries';
import { TransactionCard } from '@/features/transactions/TransactionCard';
import { translate, translateDynamic } from '@/localization/i18n';
import type { AccountBalanceProjection } from '@/services/contracts/core-finance-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatFinancialDisplayValue } from '@/utils/format-financial-value';
import { projectAccount } from './account-presentation';
import {
  CardActionRow,
  CreditCardStatementSection
} from './CreditCardStatementSection';

import { CardBankOverview } from './CardBankOverview';
import { CardPayoffCalculator } from './CardPayoffCalculator';
import { CardAmount } from './CardAmount';

export type CardPage = 'home' | 'identity' | 'calculator' | 'archive';

export function AccountDetailScreen({
  id,
  cardPage = 'home'
}: {
  id: string;
  cardPage?: CardPage;
}) {
  const client = useQueryClient();
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const account = useAccount(id);
  const statement = useCreditCardStatement(
    id,
    account.data?.type === 'credit_card' &&
      (cardPage === 'home' || cardPage === 'calculator')
  );
  const balances = useAccountBalances(true);
  const activity = useTransactions(
    {
      ...emptyTransactionFilters,
      accountIds: [id]
    },
    Boolean(
      account.data && account.data.type !== 'credit_card' && cardPage === 'home'
    )
  );
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const largeText = PixelRatio.getFontScale() >= 1.5;
  if (account.isLoading)
    return (
      <ScrollView
        contentContainerStyle={{
          backgroundColor: theme.colors.surfaces.page,
          minHeight: '100%'
        }}
      >
        <BrandedScreenHeader
          compact
          direction={direction}
          testID="account-detail-masthead"
          title={translate('appShell.shell.accounts')}
        />
        <View style={styles.content} accessibilityState={{ busy: true }}>
          <View style={styles.hero}>
            <StyledText variant="caption" style={styles.heroLabel}>
              {translate('coreFinance.accounts.balanceCurrent')}
            </StyledText>
            <StyledText variant="title" style={styles.heroAmount}>
              —
            </StyledText>
          </View>
        </View>
      </ScrollView>
    );
  if (
    (account.isError && !hasReadableSnapshot(account)) ||
    (cardPage === 'home' && balances.isError && !hasReadableSnapshot(balances))
  )
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => {
          void account.refetch();
          void balances.refetch();
        }}
      />
    );
  if (
    !account.data ||
    (cardPage !== 'home' && account.data.type !== 'credit_card')
  )
    return (
      <StateView
        state="error"
        title={translate('coreFinance.accounts.missing')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={() => router.back()}
      />
    );
  const value = account.data;
  const balance = ((balances.data ?? []) as AccountBalanceProjection[]).find(
    (item) => item.accountId === id
  );
  const hidden = hideBalances && !revealed;
  const presentation = projectAccount(value, balance, hidden);
  const balanceDisplay = formatFinancialDisplayValue({
    minorUnits:
      presentation.balanceMinor === null
        ? undefined
        : presentation.balanceMinor,
    currencyCode: value.currencyCode,
    locale,
    sign:
      presentation.balanceMinor !== null && presentation.balanceMinor < 0
        ? 'negative'
        : 'none',
    state: presentation.balanceState
  });
  const archiveLabel =
    value.status === 'archived'
      ? translate('coreFinance.accounts.restore')
      : translate('coreFinance.accounts.archive');
  const performArchive = async () => {
    if (working || value.status === 'closed') return;
    setWorking(true);
    setActionError(undefined);
    try {
      const result =
        value.status === 'archived'
          ? await coreFinanceService.restoreAccount(id)
          : await coreFinanceService.archiveAccount(id);
      await invalidateCoreFinanceScopes(client, result.affectedScopes);
      if (value.type === 'credit_card') router.dismissTo('/accounts');
      else router.replace('/accounts');
    } catch {
      setActionError(translate('coreFinance.state.error'));
    } finally {
      setWorking(false);
    }
  };
  const runArchiveAction = () =>
    Alert.alert(
      archiveLabel,
      translateDynamic('coreFinance.accounts.archiveConfirmNamed', {
        name: value.name
      }),
      [
        { text: translate('coreFinance.cancel'), style: 'cancel' },
        {
          text: archiveLabel,
          style: value.status === 'archived' ? 'default' : 'destructive',
          onPress: () => void performArchive()
        }
      ]
    );
  const isRtl = direction === 'rtl';
  const recentTransactions = (activity.data?.items ?? []) as Transaction[];
  const trackingLabel = supportsAutomaticTrackingAccountType(value.type)
    ? translate(
        value.automaticTrackingEnabled
          ? 'coreFinance.accounts.automaticTrackingEnabled'
          : 'coreFinance.accounts.automaticTrackingDisabled'
      )
    : null;
  const isCreditCard = value.type === 'credit_card';
  const readableStatement =
    hasReadableSnapshot(statement) && statement.data?.accountId === id
      ? statement.data
      : undefined;
  const accountEdit = () => router.push(`/accounts/${id}/edit`);
  const accountIdentity = `${translate(
    `coreFinance.accountType.${value.type}` as never
  )} · ${presentation.identityLine}`;
  if (isCreditCard) {
    const goIdentity = () =>
      router.push({ pathname: '/accounts/[id]/identity', params: { id } });
    const title =
      cardPage === 'home'
        ? translate('coreFinance.accounts.journey.myCard')
        : cardPage === 'identity'
          ? translate('coreFinance.accounts.setup.cardBasics')
          : cardPage === 'calculator'
            ? translate('coreFinance.accounts.payoff.title')
            : archiveLabel;
    const parent =
      cardPage === 'home'
        ? '/accounts'
        : cardPage === 'identity'
          ? `/accounts/${id}`
          : `/accounts/${id}/identity`;
    const signed = readableStatement
      ? readableStatement.signedConfirmedMinor
      : presentation.balanceMinor;
    const rowMoney = (n: number | null) => (
      <CardAmount
        amount={n}
        detail
        hidden={hidden}
        currencyCode={value.currencyCode}
      />
    );
    return (
      <ScrollView
        key={id + cardPage}
        contentContainerStyle={[
          styles.cardPage,
          { backgroundColor: theme.colors.surfaces.page }
        ]}
      >
        <AppBar
          title={title}
          direction={direction}
          onBack={() =>
            router.dismissTo(parent as `/accounts/${string}` | '/accounts')
          }
        />
        <View style={styles.cardContent}>
          <FinancialRefreshStatus query={account} />
          {cardPage === 'home' ? (
            <>
              <CardBankOverview
                account={value}
                statement={readableStatement}
                projectedBalance={presentation.balanceMinor}
                hidden={hidden}
                onIdentity={goIdentity}
                onTogglePrivacy={
                  hideBalances ? (hidden ? reveal : reset) : undefined
                }
              />
              <CreditCardStatementSection
                accountId={id}
                currencyCode={value.currencyCode}
                hidden={hidden}
                query={statement}
                onEdit={value.status === 'active' ? goIdentity : undefined}
                onPayment={
                  value.status === 'active'
                    ? () =>
                        router.push({
                          pathname: '/accounts/[id]/repayment',
                          params: { id }
                        })
                    : undefined
                }
              />
            </>
          ) : cardPage === 'identity' ? (
            <>
              <View
                style={[
                  styles.identityPanel,
                  {
                    backgroundColor: theme.colors.surfaces.card,
                    borderColor: theme.colors.borders.default
                  }
                ]}
              >
                <View style={styles.identityHeading}>
                  <StyledText style={[styles.termLabel, leadingTextStyle(direction)]}>
                    {translate('coreFinance.accountType.credit_card')}
                  </StyledText>
                  <StyledText variant="subtitle" style={[styles.identityName, leadingTextStyle(direction)]}>
                    {value.name + (value.lastFour ? ' · \u2066•••• ' + value.lastFour + '\u2069' : '')}
                  </StyledText>
                </View>
                <TermRow
                  label={translate(
                    'coreFinance.accounts.statement.creditLimit'
                  )}
                  value={rowMoney(value.creditLimitMinor)}
                />
                <TermRow
                  label={translate('coreFinance.accounts.setup.statementDay')}
                  value={String(value.statementDay ?? '—')}
                />
                <TermRow
                  label={translate('coreFinance.accounts.setup.dueDay')}
                  value={String(value.paymentDueDay ?? '—')}
                />
                {value.monthlyInterestRateBasisPoints != null ? (
                  <TermRow
                    label={translate(
                      'coreFinance.accounts.journey.monthlyPercent'
                    )}
                    value={
                      hidden
                        ? '••••'
                        : String(value.monthlyInterestRateBasisPoints / 100) +
                          '%'
                    }
                  />
                ) : null}
                {value.minimumPaymentMinor != null ? (
                  <TermRow
                    label={translate(
                      'coreFinance.accounts.setup.minimumPayment'
                    )}
                    value={rowMoney(value.minimumPaymentMinor)}
                  />
                ) : null}
                {trackingLabel ? (
                  <StyledText
                    variant="caption"
                    style={[styles.trackingNote, leadingTextStyle(direction), { color: theme.colors.content.secondary, borderColor: theme.colors.borders.subtle }]}
                  >
                    {trackingLabel}
                  </StyledText>
                ) : null}
              </View>
              {value.status !== 'closed' ? (
                <CardActionRow
                  icon="edit"
                  label={translate('coreFinance.accounts.statement.editCard')}
                  onPress={() =>
                    router.push({
                      pathname: '/accounts/[id]/edit',
                      params: { id, from: 'identity' }
                    })
                  }
                />
              ) : null}
              <CardActionRow
                icon="reports"
                label={translate('coreFinance.accounts.payoff.title')}
                onPress={() =>
                  router.push({
                    pathname: '/accounts/[id]/calculator',
                    params: { id }
                  })
                }
              />
              {value.status !== 'closed' ? (
                <CardActionRow
                  icon={value.status === 'archived' ? 'wallet' : 'trash'}
                  label={archiveLabel}
                  onPress={() =>
                    router.push({
                      pathname: '/accounts/[id]/archive',
                      params: { id }
                    })
                  }
                />
              ) : null}
            </>
          ) : cardPage === 'calculator' ? (
            <View
              style={[
                styles.creditCardPanel,
                {
                  backgroundColor: theme.colors.surfaces.card,
                  borderColor: theme.colors.borders.default
                }
              ]}
            >
              {hidden ? (
                <>
                  <StyledText>
                    {translate(
                      'coreFinance.accounts.statement.revealForPayoff'
                    )}
                  </StyledText>
                  <ActionButton
                    label={translate(
                      'coreFinance.accounts.statement.revealAmounts'
                    )}
                    onPress={reveal}
                  />
                </>
              ) : (
                <CardPayoffCalculator
                  key={id}
                  account={value}
                  debt={signed === null ? null : Math.max(0, -signed)}
                />
              )}
            </View>
          ) : value.status === 'closed' ? (
            <StyledText>{translate('coreFinance.accounts.closed')}</StyledText>
          ) : (
            <>
              <StyledText style={leadingTextStyle(direction)}>
                {translateDynamic(
                  value.status === 'archived'
                    ? 'coreFinance.accounts.journey.restoreHint'
                    : 'coreFinance.accounts.journey.archiveHint',
                  { name: value.name }
                )}
              </StyledText>
              <ActionButton
                label={archiveLabel}
                variant={
                  value.status === 'archived' ? 'primary' : 'destructive'
                }
                onPress={() => void performArchive()}
                loading={working}
              />
              <ActionButton
                label={translate('coreFinance.cancel')}
                variant="secondary"
                disabled={working}
                onPress={() =>
                  router.dismissTo({
                    pathname: '/accounts/[id]/identity',
                    params: { id }
                  })
                }
              />
              {actionError ? (
                <StyledText accessibilityRole="alert">{actionError}</StyledText>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{
        backgroundColor: theme.colors.surfaces.page,
        minHeight: '100%'
      }}
    >
      <BrandedScreenHeader
        compact
        direction={direction}
        subtitle={accountIdentity}
        testID="account-detail-masthead"
        title={value.name}
        titleTestID="account-detail-masthead-title"
      />
      <View style={styles.content}>
        <FinancialRefreshStatus
          query={{
            dataUpdatedAt: Math.min(
              account.dataUpdatedAt,
              balances.dataUpdatedAt
            ),
            isFetching: account.isFetching || balances.isFetching,
            isError: account.isError || balances.isError
          }}
        />
        <View
          testID="account-detail-hero"
          accessibilityLabel={[balanceDisplay.accessibilityLabel, trackingLabel]
            .filter(Boolean)
            .join(', ')}
          style={styles.hero}
        >
          <View style={styles.heroOrbit} />
          <Text
            style={[
              styles.heroLabel,
              {
                fontFamily: editorialFontFamilyForLocale(locale, 400),
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              },
              iosTextLayoutStyle(direction, styles.heroLabel)
            ]}
          >
            {translate('coreFinance.accounts.balanceCurrent')}
          </Text>
          <Text
            testID="financial-pulse-statement"
            adjustsFontSizeToFit={!largeText}
            minimumFontScale={0.72}
            numberOfLines={largeText ? 2 : 1}
            style={[
              styles.heroAmount,
              {
                fontFamily: editorialFontFamilyForLocale('en', 700),
                textAlign: isRtl ? 'right' : 'left'
              },
              iosTextLayoutStyle(direction, styles.heroAmount)
            ]}
          >
            {balanceDisplay.text.replace(/[\u2066\u2069]/g, '')}
          </Text>
          <Text
            style={[
              styles.heroNote,
              {
                fontFamily: editorialFontFamilyForLocale(locale, 400),
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              },
              iosTextLayoutStyle(direction, styles.heroNote)
            ]}
          >
            {translate('coreFinance.accounts.balanceCalculated')}
          </Text>
        </View>
        <View
          testID="account-detail-activity-header"
          style={[
            styles.sectionHeader,
            styles.physicalLtr,
            { flexDirection: isRtl ? 'row-reverse' : 'row' }
          ]}
        >
          <StyledText
            style={[
              styles.sectionTitle,
              { fontFamily: editorialFontFamilyForLocale(locale, 700) }
            ]}
          >
            {translate('coreFinance.home.details')}
          </StyledText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('coreFinance.home.viewAll')}
            onPress={() =>
              router.push({
                pathname: '/(tabs)/transactions',
                params: { accountId: id, returnTo: `/accounts/${id}` }
              })
            }
            style={styles.viewAll}
          >
            <StyledText
              style={[
                styles.sectionLink,
                {
                  color: theme.colors.content.link,
                  fontFamily: editorialFontFamilyForLocale(locale, 700)
                }
              ]}
            >
              {translate('coreFinance.home.viewAll')}
            </StyledText>
          </Pressable>
        </View>
        <View
          testID="account-detail-activity-card"
          style={[
            styles.activityCard,
            elevation.card,
            {
              backgroundColor: theme.colors.surfaces.card,
              borderColor: theme.colors.borders.default
            }
          ]}
        >
          {activity.isLoading ? (
            <StateView
              state="loading"
              title={translate('coreFinance.state.loading')}
            />
          ) : activity.isError ? (
            <StateView
              state="error"
              title={translate('coreFinance.state.error')}
              actionLabel={translate('coreFinance.action.retry')}
              onAction={() => void activity.refetch()}
            />
          ) : recentTransactions.length ? (
            recentTransactions
              .slice(0, 3)
              .map((transaction, index, items) => (
                <TransactionCard
                  key={transaction.id}
                  accountName={value.name}
                  groupedPosition={
                    items.length === 1
                      ? 'only'
                      : index === 0
                        ? 'first'
                        : index === items.length - 1
                          ? 'last'
                          : 'middle'
                  }
                  hidden={hidden}
                  largeText={largeText}
                  sign={
                    Platform.OS === 'ios' && transaction.type === 'transfer'
                      ? transaction.accountId === id
                        ? 'negative'
                        : 'positive'
                      : undefined
                  }
                  testIDPrefix="account"
                  transaction={transaction}
                />
              ))
          ) : (
            <StateView
              state="empty"
              title={translate('coreFinance.accounts.noRecentActivity')}
            />
          )}
        </View>
        {actionError ? (
          <StyledText variant="caption">{actionError}</StyledText>
        ) : null}
        {value.status !== 'closed' ? (
          <View style={styles.actions}>
            <ReferenceAction
              label={translate('coreFinance.accounts.edit')}
              kind="primary"
              onPress={accountEdit}
            />
            <ReferenceAction
              label={translate('coreFinance.action.transfer')}
              kind="secondary"
              onPress={() =>
                router.push(`/(tabs)/add?type=transfer&accountId=${id}`)
              }
            />
            <ReferenceAction
              label={archiveLabel}
              kind="tertiary"
              loading={working}
              onPress={runArchiveAction}
            />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

function ReferenceAction({
  kind,
  label,
  loading = false,
  onPress
}: {
  kind: 'primary' | 'secondary' | 'tertiary';
  label: string;
  loading?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      onPress={onPress}
      style={[
        styles.action,
        kind === 'primary' && {
          backgroundColor: colorTokens.raw['1C3934']
        },
        kind === 'secondary' && {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.subtle,
          borderWidth: 1
        },
        kind === 'tertiary' && styles.tertiaryAction
      ]}
    >
      {kind === 'primary' ? (
        <DesignIcon
          name="check"
          label={label}
          color={colorTokens.surface.white}
          size="sm"
          decorative
        />
      ) : null}
      <StyledText
        style={[
          styles.actionText,
          {
            color:
              kind === 'primary'
                ? colorTokens.surface.white
                : kind === 'tertiary'
                  ? theme.colors.status.danger
                  : theme.colors.content.primary,
            fontFamily: editorialFontFamilyForLocale(locale, 700)
          }
        ]}
      >
        {label}
      </StyledText>
    </Pressable>
  );
}

function TermRow({ label, value }: { label: string; value: React.ReactNode }) {
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  return (
    <View
      style={[
        styles.termRow,
        { borderColor: theme.colors.borders.subtle },
        { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
      ]}
    >
      <StyledText style={[styles.termLabel, leadingTextStyle(direction)]}>
        {label}
      </StyledText>
      {typeof value === 'string' ? (
        <StyledText variant="subtitle" style={styles.termValue}>{value}</StyledText>
      ) : (
        value
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { paddingBottom: 34, paddingHorizontal: 18, paddingTop: 16 },
  hero: {
    backgroundColor: colorTokens.raw['1C3934'],
    borderRadius: 16,
    marginBottom: 14,
    minHeight: 129,
    overflow: 'hidden',
    padding: 20,
    shadowColor: colorTokens.raw['102723'],
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 14
  },
  heroOrbit: {
    borderColor: 'rgba(226, 206, 183, 0.3)',
    borderRadius: 80,
    borderWidth: 1,
    bottom: -82,
    height: 160,
    position: 'absolute',
    right: -56,
    width: 160
  },
  heroLabel: { color: colorTokens.raw.CFE0DA, fontSize: 12, lineHeight: 17 },
  heroAmount: {
    color: colorTokens.surface.white,
    fontSize: 31,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: -0.775,
    lineHeight: 35,
    marginTop: 6,
    writingDirection: 'ltr'
  },
  heroNote: {
    color: colorTokens.raw.E1ECE8,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8
  },
  cardPage: { minHeight: '100%', paddingBottom: 32 },
  cardContent: { paddingHorizontal: 20, gap: 8 },
  identityPanel: {
    borderWidth: 1,
    borderRadius: 17,
    marginTop: 11,
    paddingHorizontal: 18
  },
  identityHeading: { paddingVertical: 16, gap: 3 },
  identityName: { fontSize: 21, lineHeight: 31 },
  termLabel: { fontSize: 16, lineHeight: 25, flexShrink: 1 },
  termValue: { fontSize: 18, lineHeight: 27, fontVariant: ['tabular-nums'] },
  trackingNote: { fontSize: 14, lineHeight: 22, paddingVertical: 13, borderTopWidth: StyleSheet.hairlineWidth },
  termRow: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'center',
    flexWrap: 'wrap',
    minHeight: 52,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 3
  },
  creditCardPanel: {
    borderWidth: 1,
    borderRadius: 17,
    gap: spacing.sm,
    marginTop: 11,
    paddingHorizontal: 13,
    paddingVertical: 6
  },
  sectionHeader: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    marginHorizontal: 2,
    marginTop: 20
  },
  sectionTitle: { fontSize: 14, fontWeight: '700', lineHeight: 20 },
  sectionLink: { fontSize: 11, fontWeight: '700', lineHeight: 16 },
  viewAll: { justifyContent: 'center', minHeight: 44 },
  activityCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  actions: { gap: 8, marginTop: 15 },
  action: {
    alignItems: 'center',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 9,
    justifyContent: 'center',
    minHeight: 50
  },
  tertiaryAction: { backgroundColor: 'transparent' },
  actionText: { fontSize: 14, fontWeight: '700', lineHeight: 20 },
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    writingDirection: 'ltr'
  }
});
