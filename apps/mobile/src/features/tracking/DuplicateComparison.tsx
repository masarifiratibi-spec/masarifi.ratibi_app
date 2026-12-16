import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';
import React, { useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/state/theme-context';
import { useQueryClient } from '@tanstack/react-query';
import { useAppShellStore } from '@/state/app-shell';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AmountText } from '@/design-system/components/financial/FinancialPrimitives';
import { useTransaction } from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import type { DuplicateResolution } from '@/services/contracts/automatic-tracking-service';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { isSourceCurrencyReviewReason } from '@/domain/automatic-tracking';
import { trackingReasonSummary, trackingReviewAmount } from './tracking-display';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';
import {
  invalidateTrackingScopes,
  useCachedDuplicateReview,
  useDuplicateCandidate
} from './useAutomaticTracking';

export function DuplicateComparison({ id }: { id: string }) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return <DuplicateComparisonContent key={`${ownerId}:${id}`} id={id} />;
}

function DuplicateComparisonContent({ id }: { id: string }) {
  const theme = useTheme();
  const client = useQueryClient();
  const query = useDuplicateCandidate(id);
  const review = useCachedDuplicateReview(query.data?.status === 'pending' ? query.data.detectedEventId : undefined);
  const proposed = review?.proposedValues;
  const currency = proposed?.currencyCode ?? proposed?.currency;
  const kind = proposed?.kind;
  const sourceCurrencyReview = review?.reasonCodes.some(isSourceCurrencyReviewReason) ?? false;
  const hideBalances = usePreferenceStore(state => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const masked = hideBalances && !revealed;
  const existing = useTransaction(query.data?.existingTransactionId ?? '');
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState(false);
  if (query.isLoading && !hasReadableSnapshot(query))
    return (
      <StateView state="loading" title={translate('tracking.state.loading')} />
    );
  if (!hasReadableSnapshot(query) || !query.data)
    return (
      <UnavailablePage
        icon="transactions"
        title={translate('tracking.duplicate.missing')}
        detail={translate('tracking.duplicate.guidance')}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/tracking/review')}
      >
        <ActionButton
          emphasized
          size="large"
          label="coreFinance.viewTransactions"
          onPress={() => router.replace('/(tabs)/transactions')}
        />
      </UnavailablePage>
    );
  const duplicate = query.data;
  async function resolve(resolution: DuplicateResolution) {
    if (resolving || query.isError || query.isFetching) return;
    setResolving(true);
    setResolutionError(false);
    try {
      const result = await automaticTrackingService.resolveDuplicate(
        duplicate.id,
        resolution
      );
      await invalidateTrackingScopes(client, result.affectedScopes);
      router.back();
    } catch {
      setResolutionError(true);
    } finally {
      setResolving(false);
    }
  }
  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.stack}>
      <StyledText variant="title" accessibilityRole="header">
        {translate('tracking.duplicate.title')}
      </StyledText>
      <TrackingDemoNotice />
      <FinancialRefreshStatus query={query} />
      <FinancialRefreshStatus query={existing} />
      <SurfaceCard>
        <View style={styles.comparison}>
          <StyledText accessibilityRole="header" style={{ color: theme.colors.content.secondary }}>{translate('tracking.duplicate.existing')}</StyledText>
          {hasReadableSnapshot(existing) && existing.data ? (
            <>
              <StyledText variant="subtitle">{existing.data.title}</StyledText>
              <AmountText
                masked={masked}
                minorUnits={existing.data.amountMinor}
                currency={existing.data.currencyCode}
                meaning={
                  existing.data.type === 'income'
                    ? 'income'
                    : existing.data.type === 'transfer'
                      ? 'transfer'
                      : existing.data.type === 'refund'
                        ? 'refund'
                        : 'expense'
                }
              />
            </>
          ) : (
            <StyledText>
              {translate('tracking.duplicate.transactionUnavailable')}
            </StyledText>
          )}
          {review ? (
            <View style={[styles.comparison, { borderTopWidth: 1, borderColor: theme.colors.borders.default, paddingTop: 12 }]}>
              <StyledText accessibilityRole="header" style={{ color: theme.colors.content.secondary }}>
                {translate('tracking.review.detail')}
              </StyledText>
              {typeof review.proposedValues.merchant === 'string' && review.proposedValues.merchant ? (
                <StyledText variant="subtitle">{review.proposedValues.merchant}</StyledText>
              ) : null}
              {!masked && !sourceCurrencyReview &&
              typeof proposed?.amountMinor === 'number' && typeof currency === 'string' &&
              (kind === 'expense' || kind === 'income' || kind === 'transfer' || kind === 'refund') ? (
                <AmountText minorUnits={proposed.amountMinor} currency={currency} meaning={kind} />
              ) : (
                <StyledText variant="subtitle" style={{ fontVariant: ['tabular-nums'] }}>
                  {masked ? translate('planning.state.hidden') : trackingReviewAmount(
                    review.proposedValues, sourceCurrencyReview
                  )}
                </StyledText>
              )}
            </View>
          ) : null}
          <StyledText style={{ borderTopWidth: 1, borderColor: theme.colors.borders.default, paddingTop: 12, lineHeight: 25 }}>
            {trackingReasonSummary(duplicate.reasonCodes)}
          </StyledText>
        </View>
      </SurfaceCard>
      {resolutionError ? (
        <StateView
          state="error"
          title={translate('tracking.review.resolveError')}
        />
      ) : null}
      <ActionButton
        size="large"
        label={translate('tracking.duplicate.keepExisting')}
        loading={resolving}
        disabled={query.isError || query.isFetching}
        onPress={() => void resolve('keep_existing')}
      />
      <ActionButton
        label={translate('tracking.duplicate.keepNew')}
        disabled={resolving || query.isError || query.isFetching}
        onPress={() => void resolve('keep_new')}
        variant="secondary"
      />
      <ActionButton
        label={translate('tracking.duplicate.keepBoth')}
        disabled={resolving || query.isError || query.isFetching}
        onPress={() => void resolve('keep_both')}
        variant="secondary"
      />
      <ActionButton
        label={translate('tracking.duplicate.merge')}
        disabled={resolving || query.isError || query.isFetching}
        onPress={() => void resolve('merge_details')}
        variant="secondary"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16, padding: 16, paddingBottom: 32 },
  comparison: { gap: 10 }
});
