import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';
import React, { useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAppShellStore } from '@/state/app-shell';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { isSourceCurrencyReviewReason } from '@/domain/automatic-tracking';
import type { Account, Category } from '@/domain/core-finance';
import {
  useAccounts,
  useCategories
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import { currentLocale } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { sourceCurrencyReviewContext, trackingFieldLabel, trackingReasonSummary, trackingReviewAmount } from './tracking-display';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';
import { TrackingReviewFields } from './TrackingReviewFields';
import { SourceCurrencyReviewFields } from './SourceCurrencyReviewFields';
import {
  invalidateTrackingScopes,
  useReviewItem
} from './useAutomaticTracking';

export function ReviewDetail({ id }: { id: string }) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return <ReviewDetailContent key={`${ownerId}:${id}`} id={id} />;
}

function ReviewDetailContent({ id }: { id: string }) {
  const theme = useTheme();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const client = useQueryClient();
  const query = useReviewItem(id);
  const accounts = useAccounts(true);
  const categories = useCategories(true);
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState(false);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [submitted, setSubmitted] = useState<'queued' | 'confirmed' | null>(null);
  if (submitted)
    return (
      <View style={styles.stack}>
        <StateView
          state={submitted === 'queued' ? 'pending-sync' : 'success'}
          title={translate(submitted === 'queued'
            ? 'tracking.review.sourceCurrency.queued'
            : 'tracking.review.sourceCurrency.confirmed')}
          // Accepting the choice is not a posting: say when the money appears.
          message={submitted === 'queued'
            ? translate('tracking.review.sourceCurrency.queuedDetail')
            : undefined}
          actionLabel={translate('appShell.navigation.back')}
          onAction={() => router.back()}
        />
      </View>
    );
  if (query.isLoading && !hasReadableSnapshot(query))
    return (
      <StateView state="loading" title={translate('tracking.state.loading')} />
    );
  if (!hasReadableSnapshot(query) || !query.data)
    return (
      <UnavailablePage
        icon="search"
        title={translate('tracking.review.missing')}
        detail={translate('tracking.review.guidance')}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/tracking/review')}
      >
        <ActionButton
          emphasized
          size="large"
          label="tracking.openReviewQueue"
          onPress={() => router.replace('/tracking/review')}
        />
      </UnavailablePage>
    );
  const item = query.data;
  const proposed = item.proposedValues;
  const sourceCurrencyReview = item.reasonCodes.some(isSourceCurrencyReviewReason);
  const sourceCurrency = stringValue(proposed.currency);
  const chosenCurrency = sourceCurrency ?? stringValue(edits.currency);
  const chosenAccountId = stringValue(edits.accountId);
  const eligibleAccounts = sourceCurrencyReview
    ? (accounts.data ?? []).filter(
        (account) => account.status === 'active' && account.automaticTrackingEnabled
      )
    : [];
  const accountsUnavailable = accounts.isError || accounts.isLoading || accounts.isFetching;
  const sourceSelection = !accountsUnavailable && chosenCurrency && chosenAccountId &&
    eligibleAccounts.some((account) => account.id === chosenAccountId && account.currencyCode === chosenCurrency)
      ? { accountId: chosenAccountId, currency: chosenCurrency }
      : null;
  const confirmReady = sourceCurrencyReview
    ? item.status === 'pending' && sourceSelection !== null
    : canConfirmRepayment({ ...proposed, ...edits }, accounts.data ?? []);
  async function resolve(action: 'confirm' | 'ignore' | 'report_wrong') {
    if (resolving || query.isError || query.isFetching ||
        (sourceCurrencyReview && item.status !== 'pending')) return;
    if (action === 'confirm' && !confirmReady) return;
    setResolving(true);
    setResolutionError(false);
    try {
      const values = sourceCurrencyReview ? sourceSelection : edits;
      const result = await automaticTrackingService.resolveReview(item.id, {
        action,
        ...(action === 'confirm' && values && Object.keys(values).length ? { values } : {})
      });
      if (sourceCurrencyReview && action === 'confirm')
        setSubmitted(result.value.postingStatus === 'queued' ? 'queued' : 'confirmed');
      await invalidateTrackingScopes(client, result.affectedScopes);
      if (!sourceCurrencyReview || action !== 'confirm') router.back();
    } catch {
      setResolutionError(true);
    } finally {
      setResolving(false);
    }
  }
  const accountId = stringValue(proposed.accountId);
  const categoryId = stringValue(proposed.categoryId);
  const account = accounts.data?.find(
    (candidate: Account) => candidate.id === accountId
  );
  const category = categories.data?.find(
    (candidate: Category) => candidate.id === categoryId
  );
  const locale = currentLocale();
  const amount = trackingReviewAmount(proposed, sourceCurrencyReview);
  const context = sourceCurrencyReview
    ? sourceCurrencyReviewContext(proposed, timeZone)
    : stringValue(proposed.merchant) ?? translate('tracking.review.notDetected');
  const missingFields = !sourceCurrencyReview
    ? item.missingFields.map(trackingFieldLabel).join(' · ')
    : '';
  const rows = sourceCurrencyReview ? [] : [
    {
      label: translate('coreFinance.transaction.account'),
      value: account?.name ?? translate('tracking.review.notDetected')
    },
    {
      label: translate('coreFinance.transaction.category'),
      value: category
        ? locale === 'ar'
          ? category.labelAr
          : category.labelEn
        : translate('tracking.review.notDetected')
    }
  ];
  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.stack}>
      <StyledText variant="title" accessibilityRole="header">
        {translate('tracking.review.detail')}
      </StyledText>
      <TrackingDemoNotice />
      <FinancialRefreshStatus query={query} />
      <SurfaceCard
        accessibilityLabel={[amount, context].filter(Boolean).join(', ')}
        style={{
          backgroundColor: theme.colors.surfaces.brandStrong,
          borderColor: theme.colors.surfaces.brandStrong
        }}
      >
        <View style={styles.hero}>
          {sourceCurrencyReview ? (
            <StyledText style={{ color: theme.colors.content.inverse }}>
              {translate('tracking.review.sourceCurrency.fromBankMessage')}
            </StyledText>
          ) : null}
          <StyledText
            style={{ color: theme.colors.content.inverse }}
            variant="title"
          >
            {amount}
          </StyledText>
          {context ? (
            <StyledText style={{ color: theme.colors.content.inverse }}>{context}</StyledText>
          ) : null}
        </View>
      </SurfaceCard>
      <GroupedList label={translate('tracking.review.detail')}>
        <NavigationRow
          label={translate(sourceCurrencyReview
            ? 'tracking.review.sourceCurrency.why'
            : 'tracking.review.missingFields')}
          description={trackingReasonSummary(item.reasonCodes)}
        />
        {missingFields ? (
          <StyledText
            accessibilityRole="alert"
            accessibilityLabel={`${translate('tracking.review.missingFields')}: ${missingFields}`}
            style={{ paddingHorizontal: 16, paddingVertical: 8, color: theme.colors.primary }}
          >
            {missingFields}
          </StyledText>
        ) : null}
        {rows.map((row) => (
          <NavigationRow key={row.label} label={row.label} value={row.value} />
        ))}
      </GroupedList>
      {sourceCurrencyReview && item.status === 'pending' ? (
        <StyledText testID="source-currency-not-recorded" style={{ lineHeight: 25 }}>
          {translate('tracking.review.sourceCurrency.notRecorded')}
        </StyledText>
      ) : null}
      {resolutionError ? (
        <StateView
          state="error"
          title={translate('tracking.review.resolveError')}
        />
      ) : null}
      {sourceCurrencyReview ? (
        <>
          <FinancialRefreshStatus query={accounts} />
          <SourceCurrencyReviewFields
            accounts={eligibleAccounts}
            sourceCurrency={sourceCurrency}
            currency={chosenCurrency}
            accountId={chosenAccountId}
            disabled={accountsUnavailable || resolving || item.status !== 'pending'}
            onCurrencyChange={(currency) => setEdits({ currency })}
            onAccountChange={(accountId) => setEdits((current) => ({ ...current, accountId }))}
          />
        </>
      ) : (
        <TrackingReviewFields proposed={proposed} edits={edits} onChange={setEdits} />
      )}
      <ActionButton
        size="large"
        label={translate(sourceCurrencyReview
          ? 'tracking.review.sourceCurrency.confirm'
          : 'tracking.action.confirm')}
        loading={resolving}
        disabled={query.isError || query.isFetching || !confirmReady}
        onPress={() => void resolve('confirm')}
      />
      <ActionButton
        label={translate('tracking.action.ignore')}
        disabled={resolving || query.isError || query.isFetching || (sourceCurrencyReview && item.status !== 'pending')}
        onPress={() => void resolve('ignore')}
        variant="secondary"
      />
      <ActionButton
        label={translate('tracking.action.reportWrong')}
        disabled={resolving || query.isError || query.isFetching || (sourceCurrencyReview && item.status !== 'pending')}
        onPress={() => void resolve('report_wrong')}
        variant="destructive"
      />
    </ScrollView>
  );
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function canConfirmRepayment(
  values: Record<string, unknown>,
  accounts: readonly Account[]
): boolean {
  const classification = values.classification as
    { subtype?: string; status?: string } | undefined;
  if (classification?.subtype !== 'card_repayment') return true;
  const settled =
    classification.status === 'completed' ||
    (['pending', 'unknown'].includes(classification.status ?? '') &&
      values.settlementConfirmed === true);
  const active = accounts.filter(
    (account) =>
      account.status === 'active' && account.currencyCode === values.currency
  );
  return (
    settled &&
    values.kind === 'transfer' &&
    values.accountId !== values.destinationAccountId &&
    active.some((account) => account.id === values.accountId) &&
    active.some(
      (account) =>
        account.id === values.destinationAccountId &&
        account.type === 'credit_card'
    )
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16, padding: 16, paddingBottom: 32 },
  hero: { gap: 12 }
});
