import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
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
import { FormField } from '@/design-system/components/forms/FormField';
import { StateView } from '@/design-system/components/feedback/StateView';
import { BrandedScreenHeader } from '@/design-system/components/navigation/AppNavigation';
import {
  iosTextLayoutStyle,
  layoutDirectionStyle
} from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, elevation, spacing } from '@/design-system/tokens';
import { editorialFontFamilyForLocale } from '@/design-system/typography';
import {
  emptyTransactionFilters,
  supportsAutomaticTrackingAccountType,
  type Transaction
} from '@/domain/core-finance';
import { calculateCreditCardPayoff } from '@/domain/credit-card-payoff';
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
  CardDisclosure,
  CreditCardOverview,
  CreditCardStatementSection
} from './CreditCardStatementSection';

export function AccountDetailScreen({ id }: { id: string }) {
  const client = useQueryClient();
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [payoffBalance, setPayoffBalance] = useState('');
  const [payoffRate, setPayoffRate] = useState('');
  const [payoffPayment, setPayoffPayment] = useState('');
  const [payoffResult, setPayoffResult] = useState<string>();
  const [cardSettingsOpen, setCardSettingsOpen] = useState(false);
  const account = useAccount(id);
  const statement = useCreditCardStatement(
    id,
    account.data?.type === 'credit_card'
  );
  const balances = useAccountBalances(true);
  const activity = useTransactions({
    ...emptyTransactionFilters,
    accountIds: [id]
  });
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
    (balances.isError && !hasReadableSnapshot(balances))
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
  if (!account.data)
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
  const runArchiveAction = () => {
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
          onPress: () => {
            void (async () => {
              setWorking(true);
              setActionError(undefined);
              try {
                const result =
                  value.status === 'archived'
                    ? await coreFinanceService.restoreAccount(id)
                    : await coreFinanceService.archiveAccount(id);
                await invalidateCoreFinanceScopes(
                  client,
                  result.affectedScopes
                );
                router.replace('/accounts');
              } catch {
                setActionError(translate('coreFinance.state.error'));
              } finally {
                setWorking(false);
              }
            })();
          }
        }
      ]
    );
  };
  const calculatePayoff = () => {
    const balanceMinor = parseAmountToMinor(payoffBalance, value.currencyCode);
    const paymentMinor = parseAmountToMinor(payoffPayment, value.currencyCode);
    const normalizedRate = normalizeLocalizedNumber(payoffRate).trim();
    const rate = /^\d+$/.test(normalizedRate) ? Number(normalizedRate) : NaN;
    if (
      balanceMinor === null ||
      balanceMinor < 0 ||
      paymentMinor === null ||
      paymentMinor <= 0 ||
      !Number.isSafeInteger(rate) ||
      rate < 0 ||
      rate > 10_000
    ) {
      setPayoffResult(translate('coreFinance.validation.invalid'));
      return;
    }
    const input = {
      balanceMinor: BigInt(balanceMinor),
      monthlyInterestRateBasisPoints: BigInt(rate),
      paymentMinor: BigInt(paymentMinor)
    };
    try {
      const result = calculateCreditCardPayoff(input);
      setPayoffResult(
        result.status === 'payoff'
          ? translateDynamic('coreFinance.accounts.payoff.months', {
              months: result.months
            })
          : translate(
              result.reason === 'payment_not_above_interest'
                ? 'coreFinance.accounts.payoff.paymentNotAboveInterest'
                : 'coreFinance.accounts.payoff.monthLimitExceeded'
            )
      );
    } catch {
      setPayoffResult(translate('coreFinance.state.error'));
    }
  };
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
  const readableStatement = hasReadableSnapshot(statement)
    ? statement.data
    : undefined;
  const accountEdit = () => router.push(`/accounts/${id}/edit`);
  const accountIdentity = `${translate(
    `coreFinance.accountType.${value.type}` as never
  )} · ${
    isCreditCard && value.lastFour
      ? `${value.currencyCode} · •••• ${value.lastFour}`
      : presentation.identityLine
  }`;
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
        {isCreditCard ? (
          <>
            <CreditCardOverview
              response={readableStatement}
              projectedBalance={presentation.balanceMinor}
              currencyCode={value.currencyCode}
              hidden={hidden}
              onTogglePrivacy={
                hideBalances ? (hidden ? reveal : reset) : undefined
              }
              trackingLabel={trackingLabel}
            />
            <CreditCardStatementSection
              accountId={id}
              accountName={value.name}
              currencyCode={value.currencyCode}
              hidden={hidden}
              largeText={largeText}
              query={statement}
              onEdit={value.status === 'active' ? accountEdit : undefined}
              onPayment={
                value.status === 'active'
                  ? () =>
                      router.push({
                        pathname: '/(tabs)/add',
                        params: {
                          type: 'transfer',
                          destinationAccountId: id,
                          from: `/accounts/${id}`
                        }
                      })
                  : undefined
              }
            />
          </>
        ) : (
          <View
            testID="account-detail-hero"
            accessibilityLabel={[
              balanceDisplay.accessibilityLabel,
              trackingLabel
            ]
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
        )}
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
                    (Platform.OS === 'ios' || isCreditCard) &&
                    transaction.type === 'transfer'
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
        {isCreditCard ? (
          <View style={styles.creditCardPanel}>
            <CardDisclosure
              label={translate('coreFinance.accounts.statement.settings')}
              expanded={cardSettingsOpen}
              onPress={() => setCardSettingsOpen(!cardSettingsOpen)}
            />
            {cardSettingsOpen ? (
              <>
                {value.statementDay !== null ? (
                  <TermRow
                    label={translate('coreFinance.accounts.setup.statementDay')}
                    value={String(value.statementDay)}
                  />
                ) : null}
                {value.paymentDueDay !== null ? (
                  <TermRow
                    label={translate('coreFinance.accounts.setup.dueDay')}
                    value={String(value.paymentDueDay)}
                  />
                ) : null}
                {value.monthlyInterestRateBasisPoints !== null ? (
                  <TermRow
                    label={translate(
                      'coreFinance.accounts.setup.monthlyInterestBasisPoints'
                    )}
                    value={String(value.monthlyInterestRateBasisPoints)}
                  />
                ) : null}
                {value.minimumPaymentMinor !== null ? (
                  <TermRow
                    label={translate(
                      'coreFinance.accounts.setup.minimumPayment'
                    )}
                    value={
                      formatFinancialDisplayValue({
                        minorUnits: value.minimumPaymentMinor,
                        currencyCode: value.currencyCode,
                        locale,
                        sign: 'none',
                        state: hidden ? 'hidden' : 'confirmed'
                      }).text
                    }
                  />
                ) : null}
                {hidden ? (
                  <StyledText variant="caption">
                    {translate(
                      'coreFinance.accounts.statement.revealForPayoff'
                    )}
                  </StyledText>
                ) : (
                  <>
                    <StyledText variant="subtitle">
                      {translate('coreFinance.accounts.payoff.title')}
                    </StyledText>
                    <FormField
                      label={translate('coreFinance.accounts.payoff.balance')}
                      value={payoffBalance}
                      onChangeText={setPayoffBalance}
                      variant="amount"
                    />
                    <FormField
                      label={translate(
                        'coreFinance.accounts.payoff.rateBasisPoints'
                      )}
                      value={payoffRate}
                      onChangeText={setPayoffRate}
                      keyboardType="number-pad"
                    />
                    <FormField
                      label={translate('coreFinance.accounts.payoff.payment')}
                      value={payoffPayment}
                      onChangeText={setPayoffPayment}
                      variant="amount"
                    />
                    <ActionButton
                      label={translate('coreFinance.accounts.payoff.calculate')}
                      variant="secondary"
                      onPress={calculatePayoff}
                    />
                    {payoffResult ? (
                      <StyledText>{payoffResult}</StyledText>
                    ) : null}
                  </>
                )}
              </>
            ) : null}
          </View>
        ) : null}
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

function TermRow({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <StyledText variant="caption">{label}</StyledText>
      <StyledText>{value}</StyledText>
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
  creditCardPanel: { gap: spacing.md, marginTop: spacing.md },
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
