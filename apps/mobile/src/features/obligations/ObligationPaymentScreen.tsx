import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import { useQuery } from '@tanstack/react-query';
import { useAppShellStore } from '@/state/app-shell';
import React, { useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { PickerField } from '@/design-system/components/forms/PickerField';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { safeMinorSum, type Account } from '@/domain/core-finance';
import {
  localDateInTimeZone,
  localDateTimeInstant
} from '@/domain/financial-period';
import {
  localDateFromTimestamp,
  type LocalDate
} from '@/domain/financial-planning';
import {
  useAccountBalances,
  useAccounts
} from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { usePlanningFormDraft } from '@/features/financial-planning/usePlanningDraft';
import { AccountPicker } from '@/features/transactions/AccountPicker';
import { TransactionDateField } from '@/features/transactions/TransactionDateField';
import { currentLocale, translate, translateDynamic, type MessageKey } from '@/localization/i18n';
import type { ObligationPaymentPreview } from '@/services/contracts/financial-planning-service';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { useTheme } from '@/state/theme-context';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { useObligation } from './obligation-queries';
import { ObligationHeroHeader } from './ObligationVisuals';
import { usePlanningMutation } from './payment-queries';

type PaymentRoute = { obligationId?: string; scheduleItemId?: string; dueDay?: string };

export function ObligationPaymentScreen(props: PaymentRoute) {
  const ownerId = useAppShellStore(state => state.session?.userId);
  return <PaymentForm key={JSON.stringify([ownerId, props.obligationId, props.scheduleItemId, props.dueDay])}
    {...props} ownerId={ownerId} />;
}

function PaymentForm({
  obligationId = '', scheduleItemId, dueDay, ownerId
}: PaymentRoute & { ownerId?: string | null }) {
  const pending = useQuery({
    queryKey: ['pending-obligation-payment', ownerId, obligationId],
    queryFn: () => financialPlanningService.pendingObligationPayment(obligationId),
    enabled: Boolean(obligationId), gcTime: 0, staleTime: 0, networkMode: 'always'
  });

  const obligation = useObligation(obligationId);
  const selectedInstallment = obligation.data?.schedule.find(item => item.id === scheduleItemId);
  const staleInstallment = Boolean(scheduleItemId && (!selectedInstallment || selectedInstallment.dueDate !== dueDay ||
    selectedInstallment.status === 'paid' || selectedInstallment.status === 'cancelled' || obligation.data?.obligation.status !== 'active'));
  const accounts = useAccounts();
  const balances = useAccountBalances();
  const theme = useTheme();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [amount, setAmount] = useState('');
  const [paidDate, setPaidDate] = useState(() =>
    localDateInTimeZone(Date.now(), timeZone)
  );
  const [accountId, setAccountId] = useState('');
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [preview, setPreview] = useState<ObligationPaymentPreview>();
  const [previewBalanceBefore, setPreviewBalanceBefore] = useState<
    number | null
  >(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const confirm = usePlanningMutation(({ value, key }: { value: ObligationPaymentPreview; key: string }) =>
    financialPlanningService.confirmObligationPayment(
      value.previewId,
      { allocations: value.allocations, intent: 'current' },
      key, obligationId
    )
  );
  const draftEnabled = Boolean(obligation.data && pending.isSuccess && !pending.data);
  const { draftReady, discardDraft } = usePlanningFormDraft({
    id: `planning-form-payment:${obligationId}${scheduleItemId ? ":"+scheduleItemId : ""}`,
    kind: 'payment',
    entityId: obligationId || null,
    payload: { amount, paidDate, accountId },
    meaningful: Boolean(amount || accountId),
    enabled: draftEnabled,
    restore: (payload) => {
      const draft = payload as Partial<{
        amount: string;
        paidDate: LocalDate;
        accountId: string;
      }>;
      if (typeof draft.amount === 'string') setAmount(draft.amount);
      if (typeof draft.paidDate === 'string') setPaidDate(draft.paidDate);
      if (typeof draft.accountId === 'string') setAccountId(draft.accountId);
    },
    onError: () => setError(translate('planning.state.error'))
  });

  const eligibleAccounts = accounts.data?.filter(
    (account) =>
      account.status === 'active' &&
      account.currencyCode === obligation.data?.obligation.currencyCode
  );
  const defaultAccount =
    eligibleAccounts?.find(
      (account) => account.id === obligation.data?.obligation.fundingAccountId
    ) ??
    eligibleAccounts?.find((account) => account.isDefault) ??
    eligibleAccounts?.[0];
  const selectedAccountId = accountId || defaultAccount?.id;
  const selectedAccount = accounts.data?.find(
    (entry) => entry.id === selectedAccountId
  );

  const buildPreview = async () => {
    const item = obligation.data?.obligation;
    const amountMinor = parseAmountToMinor(
      normalizeLocalizedNumber(amount),
      item?.currencyCode ?? 'SAR'
    );
    if (!amountMinor || !selectedAccountId || !item) {
      setError(translate('planning.validation.required'));
      return;
    }
    const account = selectedAccount;
    const balance = balances.data?.find(
      (entry) => entry.accountId === selectedAccountId
    );
    if (
      !account ||
      !balance ||
      account.currencyCode !== item.currencyCode ||
      balance.currencyCode !== item.currencyCode
    ) {
      setError(translate('planning.validation.currencyMismatch'));
      return;
    }
    setPreviewing(true);
    setError(undefined);
    try {
      setPreview(
        await financialPlanningService.previewObligationPayment({
          obligationId,
          scheduleItemId, expectedDueDay: dueDay,
          amountMinor,
          currencyCode: item.currencyCode,
          paidDate,
          source: 'manual',
          transaction: {
            kind: 'create',
            input: {
              type: 'obligation_payment',
              amountMinor,
              currencyCode: item.currencyCode,
              accountId: selectedAccountId,
              destinationAccountId: null,
              feeMinor: 0,
              categoryId: null,
              title: item.title,
              merchant: item.provider,
              occurredAt: localDateTimeInstant(paidDate, timeZone),
              notes: null,
              originalTransactionId: null,
              obligationId
            }
          }
        })
      );
      setPreviewBalanceBefore(balance.balanceMinor);
    } catch {
      setError(translate('planning.state.error'));
    } finally {
      setPreviewing(false);
    }
  };
  const previewAfter =
    preview && previewBalanceBefore !== null
      ? safeMinorSum(
          previewBalanceBefore,
          obligation.data?.obligation.direction === 'payable'
            ? -preview.amountMinor
            : preview.amountMinor
        )
      : null;
  const money = (minor: number | null) =>
    minor === null
      ? translate('reports.state.unavailable')
      : hideBalances && !revealed
        ? translate('planning.state.hidden')
        : formatMinorAmount(
            minor,
            obligation.data?.obligation.currencyCode ?? 'SAR',
            currentLocale()
          );

  const reviewed = pending.data?.preview ?? preview;
  const remainingStatus = obligation.data?.status.remainingMinor;
  const remainingMinor =
    remainingStatus?.status === 'available' ? remainingStatus.value : null;

  const confirmPayment = () => {
    if (!reviewed) return;
    confirm.mutate({ value: reviewed, key: pending.data?.operationId ?? `obligation-payment:${reviewed.previewId}` }, {
      onSuccess: () => {
        setError(undefined);
        setSaved(true);
        if (!pending.data) void discardDraft();
      },
      onError: () => {
        setError(translate('planning.state.error'));
        void pending.refetch();
      }
    });
  };

  const confirmButton = (
    <ActionButton
      size="large"
      label={translate('planning.obligation.confirmPayment')}
      loading={confirm.isPending}
      disabled={saved}
      onPress={confirmPayment}
    />
  );

  const installmentLabel = selectedInstallment
    ? translateDynamic('planning.obligation.installmentNumber', { count: selectedInstallment.sequence })
    : '';
  const installmentDue = selectedInstallment
    ? formatDate(Date.parse(selectedInstallment.dueDate), currentLocale(), 'UTC')
    : '';
  const installmentRemaining = selectedInstallment
    ? money(selectedInstallment.scheduledMinor - (selectedInstallment.paidMinor ?? 0))
    : '';
  const installmentSummary = selectedInstallment ? (
    <View
      accessible
      accessibilityLabel={`${installmentLabel} · ${installmentDue} · ${installmentRemaining}`}
      style={styles.summaryRows}
    >
      <PaymentDetail icon="obligation" label={translate('planning.obligation.installmentRow')} value={installmentLabel} />
      <PaymentDetail icon="calendar" label={translate('coreFinance.accounts.statement.dueDate')} value={installmentDue} />
      <PaymentDetail icon="wallet" label={translate('planning.obligation.installmentRemaining')} value={installmentRemaining} />
    </View>
  ) : null;
  const statusMessage = (tone: 'success' | 'danger', message: string) => (
    <View
      style={[
        styles.status,
        {
          backgroundColor: tone === 'success' ? theme.colors.iconBadges.success.background : theme.colors.financial.expenseSurface
        }
      ]}
    >
      <DesignIcon
        name={tone === 'success' ? 'checkCircle' : 'warning'}
        size="sm"
        color={tone === 'success' ? theme.colors.status.success : theme.colors.financial.expense}
        decorative
      />
      <StyledText
        accessibilityRole="alert"
        style={[styles.statusText, { color: tone === 'success' ? theme.colors.status.success : theme.colors.financial.expense }]}
      >
        {message}
      </StyledText>
    </View>
  );

  const formReady =
    Boolean(obligationId) &&
    pending.isSuccess &&
    !pending.data &&
    !obligation.isLoading &&
    !accounts.isLoading &&
    !balances.isLoading &&
    !(draftEnabled && !draftReady) &&
    !obligation.isError &&
    !accounts.isError &&
    !balances.isError &&
    Boolean(obligation.data) &&
    !(staleInstallment && !preview && !saved);
  const footer = pending.data ? (
    <>
      {saved
        ? statusMessage('success', translate('planning.state.saved'))
        : error
          ? statusMessage('danger', error)
          : null}
      {confirmButton}
    </>
  ) : formReady && preview ? (
    <>
      {saved ? statusMessage('success', translate('planning.state.saved')) : null}
      {error ? statusMessage('danger', error) : null}
      {confirmButton}
      <ActionButton
        label={translate('planning.action.edit')}
        disabled={saved || confirm.isPending}
        onPress={() => {
          setPreview(undefined);
          setSaved(false);
        }}
        variant="quiet"
      />
    </>
  ) : formReady ? (
    <ActionButton
      size="large"
      disabled={!amount.trim()}
      style={!amount.trim() ? { opacity: 1, backgroundColor: theme.colors.surfaces.inset, borderColor: theme.colors.border } : undefined}
      labelStyle={!amount.trim() ? { color: theme.colors.textSecondary } : undefined}
      label={translate('planning.obligation.previewPayment')}
      loading={previewing}
      onPress={() => void buildPreview()}
    />
  ) : undefined;

  return (
    <PlanningScreen
      titleKey="planning.obligations.payment"
      hideHeader
      footer={footer}
    >
      {!obligationId ? (
        <PlanningState state="empty" />
      ) : pending.isPending ? (
        <PlanningState state="loading" />
      ) : pending.isError ? (
        <PlanningState state="error" onRetry={() => void pending.refetch()} />
      ) : pending.data ? (
        <>
          <View style={[styles.notice, { borderColor: theme.colors.status.info, backgroundColor: theme.colors.surfaces.card }]}>
            <DesignIcon name="info" color={theme.colors.status.info} decorative />
            <View style={styles.detailCopy}>
              <StyledText variant="subtitle" accessibilityRole="header">{translate('planning.obligation.pendingConfirmation')}</StyledText>
              <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                {translate('planning.obligation.pendingConfirmationHelp')}
              </StyledText>
            </View>
          </View>
          <SurfaceCard style={styles.reviewCard}>
            <View style={styles.amountBlock}>
              <StyledText variant="amount" style={styles.amount}>
                {hideBalances && !revealed ? translate('planning.state.hidden')
                  : formatMinorAmount(pending.data.preview.amountMinor, pending.data.currencyCode, currentLocale())}
              </StyledText>
            </View>
            <View style={[styles.separator, { backgroundColor: theme.colors.border }]} />
            <PaymentDetail icon="calendar" label={translate('planning.obligation.paymentDate')}
              value={formatDate(Date.parse(pending.data.paidDate), currentLocale(), 'UTC')} />
            {pending.data.dueDay ? (
              <PaymentDetail icon="calendar" label={translate('coreFinance.accounts.statement.dueDate')}
                value={formatDate(Date.parse(pending.data.dueDay), currentLocale(), 'UTC')} />
            ) : null}
          </SurfaceCard>
        </>
      ) : obligation.isLoading ||
        accounts.isLoading ||
        balances.isLoading ||
        (draftEnabled && !draftReady) ? (
        <PlanningState state="loading" />
      ) : obligation.isError ||
        accounts.isError ||
        balances.isError ||
        !obligation.data ? (
        <PlanningState
          state="error"
          onRetry={() => {
            void obligation.refetch();
            void accounts.refetch();
            void balances.refetch();
          }}
        />
      ) : staleInstallment && !preview && !saved ? (
        <StyledText>{translate('planning.installment.stale')}</StyledText>
      ) : preview ? (
        <>
          <ObligationHeroHeader
            variant="compact"
            title={translate('planning.obligation.previewPayment')}
            eyebrow={translate(
              `planning.obligation.paymentCase.${preview.case}` as MessageKey
            )}
            amount={money(preview.amountMinor)}
            description={obligation.data.obligation.title}
            onBack={() => router.back()}
          />
          <SurfaceCard style={styles.reviewCard}>
            {installmentSummary}
            {installmentSummary ? (
              <View style={[styles.separator, { backgroundColor: theme.colors.border }]} />
            ) : null}
            <PaymentDetail
              icon="calendar"
              label={translate('planning.obligation.paymentDate')}
              value={formatDate(
                Date.parse(paidDate), currentLocale(), 'UTC'
              )}
            />
            <PaymentDetail
              icon="wallet"
              label={translate('voice.review.account')}
              value={
                selectedAccount?.name ?? translate('reports.state.unavailable')
              }
            />
            <View
              style={[
                styles.separator,
                { backgroundColor: theme.colors.border }
              ]}
            />
            <View style={styles.balanceTransition}>
              <View style={styles.balanceCell}>
                <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                  {translate('planning.obligation.balanceBefore')}
                </StyledText>
                <StyledText variant="subtitle" style={styles.balanceValue}>{money(previewBalanceBefore)}</StyledText>
              </View>
              <View style={styles.balanceCell}>
                <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                  {translate('planning.obligation.balanceAfter')}
                </StyledText>
                <StyledText variant="subtitle" style={[styles.balanceValue, { color: theme.colors.primary }]}>
                  {money(previewAfter)}
                </StyledText>
              </View>
            </View>
          </SurfaceCard>
        </>
      ) : (
        <>
          <ObligationHeroHeader
            variant="compact"
            title={translate('planning.obligations.payment')}
            description={obligation.data.obligation.title}
            meta={
              remainingMinor === null
                ? undefined
                : `${translate('planning.field.remaining')} ⁦${money(remainingMinor)}⁩`
            }
            onBack={() => router.back()}
          />
          {installmentSummary ? (
            <SurfaceCard style={styles.reviewCard}>{installmentSummary}</SurfaceCard>
          ) : null}
          <FormField
            label={translate('planning.obligation.paymentAmount')}
            helperText={!amount.trim() ? 'planning.obligation.enterPayment' : undefined}
            onChangeText={setAmount}
            value={amount}
            variant="amount"
            placeholder={translate('common.amountPlaceholder')}
            suffix={obligation.data.obligation.currencyCode}
            style={styles.amountInput}
          />
          <View style={styles.fields}>
            <TransactionDateField
              label={translate('planning.obligation.paymentDate')}
              value={Date.parse(`${paidDate}T12:00:00`)}
              onChange={(timestamp) =>
                setPaidDate(localDateFromTimestamp(timestamp))
              }
            />
            {error ? (
              <StyledText accessibilityRole="alert">{error}</StyledText>
            ) : null}
            <PickerField
              label={translate('voice.review.account')}
              value={
                accounts.data?.find(
                  (account: Account) => account.id === selectedAccountId
                )?.name
              }
              placeholder={translate('reports.state.unavailable')}
              onPress={() => setAccountPickerOpen(true)}
            />
          </View>
          <AppSheet
            title={translate('voice.review.account')}
            visible={accountPickerOpen}
            onDismiss={() => setAccountPickerOpen(false)}
          >
            <AccountPicker
              selectedId={selectedAccountId}
              currencyCode={obligation.data.obligation.currencyCode}
              onSelect={(account) => {
                setAccountId(account.id);
                setAccountPickerOpen(false);
              }}
            />
          </AppSheet>
        </>
      )}
    </PlanningScreen>
  );
}

function PaymentDetail({
  icon,
  label,
  value
}: {
  icon: 'calendar' | 'wallet' | 'salary' | 'obligation';
  label: string;
  value: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.detailRow}>
      <DesignIcon name={icon} decorative color={theme.colors.primary} />
      <View style={styles.detailCopy}>
        <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>{label}</StyledText>
        <StyledText variant="subtitle">{value}</StyledText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  reviewCard: { gap: spacing.md },
  fields: { gap: spacing.lg },
  separator: { height: 1 },
  balanceTransition: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  balanceCell: { flexGrow: 1, flexBasis: 130, gap: 2 },
  balanceValue: { fontVariant: ['tabular-nums'] },
  summaryRows: { gap: spacing.md },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, borderWidth: 1, borderRadius: radius.sm, padding: spacing.md },
  amountBlock: { gap: spacing.xs },
  amount: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 14, paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.md },
  statusText: { flexShrink: 1, fontWeight: '600' },
  detailRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  detailCopy: { flex: 1, gap: spacing.xs },
  amountInput: { fontSize: 24, fontWeight: '700', minHeight: 60 }
});
