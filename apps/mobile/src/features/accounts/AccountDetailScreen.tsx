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
  View
} from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { accountScreenColors, colorTokens, elevation, spacing } from '@/design-system/tokens';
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
import { projectAccount } from './account-presentation';
import { CreditCardStatementSection } from './CreditCardStatementSection';

import { CardBankOverview } from './CardBankOverview';
import { CardPayoffCalculator } from './CardPayoffCalculator';
import { AccountBankFace } from './AccountBankFace';
import { CardIdentityDetails } from './CardIdentityDetails';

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
  const palette = accountScreenColors(theme.colors, theme.mode);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const largeText = PixelRatio.getFontScale() >= 1.5;
  const accountBar = (
    <AppBar
      direction={direction}
      variant="leading"
      title={translate('coreFinance.accounts.detailTitle')}
      onBack={() => router.dismissTo('/accounts')}
    />
  );
  if (account.isLoading)
    return (
      <ScrollView
        contentContainerStyle={{
          backgroundColor: palette.page,
          minHeight: '100%'
        }}
      >
        {accountBar}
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
      router.dismissTo('/accounts');
    } catch {
      setActionError(translate('coreFinance.state.error'));
    } finally {
      setWorking(false);
    }
  };
  const runArchiveAction = () =>
    Alert.alert(
      archiveLabel,
      value.status === 'archived'
        ? translate('coreFinance.accounts.restoreHelp')
        : translateDynamic('coreFinance.accounts.archiveConfirmNamed', {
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
    return (
      <ScrollView
        key={id + cardPage}
        contentContainerStyle={[
          styles.cardPage,
          { backgroundColor: palette.page }
        ]}
      >
        <AppBar
          variant={cardPage === 'identity' ? 'leading' : 'default'}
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
            <CardIdentityDetails account={value} hidden={hidden} archiveLabel={archiveLabel} />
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
                  <StyledText style={[leadingTextStyle(direction), { lineHeight: 25 }]}>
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
            <View style={{gap: spacing.lg, paddingVertical: spacing.lg}}>
              <View style={{ gap: spacing.sm, paddingBottom: spacing.sm }}>
                <StyledText accessibilityRole="header" variant="title" style={leadingTextStyle(direction)}>
                  {value.name}
                </StyledText>
                <StyledText style={[leadingTextStyle(direction), { lineHeight: 25 }]}>
                  {translate(value.status === 'archived'
                    ? 'coreFinance.accounts.restoreHelp'
                    : 'coreFinance.accounts.archiveConfirm')}
                </StyledText>
              </View>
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
            </View>
          )}
        </View>
      </ScrollView>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{
        backgroundColor: palette.page,
        minHeight: '100%'
      }}
    >
      {accountBar}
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
        <AccountBankFace
          account={value}
          amount={presentation.balanceMinor}
          hidden={hidden}
          trackingLabel={trackingLabel}
        />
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
            {translate('coreFinance.accounts.recentActivity')}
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
            <View testID="account-detail-empty-activity" style={styles.emptyActivity}>
              <StyledText
                accessibilityLiveRegion="polite"
                style={[leadingTextStyle(direction), { color: palette.secondary }]}
              >
                {translate('coreFinance.accounts.noRecentActivity')}
              </StyledText>
            </View>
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
          backgroundColor: theme.colors.primary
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
          name="edit"
          label={label}
          color={theme.colors.textInverse}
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
                ? theme.colors.textInverse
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

const styles = StyleSheet.create({
  content: { paddingBottom: 34, paddingHorizontal: 20, paddingTop: 0 },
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
  cardPage: { minHeight: '100%', paddingBottom: 32 },
  cardContent: { paddingHorizontal: 20, gap: 8 },
  creditCardPanel: {
    borderWidth: 1,
    borderRadius: 17,
    gap: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.lg
  },
  sectionHeader: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    marginHorizontal: 2,
    marginTop: 20
  },
  sectionTitle: { fontSize: 14, fontWeight: '700', lineHeight: 20 },
  sectionLink: { fontSize: 14, fontWeight: '700', lineHeight: 22 },
  viewAll: { justifyContent: 'center', minHeight: 48 },
  activityCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  emptyActivity: {
    minHeight: 60,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14
  },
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
