import React, { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { emptyTransactionFilters } from '@/domain/core-finance';
import type { LocalDate } from '@/domain/financial-planning';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { localDateInTimeZone } from '@/domain/financial-period';
import { localDateFromTimestamp } from '@/domain/financial-planning';
import {
  useAccounts,
  useTransaction,
  useInfiniteTransactions
} from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { TransactionDateField } from '@/features/transactions/TransactionDateField';
import { currentLocale, translate, translateDynamic, type MessageKey } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { SalaryJourneyTop, useSalaryJourneyDirection } from './SalaryJourneyTop';
import {
  usePlanningMutation,
  useSalaryOverview,
  useSalaryProfile,
  useSalaryExpectedDates,
  useSalaryReceiptReview
} from './salary-queries';

export function SalaryReceiptReview({
  receiptId = ''
}: {
  receiptId?: string;
}) {
  return receiptId === 'select' ? (
    <SalaryIncomePicker />
  ) : (
    <SalaryReceiptDetails receiptId={receiptId} />
  );
}

function SalaryIncomePicker() {
  const [selectedId, setSelectedId] = useState<string>();
  const accounts = useAccounts();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const profile = useSalaryProfile();
  const income = useInfiniteTransactions({
    ...emptyTransactionFilters,
    types: ['income'],
    statuses: ['posted']
  });
  const candidates =
    income.data?.pages
      .flatMap((page) => page.items)
      .filter(
        (item) =>
          item.type === 'income' &&
          item.status === 'posted' &&
          item.currencyCode === profile.data?.currencyCode &&
          (!profile.data.receivingAccountId ||
            item.accountId === profile.data.receivingAccountId)
      ) ?? [];
  const selected = candidates.find((item) => item.id === selectedId) ?? candidates[0];
  const selectedAccount = accounts.data?.find(
    (account) => account.id === profile.data?.receivingAccountId
  );
  const recordIncome = () =>
    router.push({
      pathname: '/(tabs)/add',
      params: { type: 'income', accountId: profile.data?.receivingAccountId ?? '', from: 'salary' }
    });

  return (
    <ReceiptScreen>
      <ReceiptHeading
        scopeKey="planning.salary.confirmReceipt"
        titleKey="planning.salary.chooseDeposit"
        detailKey="planning.salary.selectRecordedIncome"
        step={1}
      />
      {income.isLoading || profile.isLoading ? (
        <PlanningState state="loading" />
      ) : income.isError || profile.isError ? (
        <PlanningState
          state="error"
          onRetry={() => {
            void income.refetch();
            void profile.refetch();
          }}
        />
      ) : (
        <>
          {selected ? (
            <>
              <View style={styles.options}>
                {candidates.map((item) => {
                  const amount = hideBalances && !revealed
                    ? translate('planning.state.hidden')
                    : formatMinorAmount(item.amountMinor, item.currencyCode, currentLocale());
                  const account = selectedAccount ??
                    accounts.data?.find((candidate) => candidate.id === item.accountId);
                  return (
                    <ReceiptOption
                      key={item.id}
                      label={item.title}
                      detail={account ? `${amount} · ${account.name}` : amount}
                      selected={item.id === selected.id}
                      onPress={() => setSelectedId(item.id)}
                    />
                  );
                })}
              </View>
              <ActionButton
                size="large"
                label={translate('planning.salary.reviewDeposit')}
                onPress={() => router.replace(`/salary/receipt/${selected.id}`)}
              />
            </>
          ) : (
            <>
              <ReceiptFigure />
              <StyledText>{translate('planning.salary.noEligibleIncome')}</StyledText>
            </>
          )}
          <ActionButton
            label={translate('planning.salary.recordIncome')}
            onPress={recordIncome}
            variant={selected ? 'secondary' : 'primary'}
          />
          {income.hasNextPage ? (
            <ActionButton
              label={translate('planning.salary.loadMoreIncome')}
              loading={income.isFetchingNextPage}
              onPress={() => {
                void income.fetchNextPage();
              }}
              variant="quiet"
            />
          ) : null}
        </>
      )}
    </ReceiptScreen>
  );
}

function SalaryReceiptDetails({ receiptId }: { receiptId: string }) {
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const today = localDateInTimeZone(Date.now(), timeZone);
  const receipt = useSalaryReceiptReview(receiptId);
  const salary = useSalaryOverview(today, timeZone);
  const transaction = useTransaction(
    receipt.data?.transactionId ?? (receipt.isFetchedAfterMount && !receipt.data ? receiptId : '')
  );
  const accounts = useAccounts();
  const profile = useSalaryProfile();
  const dates = useSalaryExpectedDates();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [expectedDate, setExpectedDate] = useState<LocalDate>();
  const receivedDate = transaction.data
    ? localDateInTimeZone(transaction.data.occurredAt, timeZone)
    : today;
  const suggestedDate = dates.data
    ?.slice()
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a) - Date.parse(receivedDate)) -
        Math.abs(Date.parse(b) - Date.parse(receivedDate))
    )[0];
  const selectedDate = expectedDate ?? suggestedDate;
  const eligible =
    transaction.data?.type === 'income' &&
    transaction.data.status === 'posted' &&
    transaction.data.currencyCode === profile.data?.currencyCode &&
    (!profile.data.receivingAccountId ||
      transaction.data.accountId === profile.data.receivingAccountId);
  const [error, setError] = useState<string>();
  const [reviewingUndo, setReviewingUndo] = useState(false);
  const accountId = transaction.data?.accountId ?? profile.data?.receivingAccountId;
  const accountName = accounts.data?.find((account) => account.id === accountId)?.name;
  const changeDeposit = () => router.replace('/salary/receipt/select');
  const confirm = usePlanningMutation(
    (
      input: Parameters<typeof financialPlanningService.confirmSalaryReceipt>[0]
    ) =>
      financialPlanningService.confirmSalaryReceipt(
        input,
        `salary-receipt:${receiptId}:${Date.now()}`
      )
  );
  const undo = usePlanningMutation((id: string) =>
    financialPlanningService.undoSalaryReceipt(
      id,
      `salary-receipt-undo:${id}:${Date.now()}`,
      timeZone
    )
  );

  const confirmReceipt = () => {
    if (
      !salary.data?.profileId ||
      !receiptId ||
      !eligible ||
      !selectedDate ||
      !dates.data?.includes(selectedDate)
    ) {
      setError(translate('planning.state.error'));
      return;
    }
    confirm.mutate(
      {
        salaryProfileId: salary.data.profileId,
        transactionId: receiptId,
        expectedOccurrenceDate: selectedDate,
        receivedDate,
        timeZone
      },
      { onError: () => setError(translate('planning.state.error')) }
    );
  };

  const receiptAmount = transaction.data
    ? hideBalances && !revealed
      ? translate('planning.state.hidden')
      : formatMinorAmount(
          transaction.data.amountMinor,
          transaction.data.currencyCode,
          currentLocale()
        )
    : translate('reports.state.unavailable');
  const receiptStatus = receipt.data
    ? translate(`planning.receipt.status.${receipt.data.status}` as MessageKey)
    : undefined;
  const receiptSource =
    transaction.data?.merchant ??
    transaction.data?.title ??
    receipt.data?.transactionId ??
    translate('reports.state.unavailable');

  return (
    <ReceiptScreen onBack={reviewingUndo ? () => setReviewingUndo(false) : undefined}>
      {!receiptId ? (
        <PlanningState state="empty" />
      ) : receipt.isLoading || salary.isLoading || (!receipt.data && (!receipt.isFetchedAfterMount || transaction.isLoading)) ? (
        <PlanningState state="loading" />
      ) : receipt.isError || salary.isError || (!receipt.data && transaction.isError) ? (
        <PlanningState
          state="error"
          onRetry={() => {
            void receipt.refetch();
            void salary.refetch();
            if (transaction.isError) void transaction.refetch();
          }}
        />
      ) : receipt.data ? (
        reviewingUndo && receipt.data.status !== 'undone' ? (
          <>
            <ReceiptHeading
              scopeKey="planning.salary.review"
              titleKey="planning.salary.unlinkTitle"
              detailKey="planning.salary.unlinkDetail"
            />
            <GroupedList label={translate('planning.salary.details')}>
              <NavigationRow label={translate('planning.salary.depositAmount')} value={receiptAmount} />
              <NavigationRow label={translate('planning.salary.transaction')} value={receiptSource} />
              {receipt.data.receivedDate ? (
                <NavigationRow
                  label={translate('planning.salary.receivedDate')}
                  value={formatDate(Date.parse(`${receipt.data.receivedDate}T00:00:00Z`), currentLocale(), 'UTC')}
                />
              ) : null}
              {accountName ? (
                <NavigationRow label={translate('planning.salary.account')} value={accountName} />
              ) : null}
            </GroupedList>
            <ActionButton
              label={translate('planning.salary.unlinkConfirm')}
              loading={undo.isPending}
              onPress={() => {
                if (!receipt.data || undo.isPending) return;
                setError(undefined);
                undo.mutate(receipt.data.id, {
                  onSuccess: () => setReviewingUndo(false),
                  onError: () => setError(translate('planning.state.error'))
                });
              }}
              variant="destructive"
            />
            <ActionButton
              label={translate('planning.salary.keepReceipt')}
              disabled={undo.isPending}
              onPress={() => {
                setError(undefined);
                setReviewingUndo(false);
              }}
              variant="secondary"
            />
          </>
        ) : (
          <>
            <ReceiptHeading
              titleKey={receipt.data.status === 'undone' ? 'planning.receipt.status.undone' : 'planning.salary.received'}
              step={receipt.data.status === 'undone' ? undefined : 3}
            />
            <ReceiptFigure confirmed={receipt.data.status !== 'undone'} />
            <GroupedList label={translate('planning.salary.details')}>
              <NavigationRow label={translate('planning.salary.depositAmount')} value={receiptAmount} />
              <View accessible accessibilityLabel={`${translate('planning.salary.transaction')}, ${receiptStatus}, ${receiptSource}`}>
                <NavigationRow label={translate('planning.salary.transaction')} value={receiptSource} />
              </View>
              {accountName ? (
                <NavigationRow label={translate('planning.salary.account')} value={accountName} />
              ) : null}
              <NavigationRow
                label={translate('planning.salary.expectedDate')}
                value={formatDate(
                  Date.parse(`${receipt.data.expectedOccurrenceDate}T00:00:00Z`),
                  currentLocale(),
                  'UTC'
                )}
              />
              <NavigationRow
                label={translate('planning.salary.receivedDate')}
                value={receipt.data.receivedDate
                  ? formatDate(Date.parse(`${receipt.data.receivedDate}T00:00:00Z`), currentLocale(), 'UTC')
                  : '—'}
              />
              <NavigationRow
                label={translate('planning.field.status')}
                value={receiptStatus}
              />
            </GroupedList>
            {receipt.data.status === 'undone' ? (
              <ActionButton size="large" label={translate('planning.salary.chooseDeposit')} onPress={changeDeposit} />
            ) : (
              <>
                <ActionButton
                  size="large"
                  label={translate('planning.salary.openCycle')}
                  onPress={() => router.replace('/salary')}
                />
                <ActionButton
                  label={translate('planning.salary.undoReceipt')}
                  onPress={() => setReviewingUndo(true)}
                  variant="quiet"
                />
              </>
            )}
          </>
        )
      ) : (
        <>
          <ReceiptHeading scopeKey="planning.salary.confirmReceipt" titleKey="planning.salary.review" step={2} />
          <ReceiptHero amount={receiptAmount} source={receiptSource} />
          <GroupedList label={translate('planning.salary.details')}>
            {accountName ? (
              <NavigationRow label={translate('planning.salary.account')} value={accountName} />
            ) : null}
            <NavigationRow
              label={translate('planning.salary.receivedDate')}
              value={transaction.data
                ? formatDate(transaction.data.occurredAt, currentLocale(), timeZone)
                : '—'}
            />
          </GroupedList>
          {transaction.data && profile.data && transaction.data.amountMinor !== profile.data.expectedAmountMinor && (
            <StyledText>
              {translateDynamic('planning.salary.amountDifference', {
                expected: hideBalances && !revealed ? translate('planning.state.hidden') :
                  formatMinorAmount(profile.data.expectedAmountMinor, profile.data.currencyCode, currentLocale()),
                difference: hideBalances && !revealed ? translate('planning.state.hidden') :
                  formatMinorAmount(transaction.data.amountMinor - profile.data.expectedAmountMinor, profile.data.currencyCode, currentLocale())
              })}
            </StyledText>
          )}
          {dates.isLoading ? (
            <PlanningState state="loading" />
          ) : dates.isError ? (
            <PlanningState state="error" onRetry={() => { void dates.refetch(); }} />
          ) : !dates.data?.length ? (
            <>
              <StyledText>{translate('planning.salary.noExpectedReceipt')}</StyledText>
              <ActionButton
                label={translate('planning.salary.editSettings')}
                onPress={() => router.push('/salary/profile')}
                variant="quiet"
              />
            </>
          ) : (
            <TransactionDateField
              label={translate('planning.salary.expectedDate')}
              value={Date.parse(`${selectedDate ?? today}T12:00:00`)}
              onChange={(timestamp) => setExpectedDate(localDateFromTimestamp(timestamp))}
            />
          )}
          <ActionButton
            size="large"
            label={translate('planning.salary.confirmReceipt')}
            disabled={!eligible || !selectedDate || dates.isLoading || dates.isError || !dates.data?.includes(selectedDate)}
            loading={confirm.isPending}
            onPress={confirmReceipt}
          />
          <ActionButton
            label={translate('planning.salary.changeDeposit')}
            onPress={changeDeposit}
            variant="secondary"
          />
        </>
      )}
      {error ? (
        <StyledText accessibilityRole="alert">{error}</StyledText>
      ) : null}
    </ReceiptScreen>
  );
}

function ReceiptScreen({ children, onBack = () => router.back() }: {
  children: React.ReactNode;
  onBack?: () => void;
}) {
  const theme = useTheme();
  const direction = useSalaryJourneyDirection();
  return (
    <PlanningScreen backgroundColor={theme.colors.surfaces.page} hideHeader titleKey="planning.salary.review">
      <SalaryJourneyTop onBack={onBack} />
      <View style={[styles.screen, { direction }]}>{children}</View>
    </PlanningScreen>
  );
}

function ReceiptHeading({ scopeKey, titleKey, detailKey, step }: {
  scopeKey?: MessageKey;
  titleKey: MessageKey;
  detailKey?: MessageKey;
  step?: number;
}) {
  const theme = useTheme();
  const secondary = { color: theme.colors.content.secondary };
  return (
    <View style={styles.heading}>
      {scopeKey ? <StyledText style={secondary} variant="body">{translate(scopeKey)}</StyledText> : null}
      <StyledText accessibilityRole="header" variant="headline">{translate(titleKey)}</StyledText>
      {detailKey ? <StyledText style={secondary}>{translate(detailKey)}</StyledText> : null}
      {step ? (
        <View
          accessible
          accessibilityLabel={translateDynamic('planning.salary.receiptStep', { step })}
          style={styles.steps}
        >
          {[1, 2, 3].map((item) => (
            <View key={item} style={[
              styles.step,
              { backgroundColor: item <= step ? theme.colors.primary : theme.colors.border }
            ]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ReceiptOption({ label, detail, selected, onPress }: {
  label: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={`${label}, ${detail}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: selected || pressed ? theme.colors.surfaces.brandSubtle : theme.colors.surfaces.card,
          borderColor: selected ? theme.colors.borders.selected : theme.colors.border
        }
      ]}
    >
      <View style={[styles.radio, { borderColor: selected ? theme.colors.primary : theme.colors.borders.strong }]}>
        {selected ? <View style={[styles.radioDot, { backgroundColor: theme.colors.primary }]} /> : null}
      </View>
      <View style={styles.optionCopy}>
        <StyledText variant="subtitle">{label}</StyledText>
        <StyledText variant="body" style={{ color: theme.colors.content.secondary }}>{detail}</StyledText>
      </View>
    </Pressable>
  );
}

function ReceiptHero({ amount, source }: { amount: string; source: string }) {
  const theme = useTheme();
  const color = theme.colors.content.onFinancialHero;
  return (
    <View accessible accessibilityLabel={`${amount}, ${source}`} style={[
      styles.hero,
      { backgroundColor: theme.colors.surfaces.financialHero }
    ]}>
      <StyledText variant="body" style={{ color }}>{translate('planning.salary.depositAmount')}</StyledText>
      <StyledText variant="amount" style={{ color }}>{amount}</StyledText>
      <StyledText style={{ color }}>{source}</StyledText>
    </View>
  );
}

function ReceiptFigure({ confirmed = false }: { confirmed?: boolean }) {
  const theme = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.figure, { backgroundColor: theme.colors.surfaces.brandSubtle }]}
    >
      <View style={[styles.paper, {
        backgroundColor: theme.colors.surfaces.card,
        borderColor: theme.colors.borders.selected
      }]}>
        <DesignIcon decorative name={confirmed ? 'checkCircle' : 'receipt'} color={theme.colors.primary} size="xl" />
        <View style={[styles.paperLine, { backgroundColor: theme.colors.borders.selected }]} />
        <View style={[styles.paperLine, styles.paperLineShort, { backgroundColor: theme.colors.borders.selected }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: spacing.md },
  heading: { gap: spacing.xs },
  steps: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  step: { flex: 1, height: 5, borderRadius: radius.pill },
  options: { gap: spacing.md },
  option: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.control,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    padding: spacing.md
  },
  optionCopy: { flex: 1, gap: spacing.sm },
  radio: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.pill,
    width: 20,
    height: 20
  },
  radioDot: { width: 10, height: 10, borderRadius: radius.pill },
  hero: { borderRadius: radius.card, gap: spacing.xs, padding: spacing.lg },
  figure: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 136,
    borderRadius: radius.card,
    padding: spacing.lg
  },
  paper: {
    width: 148,
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.control,
    transform: [{ rotate: '-5deg' }]
  },
  paperLine: { height: 2, borderRadius: radius.pill },
  paperLineShort: { width: '55%' }
});
